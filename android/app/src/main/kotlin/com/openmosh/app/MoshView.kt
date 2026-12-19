package com.openmosh.app

import android.content.Context
import android.content.pm.ApplicationInfo
import android.graphics.Bitmap
import android.opengl.GLES30
import android.opengl.GLSurfaceView
import android.opengl.GLUtils
import com.openmosh.engine.EffectPack
import com.openmosh.engine.FrameCheck
import com.openmosh.engine.RenderSizing
import com.openmosh.engine.gl.ChainLink
import com.openmosh.engine.gl.ChainRenderer
import com.openmosh.engine.gl.Frame
import com.openmosh.engine.gl.RunningChain
import java.util.concurrent.ConcurrentLinkedQueue
import javax.microedition.khronos.egl.EGLConfig
import javax.microedition.khronos.opengles.GL10
import kotlin.coroutines.resume
import kotlin.math.floor
import kotlin.math.roundToInt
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
	private var refreshNanos = 16_666_667L
	private val stats =
		FrameStats { refreshNanos }.takeIf { context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0 }
	private val checks = ConcurrentLinkedQueue<Pair<List<ChainLink>, (Boolean) -> Unit>>()
	private val renderer = Renderer(pack)

	init {
		setEGLContextClientVersion(3)
		setEGLConfigChooser(8, 8, 8, 0, 0, 0)
		setRenderer(renderer)
		renderMode = RENDERMODE_CONTINUOUSLY
	}

	override fun onAttachedToWindow() {
		super.onAttachedToWindow()
		display?.refreshRate?.let { refreshNanos = (1e9 / it).toLong() }
	}

	fun setSource(bitmap: Bitmap) = queueEvent { renderer.setSource(bitmap) }

	/** Whether [links] turn the picture black, white, flat or to noise. Waits for a frame. */
	suspend fun looksDead(links: List<ChainLink>): Boolean =
		suspendCancellableCoroutine { done ->
			checks += links to { dead -> if (done.isActive) done.resume(dead) }
		}

	private inner class Renderer(pack: EffectPack) : GLSurfaceView.Renderer {
		private val chains = ChainRenderer(pack)
		private val shown = HashMap<Int, Page>()
		private var pendingCheck: Pair<List<ChainLink>, (Boolean) -> Unit>? = null
		private var frameCount = 0L
		private var bitmap: Bitmap = TestCard.draw(720, 1280)
		private var stale = true
		private var source = 0
		private var sourceW = 1
		private var sourceH = 1
		private var viewW = 1
		private var viewH = 1
		private var lastNanos = 0L

		override fun onSurfaceCreated(gl: GL10?, config: EGLConfig?) {
			chains.onSurfaceCreated()
			// A new context lost every texture and sync, so re-queue any check in flight.
			pendingCheck?.let { checks.add(it); pendingCheck = null }
			source = 0
			stale = true
			for (page in shown.values) {
				page.frame = null
				page.prefix = null
				page.redraw = true
			}
		}

		override fun onSurfaceChanged(gl: GL10?, width: Int, height: Int) {
			viewW = width
			viewH = height
		}

		override fun onDrawFrame(gl: GL10?) {
			if (stale) {
				upload(bitmap)
				stale = false
			}
			val now = System.nanoTime()
			val dt = if (lastNanos == 0L) 0.0 else ((now - lastNanos) / 1e9).coerceAtMost(0.1)
			lastNanos = now

			val pages = pages
			val at = position.coerceAtLeast(0f)
			val top = floor(at).toInt()
			val offset = ((at - top) * viewH).roundToInt()
			val settled = offset == 0
			stepDeadCheck(settled)
			// Compiling stalls the GPU, so it waits out a swipe.
			if (settled) {
				pages.getOrNull(top + 1)?.forEach { chains.warm(it.effect) }
			}
			val (fitW, fitH) = RenderSizing.fitSize(sourceW, sourceH, viewW, viewH)
			val (workW, workH) = RenderSizing.workSize(sourceW, sourceH, viewW, viewH)
			val topPage = page(pages, top)
			val nextPage = if (settled) null else page(pages, top + 1)
			val bothAnimated = topPage?.chain?.isAnimated == true && nextPage?.chain?.isAnimated == true
			// Mid-swipe two animated pages take turns running their chains so scroll stays at full rate.
			val turn = if (bothAnimated) (frameCount++ % 2).toInt() else -1
			if (topPage != null) {
				topPage.behind += dt
				val hasValidFrame = topPage.frame?.let { it.width == workW && it.height == workH } == true
				val needsRender = !hasValidFrame || topPage.redraw || (topPage.chain.isAnimated && turn != 1)
				if (needsRender) renderPage(topPage, workW, workH)
			}
			if (nextPage != null) {
				nextPage.behind += dt
				val hasValidFrame = nextPage.frame?.let { it.width == workW && it.height == workH } == true
				val needsRender = !hasValidFrame || nextPage.redraw || (nextPage.chain.isAnimated && turn != 0)
				if (needsRender) renderPage(nextPage, workW, workH)
			}
			chains.clearScreen()
			topPage?.frame?.let { chains.present(it, fitW, fitH, viewW, viewH, if (settled) 0 else -offset) }
			nextPage?.frame?.let { chains.present(it, fitW, fitH, viewW, viewH, viewH - offset) }
			val keep = top - 1..top + 2
			shown.entries.removeAll { (index, page) ->
				(index !in keep).also { gone -> if (gone) recycle(page) }
			}
			stats?.frame(now, moving = !settled)
		}

		private fun renderPage(page: Page, workW: Int, workH: Int) {
			val chain = page.chain
			val firstAnim = chain.firstAnimated
			val into = reuseOrAcquire(page.frame, workW, workH).also { page.frame = it }
			if (firstAnim <= 0) {
				page.prefix?.let {
					chains.recycleFrame(it)
					page.prefix = null
				}
				chains.render(chain, source, sourceW, sourceH, if (firstAnim < 0) 0.0 else page.behind, into)
			} else {
				val prefixValid = page.prefix?.let { it.width == workW && it.height == workH && !page.redraw } == true
				val prefix = if (prefixValid) {
					page.prefix!!
				} else {
					reuseOrAcquire(page.prefix, workW, workH).also { fresh ->
						page.prefix = fresh
						chains.render(chain, source, sourceW, sourceH, 0.0, fresh, fromIndex = 0, toIndex = firstAnim)
					}
				}
				chains.render(
					chain,
					source = prefix.texture,
					sourceW = sourceW,
					sourceH = sourceH,
					dt = page.behind,
					into = into,
					fromIndex = firstAnim,
					toIndex = chain.links.size,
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
			shown[index]?.let { if (it.chain.links === links) return it else recycle(it) }
			return Page(RunningChain(links)).also { shown[index] = it }
		}

		private fun stepDeadCheck(settled: Boolean) {
			pendingCheck?.let { (_, done) ->
				val sample = chains.pollSample() ?: return
				pendingCheck = null
				done(sample.width > 0 && FrameCheck.looksDead(sample.rgba, sample.width, sample.height))
				return
			}
			val next = checks.peek() ?: return
			val unwarmed = next.first.firstOrNull { !chains.isWarmed(it.effect) }
			if (unwarmed != null) {
				if (settled) chains.warm(unwarmed.effect)
				return
			}
			val item = checks.poll() ?: return
			// A second in, so animated effects are underway.
			if (chains.startSample(RunningChain(item.first), source, sourceW, sourceH, dt = 1.0)) {
				pendingCheck = item
			} else {
				item.second(false)
			}
		}

		fun setSource(picked: Bitmap) {
			bitmap = picked
			stale = true
			for (page in shown.values) page.redraw = true
		}

		private fun upload(bitmap: Bitmap) {
			if (source != 0) GLES30.glDeleteTextures(1, intArrayOf(source), 0)
			val tex = IntArray(1)
			GLES30.glGenTextures(1, tex, 0)
			GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, tex[0])
			// Row 0 is the picture's top, as on the web.
			GLUtils.texImage2D(GLES30.GL_TEXTURE_2D, 0, bitmap, 0)
			source = tex[0]
			sourceW = bitmap.width
			sourceH = bitmap.height
		}
	}
}

/** A page on or near the screen: its chain, cached static prefix/output, and clock lag. */
private class Page(val chain: RunningChain) {
	var frame: Frame? = null
	var prefix: Frame? = null
	var behind = 0.0
	var redraw = true
}
