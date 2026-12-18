package com.openmosh.engine

import kotlin.math.pow

/** One value a pass hands its shader, before any GL call. */
sealed interface UniformValue {
	val name: String

	data class F1(override val name: String, val value: Float) : UniformValue
	data class I1(override val name: String, val value: Int) : UniformValue
	data class F3(override val name: String, val x: Float, val y: Float, val z: Float) : UniformValue
}

object Uniforms {
	/** What an effect's bindings set for these values, the way its web setUniforms would. */
	fun resolve(effect: Effect, values: Map<String, Any>): List<UniformValue> {
		val bindings = requireNotNull(effect.uniforms) { "${effect.id} needs hand-ported uniforms" }
		return bindings.map { b ->
			val v = values[b.param] ?: effect.params.first { it.key == b.param }.defaultValue
			when (b) {
				is Binding.Float -> UniformValue.F1(b.uniform, number(v).toFloat())
				// uniform1i truncates toward zero, as toInt() does.
				is Binding.Int -> UniformValue.I1(b.uniform, number(v).toInt())
				is Binding.Choice -> {
					val select = effect.params.first { it.key == b.param } as Param.Select
					val index = select.options.indexOfFirst { it.value == v.toString() }
					val picked = b.table[if (index >= 0) index else 0]
					if (b.glsl == "int") UniformValue.I1(b.uniform, picked.toInt())
					else UniformValue.F1(b.uniform, picked.toFloat())
				}
				is Binding.Color -> {
					val (r, g, bl) = hexToVec3(v.toString())
					UniformValue.F3(b.uniform, r, g, bl)
				}
			}
		}
	}

	/** The size effects measure their pixels in: the render's aspect at a fixed short side. */
	fun effectFrame(pack: EffectPack, width: Int, height: Int): Pair<Float, Float> {
		val short = minOf(width, height)
		if (short <= 0) return maxOf(width, 1).toFloat() to maxOf(height, 1).toFloat()
		val k = pack.effectFrameShortSide.toFloat() / short
		return width * k to height * k
	}

	/** `#rgb` or `#rrggbb` as 0..1 floats; black for anything else, like the web's fallback. */
	fun hexToVec3(hex: String): Triple<Float, Float, Float> {
		val h = hex.removePrefix("#")
		val full = when {
			h.length == 3 && h.all { it.isLetterOrDigit() } -> h.map { "$it$it" }.joinToString("")
			h.length == 6 -> h
			else -> "000000"
		}
		val n = full.toIntOrNull(16) ?: 0
		return Triple(((n shr 16) and 0xff) / 255f, ((n shr 8) and 0xff) / 255f, (n and 0xff) / 255f)
	}

	private fun number(v: Any): Double = when (v) {
		is Number -> v.toDouble()
		else -> v.toString().toDoubleOrNull() ?: 0.0
	}
}

/** An effect's u_time and u_delta: phase integrated at its rate param, as the web
 * renderer's getEffectTime does. Beat sync isn't ported yet. */
class EffectClock(private val rate: Rate?) {
	var time = 0.0
		private set
	var delta = 0.0
		private set

	fun advance(dt: Double, values: Map<String, Any>) {
		val speed = rate?.let { ((values[it.param] as? Number)?.toDouble() ?: 1.0).pow(it.exponent) } ?: 1.0
		val prev = if (speed == 0.0 && rate?.restsAtZero == true) 0.0 else time
		delta = dt * speed
		time = prev + delta
	}
}
