package com.openmosh.app

import android.content.Context
import android.content.pm.ApplicationInfo
import android.graphics.Bitmap
import android.graphics.SurfaceTexture
import android.hardware.display.DisplayManager
import android.opengl.EGLExt
import android.opengl.GLES30
import android.opengl.GLSurfaceView
import android.opengl.GLUtils
import com.openmosh.engine.AudioAnalyzer
import com.openmosh.engine.AudioLevels
import com.openmosh.engine.AudioReactiveMode
import com.openmosh.engine.AudioSnapshot
import com.openmosh.engine.BeatState
import com.openmosh.engine.CameraTransform
import com.openmosh.engine.CuratedMosh
import com.openmosh.engine.EffectPack
import com.openmosh.engine.FrameCheck
import com.openmosh.engine.FramePacer
import com.openmosh.engine.RenderSizing
import com.openmosh.engine.SubjectMaskData
import com.openmosh.engine.SubjectMaskMode
import com.openmosh.engine.VideoSizing
import com.openmosh.engine.gl.AudioRecordConfig
import com.openmosh.engine.gl.ChainLink
import com.openmosh.engine.gl.ChainRenderer
import com.openmosh.engine.gl.Frame
import com.openmosh.engine.gl.OesBlitter
import com.openmosh.engine.gl.RunningChain
import com.openmosh.engine.gl.VideoRecorder
import java.io.File
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.atomic.AtomicReference
import javax.microedition.khronos.egl.EGL10
import javax.microedition.khronos.egl.EGLConfig
import javax.microedition.khronos.egl.EGLDisplay
import javax.microedition.khronos.opengles.GL10
import kotlin.coroutines.resume
import kotlin.math.floor
import kotlin.math.roundToInt
import kotlinx.coroutines.CancellableContinuation
import kotlinx.coroutines.suspendCancellableCoroutine

/**
 * Draws the feed: the source through each page's chain, every frame. [position] is the
 * scroll in pages (2.25 is a quarter of the way from page 2 to page 3).
 */
class MoshView(context: Context, pack: EffectPack) : GLSurfaceView(context) {
	@Volatile
	var pages: List<List<ChainLink>> = emptyList()

	@Volatile
	var position = 0f

	@Volatile
	var showOriginal = false

	@Volatile
	var audioController: AudioSourceController? = null

	@Volatile
	var audioReactiveMode: AudioReactiveMode = AudioReactiveMode.AUTO

	@Volatile
	var audioReactiveIntensity: Float = 0.8f

	@Volatile
	var audioSmoothing: Float = AudioAnalyzer.DEFAULT_SMOOTHING.toFloat()

	@Volatile
	var audioPunch: Float = AudioAnalyzer.DEFAULT_PUNCH.toFloat()

	@Volatile
	var subjectMaskMode: SubjectMaskMode = SubjectMaskMode.OFF

	@Volatile
	var latestAudioLevels: AudioLevels = AudioLevels.SILENT
		private set

	private val pendingMask = AtomicReference<SubjectMaskData?>(null)

	@Volatile
	private var pendingMaskClear = false

	@Volatile
	private var refreshNanos = 16_666_667L
	private val stats =
		FrameStats { refreshNanos }.takeIf { context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0 }
	private val checks = ConcurrentLinkedQueue<Pair<List<ChainLink>, (Boolean) -> Unit>>()
	private val captures = ConcurrentLinkedQueue<Pair<Int, (Bitmap?) -> Unit>>()
	private val sourceCaptures = ConcurrentLinkedQueue<(Bitmap?) -> Unit>()
	private val previews = ConcurrentLinkedQueue<PreviewRequest>()
	private val renderer = Renderer(pack)
	private val displayManager = context.getSystemService(DisplayManager::class.java)
	private val displayListener = object : DisplayManager.DisplayListener {
		override fun onDisplayAdded(displayId: Int) = Unit
		override fun onDisplayRemoved(displayId: Int) = Unit
		override fun onDisplayChanged(displayId: Int) {
			if (display?.displayId == displayId) updateRefreshRate()
		}
	}

