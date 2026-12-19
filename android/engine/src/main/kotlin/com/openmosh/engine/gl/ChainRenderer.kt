package com.openmosh.engine.gl

import android.opengl.GLES30
import android.util.Log
import com.openmosh.engine.Effect
import com.openmosh.engine.EffectClock
import com.openmosh.engine.EffectPack
import com.openmosh.engine.UniformValue
import com.openmosh.engine.Uniforms

/** One effect in a chain, with the values it runs at. */
data class ChainLink(val effect: Effect, val values: Map<String, Any>)

/** A chain with the clocks it runs on, kept for as long as it stays on screen. */
class RunningChain(val links: List<ChainLink>) {
	val clocks = links.map { EffectClock(it.effect.rate) }
}

/**
 * Runs chains of single-pass effects over a source texture, ping-ponging through two
 * framebuffers at the source's size, and draws each chain's last pass to the screen.
 * Textures keep the web's orientation: row 0 is the picture's top, so the screen draw
 * flips (u_flipY = -1) and every framebuffer draw doesn't.
 * Call everything on the GL thread.
 */
class ChainRenderer(private val pack: EffectPack) {
	private val programs = HashMap<String, Int>()
	private val broken = HashSet<String>()
	private val locations = HashMap<Int, HashMap<String, Int>>()
	private var quad = 0
	private var fbos = IntArray(0)
	private var targets = IntArray(0)
	private var targetW = 0
	private var targetH = 0

	fun onSurfaceCreated() {
		programs.clear()
		broken.clear()
		locations.clear()
		fbos = IntArray(0)
		targets = IntArray(0)
		targetW = 0
		targetH = 0
		quad = Gl.quad()
	}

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

	/** Draws the chain fitted to the view, [offsetY] pixels down from its place. */
	fun render(
		chain: RunningChain,
		source: Int,
		sourceW: Int,
		sourceH: Int,
		viewW: Int,
		viewH: Int,
		offsetY: Int,
		dt: Double,
	) {
		ensureTargets(sourceW, sourceH)
		GLES30.glBindVertexArray(quad)
		val steps = chain.links.zip(chain.clocks).filter { (link, _) -> warm(link.effect) }
		var input = source
		for ((i, step) in steps.withIndex()) {
			val (link, clock) = step
			clock.advance(dt, link.values)
			val last = i == steps.lastIndex
			if (last) {
				GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, 0)
				fitViewport(sourceW, sourceH, viewW, viewH, offsetY)
			} else {
				GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, fbos[i % 2])
				GLES30.glViewport(0, 0, sourceW, sourceH)
			}
			draw(link, clock, input, sourceW, sourceH, flipY = if (last) -1f else 1f)
			if (!last) input = targets[i % 2]
		}
	}

	private fun draw(link: ChainLink, clock: EffectClock, input: Int, w: Int, h: Int, flipY: Float) {
		val program = program(link.effect)
		GLES30.glUseProgram(program)
		GLES30.glActiveTexture(GLES30.GL_TEXTURE0)
		GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, input)
		Gl.clampAndFilter(linear = link.effect.main.linearFilter)
		val (frameW, frameH) = Uniforms.effectFrame(pack, w, h)
		loc(program, "u_texture").let { if (it >= 0) GLES30.glUniform1i(it, 0) }
		loc(program, "u_flipY").let { if (it >= 0) GLES30.glUniform1f(it, flipY) }
		loc(program, "u_resolution").let { if (it >= 0) GLES30.glUniform2f(it, frameW, frameH) }
		loc(program, "u_time").let { if (it >= 0) GLES30.glUniform1f(it, clock.time.toFloat()) }
		loc(program, "u_delta").let { if (it >= 0) GLES30.glUniform1f(it, clock.delta.toFloat()) }
		for (u in Uniforms.resolve(link.effect, link.values)) {
			val at = loc(program, u.name)
			if (at < 0) continue
			when (u) {
				is UniformValue.F1 -> GLES30.glUniform1f(at, u.value)
				is UniformValue.I1 -> GLES30.glUniform1i(at, u.value)
				is UniformValue.F3 -> GLES30.glUniform3f(at, u.x, u.y, u.z)
			}
		}
		GLES30.glDrawArrays(GLES30.GL_TRIANGLES, 0, 6)
	}

	private fun program(effect: Effect): Int {
		require(effect.isSinglePass) { "${effect.id} needs more than one plain pass" }
		return programs.getOrPut(effect.id) { Gl.program(pack.vertex, effect.main.fragment) }
	}

	private fun loc(program: Int, name: String): Int =
		locations.getOrPut(program) { HashMap() }
			.getOrPut(name) { GLES30.glGetUniformLocation(program, name) }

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

	/** Letterbox the picture into the view at its own aspect. GL's y runs up, the offset's down. */
	private fun fitViewport(srcW: Int, srcH: Int, viewW: Int, viewH: Int, offsetY: Int) {
		val scale = minOf(viewW.toFloat() / srcW, viewH.toFloat() / srcH)
		val w = (srcW * scale).toInt()
		val h = (srcH * scale).toInt()
		GLES30.glViewport((viewW - w) / 2, (viewH - h) / 2 - offsetY, w, h)
	}
}

private const val TAG = "ChainRenderer"
