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
	private val AUDIO_BARS_UNIFORMS = listOf(
		"u_bars", "u_height", "u_gain", "u_punch", "u_opacity",
		"u_anchor", "u_style", "u_peaks", "u_color",
	)

	/** Ordered uniform names matching [resolve] for this effect. */
	fun uniformNames(effect: Effect): List<String> =
		if (effect.isAudioBars) AUDIO_BARS_UNIFORMS
		else requireNotNull(effect.uniforms) { "${effect.id} needs hand-ported uniforms" }.map { it.uniform }

	/** What an effect's bindings set for these values, the way its web setUniforms would. */
	fun resolve(effect: Effect, values: Map<String, Any>): List<UniformValue> {
		if (effect.isAudioBars) return resolveAudioBars(effect, values)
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

	private fun resolveAudioBars(effect: Effect, values: Map<String, Any>): List<UniformValue> {
		fun param(key: String): Any = values[key] ?: effect.params.first { it.key == key }.defaultValue
		val punch = number(param("punch"))
		val anchor = when (param("anchor").toString()) {
			"top" -> 1
			"center" -> 2
			else -> 0
		}
		val style = if (param("style").toString() == "segmented") 1 else 0
		val peaks = if (number(param("peaks")) == 0.0) 0 else 1
		val (r, g, b) = hexToVec3(param("color").toString())
		return listOf(
			UniformValue.F1("u_bars", number(param("bars")).toFloat()),
			UniformValue.F1("u_height", number(param("height")).toFloat()),
			UniformValue.F1("u_gain", number(param("gain")).toFloat()),
			UniformValue.F1("u_punch", AudioAnalyzer.punchExponent(punch).toFloat()),
			UniformValue.F1("u_opacity", number(param("opacity")).toFloat()),
			UniformValue.I1("u_anchor", anchor),
			UniformValue.I1("u_style", style),
			UniformValue.I1("u_peaks", peaks),
			UniformValue.F3("u_color", r, g, b),
		)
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

/** The song's beat grid on the current frame (`renderer.ts:setBeat`). */
data class BeatState(
	val beatPhase: Double,
	val beatsPerSecond: Double,
)

/** An effect's u_time and u_delta: beat-synced when `sync == "beat"` and a beat grid is
 * active, otherwise integrated at its rate param, mirroring `renderer.ts:getEffectTime`. */
class EffectClock(private val rate: Rate?) {
	var time = 0.0
		private set
	var delta = 0.0
		private set

	fun advance(dt: Double, values: Map<String, Any>, beat: BeatState? = null) {
		if (values["sync"]?.toString() == "beat" && beat != null && beat.beatsPerSecond > 0.0) {
			val perBeat = values["division"]?.toString()?.toDoubleOrNull()?.takeIf { it > 0.0 } ?: 1.0
			time = beat.beatPhase * perBeat
			delta = dt * perBeat * beat.beatsPerSecond
			return
		}
		val speed = rate?.let { ((values[it.param] as? Number)?.toDouble() ?: 1.0).pow(it.exponent) } ?: 1.0
		val prev = if (speed == 0.0 && rate?.restsAtZero == true) 0.0 else time
		delta = dt * speed
		time = prev + delta
	}
}