	@Volatile
	var cameraSurfaceTexture: SurfaceTexture? = null
		private set

	@Volatile
	var onCameraSurfaceReady: ((SurfaceTexture) -> Unit)? = null

	@Volatile
	var onCameraReadyChanged: ((Boolean) -> Unit)? = null

	init {
		setEGLContextClientVersion(3)
		setEGLConfigChooser(RecordableConfigChooser())
		setRenderer(renderer)
		renderMode = RENDERMODE_CONTINUOUSLY
	}

	private fun updateRefreshRate() {
		display?.refreshRate?.takeIf { it > 0f }?.let { refreshNanos = (1e9 / it).toLong() }
	}

	override fun onAttachedToWindow() {
		super.onAttachedToWindow()
		updateRefreshRate()
		displayManager?.registerDisplayListener(displayListener, handler)
	}

	override fun onDetachedFromWindow() {
		displayManager?.unregisterDisplayListener(displayListener)
		super.onDetachedFromWindow()
	}

	fun setSource(bitmap: Bitmap) = queueEvent { renderer.setSource(bitmap) }

	fun clearSource() = queueEvent { renderer.clearSource() }

	/** Queues a subject alpha mask for GPU upload on the next frame (superseding any earlier pending mask). */
	fun setSubjectMask(mask: SubjectMaskData) {
		pendingMaskClear = false
		pendingMask.set(mask)
	}

	/** Clears the active subject mask texture on the next frame. */
	fun clearSubjectMask() {
		pendingMask.set(null)
		pendingMaskClear = true
	}

	fun setCameraActive(active: Boolean) = queueEvent { renderer.setCameraActive(active) }

	fun resetCameraFrame() = queueEvent { renderer.resetCameraFrame() }

	fun setCameraConfig(
		width: Int,
		height: Int,
		sensorOrientation: Int,
		displayRotation: Int,
		frontFacing: Boolean,
	) = queueEvent {
		renderer.setCameraConfig(width, height, sensorOrientation, displayRotation, frontFacing)
	}

	/** Whether [links] turn the picture black, white, flat or to noise. Waits for a frame. */
	suspend fun looksDead(links: List<ChainLink>): Boolean =
		suspendCancellableCoroutine { done ->
			checks += links to { dead -> if (done.isActive) done.resume(dead) }
		}

	/** Renders [index] at the active source's full resolution and returns the resulting [Bitmap]. */
	suspend fun capturePage(index: Int): Bitmap? =
		suspendCancellableCoroutine { done ->
			captures += index to { bmp -> if (done.isActive) done.resume(bmp) }
		}

	/** Captures the current unmoshed upright source texture (e.g. live camera) as a [Bitmap]. */
	suspend fun captureSource(): Bitmap? =
		suspendCancellableCoroutine { done ->
			sourceCaptures += { bmp -> if (done.isActive) done.resume(bmp) }
		}

	/** [link] alone over the current picture, cut to [width]x[height]; null without a picture. */
	suspend fun previewEffect(link: ChainLink, width: Int, height: Int): Bitmap? =
		suspendCancellableCoroutine { done ->
			previews += PreviewRequest(link, width, height, done)
		}

	/** Begins recording the live moshed output into [outputFile], optionally with AAC audio. */
	suspend fun startRecording(outputFile: File, audioConfig: AudioRecordConfig? = null): Boolean =
		suspendCancellableCoroutine { done ->
			queueEvent {
				val ok = renderer.startRecording(outputFile, audioConfig)
				if (done.isActive) done.resume(ok)
			}
		}

	/** Stops recording and returns the finalized MP4, or null if nothing was captured. */
	suspend fun stopRecording(): File? =
		suspendCancellableCoroutine { done ->
			queueEvent {
				val file = renderer.stopRecording()
				if (done.isActive) done.resume(file)
			}
		}

	/** Stops recording immediately on the GL thread (for lifecycle teardown). */
	fun stopRecordingNow() {
		renderer.stopRecording()?.delete()
	}

