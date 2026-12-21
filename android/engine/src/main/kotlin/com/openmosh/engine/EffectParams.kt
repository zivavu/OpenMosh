package com.openmosh.engine

import java.util.Locale
import kotlin.math.floor

/** How an effect's settings are picked, ordered and read out while tweaking. */
object EffectParams {
	/** The setting that says how much of the effect there is, or the first slider. */
	fun main(effect: Effect): Param.Range? {
		val ranges = effect.params.filterIsInstance<Param.Range>()
		return ranges.find { it.key == effect.curation?.amount?.key } ?: ranges.firstOrNull()
	}

	/** Whether [main] is the effect's amount, so its name says nothing the effect's doesn't. */
	fun mainIsAmount(effect: Effect): Boolean = main(effect)?.key == effect.curation?.amount?.key

	/** The settings that do something at [values], the main one first. */
	fun shown(effect: Effect, values: Map<String, Any>): List<Param> {
		val main = main(effect)
		return listOfNotNull(main) + effect.params.filter { it != main && isVisible(effect, it, values) }
	}

	/** The web's `visibleWhen` rules, which the exported pack only flags as `conditional`. */
	private fun isVisible(effect: Effect, param: Param, values: Map<String, Any>): Boolean {
		if (!param.conditional) return true
		fun value(key: String) = (values[key] ?: effect.params.find { it.key == key }?.defaultValue)?.toString()
		return when (effect.id to param.key) {
			"edges" to "edgeColor" -> value("colorMode") == "custom"
			"channel-split" to "angle" -> value("mode") != "radial"
			"channel-split" to "falloff" -> value("mode") == "radial"
			"channel-split" to "speed", "channel-split" to "saturation" -> value("mode") == "prismatic"
			"resize-glitch" to "centerX", "resize-glitch" to "centerY" ->
				(value("randomCenter")?.toDoubleOrNull() ?: 0.0) < 0.5
			else -> when (param.key) {
				"speed" -> value("sync") != "beat"
				"division" -> value("sync") == "beat"
				else -> true
			}
		}
	}

	fun read(param: Param.Range, values: Map<String, Any>): Double =
		(values[param.key] as? Number)?.toDouble()?.coerceIn(param.min, param.max) ?: param.default

	/** [value] on the param's step, inside its range. */
	fun snap(param: Param.Range, value: Double): Double {
		val clamped = value.coerceIn(param.min, param.max)
		if (param.step <= 0.0) return clamped
		return (floor((clamped - param.min) / param.step + 0.5) * param.step + param.min).coerceIn(param.min, param.max)
	}

	/** Shares of one read as 0 to 100; everything else in as few decimals as its range needs. */
	fun text(param: Param.Range, value: Double): String {
		val isShare = param.max == 1.0 && param.min >= -1.0 && param.step < 0.1
		val shown = if (isShare) value * 100 else value
		val decimals = when {
			isShare || param.step >= 1.0 || param.max - param.min >= 30 -> 0
			param.step >= 0.1 -> 1
			else -> 2
		}
		val text = String.format(Locale.US, "%.${decimals}f", shown)
		return if (text.startsWith("-") && text.none { it in '1'..'9' }) text.drop(1) else text
	}
}

/** What the effect picker groups by. */
enum class EffectCategory(val label: String) {
	GLITCH("Glitch"),
	WARP("Warp"),
	COLOR("Color"),
	TEXTURE("Texture"),
	LIGHT("Light"),
	TIME("Time"),
	;

	companion object {
		fun of(effect: Effect): EffectCategory = when (effect.curation?.stage) {
			"glitch" -> GLITCH
			"geometry" -> WARP
			"color" -> COLOR
			"light" -> LIGHT
			"time" -> TIME
			"stylize", "finish" -> TEXTURE
			else -> if (effect.id == "circle-warp" || effect.id == "transform-3d") WARP else TEXTURE
		}
	}
}
