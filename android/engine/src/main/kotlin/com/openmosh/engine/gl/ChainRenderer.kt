package com.openmosh.engine.gl

import android.opengl.GLES30
import android.util.Log
import com.openmosh.engine.Effect
import com.openmosh.engine.EffectClock
import com.openmosh.engine.EffectPack
import com.openmosh.engine.UniformValue
import com.openmosh.engine.Uniforms
import java.nio.ByteBuffer
import kotlin.math.roundToInt

/** One effect in a chain, with the values it runs at. */
data class ChainLink(val effect: Effect, val values: Map<String, Any>)

/** A small read-back of a chain's output, RGBA rows. */
class Sample(val rgba: ByteArray, val width: Int, val height: Int)

/** A texture holding a chain's output at the size it shows on screen. */
class Frame internal constructor(val fbo: Int, val texture: Int, val width: Int, val height: Int)

/** A chain with the clocks it runs on, kept for as long as it stays on screen. */
class RunningChain(val links: List<ChainLink>) {
	val clocks = links.map { EffectClock(it.effect.rate) }
}

/**
 * Runs chains of single-pass effects over a source texture, ping-ponging through two
 * framebuffers at the source's size, with each chain's last pass landing in a [Frame]
 * at its on-screen size; [present] puts a frame on screen.
 * Textures keep the web's orientation: row 0 is the picture's top, so the screen draw
 * flips (u_flipY = -1) and every framebuffer draw doesn't.
 * Call everything on the GL thread.
 */
class ChainRenderer(private val pack: EffectPack) {
	private val programs = HashMap<String, Int>()
	private val broken = HashSet<String>()
	private val locations = HashMap<Int, HashMap<String, Int>>()
	private var quad = 0
	private var copy = 0
	private var fbos = IntArray(0)
	private var targets = IntArray(0)
	private var targetW = 0
	private var targetH = 0
	private var sampleFbo = 0
	private var sampleTarget = 0
	private var sampleW = 0
	private var sampleH = 0

	fun onSurfaceCreated() {
		programs.clear()
		broken.clear()
		locations.clear()
		fbos = IntArray(0)
		targets = IntArray(0)
		targetW = 0
		targetH = 0
		sampleFbo = 0
		sampleTarget = 0
		sampleW = 0
		sampleH = 0
		quad = Gl.quad()
		copy = Gl.program(pack.vertex, COPY_FRAGMENT)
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

	fun frame(width: Int, height: Int): Frame {
		val texture = Gl.texture(width, height)
		return Frame(Gl.framebuffer(texture), texture, width, height)
	}

	fun release(frame: Frame) {
		GLES30.glDeleteFramebuffers(1, intArrayOf(frame.fbo), 0)
		GLES30.glDeleteTextures(1, intArrayOf(frame.texture), 0)
	}

	/** Runs the chain [dt] seconds on into [into]; with no effect that runs, the source as it is. */
	fun render(chain: RunningChain, source: Int, sourceW: Int, sourceH: Int, dt: Double, into: Frame) {
		val bindLast = {
			GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, into.fbo)
			GLES30.glViewport(0, 0, into.width, into.height)
		}
		if (run(chain, source, sourceW, sourceH, dt, lastFlipY = 1f, bindLast)) return
		bindLast()
		blit(source, flipY = 1f)
	}

	/** Puts [frame] in the middle of the view, [offsetY] pixels down from there. GL's y runs up. */
	fun present(frame: Frame, viewW: Int, viewH: Int, offsetY: Int) {
		GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, 0)
		GLES30.glViewport((viewW - frame.width) / 2, (viewH - frame.height) / 2 - offsetY, frame.width, frame.height)
		blit(frame.texture, flipY = -1f)
	}

	private fun blit(texture: Int, flipY: Float) {
		GLES30.glBindVertexArray(quad)
		GLES30.glUseProgram(copy)
		GLES30.glActiveTexture(GLES30.GL_TEXTURE0)
		GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, texture)
		Gl.clampAndFilter(linear = false)
		GLES30.glUniform1i(loc(copy, "u_texture"), 0)
		GLES30.glUniform1f(loc(copy, "u_flipY"), flipY)
		GLES30.glDrawArrays(GLES30.GL_TRIANGLES, 0, 6)
	}

	/**
	 * The chain's output shrunk to at most [maxSide] px, as RGBA rows, or null when no
	 * effect in it runs. Blocks on the GPU: for judging a roll, not for every frame.
	 */
	fun sample(
		chain: RunningChain,
		source: Int,
		sourceW: Int,
		sourceH: Int,
		dt: Double,
		maxSide: Int = 96,
	): Sample? {
		val k = minOf(1f, maxSide.toFloat() / maxOf(sourceW, sourceH))
		val w = maxOf(1, (sourceW * k).roundToInt())
		val h = maxOf(1, (sourceH * k).roundToInt())
		ensureSampleTarget(w, h)
		val drew = run(chain, source, sourceW, sourceH, dt, lastFlipY = 1f) {
			GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, sampleFbo)
			GLES30.glViewport(0, 0, w, h)
		}
		if (!drew) return null
		val pixels = ByteBuffer.allocateDirect(w * h * 4)
		GLES30.glReadPixels(0, 0, w, h, GLES30.GL_RGBA, GLES30.GL_UNSIGNED_BYTE, pixels)
		return Sample(ByteArray(w * h * 4).also { pixels.get(it) }, w, h)
	}

	/** Every pass but the last ping-pongs at the source's size; [bindLast] says where the last one lands. */
	private inline fun run(
		chain: RunningChain,
		source: Int,
		sourceW: Int,
		sourceH: Int,
		dt: Double,
		lastFlipY: Float,
		bindLast: () -> Unit,
	): Boolean {
		ensureTargets(sourceW, sourceH)
		GLES30.glBindVertexArray(quad)
		val steps = chain.links.zip(chain.clocks).filter { (link, _) -> warm(link.effect) }
		var input = source
		for ((i, step) in steps.withIndex()) {
			val (link, clock) = step
			clock.advance(dt, link.values)
			val last = i == steps.lastIndex
			if (last) {
				bindLast()
			} else {
				GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, fbos[i % 2])
				GLES30.glViewport(0, 0, sourceW, sourceH)
			}
			draw(link, clock, input, sourceW, sourceH, flipY = if (last) lastFlipY else 1f)
			if (!last) input = targets[i % 2]
		}
		return steps.isNotEmpty()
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

	private fun ensureSampleTarget(w: Int, h: Int) {
		if (w == sampleW && h == sampleH) return
		if (sampleFbo != 0) {
			GLES30.glDeleteFramebuffers(1, intArrayOf(sampleFbo), 0)
			GLES30.glDeleteTextures(1, intArrayOf(sampleTarget), 0)
		}
		sampleTarget = Gl.texture(w, h)
		sampleFbo = Gl.framebuffer(sampleTarget)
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
fun fitSize(srcW: Int, srcH: Int, viewW: Int, viewH: Int): Pair<Int, Int> {
	val scale = minOf(viewW.toFloat() / srcW, viewH.toFloat() / srcH)
	return maxOf(1, (srcW * scale).toInt()) to maxOf(1, (srcH * scale).toInt())
}

private const val TAG = "ChainRenderer"

private const val COPY_FRAGMENT = """#version 300 es
precision highp float;
uniform sampler2D u_texture;
in vec2 v_uv;
out vec4 outColor;
void main() {
  outColor = texture(u_texture, v_uv);
}
"""