	private inner class Renderer(pack: EffectPack) : GLSurfaceView.Renderer {
		private val chains = ChainRenderer(pack)
		private val oes = OesBlitter(pack)
		private val recorder = VideoRecorder()
		private val catalogPool = CuratedMosh.pool(pack)
		private val pacer = FramePacer()
		private val shown = HashMap<Int, Page>()
		private val stMatrix = FloatArray(16)
		private var pendingCheck: Pair<List<ChainLink>, (Boolean) -> Unit>? = null
		private var pendingPreview: PreviewRequest? = null
		private var warmCursor = 0
		private var bitmap: Bitmap? = null
		private var stale = false
		private var photoTex = 0
		private var photoW = 1
		private var photoH = 1
		private var source = 0
		private var sourceW = 1
		private var sourceH = 1
		private var viewW = 1
		private var viewH = 1
		private var lastNanos = 0L
		private var settledPage = -1
		private var skippedTopForBg = false

		private var cameraActive = false
		private var cameraHasFrame = false
		private var cameraBufW = 1280
		private var cameraBufH = 720
		private var cameraSensorOrientation = 90
		private var cameraDisplayRotation = 0
		private var cameraFrontFacing = false
		private var cameraFrame: Frame? = null
		private var surfaceTexture: SurfaceTexture? = null
		private var currentAudio: AudioSnapshot = AudioSnapshot.INACTIVE
		private var lastAudioDriving = false
		private var lastMaskMode: SubjectMaskMode = SubjectMaskMode.OFF
		private var lastUploadedMask: SubjectMaskData? = null

		@Volatile
		private var cameraFrameDirty = false

		override fun onSurfaceCreated(gl: GL10?, config: EGLConfig?) {
			if (recorder.isRecording) {
				audioController?.setPcmSink(null)
				recorder.stop()
			}
			chains.onSurfaceCreated()
			lastUploadedMask?.let { chains.uploadMask(it) }
			val oesTex = oes.onSurfaceCreated()
			// A new context lost every texture and sync, so re-queue any check in flight.
			pendingCheck?.let { checks.add(it); pendingCheck = null }
			pendingPreview?.let { previews.add(it); pendingPreview = null }
			warmCursor = 0
			pacer.ignoreNextFrames(4)
			photoTex = 0
			source = 0
			stale = bitmap != null
			cameraFrame = null
			cameraHasFrame = false
			cameraFrameDirty = false
			if (cameraActive) post { onCameraReadyChanged?.invoke(false) }
			surfaceTexture?.release()
			val st = SurfaceTexture(oesTex).apply {
				setOnFrameAvailableListener { cameraFrameDirty = true }
			}
			surfaceTexture = st
			cameraSurfaceTexture = st
			post { onCameraSurfaceReady?.invoke(st) }
			for (page in shown.values) {
				page.frame = null
				page.prefix = null
				page.redraw = true
				page.prefixRedraw = true
			}
		}

		override fun onSurfaceChanged(gl: GL10?, width: Int, height: Int) {
			viewW = width
			viewH = height
		}

		override fun onDrawFrame(gl: GL10?) {
			if (stale) {
				val bmp = bitmap
				stale = false
				if (bmp != null) {
					upload(bmp)
					if (!cameraActive) {
						source = photoTex
						sourceW = photoW
						sourceH = photoH
					}
					pacer.ignoreNextFrames(3)
				}
			}
			if (cameraFrameDirty) {
				if (cameraActive) updateCameraFrame() else drainStaleCameraFrame()
			}
			drainSourceCaptures()
			stepPreview()
			val now = System.nanoTime()
			val frameNanos = if (lastNanos == 0L) 0L else now - lastNanos
			val dt = if (frameNanos == 0L) 0.0 else (frameNanos / 1e9).coerceAtMost(0.1)
			lastNanos = now

			val ctrl = audioController
			val audioSnap = if (ctrl != null) {
				ctrl.analyzer.stepSnapshot(
					dt,
					active = ctrl.isProducingAudio,
					smoothing = audioSmoothing.toDouble(),
					punch = audioPunch.toDouble(),
				).also {
					latestAudioLevels = it.levels
				}
			} else {
				latestAudioLevels = AudioLevels.SILENT
				AudioSnapshot.INACTIVE
			}
			val beat = ctrl?.currentBeatState()
			currentAudio = audioSnap
			val mode = audioReactiveMode
			val intensity = audioReactiveIntensity
			val audioDriving = audioSnap.active && mode != AudioReactiveMode.OFF && intensity > 0.001f
			if (audioDriving != lastAudioDriving) {
				lastAudioDriving = audioDriving
				for (page in shown.values) {
					page.redraw = true
					page.prefixRedraw = true
				}
			}

			val maskMode = subjectMaskMode
			var maskChanged = false
			if (pendingMaskClear) {
				pendingMaskClear = false
				lastUploadedMask = null
				chains.clearMask()
				maskChanged = true
			}
			pendingMask.getAndSet(null)?.let { mask ->
				lastUploadedMask = mask
				chains.uploadMask(mask)
				maskChanged = true
			}
			if (maskMode != lastMaskMode) {
				lastMaskMode = maskMode
				maskChanged = true
			}
			if (maskChanged) {
				for (page in shown.values) page.redraw = true
			}

			val pages = pages
			drainCaptures(pages, audioSnap, mode, intensity, beat, maskMode)
			if (source == 0) {
				val queued = checks.peek()?.first?.firstOrNull { !chains.isWarmed(it.effect) }?.effect
				if (queued != null) {
					chains.warm(queued)
				} else if (warmCursor < catalogPool.size) {
					val effect = catalogPool[warmCursor++]
					if (!chains.isWarmed(effect)) chains.warm(effect)
				}
				chains.clearScreen()
				return
			}

			val at = position.coerceAtLeast(0f)
			val top = floor(at).toInt()
			val offset = ((at - top) * viewH).roundToInt()
			val settled = offset == 0
			if (settled && top != settledPage) {
				settledPage = top
				pacer.onPageChanged()
			}

			// Only run dead-frame readbacks mid-swipe if the feed is about to run out of rolled pages.
			if (!settled && pages.size <= top + 2) stepDeadCheck()
			val (fitW, fitH) = RenderSizing.fitSize(sourceW, sourceH, viewW, viewH)
			val (workW, workH) = RenderSizing.workSize(sourceW, sourceH, viewW, viewH, pacer.maxShortSide)
			val topPage = page(pages, top)
			val nextPage = if (settled) null else page(pages, top + 1)
			var renderedAnimated = false
			var didBackgroundWork = false
			val peekingOriginal = showOriginal && settled && source != 0
			if (peekingOriginal) {
				skippedTopForBg = false
			} else if (!settled) {
				skippedTopForBg = false
				// Pause animated chains whenever off-center; only render a missing or stale frame.
				if (topPage != null && (topPage.frame == null || topPage.redraw)) {
					renderPage(topPage, workW, workH, audioSnap, mode, intensity, audioDriving, beat, maskMode)
				}
				if (nextPage != null && (nextPage.frame == null || nextPage.redraw)) {
					renderPage(nextPage, workW, workH, audioSnap, mode, intensity, audioDriving, beat, maskMode)
				}
			} else if (topPage != null) {
				topPage.behind += dt
				val topDynamic = dynamicStart(topPage.chain, audioDriving) >= 0
				val hasValidFrame = topPage.frame?.let { it.width == workW && it.height == workH } == true
				val topMustDraw = !hasValidFrame || topPage.redraw
				// Donate at most every other settled frame to pre-warm or pre-render ahead so
				// we never run two chains in one 90 Hz budget.
				val canDonate = !topMustDraw && (!topDynamic || !skippedTopForBg)
				if (canDonate && prepareAhead(pages, top, workW, workH, audioSnap, mode, intensity, audioDriving, beat, maskMode)) {
					didBackgroundWork = true
					skippedTopForBg = topDynamic
				} else {
					skippedTopForBg = false
					if (topMustDraw || topDynamic) {
						renderPage(topPage, workW, workH, audioSnap, mode, intensity, audioDriving, beat, maskMode)
						if (topDynamic) renderedAnimated = true
					}
				}
			} else {
				skippedTopForBg = false
				didBackgroundWork = prepareAhead(pages, top, workW, workH, audioSnap, mode, intensity, audioDriving, beat, maskMode)
			}
			if (didBackgroundWork) {
				pacer.ignoreNextFrames(2)
			} else if (settled && renderedAnimated) {
				pacer.record(frameNanos, refreshNanos)
			}
			chains.clearScreen()
			if (peekingOriginal) {
				chains.presentTexture(source, sourceW, sourceH, fitW, fitH, viewW, viewH, 0)
			} else {
				topPage?.frame?.let { chains.present(it, fitW, fitH, viewW, viewH, if (settled) 0 else -offset) }
				nextPage?.frame?.let { chains.present(it, fitW, fitH, viewW, viewH, viewH - offset) }
			}
			if (recorder.isRecording) {
				recorder.recordFrame(now) { recW, recH ->
					chains.clearScreen()
					val (recFitW, recFitH) = RenderSizing.fitSize(sourceW, sourceH, recW, recH)
					val recOffset = ((at - top) * recH).roundToInt()
					if (peekingOriginal) {
						chains.presentTexture(source, sourceW, sourceH, recFitW, recFitH, recW, recH, 0)
					} else {
						topPage?.frame?.let {
							chains.present(it, recFitW, recFitH, recW, recH, if (settled) 0 else -recOffset)
						}
						nextPage?.frame?.let {
							chains.present(it, recFitW, recFitH, recW, recH, recH - recOffset)
						}
					}
				}
			}
			val keep = top - 1..top + 2
			shown.entries.removeAll { (index, page) ->
				(index !in keep).also { gone -> if (gone) recycle(page) }
			}
			stats?.frame(now, moving = !settled)
		}

		private fun drainStaleCameraFrame() {
			cameraFrameDirty = false
			try {
				surfaceTexture?.updateTexImage()
			} catch (_: Throwable) {
			}
		}

		private fun updateCameraFrame() {
			val st = surfaceTexture ?: return
			cameraFrameDirty = false
			runCatching {
				st.updateTexImage()
				st.getTransformMatrix(stMatrix)
			}.onFailure { return }
			val (outW, outH) = CameraTransform.uprightSize(
				cameraBufW,
				cameraBufH,
				cameraSensorOrientation,
				cameraDisplayRotation,
			)
			val target = cameraFrame?.takeIf { it.width == outW && it.height == outH } ?: run {
				cameraFrame?.let(chains::release)
				chains.frame(outW, outH).also { cameraFrame = it }
			}
			oes.blit(stMatrix, cameraSensorOrientation, cameraDisplayRotation, cameraFrontFacing, target)
			source = target.texture
			sourceW = outW
			sourceH = outH
			val wasReady = cameraHasFrame
			cameraHasFrame = true
			for (page in shown.values) {
				page.redraw = true
				page.prefixRedraw = true
			}
			if (!wasReady) post { onCameraReadyChanged?.invoke(true) }
		}

		private fun drainSourceCaptures() {
			while (true) {
				val done = sourceCaptures.poll() ?: return
				if (source == 0) {
					done(null)
					continue
				}
				val captured = runCatching {
					chains.readTextureToBitmap(source, sourceW, sourceH)
				}.getOrNull()
				pacer.ignoreNextFrames(2)
				done(captured)
			}
		}

		/** Collects a finished preview, or starts the next one somebody still waits for. */
		private fun stepPreview() {
			pendingPreview?.let { request ->
				val bitmap = chains.pollPreview() ?: return
				pendingPreview = null
				if (request.done.isActive) request.done.resume(bitmap)
			}
			while (true) {
				val next = previews.poll() ?: return
				if (!next.done.isActive) continue
				if (source == 0) {
					next.done.resume(null)
					continue
				}
				chains.startPreview(next.link, source, sourceW, sourceH, next.width, next.height)
				pendingPreview = next
				pacer.ignoreNextFrames(2)
				return
			}
		}

		private fun drainCaptures(
			pages: List<List<ChainLink>>,
			audioSnap: AudioSnapshot,
			reactiveMode: AudioReactiveMode,
			reactiveIntensity: Float,
			beat: BeatState?,
			maskMode: SubjectMaskMode,
		) {
			while (true) {
				val (index, done) = captures.poll() ?: return
				if (source == 0) {
					done(null)
					continue
				}
				val links = pages.getOrNull(index)
				if (links == null) {
					done(null)
					continue
				}
				val running = shown[index]?.takeIf { it.chain.page === links }?.chain ?: RunningChain(links)
				val captured = runCatching {
					chains.renderToBitmap(
						running,
						source,
						sourceW,
						sourceH,
						sourceW,
						sourceH,
						dt = 0.0,
						audio = audioSnap,
						reactiveMode = reactiveMode,
						reactiveIntensity = reactiveIntensity,
						beat = beat,
						maskMode = maskMode,
					)
				}.getOrNull()
				pacer.ignoreNextFrames(3)
				done(captured)
			}
		}

		/** First pass index that changes every frame due to animation or live audio, or -1 if static. */
		private fun dynamicStart(chain: RunningChain, audioDriving: Boolean): Int {
			val anim = chain.firstAnimated
			val reactive = if (audioDriving) chain.firstAudioReactive else -1
			return when {
				anim >= 0 && reactive >= 0 -> minOf(anim, reactive)
				anim >= 0 -> anim
				else -> reactive
			}
		}

		/** Does at most one background warm, dead-frame check, or pre-render step per settled frame. */
		private fun prepareAhead(
			pages: List<List<ChainLink>>,
			top: Int,
			workW: Int,
			workH: Int,
			audioSnap: AudioSnapshot,
			reactiveMode: AudioReactiveMode,
			reactiveIntensity: Float,
			audioDriving: Boolean,
			beat: BeatState?,
			maskMode: SubjectMaskMode,
		): Boolean {
			for (index in top + 1..top + 2) {
				val links = pages.getOrNull(index) ?: continue
				val unwarmed = links.firstOrNull { !chains.isWarmed(it.effect) }
				if (unwarmed != null) {
					chains.warm(unwarmed.effect)
					return true
				}
				val ahead = page(pages, index) ?: continue
				val firstDyn = dynamicStart(ahead.chain, audioDriving)
				if (firstDyn > 0) {
					val prefixReady = ahead.prefix?.let { it.width == workW && it.height == workH } == true &&
						!ahead.prefixRedraw && ahead.prefixEnd == firstDyn
					if (!prefixReady) {
						val fresh = reuseOrAcquire(ahead.prefix, workW, workH)
						ahead.prefix = fresh
						chains.render(ahead.chain, source, sourceW, sourceH, 0.0, fresh, fromIndex = 0, toIndex = firstDyn)
						ahead.prefixEnd = firstDyn
						ahead.prefixRedraw = false
						return true
					}
				}
				val ready = ahead.frame?.let { it.width == workW && it.height == workH } == true && !ahead.redraw
				if (!ready) {
					renderPage(ahead, workW, workH, audioSnap, reactiveMode, reactiveIntensity, audioDriving, beat, maskMode)
					return true
				}
			}
			if (stepDeadCheck()) return true
			checks.peek()?.first?.firstOrNull { !chains.isWarmed(it.effect) }?.let {
				chains.warm(it.effect)
				return true
			}
			while (warmCursor < catalogPool.size) {
				val effect = catalogPool[warmCursor++]
				if (!chains.isWarmed(effect)) {
					chains.warm(effect)
					return true
				}
			}
			return false
		}

		private fun renderPage(
			page: Page,
			workW: Int,
			workH: Int,
			audioSnap: AudioSnapshot,
			reactiveMode: AudioReactiveMode,
			reactiveIntensity: Float,
			audioDriving: Boolean,
			beat: BeatState?,
			maskMode: SubjectMaskMode,
		) {
			val chain = page.chain
			val firstDyn = dynamicStart(chain, audioDriving)
			val into = reuseOrAcquire(page.frame, workW, workH).also { page.frame = it }
			if (firstDyn <= 0) {
				page.prefix?.let {
					chains.recycleFrame(it)
					page.prefix = null
					page.prefixEnd = -1
				}
				chains.render(
					chain,
					source,
					sourceW,
					sourceH,
					if (firstDyn < 0) 0.0 else page.behind,
					into,
					audio = audioSnap,
					reactiveMode = reactiveMode,
					reactiveIntensity = reactiveIntensity,
					beat = beat,
					originalSource = source,
					maskMode = maskMode,
				)
			} else {
				val prefixValid = page.prefix?.let { it.width == workW && it.height == workH } == true &&
					!page.prefixRedraw && page.prefixEnd == firstDyn
				val prefix = if (prefixValid) {
					page.prefix!!
				} else {
					reuseOrAcquire(page.prefix, workW, workH).also { fresh ->
						page.prefix = fresh
						chains.render(chain, source, sourceW, sourceH, 0.0, fresh, fromIndex = 0, toIndex = firstDyn)
						page.prefixEnd = firstDyn
						page.prefixRedraw = false
					}
				}
				chains.render(
					chain,
					source = prefix.texture,
					sourceW = sourceW,
					sourceH = sourceH,
					dt = page.behind,
					into = into,
					fromIndex = firstDyn,
					toIndex = chain.links.size,
					audio = audioSnap,
					reactiveMode = reactiveMode,
					reactiveIntensity = reactiveIntensity,
					beat = beat,
					originalSource = source,
					maskMode = maskMode,
				)
			}
			page.behind = 0.0
			page.redraw = false
		}

		private fun reuseOrAcquire(existing: Frame?, w: Int, h: Int): Frame {
			if (existing != null && existing.width == w && existing.height == h) return existing
			existing?.let(chains::recycleFrame)
			return chains.acquireFrame(w, h)
		}

		private fun recycle(page: Page) {
			page.frame?.let(chains::recycleFrame)
			page.prefix?.let(chains::recycleFrame)
			page.frame = null
			page.prefix = null
		}

		private fun page(pages: List<List<ChainLink>>, index: Int): Page? {
			val links = pages.getOrNull(index) ?: return null
			val old = shown[index]
			if (old != null) {
				if (old.chain.page === links) return old
				recycle(old)
			}
			return Page(RunningChain(links, old?.chain)).also { shown[index] = it }
		}

		private fun stepDeadCheck(): Boolean {
			pendingCheck?.let { (_, done) ->
				val sample = chains.pollSample() ?: return false
				pendingCheck = null
				done(sample.width > 0 && FrameCheck.looksDead(sample.rgba, sample.width, sample.height))
				return true
			}
			val next = checks.peek() ?: return false
			// Only start once every shader in this roll is already compiled (prepareAhead warms them).
			if (next.first.any { !chains.isWarmed(it.effect) }) return false
			if (source == 0) return false
			val item = checks.poll() ?: return false
			// A second in, so animated effects are underway.
			if (chains.startSample(RunningChain(item.first), source, sourceW, sourceH, dt = 1.0)) {
				pendingCheck = item
				return true
			}
			item.second(false)
			return false
		}

		fun startRecording(file: File, audioConfig: AudioRecordConfig?): Boolean {
			if (source == 0) return false
			val (recW, recH) = VideoSizing.encodeSize(sourceW, sourceH)
			val started = recorder.start(file, recW, recH, audio = audioConfig)
			if (started && audioConfig != null) {
				audioController?.setPcmSink { samples, count, ch ->
					recorder.pushAudioPcm(samples, count, ch)
				}
			}
			return started
		}

		fun stopRecording(): File? {
			audioController?.setPcmSink(null)
			return recorder.stop()
		}

		fun setSource(picked: Bitmap) {
			bitmap = picked
			stale = true
			if (!cameraActive) {
				for (page in shown.values) {
					page.redraw = true
					page.prefixRedraw = true
				}
			}
		}

		fun clearSource() {
			bitmap = null
			stale = false
			if (photoTex != 0) {
				GLES30.glDeleteTextures(1, intArrayOf(photoTex), 0)
				photoTex = 0
				photoW = 1
				photoH = 1
			}
			if (!cameraActive) {
				source = 0
				sourceW = 1
				sourceH = 1
			}
			for (page in shown.values) {
				page.redraw = true
				page.prefixRedraw = true
			}
		}

		fun setCameraActive(active: Boolean) {
			if (cameraActive == active) return
			cameraActive = active
			cameraHasFrame = false
			drainStaleCameraFrame()
			if (active) {
				source = 0
				post { onCameraReadyChanged?.invoke(false) }
			} else {
				cameraFrame?.let(chains::release)
				cameraFrame = null
				if (photoTex != 0) {
					source = photoTex
					sourceW = photoW
					sourceH = photoH
				} else if (bitmap != null) {
					source = 0
					stale = true
				} else {
					source = 0
					sourceW = 1
					sourceH = 1
				}
				for (page in shown.values) {
					page.redraw = true
					page.prefixRedraw = true
				}
				post { onCameraReadyChanged?.invoke(false) }
			}
		}

		fun resetCameraFrame() {
			cameraHasFrame = false
			drainStaleCameraFrame()
			if (cameraActive) {
				source = 0
				post { onCameraReadyChanged?.invoke(false) }
			}
		}

		fun setCameraConfig(
			width: Int,
			height: Int,
			sensorOrientation: Int,
			displayRotation: Int,
			frontFacing: Boolean,
		) {
			cameraBufW = width
			cameraBufH = height
			cameraSensorOrientation = sensorOrientation
			cameraDisplayRotation = displayRotation
			cameraFrontFacing = frontFacing
		}

		private fun upload(bitmap: Bitmap) {
			if (photoTex != 0) GLES30.glDeleteTextures(1, intArrayOf(photoTex), 0)
			val tex = IntArray(1)
			GLES30.glGenTextures(1, tex, 0)
			GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, tex[0])
			// Row 0 is the picture's top, as on the web.
			GLUtils.texImage2D(GLES30.GL_TEXTURE_2D, 0, bitmap, 0)
			photoTex = tex[0]
			photoW = bitmap.width
			photoH = bitmap.height
		}
	}
}

