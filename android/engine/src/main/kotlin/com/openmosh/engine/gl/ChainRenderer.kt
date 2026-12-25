package com.openmosh.engine.gl

import android.graphics.Bitmap
import android.opengl.GLES30
import android.util.Log
import com.openmosh.engine.AudioAnalyzer
import com.openmosh.engine.AudioReactiveMode
import com.openmosh.engine.AudioReactivity
import com.openmosh.engine.AudioSnapshot
import com.openmosh.engine.BeatState
import com.openmosh.engine.Effect
import com.openmosh.engine.EffectClock
import com.openmosh.engine.EffectPack
import com.openmosh.engine.PreviewCut
import com.openmosh.engine.RenderSizing
import com.openmosh.engine.SpectrumBars
import com.openmosh.engine.SubjectMaskData
import com.openmosh.engine.SubjectMaskMode
import com.openmosh.engine.UniformValue
import com.openmosh.engine.Uniforms
import java.nio.ByteBuffer
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** One effect in a chain, with the values it runs at. A [hidden] one keeps its place but doesn't run. */
data class ChainLink(val effect: Effect, val values: Map<String, Any>, val hidden: Boolean = false)

/** A small read-back of a chain's output, RGBA rows. */
class Sample(val rgba: ByteArray, val width: Int, val height: Int)

/** A texture holding a chain's output at its working size. */
class Frame internal constructor(val fbo: Int, val texture: Int, val width: Int, val height: Int)

/**
 * The links of [page] that run, with pre-resolved uniforms and their clocks, kept while near the
 * screen. Effects also in [previous] carry on from its clocks, so an edit doesn't restart them.
 */
class RunningChain(val page: List<ChainLink>, previous: RunningChain? = null) {
	val links: List<ChainLink> = page.filterNot { it.hidden }
	private val resumed: List<Int?> = resumedFrom(previous)
	val clocks: List<EffectClock> = links.mapIndexed { i, link ->
		resumed[i]?.let { previous?.clocks?.get(it) } ?: EffectClock(link.effect.rate)
	}
	val spectrumBars: List<SpectrumBars?> = links.mapIndexed { i, link ->
		if (link.effect.isAudioBars) resumed[i]?.let { previous?.spectrumBars?.get(it) } ?: SpectrumBars() else null
	}
	val uniforms: List<List<UniformValue>> = links.map { link ->
		if (link.effect.isSupported) Uniforms.resolve(link.effect, link.values) else emptyList()
	}
	val firstAnimated: Int = links.indexOfFirst { it.effect.animated }
	val firstAudioReactive: Int = links.indexOfFirst { it.effect.isAudioBars || AudioReactivity.isReactive(it.effect) }
	val isAnimated: Boolean get() = firstAnimated >= 0
	val hasAudioBars: Boolean = links.any { it.effect.isAudioBars }

	private fun resumedFrom(previous: RunningChain?): List<Int?> {
		val old = previous?.links.orEmpty()
		val free = old.indices.toMutableList()
		return links.map { link ->
			free.firstOrNull { old[it].effect.id == link.effect.id }?.also { free.remove(it) }
		}
	}
}

private class CompiledProgram(val handle: Int, uniformNames: List<String>) {
	val uTexture = GLES30.glGetUniformLocation(handle, "u_texture")
	val uOriginal = GLES30.glGetUniformLocation(handle, "u_original")
	val uLevel = GLES30.glGetUniformLocation(handle, "u_level")
	val uSpectrum = GLES30.glGetUniformLocation(handle, "u_spectrum")
	val uFlipY = GLES30.glGetUniformLocation(handle, "u_flipY")
	val uResolution = GLES30.glGetUniformLocation(handle, "u_resolution")
	val uTexel = GLES30.glGetUniformLocation(handle, "u_texel")
	val uFinerThanFrame = GLES30.glGetUniformLocation(handle, "u_finerThanFrame")
	val uTime = GLES30.glGetUniformLocation(handle, "u_time")
	val uDelta = GLES30.glGetUniformLocation(handle, "u_delta")
	val uMediaFill = GLES30.glGetUniformLocation(handle, "u_mediaFill")
	val paramLocations = IntArray(uniformNames.size) { i ->
		GLES30.glGetUniformLocation(handle, uniformNames[i])
	}
}

/** Two half-size targets pre-passes ping-pong through, as on the web. */
private class HalfTargets(val w: Int, val h: Int, val textures: IntArray, val fbos: IntArray)

private class PyramidLevel(
	val w: Int,
	val h: Int,
	val down: Int,
	val downFbo: Int,
	val up: Int,
	val upFbo: Int,
)

private class MaskCompositeProgram(val handle: Int) {
	val uOriginal = GLES30.glGetUniformLocation(handle, "u_original")
	val uMoshed = GLES30.glGetUniformLocation(handle, "u_moshed")
	val uMask = GLES30.glGetUniformLocation(handle, "u_mask")
	val uFlipY = GLES30.glGetUniformLocation(handle, "u_flipY")
	val uInvert = GLES30.glGetUniformLocation(handle, "u_invert")
}

/**
 * Runs chains of effects over a source texture, ping-ponging through two
 * framebuffers at the target [Frame]'s size; [present] scales a frame onto the screen.
 * Textures keep the web's orientation: row 0 is the picture's top, so the screen draw
 * flips (u_flipY = -1) and every framebuffer draw doesn't.
 * Call everything on the GL thread.
 */
