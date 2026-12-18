package com.openmosh.app

import android.content.Context
import android.graphics.Bitmap
import android.opengl.GLES30
import android.opengl.GLSurfaceView
import android.opengl.GLUtils
import android.util.Log
import com.openmosh.engine.EffectPack
import com.openmosh.engine.QuickRoll
import com.openmosh.engine.gl.ChainLink
import com.openmosh.engine.gl.ChainRenderer
import javax.microedition.khronos.egl.EGLConfig
import javax.microedition.khronos.opengles.GL10
import kotlin.random.Random

/** Draws the source through a rolled chain, every frame. */
class MoshView(
	context: Context,
	private val pack: EffectPack,
	private val onChain: (List<ChainLink>) -> Unit,
) : GLSurfaceView(context) {
	private val renderer = Renderer()

	init {
		setEGLContextClientVersion(3)
		setRenderer(renderer)
		renderMode = RENDERMODE_CONTINUOUSLY
	}

	fun roll() = queueEvent { renderer.roll() }

	fun setSource(bitmap: Bitmap) = queueEvent { renderer.setSource(bitmap) }

	private inner class Renderer : GLSurfaceView.Renderer {
		private val chain = ChainRenderer(pack)
		private val random = Random(System.nanoTime())
		private var bitmap: Bitmap = TestCard.draw(720, 1280)
		private var stale = true
		private var source = 0
		private var sourceW = 1
		private var sourceH = 1
		private var viewW = 1
		private var viewH = 1
		private var lastNanos = 0L

		override fun onSurfaceCreated(gl: GL10?, config: EGLConfig?) {
			chain.onSurfaceCreated()
			// A new context lost every texture, so upload the picture again.
			source = 0
			stale = true
			if (chain.chain.isEmpty()) roll()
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
			chain.render(source, sourceW, sourceH, viewW, viewH, dt)
		}

		fun roll() {
			val links = QuickRoll.roll(pack, random).filter { link ->
				runCatching { chain.warm(link.effect) }
					.onFailure { Log.e(TAG, "${link.effect.id} didn't compile", it) }
					.isSuccess
			}
			chain.chain = links
			post { onChain(links) }
		}

		fun setSource(picked: Bitmap) {
			bitmap = picked
			stale = true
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

	private companion object {
		const val TAG = "MoshView"
	}
}