private class PreviewRequest(
	val link: ChainLink,
	val width: Int,
	val height: Int,
	val done: CancellableContinuation<Bitmap?>,
)

/** A page on or near the screen: its chain, cached static prefix/output, and clock lag. */
private class Page(val chain: RunningChain) {
	var frame: Frame? = null
	var prefix: Frame? = null
	var prefixEnd = -1
	var behind = 0.0
	var redraw = true
	var prefixRedraw = true
}

/** Chooses an RGB888 GLES 3 config with EGL_RECORDABLE_ANDROID so MediaCodec can share the context. */
private class RecordableConfigChooser : GLSurfaceView.EGLConfigChooser {
	override fun chooseConfig(egl: EGL10, display: EGLDisplay): EGLConfig {
		val primary = intArrayOf(
			EGL10.EGL_RED_SIZE, 8,
			EGL10.EGL_GREEN_SIZE, 8,
			EGL10.EGL_BLUE_SIZE, 8,
			EGL10.EGL_RENDERABLE_TYPE, EGLExt.EGL_OPENGL_ES3_BIT_KHR,
			EGLExt.EGL_RECORDABLE_ANDROID, 1,
			EGL10.EGL_NONE,
		)
		pick(egl, display, primary)?.let { return it }
		val fallback = intArrayOf(
			EGL10.EGL_RED_SIZE, 8,
			EGL10.EGL_GREEN_SIZE, 8,
			EGL10.EGL_BLUE_SIZE, 8,
			EGL10.EGL_RENDERABLE_TYPE, EGLExt.EGL_OPENGL_ES3_BIT_KHR,
			EGL10.EGL_NONE,
		)
		return requireNotNull(pick(egl, display, fallback)) { "No suitable GLES 3 EGLConfig found" }
	}

	private fun pick(egl: EGL10, display: EGLDisplay, attrs: IntArray): EGLConfig? {
		val configs = arrayOfNulls<EGLConfig>(1)
		val count = IntArray(1)
		return if (egl.eglChooseConfig(display, attrs, configs, 1, count) && count[0] > 0) configs[0] else null
	}
}