class ChainRenderer(private val pack: EffectPack) {
	private val programs = HashMap<String, CompiledProgram>()
	private val prePrograms = HashMap<String, List<CompiledProgram>>()
	private val halfTargets = ArrayList<HalfTargets>()
	private val broken = HashSet<String>()
	private val colorAttachment = intArrayOf(GLES30.GL_COLOR_ATTACHMENT0)
	private val tmpId = IntArray(1)
	private val framePool = ArrayList<Frame>()
	private var poolW = 0
	private var poolH = 0
	private var quad = 0
	private var copy: CompiledProgram? = null
	private var maskComposite: MaskCompositeProgram? = null
	private var pyramidDown: CompiledProgram? = null
	private var glowBright: CompiledProgram? = null
	private var glowUpsample: CompiledProgram? = null
	private var fbos = IntArray(0)
	private var targets = IntArray(0)
	private var targetW = 0
	private var targetH = 0
	private var hdrFbos = IntArray(0)
	private var hdrTextures = IntArray(0)
	private var hdrW = 0
	private var hdrH = 0
	private var supportsHalfFloat = false
	private val pyramidLevels = ArrayList<PyramidLevel>()
	private var sampleFbo = 0
	private var sampleTarget = 0
	private var samplePingFbos = IntArray(0)
	private var samplePingTargets = IntArray(0)
	private var sampleBuffer: ByteBuffer? = null
	private var sampleFence = 0L
	private var sampleW = 0
	private var sampleH = 0
	private var previewFrame: Frame? = null
	private var previewSource: Frame? = null
	private var previewCut: PreviewCut? = null
	private var previewFence = 0L
	private var spectrumTex = 0
	private var spectrumW = 0
	private val spectrumBuf: ByteBuffer = ByteBuffer.allocateDirect(MAX_SPECTRUM_BARS * 2)
	private var maskTex = 0
	private var maskW = 0
	private var maskH = 0
	private var maskBuf: ByteBuffer? = null

	fun onSurfaceCreated() {
		programs.clear()
		prePrograms.clear()
		halfTargets.clear()
		broken.clear()
		framePool.clear()
		poolW = 0
		poolH = 0
		fbos = IntArray(0)
		targets = IntArray(0)
		targetW = 0
		targetH = 0
		hdrFbos = IntArray(0)
		hdrTextures = IntArray(0)
		hdrW = 0
		hdrH = 0
		pyramidLevels.clear()
		pyramidDown = null
		glowBright = null
		glowUpsample = null
		sampleFbo = 0
		sampleTarget = 0
		samplePingFbos = IntArray(0)
		samplePingTargets = IntArray(0)
		sampleBuffer = null
		sampleFence = 0L
		sampleW = 0
		sampleH = 0
		previewFrame = null
		previewSource = null
		previewCut = null
		previewFence = 0L
		spectrumTex = 0
		spectrumW = 0
		maskTex = 0
		maskW = 0
		maskH = 0
		GLES30.glDisable(GLES30.GL_DEPTH_TEST)
		GLES30.glDisable(GLES30.GL_STENCIL_TEST)
		GLES30.glDisable(GLES30.GL_CULL_FACE)
		GLES30.glDisable(GLES30.GL_BLEND)
		GLES30.glDisable(GLES30.GL_DITHER)
		quad = Gl.quad()
		supportsHalfFloat = Gl.supportsHalfFloatColorBuffer()
		copy = CompiledProgram(Gl.program(pack.vertex, COPY_FRAGMENT), emptyList())
		maskComposite = MaskCompositeProgram(Gl.program(pack.vertex, MASK_COMPOSITE_FRAGMENT))
	}

