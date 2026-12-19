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
		suspendCancellableCoroutine { done -> checks += links to { dead -> done.resume(dead) } }

	private inner class Renderer(pack: EffectPack) : GLSurfaceView.Renderer {
		private val chains = ChainRenderer(pack)
		private val shown = HashMap<Int, Page>()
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
			// A new context lost every texture, so upload the picture again.
			source = 0
			stale = true
			for (page in shown.values) page.frame = null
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
			// Compiling and reading back stall the GPU, so they wait out a swipe.
			if (settled) {
				checks.poll()?.let { (links, done) -> done(judge(links)) }
				pages.getOrNull(top + 1)?.forEach { chains.warm(it.effect) }
			}
			val (fitW, fitH) = RenderSizing.fitSize(sourceW, sourceH, viewW, viewH)
			val (workW, workH) = RenderSizing.workSize(sourceW, sourceH, viewW, viewH)
			val onScreen = if (settled) listOf(top to 0) else listOf(top to -offset, top + 1 to viewH - offset)
			// Mid-swipe the two pages take turns running their chains, so the scroll
			// keeps the display's full rate while each mosh animates at half of it.
			val turn = (frameCount++ % onScreen.size).toInt()
			for ((i, placed) in onScreen.withIndex()) {
				val page = page(pages, placed.first) ?: continue
				page.behind += dt
				val frame = page.frame?.takeIf { it.width == workW && it.height == workH }
				if (frame != null && i != turn && !page.redraw) continue
				val into = frame ?: chains.frame(workW, workH).also { fresh ->
					page.frame?.let(chains::release)
					page.frame = fresh
				}
				chains.render(page.chain, source, sourceW, sourceH, page.behind, into)
				page.behind = 0.0
				page.redraw = false
			}
			chains.clearScreen()
			for ((index, offsetY) in onScreen) {
				shown[index]?.frame?.let { chains.present(it, fitW, fitH, viewW, viewH, offsetY) }
			}
			val keep = top - 1..top + 2
			shown.entries.removeAll { (index, page) ->
				(index !in keep).also { gone -> if (gone) page.frame?.let(chains::release) }
			}
			stats?.frame(now, moving = !settled)
		}

		private fun page(pages: List<List<ChainLink>>, index: Int): Page? {
			val links = pages.getOrNull(index) ?: return null
			shown[index]?.let { if (it.chain.links === links) return it else it.frame?.let(chains::release) }
			return Page(RunningChain(links)).also { shown[index] = it }
		}

		private fun judge(links: List<ChainLink>): Boolean {
			// A second in, so animated effects are underway.
			val sample = chains.sample(RunningChain(links), source, sourceW, sourceH, dt = 1.0) ?: return false
			return FrameCheck.looksDead(sample.rgba, sample.width, sample.height)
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

/** A page on or near the screen: its chain, its last output, and how far its clocks are behind. */
private class Page(val chain: RunningChain) {
	var frame: Frame? = null
	var behind = 0.0
	var redraw = true
}