	/** Uploads a single-channel R8 subject mask for blending clean and moshed pixels. */
	fun uploadMask(data: SubjectMaskData) {
		val needed = data.alpha.size
		val buf = maskBuf?.takeIf { it.capacity() >= needed }
			?: ByteBuffer.allocateDirect(needed).also { maskBuf = it }
		buf.clear()
		buf.put(data.alpha)
		buf.flip()
		if (maskTex == 0) {
			GLES30.glGenTextures(1, tmpId, 0)
			maskTex = tmpId[0]
			GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, maskTex)
			GLES30.glTexParameteri(GLES30.GL_TEXTURE_2D, GLES30.GL_TEXTURE_MIN_FILTER, GLES30.GL_LINEAR)
			GLES30.glTexParameteri(GLES30.GL_TEXTURE_2D, GLES30.GL_TEXTURE_MAG_FILTER, GLES30.GL_LINEAR)
			GLES30.glTexParameteri(GLES30.GL_TEXTURE_2D, GLES30.GL_TEXTURE_WRAP_S, GLES30.GL_CLAMP_TO_EDGE)
			GLES30.glTexParameteri(GLES30.GL_TEXTURE_2D, GLES30.GL_TEXTURE_WRAP_T, GLES30.GL_CLAMP_TO_EDGE)
			maskW = 0
			maskH = 0
		} else {
			GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, maskTex)
		}
		GLES30.glPixelStorei(GLES30.GL_UNPACK_ALIGNMENT, 1)
		if (maskW != data.width || maskH != data.height) {
			GLES30.glTexImage2D(
				GLES30.GL_TEXTURE_2D,
				0,
				GLES30.GL_R8,
				data.width,
				data.height,
				0,
				GLES30.GL_RED,
				GLES30.GL_UNSIGNED_BYTE,
				buf,
			)
			maskW = data.width
			maskH = data.height
		} else {
			GLES30.glTexSubImage2D(
				GLES30.GL_TEXTURE_2D,
				0,
				0,
				0,
				data.width,
				data.height,
				GLES30.GL_RED,
				GLES30.GL_UNSIGNED_BYTE,
				buf,
			)
		}
	}

	/** Releases the uploaded subject mask texture, if any. */
	fun clearMask() {
		if (maskTex != 0) {
			tmpId[0] = maskTex
			GLES30.glDeleteTextures(1, tmpId, 0)
			maskTex = 0
			maskW = 0
			maskH = 0
		}
	}

	/** Whether the effect's program is already compiled (or known broken). */
	fun isWarmed(effect: Effect): Boolean = effect.id in programs || effect.id in broken

	/** Compiles the effect's program if it isn't yet. False, logged once, if it doesn't compile. */
	fun warm(effect: Effect): Boolean {
		if (effect.id in broken) return false
		return runCatching { program(effect) }
			.onFailure {
				broken += effect.id
				Log.e(TAG, "${effect.id} didn't compile", it)
			}
			.isSuccess
	}

	fun clearScreen() {
		GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, 0)
		GLES30.glClearColor(0f, 0f, 0f, 1f)
		GLES30.glClear(GLES30.GL_COLOR_BUFFER_BIT)
	}

	fun frame(width: Int, height: Int): Frame {
		val texture = Gl.texture(width, height)
		return Frame(Gl.framebuffer(texture), texture, width, height)
	}

	/** Reuses a pooled [Frame] of [width]x[height] or creates one, discarding any stale-sized pool entries. */
	fun acquireFrame(width: Int, height: Int): Frame {
		if (width != poolW || height != poolH) {
			for (i in framePool.indices) release(framePool[i])
			framePool.clear()
			poolW = width
			poolH = height
		}
		return if (framePool.isNotEmpty()) framePool.removeAt(framePool.lastIndex) else frame(width, height)
	}

	/** Returns [frame] to the pool if it matches the active size and there's room, otherwise frees it. */
	fun recycleFrame(frame: Frame) {
		if (frame.width == poolW && frame.height == poolH && framePool.size < MAX_POOLED_FRAMES) {
			framePool.add(frame)
		} else {
			release(frame)
		}
	}

	fun release(frame: Frame) {
		tmpId[0] = frame.fbo
		GLES30.glDeleteFramebuffers(1, tmpId, 0)
		tmpId[0] = frame.texture
		GLES30.glDeleteTextures(1, tmpId, 0)
	}

	/** Runs the chain [dt] seconds on into [into]; with no effect that runs, the source as it is. */
	fun render(
		chain: RunningChain,
		source: Int,
		sourceW: Int,
		sourceH: Int,
		dt: Double,
		into: Frame,
		fromIndex: Int = 0,
		toIndex: Int = chain.links.size,
		audio: AudioSnapshot? = null,
		reactiveMode: AudioReactiveMode = AudioReactiveMode.OFF,
		reactiveIntensity: Float = 0.8f,
		beat: BeatState? = null,
		originalSource: Int = source,
		maskMode: SubjectMaskMode = SubjectMaskMode.OFF,
	) {
		val applyMask = maskMode != SubjectMaskMode.OFF && maskTex != 0 && maskComposite != null
		val result = runRange(
			chain,
			fromIndex,
			toIndex,
			source,
			sourceW,
			sourceH,
			dt,
			into.width,
			into.height,
			if (applyMask) 0 else into.fbo,
			useSamplePing = false,
			outputToPing = applyMask,
			audio = audio,
			reactiveMode = reactiveMode,
			reactiveIntensity = reactiveIntensity,
			beat = beat,
		)
		if (result != 0) {
			if (applyMask) {
				bindOffscreen(into.fbo, into.width, into.height)
				compositeMask(originalSource, result, invert = maskMode == SubjectMaskMode.BACKGROUND)
			}
			return
		}
		bindOffscreen(into.fbo, into.width, into.height)
		blit(source, flipY = 1f, linear = sourceW != into.width || sourceH != into.height)
	}

	/** Puts [frame] centered in the view at [drawW]x[drawH], [offsetY] pixels down from there. GL's y runs up. */
	fun present(frame: Frame, drawW: Int, drawH: Int, viewW: Int, viewH: Int, offsetY: Int) {
		presentTexture(frame.texture, frame.width, frame.height, drawW, drawH, viewW, viewH, offsetY)
	}

	/** Puts a raw 2D texture centered in the view at [drawW]x[drawH], [offsetY] pixels down. */
	fun presentTexture(
		texture: Int,
		texW: Int,
		texH: Int,
		drawW: Int,
		drawH: Int,
		viewW: Int,
		viewH: Int,
		offsetY: Int,
	) {
		GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, 0)
		GLES30.glViewport((viewW - drawW) / 2, (viewH - drawH) / 2 - offsetY, drawW, drawH)
		blit(texture, flipY = -1f, linear = texW != drawW || texH != drawH)
	}

	/** Renders [chain] at [outW]x[outH] and reads it back into a top-down [Bitmap]. */
	fun renderToBitmap(
		chain: RunningChain,
		source: Int,
		sourceW: Int,
		sourceH: Int,
		outW: Int,
		outH: Int,
		dt: Double = 0.0,
		audio: AudioSnapshot? = null,
		reactiveMode: AudioReactiveMode = AudioReactiveMode.OFF,
		reactiveIntensity: Float = 0.8f,
		beat: BeatState? = null,
		maskMode: SubjectMaskMode = SubjectMaskMode.OFF,
	): Bitmap {
		val target = frame(outW, outH)
		try {
			render(
				chain,
				source,
				sourceW,
				sourceH,
				dt,
				target,
				audio = audio,
				reactiveMode = reactiveMode,
				reactiveIntensity = reactiveIntensity,
				beat = beat,
				originalSource = source,
				maskMode = maskMode,
			)
			val buf = ByteBuffer.allocateDirect(outW * outH * 4)
			GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, target.fbo)
			GLES30.glPixelStorei(GLES30.GL_PACK_ALIGNMENT, 1)
			GLES30.glReadPixels(0, 0, outW, outH, GLES30.GL_RGBA, GLES30.GL_UNSIGNED_BYTE, buf)
			buf.rewind()
			return Bitmap.createBitmap(outW, outH, Bitmap.Config.ARGB_8888).apply {
				copyPixelsFromBuffer(buf)
			}
		} finally {
			release(target)
		}
	}

	/** Reads a raw 2D top-down texture (such as an upright camera frame) into a [Bitmap]. */
	fun readTextureToBitmap(texture: Int, width: Int, height: Int): Bitmap {
		val target = frame(width, height)
		try {
			bindOffscreen(target.fbo, width, height)
			blit(texture, flipY = 1f, linear = false)
			val buf = ByteBuffer.allocateDirect(width * height * 4)
			GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, target.fbo)
			GLES30.glPixelStorei(GLES30.GL_PACK_ALIGNMENT, 1)
			GLES30.glReadPixels(0, 0, width, height, GLES30.GL_RGBA, GLES30.GL_UNSIGNED_BYTE, buf)
			buf.rewind()
			return Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888).apply {
				copyPixelsFromBuffer(buf)
			}
		} finally {
			release(target)
		}
	}

	private fun compositeMask(originalTex: Int, moshedTex: Int, invert: Boolean) {
		val prog = maskComposite ?: return
		GLES30.glBindVertexArray(quad)
		GLES30.glUseProgram(prog.handle)
		GLES30.glActiveTexture(GLES30.GL_TEXTURE0)
		GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, originalTex)
		Gl.clampAndFilter(linear = true)
		GLES30.glActiveTexture(GLES30.GL_TEXTURE1)
		GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, moshedTex)
		Gl.clampAndFilter(linear = false)
		GLES30.glActiveTexture(GLES30.GL_TEXTURE2)
		GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, maskTex)
		GLES30.glUniform1i(prog.uOriginal, 0)
		GLES30.glUniform1i(prog.uMoshed, 1)
		GLES30.glUniform1i(prog.uMask, 2)
		GLES30.glUniform1f(prog.uFlipY, 1f)
		GLES30.glUniform1f(prog.uInvert, if (invert) 1f else 0f)
		GLES30.glDrawArrays(GLES30.GL_TRIANGLES, 0, 6)
		GLES30.glActiveTexture(GLES30.GL_TEXTURE0)
	}

	private fun blit(texture: Int, flipY: Float, linear: Boolean) {
		val prog = copy ?: return
		GLES30.glBindVertexArray(quad)
		GLES30.glUseProgram(prog.handle)
		GLES30.glActiveTexture(GLES30.GL_TEXTURE0)
		GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, texture)
		Gl.clampAndFilter(linear = linear)
		GLES30.glUniform1i(prog.uTexture, 0)
		GLES30.glUniform1f(prog.uFlipY, flipY)
		GLES30.glDrawArrays(GLES30.GL_TRIANGLES, 0, 6)
	}

	/**
	 * Renders [chain] at most [maxSide] px and places a GPU fence so [pollSample] only reads
	 * back once the thumbnail pass has actually finished on the GPU. False when no effect ran.
	 */
	fun startSample(
		chain: RunningChain,
		source: Int,
		sourceW: Int,
		sourceH: Int,
		dt: Double,
		maxSide: Int = 96,
	): Boolean {
		check(sampleFence == 0L) { "a sample readback is already in flight" }
		val k = minOf(1f, maxSide.toFloat() / maxOf(sourceW, sourceH))
		val w = maxOf(1, (sourceW * k).roundToInt())
		val h = maxOf(1, (sourceH * k).roundToInt())
		ensureSampleTarget(w, h)
		val drew = runRange(
			chain,
			0,
			chain.links.size,
			source,
			sourceW,
			sourceH,
			dt,
			w,
			h,
			sampleFbo,
			useSamplePing = true,
			outputToPing = false,
		) != 0
		if (!drew) return false
		sampleFence = GLES30.glFenceSync(GLES30.GL_SYNC_GPU_COMMANDS_COMPLETE, 0)
		return sampleFence != 0L
	}

	/** Reads back the finished thumbnail without stalling the GPU, or null if still in flight. */
	fun pollSample(): Sample? {
		val fence = sampleFence
		if (fence == 0L) return null
		val status = GLES30.glClientWaitSync(fence, 0, 0L)
		if (status == GLES30.GL_TIMEOUT_EXPIRED) return null
		GLES30.glDeleteSync(fence)
		sampleFence = 0L
		if (status == GLES30.GL_WAIT_FAILED) return Sample(ByteArray(0), 0, 0)
		val buf = sampleBuffer ?: return Sample(ByteArray(0), 0, 0)
		buf.clear()
		GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, sampleFbo)
		GLES30.glPixelStorei(GLES30.GL_PACK_ALIGNMENT, 1)
		GLES30.glReadPixels(0, 0, sampleW, sampleH, GLES30.GL_RGBA, GLES30.GL_UNSIGNED_BYTE, buf)
		val rgba = ByteArray(sampleW * sampleH * 4)
		buf.rewind()
		buf.get(rgba)
		return Sample(rgba, sampleW, sampleH)
	}

	/**
	 * Draws [link] alone over the picture for a [outW]x[outH] preview and places a fence, so
	 * [pollPreview] reads it back without a stall. One preview is in flight at a time.
	 */
	fun startPreview(link: ChainLink, source: Int, sourceW: Int, sourceH: Int, outW: Int, outH: Int) {
		check(previewFence == 0L) { "a preview is already in flight" }
		val cut = RenderSizing.previewCut(sourceW, sourceH, outW, outH)
		val small = shrink(source, sourceW, sourceH, cut.renderW, cut.renderH)
		val target = sized(previewFrame, cut.renderW, cut.renderH).also { previewFrame = it }
		render(RunningChain(listOf(link)), small.texture, small.width, small.height, PREVIEW_SECONDS, target)
		previewCut = cut
		previewFence = GLES30.glFenceSync(GLES30.GL_SYNC_GPU_COMMANDS_COMPLETE, 0)
		GLES30.glFlush()
	}

	/** The finished preview, or null while the GPU still works on it. */
	fun pollPreview(): Bitmap? {
		val fence = previewFence
		val frame = previewFrame
		val cut = previewCut
		if (fence == 0L || frame == null || cut == null) return null
		if (GLES30.glClientWaitSync(fence, 0, 0L) == GLES30.GL_TIMEOUT_EXPIRED) return null
		GLES30.glDeleteSync(fence)
		previewFence = 0L
		val buf = ByteBuffer.allocateDirect(cut.w * cut.h * 4)
		GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, frame.fbo)
		GLES30.glPixelStorei(GLES30.GL_PACK_ALIGNMENT, 1)
		GLES30.glReadPixels(cut.x, cut.y, cut.w, cut.h, GLES30.GL_RGBA, GLES30.GL_UNSIGNED_BYTE, buf)
		buf.rewind()
		return Bitmap.createBitmap(cut.w, cut.h, Bitmap.Config.ARGB_8888).apply { copyPixelsFromBuffer(buf) }
	}

	/** The source at [w]x[h], halved on the way down so a large photo doesn't alias. */
	private fun shrink(source: Int, sourceW: Int, sourceH: Int, w: Int, h: Int): Frame {
		var texture = source
		var atW = sourceW
		var atH = sourceH
		var step: Frame? = null
		while (atW > w * 2 && atH > h * 2) {
			val half = frame(atW / 2, atH / 2)
			bindOffscreen(half.fbo, half.width, half.height)
			blit(texture, flipY = 1f, linear = true)
			step?.let(::release)
			step = half
			texture = half.texture
			atW = half.width
			atH = half.height
		}
		val into = sized(previewSource, w, h).also { previewSource = it }
		bindOffscreen(into.fbo, w, h)
		blit(texture, flipY = 1f, linear = true)
		step?.let(::release)
		return into
	}

	private fun sized(existing: Frame?, w: Int, h: Int): Frame {
		if (existing != null && existing.width == w && existing.height == h) return existing
		existing?.let(::release)
		return frame(w, h)
	}

	/**
	 * Every pass in [fromIndex]..<[toIndex] runs at [passW]x[passH]. When [outputToPing] is true,
	 * the last pass writes to an unused ping target and returns its texture ID; otherwise it writes
	 * to [intoFbo] and returns 1 (or 0 if no pass ran).
	 */
	private fun runRange(
		chain: RunningChain,
		fromIndex: Int,
		toIndex: Int,
		source: Int,
		sourceW: Int,
		sourceH: Int,
		dt: Double,
		passW: Int,
		passH: Int,
		intoFbo: Int,
		useSamplePing: Boolean,
		outputToPing: Boolean = false,
		audio: AudioSnapshot? = null,
		reactiveMode: AudioReactiveMode = AudioReactiveMode.OFF,
		reactiveIntensity: Float = 0.8f,
		beat: BeatState? = null,
	): Int {
		var lastRunnable = -1
		for (i in fromIndex until toIndex) {
			if (warm(chain.links[i].effect)) lastRunnable = i
		}
		if (lastRunnable < 0) return 0
		val (frameW, frameH) = Uniforms.effectFrame(pack, sourceW, sourceH)
		var pingNeeded = outputToPing
		if (!pingNeeded) {
			for (i in fromIndex until lastRunnable) {
				if (chain.links[i].effect.id !in broken) {
					pingNeeded = true
					break
				}
			}
		}
		val pingFbos: IntArray
		val pingTargets: IntArray
		if (useSamplePing) {
			pingFbos = samplePingFbos
			pingTargets = samplePingTargets
		} else {
			if (pingNeeded) ensureTargets(passW, passH)
			pingFbos = fbos
			pingTargets = targets
		}
		GLES30.glBindVertexArray(quad)
		var input = source
		var ping = 0
		var finalTex = 1
		val modulate = audio != null && audio.active &&
			reactiveMode != AudioReactiveMode.OFF && reactiveIntensity > 0.001f
		for (i in fromIndex..lastRunnable) {
			val link = chain.links[i]
			val prog = programs[link.effect.id] ?: continue
			val effectiveValues = if (modulate && AudioReactivity.isReactive(link.effect)) {
				AudioReactivity.modulateValues(
					link.effect,
					link.values,
					audio.levels,
					reactiveMode,
					reactiveIntensity,
					beat = beat,
				)
			} else {
				link.values
			}
			val clock = chain.clocks[i]
			clock.advance(dt, effectiveValues, beat)
			val last = i == lastRunnable
			val dstFbo = if (last && !outputToPing) intoFbo else pingFbos[ping]
			val uniforms = if (effectiveValues !== link.values) {
				Uniforms.resolve(link.effect, effectiveValues)
			} else {
				chain.uniforms[i]
			}
			if (link.effect.isGlow) {
				runGlow(prog, uniforms, input, dstFbo, passW, passH, frameW, frameH)
			} else if (link.effect.isMultiPass) {
				val form = runPrePasses(link.effect, clock, uniforms, input, passW, passH, frameW, frameH)
				bindOffscreen(dstFbo, passW, passH)
				draw(prog, true, clock, uniforms, form, 0, frameW, frameH, original = input)
			} else {
				bindOffscreen(dstFbo, passW, passH)
				var boundSpectrum = 0
				if (link.effect.isAudioBars) {
					val barsState = chain.spectrumBars[i]
					if (barsState != null) {
						val barCount = ((link.values["bars"] as? Number)?.toInt() ?: 48).coerceIn(1, MAX_SPECTRUM_BARS)
						val smoothing = (link.values["smoothing"] as? Number)?.toDouble() ?: AudioAnalyzer.DEFAULT_SMOOTHING
						val bytes = barsState.step(
							bins = if (audio?.active == true) audio.bins else null,
							sampleRate = audio?.sampleRate ?: 44100,
							dt = dt,
							barCount = barCount,
							smoothing = smoothing,
						)
						boundSpectrum = uploadSpectrum(bytes, barCount)
					}
				}
				draw(prog, link.effect.main.linearFilter, clock, uniforms, input, boundSpectrum, frameW, frameH)
			}
			if (last) {
				if (outputToPing) finalTex = pingTargets[ping]
			} else {
				input = pingTargets[ping]
				ping = ping xor 1
			}
		}
		return finalTex
	}

	private fun uploadSpectrum(rgBytes: ByteArray, barCount: Int): Int {
		if (spectrumTex == 0) {
			GLES30.glGenTextures(1, tmpId, 0)
			spectrumTex = tmpId[0]
			GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, spectrumTex)
			GLES30.glTexParameteri(GLES30.GL_TEXTURE_2D, GLES30.GL_TEXTURE_MIN_FILTER, GLES30.GL_NEAREST)
			GLES30.glTexParameteri(GLES30.GL_TEXTURE_2D, GLES30.GL_TEXTURE_MAG_FILTER, GLES30.GL_NEAREST)
			GLES30.glTexParameteri(GLES30.GL_TEXTURE_2D, GLES30.GL_TEXTURE_WRAP_S, GLES30.GL_CLAMP_TO_EDGE)
			GLES30.glTexParameteri(GLES30.GL_TEXTURE_2D, GLES30.GL_TEXTURE_WRAP_T, GLES30.GL_CLAMP_TO_EDGE)
			spectrumW = 0
		} else {
			GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, spectrumTex)
		}
		spectrumBuf.clear()
		spectrumBuf.put(rgBytes, 0, barCount * 2)
		spectrumBuf.flip()
		GLES30.glPixelStorei(GLES30.GL_UNPACK_ALIGNMENT, 1)
		if (spectrumW != barCount) {
			GLES30.glTexImage2D(
				GLES30.GL_TEXTURE_2D,
				0,
				GLES30.GL_RG8,
				barCount,
				1,
				0,
				GLES30.GL_RG,
				GLES30.GL_UNSIGNED_BYTE,
				spectrumBuf,
			)
			spectrumW = barCount
		} else {
			GLES30.glTexSubImage2D(
				GLES30.GL_TEXTURE_2D,
				0,
				0,
				0,
				barCount,
				1,
				GLES30.GL_RG,
				GLES30.GL_UNSIGNED_BYTE,
				spectrumBuf,
			)
		}
		return spectrumTex
	}

	private fun bindOffscreen(fbo: Int, w: Int, h: Int) {
		GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, fbo)
		GLES30.glInvalidateFramebuffer(GLES30.GL_FRAMEBUFFER, 1, colorAttachment, 0)
		GLES30.glViewport(0, 0, w, h)
	}

	/** Runs an effect's pre-passes at half size and returns the last one's texture. */
	private fun runPrePasses(
		effect: Effect,
		clock: EffectClock,
		uniforms: List<UniformValue>,
		input: Int,
		passW: Int,
		passH: Int,
		frameW: Float,
		frameH: Float,
	): Int {
		val half = halfTargets(max(1, (passW / 2.0).roundToInt()), max(1, (passH / 2.0).roundToInt()))
		var from = input
		prePrograms.getValue(effect.id).forEachIndexed { p, prog ->
			bindOffscreen(half.fbos[p % 2], half.w, half.h)
			draw(prog, effect.prePasses[p].linearFilter, clock, uniforms, from, 0, frameW, frameH, original = input)
			from = half.textures[p % 2]
		}
		return from
	}

	/** Kept for the last few sizes: the screen, the thumbnail samples and the previews take turns. */
	private fun halfTargets(w: Int, h: Int): HalfTargets {
		val at = halfTargets.indexOfFirst { it.w == w && it.h == h }
		if (at >= 0) return halfTargets.removeAt(at).also(halfTargets::add)
		if (halfTargets.size >= MAX_HALF_TARGETS) {
			val old = halfTargets.removeAt(0)
			GLES30.glDeleteFramebuffers(2, old.fbos, 0)
			GLES30.glDeleteTextures(2, old.textures, 0)
		}
		val textures = IntArray(2) { Gl.hdrTexture(w, h, supportsHalfFloat) }
		return HalfTargets(w, h, textures, IntArray(2) { Gl.framebuffer(textures[it]) }).also(halfTargets::add)
	}

	private fun draw(
		prog: CompiledProgram,
		linear: Boolean,
		clock: EffectClock,
		uniforms: List<UniformValue>,
		input: Int,
		spectrumTexture: Int,
		frameW: Float,
		frameH: Float,
		original: Int = 0,
	) {
		GLES30.glUseProgram(prog.handle)
		GLES30.glActiveTexture(GLES30.GL_TEXTURE0)
		GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, input)
		Gl.clampAndFilter(linear = linear)
		if (prog.uTexture >= 0) GLES30.glUniform1i(prog.uTexture, 0)
		if (prog.uSpectrum >= 0 && spectrumTexture != 0) {
			GLES30.glActiveTexture(GLES30.GL_TEXTURE1)
			GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, spectrumTexture)
			GLES30.glUniform1i(prog.uSpectrum, 1)
			GLES30.glActiveTexture(GLES30.GL_TEXTURE0)
		}
		if (prog.uOriginal >= 0 && original != 0) {
			GLES30.glActiveTexture(GLES30.GL_TEXTURE2)
			GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, original)
			Gl.clampAndFilter(linear = false)
			GLES30.glUniform1i(prog.uOriginal, 2)
			GLES30.glActiveTexture(GLES30.GL_TEXTURE0)
		}
		if (prog.uFlipY >= 0) GLES30.glUniform1f(prog.uFlipY, 1f)
		if (prog.uResolution >= 0) GLES30.glUniform2f(prog.uResolution, frameW, frameH)
		if (prog.uTime >= 0) GLES30.glUniform1f(prog.uTime, clock.time.toFloat())
		if (prog.uDelta >= 0) GLES30.glUniform1f(prog.uDelta, clock.delta.toFloat())
		if (prog.uMediaFill >= 0) GLES30.glUniform1f(prog.uMediaFill, 1f)
		val locs = prog.paramLocations
		for (k in uniforms.indices) {
			val at = locs[k]
			if (at < 0) continue
			when (val u = uniforms[k]) {
				is UniformValue.F1 -> GLES30.glUniform1f(at, u.value)
				is UniformValue.I1 -> GLES30.glUniform1i(at, u.value)
				is UniformValue.F3 -> GLES30.glUniform3f(at, u.x, u.y, u.z)
			}
		}
		GLES30.glDrawArrays(GLES30.GL_TRIANGLES, 0, 6)
	}

	private fun runGlow(
		mainProg: CompiledProgram,
		uniforms: List<UniformValue>,
		input: Int,
		dstFbo: Int,
		passW: Int,
		passH: Int,
		frameW: Float,
		frameH: Float,
	) {
		val amount = (uniforms.firstOrNull { it.name == "u_amount" } as? UniformValue.F1)?.value ?: 0f
		val bright = glowBright
		val upsample = glowUpsample
		val down = pyramidDown
		if (amount <= 0.0001f || bright == null || upsample == null || down == null) {
			bindOffscreen(dstFbo, passW, passH)
			blit(input, flipY = 1f, linear = false)
			return
		}
		ensureHdrBuffers(passW, passH)
		ensurePyramid()

		// 1. Bright pass at half resolution into hdrTextures[0].
		bindOffscreen(hdrFbos[0], hdrW, hdrH)
		GLES30.glUseProgram(bright.handle)
		GLES30.glActiveTexture(GLES30.GL_TEXTURE0)
		GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, input)
		Gl.clampAndFilter(linear = true)
		if (bright.uTexture >= 0) GLES30.glUniform1i(bright.uTexture, 0)
		if (bright.uFlipY >= 0) GLES30.glUniform1f(bright.uFlipY, 1f)
		applyParamUniforms(bright, uniforms)
		GLES30.glDrawArrays(GLES30.GL_TRIANGLES, 0, 6)

		// 2. Dual-Kawase downsample pyramid.
		val bloomTex = if (pyramidLevels.isEmpty()) {
			hdrTextures[0]
		} else {
			var src = hdrTextures[0]
			var srcW = hdrW
			var srcH = hdrH
			GLES30.glUseProgram(down.handle)
			if (down.uTexture >= 0) GLES30.glUniform1i(down.uTexture, 0)
			if (down.uFlipY >= 0) GLES30.glUniform1f(down.uFlipY, 1f)
			for (l in pyramidLevels) {
				bindOffscreen(l.downFbo, l.w, l.h)
				GLES30.glActiveTexture(GLES30.GL_TEXTURE0)
				GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, src)
				if (down.uTexel >= 0) GLES30.glUniform2f(down.uTexel, 1f / srcW, 1f / srcH)
				GLES30.glDrawArrays(GLES30.GL_TRIANGLES, 0, 6)
				src = l.down
				srcW = l.w
				srcH = l.h
			}

			// 3. Tent upsample back up the pyramid into hdrTextures[1].
			GLES30.glUseProgram(upsample.handle)
			if (upsample.uTexture >= 0) GLES30.glUniform1i(upsample.uTexture, 0)
			if (upsample.uLevel >= 0) GLES30.glUniform1i(upsample.uLevel, 1)
			if (upsample.uFlipY >= 0) GLES30.glUniform1f(upsample.uFlipY, 1f)
			applyParamUniforms(upsample, uniforms)
			val finestFrame = minOf(frameW, frameH).toDouble() / 2.0
			var coarse = pyramidLevels.last().down
			for (idx in pyramidLevels.size - 2 downTo -1) {
				val coarser = pyramidLevels[idx + 1]
				val target = if (idx >= 0) pyramidLevels[idx] else null
				val targetFbo = target?.upFbo ?: hdrFbos[1]
				val targetW = target?.w ?: hdrW
				val targetH = target?.h ?: hdrH
				val levelTex = target?.down ?: hdrTextures[0]
				bindOffscreen(targetFbo, targetW, targetH)
				GLES30.glActiveTexture(GLES30.GL_TEXTURE0)
				GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, coarse)
				GLES30.glActiveTexture(GLES30.GL_TEXTURE1)
				GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, levelTex)
				if (upsample.uTexel >= 0) GLES30.glUniform2f(upsample.uTexel, 1f / coarser.w, 1f / coarser.h)
				if (upsample.uFinerThanFrame >= 0) {
					val over = if (finestFrame > 0.0) ln(min(targetW, targetH) / finestFrame) / LN2 else 0.0
					GLES30.glUniform1f(upsample.uFinerThanFrame, over.coerceIn(0.0, 1.0).toFloat())
				}
				GLES30.glDrawArrays(GLES30.GL_TRIANGLES, 0, 6)
				coarse = target?.up ?: hdrTextures[1]
			}
			coarse
		}

		// 4. Composite bloom over the crisp original input at full pass resolution.
		bindOffscreen(dstFbo, passW, passH)
		GLES30.glUseProgram(mainProg.handle)
		GLES30.glActiveTexture(GLES30.GL_TEXTURE0)
		GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, bloomTex)
		Gl.clampAndFilter(linear = true)
		GLES30.glActiveTexture(GLES30.GL_TEXTURE1)
		GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, input)
		Gl.clampAndFilter(linear = false)
		if (mainProg.uTexture >= 0) GLES30.glUniform1i(mainProg.uTexture, 0)
		if (mainProg.uOriginal >= 0) GLES30.glUniform1i(mainProg.uOriginal, 1)
		if (mainProg.uFlipY >= 0) GLES30.glUniform1f(mainProg.uFlipY, 1f)
		applyParamUniforms(mainProg, uniforms)
		GLES30.glDrawArrays(GLES30.GL_TRIANGLES, 0, 6)
		GLES30.glActiveTexture(GLES30.GL_TEXTURE0)
	}

	private fun applyParamUniforms(prog: CompiledProgram, uniforms: List<UniformValue>) {
		val locs = prog.paramLocations
		for (k in uniforms.indices) {
			val at = locs[k]
			if (at < 0) continue
			when (val u = uniforms[k]) {
				is UniformValue.F1 -> GLES30.glUniform1f(at, u.value)
				is UniformValue.I1 -> GLES30.glUniform1i(at, u.value)
				is UniformValue.F3 -> GLES30.glUniform3f(at, u.x, u.y, u.z)
			}
		}
	}

	private fun ensureHdrBuffers(passW: Int, passH: Int) {
		val expectedW = max(1, (passW / 2.0).roundToInt())
		val expectedH = max(1, (passH / 2.0).roundToInt())
		if (hdrFbos.isNotEmpty() && hdrW == expectedW && hdrH == expectedH) return
		if (hdrFbos.isNotEmpty()) {
			GLES30.glDeleteFramebuffers(2, hdrFbos, 0)
			GLES30.glDeleteTextures(2, hdrTextures, 0)
		}
		hdrW = expectedW
		hdrH = expectedH
		hdrTextures = intArrayOf(
			Gl.hdrTexture(hdrW, hdrH, supportsHalfFloat),
			Gl.hdrTexture(hdrW, hdrH, supportsHalfFloat),
		)
		hdrFbos = intArrayOf(Gl.framebuffer(hdrTextures[0]), Gl.framebuffer(hdrTextures[1]))
	}

	private fun ensurePyramid() {
		val first = pyramidLevels.firstOrNull()
		if (first != null && first.w == max(1, hdrW shr 1) && first.h == max(1, hdrH shr 1)) return
		for (l in pyramidLevels) {
			tmpId[0] = l.downFbo; GLES30.glDeleteFramebuffers(1, tmpId, 0)
			tmpId[0] = l.upFbo; GLES30.glDeleteFramebuffers(1, tmpId, 0)
			tmpId[0] = l.down; GLES30.glDeleteTextures(1, tmpId, 0)
			tmpId[0] = l.up; GLES30.glDeleteTextures(1, tmpId, 0)
		}
		pyramidLevels.clear()
		var w = hdrW
		var h = hdrH
		while (pyramidLevels.size < MAX_PYRAMID_LEVELS && min(w, h) >= 16) {
			w = max(1, w shr 1)
			h = max(1, h shr 1)
			val down = Gl.hdrTexture(w, h, supportsHalfFloat)
			val up = Gl.hdrTexture(w, h, supportsHalfFloat)
			pyramidLevels.add(PyramidLevel(w, h, down, Gl.framebuffer(down), up, Gl.framebuffer(up)))
		}
	}

	private fun program(effect: Effect): CompiledProgram {
		require(effect.isSupported) { "${effect.id} needs more than one plain pass" }
		return programs.getOrPut(effect.id) {
			val names = Uniforms.uniformNames(effect)
			if (effect.isGlow) {
				if (pyramidDown == null) {
					pyramidDown = CompiledProgram(Gl.program(pack.vertex, PYRAMID_DOWN_FRAGMENT), emptyList())
				}
				if (glowBright == null) {
					glowBright = CompiledProgram(Gl.program(pack.vertex, effect.prePasses[0].fragment), names)
				}
				if (glowUpsample == null) {
					glowUpsample = CompiledProgram(Gl.program(pack.vertex, effect.prePasses[1].fragment), names)
				}
			}
			if (effect.isMultiPass) {
				prePrograms[effect.id] =
					effect.prePasses.map { CompiledProgram(Gl.program(pack.vertex, it.fragment), names) }
			}
			val handle = Gl.program(pack.vertex, effect.main.fragment)
			CompiledProgram(handle, names)
		}
	}

	private fun ensureSampleTarget(w: Int, h: Int) {
		if (w == sampleW && h == sampleH) return
		if (sampleFbo != 0) {
			tmpId[0] = sampleFbo
			GLES30.glDeleteFramebuffers(1, tmpId, 0)
			tmpId[0] = sampleTarget
			GLES30.glDeleteTextures(1, tmpId, 0)
			GLES30.glDeleteFramebuffers(2, samplePingFbos, 0)
			GLES30.glDeleteTextures(2, samplePingTargets, 0)
		}
		sampleTarget = Gl.texture(w, h)
		sampleFbo = Gl.framebuffer(sampleTarget)
		samplePingTargets = intArrayOf(Gl.texture(w, h), Gl.texture(w, h))
		samplePingFbos = intArrayOf(Gl.framebuffer(samplePingTargets[0]), Gl.framebuffer(samplePingTargets[1]))
		sampleBuffer = ByteBuffer.allocateDirect(w * h * 4)
		sampleW = w
		sampleH = h
	}

	private fun ensureTargets(w: Int, h: Int) {
		if (w == targetW && h == targetH) return
		if (fbos.isNotEmpty()) {
			GLES30.glDeleteFramebuffers(2, fbos, 0)
			GLES30.glDeleteTextures(2, targets, 0)
		}
		targets = intArrayOf(Gl.texture(w, h), Gl.texture(w, h))
		fbos = intArrayOf(Gl.framebuffer(targets[0]), Gl.framebuffer(targets[1]))
		targetW = w
		targetH = h
	}
}

/** The picture's size letterboxed into the view at its own aspect. */
fun fitSize(srcW: Int, srcH: Int, viewW: Int, viewH: Int): Pair<Int, Int> =
	RenderSizing.fitSize(srcW, srcH, viewW, viewH)

private const val TAG = "ChainRenderer"

/** Far enough in that an animated effect's preview is underway. */
private const val PREVIEW_SECONDS = 1.0
private const val MAX_POOLED_FRAMES = 8
private const val MAX_SPECTRUM_BARS = 128
private const val MAX_PYRAMID_LEVELS = 12
private const val MAX_HALF_TARGETS = 3
private val LN2 = ln(2.0)

private const val PYRAMID_DOWN_FRAGMENT = """#version 300 es
precision highp float;
uniform sampler2D u_texture;
uniform vec2 u_texel;
in vec2 v_uv;
out vec4 outColor;
void main() {
  vec2 t = u_texel;
  vec3 c = texture(u_texture, v_uv).rgb * 0.5;
  c += texture(u_texture, v_uv - t).rgb * 0.125;
  c += texture(u_texture, v_uv + t).rgb * 0.125;
  c += texture(u_texture, v_uv + vec2(t.x, -t.y)).rgb * 0.125;
  c += texture(u_texture, v_uv + vec2(-t.x, t.y)).rgb * 0.125;
  outColor = vec4(c, 1.0);
}
"""

private const val COPY_FRAGMENT = """#version 300 es
precision highp float;
uniform sampler2D u_texture;
in vec2 v_uv;
out vec4 outColor;
void main() {
  outColor = texture(u_texture, v_uv);
}
"""

private const val MASK_COMPOSITE_FRAGMENT = """#version 300 es
precision highp float;
uniform sampler2D u_original;
uniform sampler2D u_moshed;
uniform sampler2D u_mask;
uniform float u_invert;
in vec2 v_uv;
out vec4 outColor;
void main() {
  vec4 orig = texture(u_original, v_uv);
  vec4 mosh = texture(u_moshed, v_uv);
  float m = texture(u_mask, v_uv).r;
  float k = mix(m, 1.0 - m, u_invert);
  outColor = mix(orig, mosh, k);
}
"""
