package com.openmosh.engine

import kotlin.math.abs
import kotlin.math.exp

/** How live audio modulates effect parameters across a chain. */
enum class AudioReactiveMode {
	OFF,
	AUTO,
	BASS,
	BEAT,
	FULL,
}

/**
 * Modulates an effect's primary parameter (and animation speed when applicable) using live
 * [AudioLevels] or the active [BeatState], so any mosh pulses boldly without changing its
 * stored parameter values.
 */
object AudioReactivity {
	private data class Target(
		val key: String,
		val centered: Boolean = false,
		val inverted: Boolean = false,
	)

	/** Reactive targets for effects whose curation omits an explicit amount param. */
	private val FALLBACK_TARGETS = mapOf(
		"pixelate" to Target("size"),
		"posterize" to Target("levels", inverted = true),
		"solarize" to Target("curve"),
		"color-correction" to Target("saturation", centered = true),
		"halftone" to Target("scale"),
		"liquid-light" to Target("refraction"),
		"petri" to Target("takeover"),
		"flow-contours" to Target("sheen"),
		"rgb-strobe" to Target("duty"),
		"circle-warp" to Target("radius"),
		"pixel-shifter" to Target("hRandom"),
		"ring-warp" to Target("rings"),
	)

	private fun targetFor(effect: Effect): Target? {
		effect.curation?.amount?.let { return Target(it.key, centered = it.centered) }
		return FALLBACK_TARGETS[effect.id]
	}

	/** Whether [effect] has at least one parameter that live audio can modulate. */
	fun isReactive(effect: Effect): Boolean {
		if (effect.isAudioBars) return false
		val target = targetFor(effect)
		if (target != null && effect.params.any { it.key == target.key && it is Param.Range }) return true
		val rateKey = effect.rate?.param
		return rateKey != null && effect.params.any { it.key == rateKey && it is Param.Range }
	}

	/** Crisp 0..1 percussive envelope locked to each beat downbeat. */
	fun beatPulse(beat: BeatState): Float {
		val frac = ((beat.beatPhase % 1.0) + 1.0) % 1.0
		return exp(-frac * BEAT_DECAY).toFloat().coerceIn(0f, 1f)
	}

	/** Returns the 0..1 modulation driver for [effect] under [mode]. */
	fun bandFor(
		effect: Effect,
		levels: AudioLevels,
		mode: AudioReactiveMode,
		beat: BeatState? = null,
	): Float =
		when (mode) {
			AudioReactiveMode.OFF -> 0f
			AudioReactiveMode.BASS -> levels.bass
			AudioReactiveMode.FULL -> levels.all
			AudioReactiveMode.BEAT -> {
				if (beat != null && beat.beatsPerSecond > 0.0) {
					val gate = (levels.all * 2.5f).coerceIn(0f, 1f)
					beatPulse(beat) * (0.35f + 0.65f * gate)
				} else {
					levels.bass
				}
			}
			AudioReactiveMode.AUTO -> when (effect.curation?.family) {
				"warp", "displace", "rgb", "symmetry", "time", "motion", "flash" -> levels.bass
				"texture", "frame", "edges" -> levels.high
				else -> levels.mid
			}
		}

	/**
	 * Returns [values] with the effect's primary parameter (and rate param if animated and
	 * not beat-synced) modulated by live audio, or [values] unchanged when reactivity is off.
	 */
	fun modulateValues(
		effect: Effect,
		values: Map<String, Any>,
		levels: AudioLevels,
		mode: AudioReactiveMode,
		intensity: Float,
		beat: BeatState? = null,
	): Map<String, Any> {
		if (mode == AudioReactiveMode.OFF || intensity <= 0.001f || effect.isAudioBars) return values
		val amt = intensity.coerceIn(0f, 1f).toDouble()
		val band = bandFor(effect, levels, mode, beat).coerceIn(0f, 1f).toDouble()

		var out: MutableMap<String, Any>? = null
		val target = targetFor(effect)
		if (target != null) {
			val param = effect.params.find { it.key == target.key } as? Param.Range
			if (param != null) {
				val base = (values[param.key] as? Number)?.toDouble() ?: param.default
				val lo = param.min
				val hi = param.moshMax ?: param.max
				val modulated = when {
					target.centered -> {
						val reach = maxOf(abs(lo), abs(hi))
						val sign = if (base < 0.0) -1.0 else 1.0
						val rest = base * (1.0 - 0.85 * amt)
						val peak = sign * minOf(reach, abs(base) + reach * 0.80 * amt)
						rest + (peak - rest) * band
					}
					target.inverted -> {
						val span = (hi - lo).coerceAtLeast(0.0)
						val rest = minOf(hi, base + (hi - base) * 0.75 * amt)
						val peak = maxOf(lo, base - span * 0.75 * amt)
						rest + (peak - rest) * band
					}
					else -> {
						val span = (hi - lo).coerceAtLeast(0.0)
						val rest = lo + (base - lo) * (1.0 - 0.90 * amt)
						val peak = minOf(hi, base + span * 0.85 * amt)
						rest + (peak - rest) * band
					}
				}
				val clamped = modulated.coerceIn(param.min, param.max)
				out = values.toMutableMap().apply { put(param.key, clamped) }
			}
		}

		// Surge animation speed on hits too, unless the effect is explicitly locked to the beat grid.
		val rate = effect.rate
		val beatSynced = values["sync"]?.toString() == "beat" && beat != null
		if (rate != null && !beatSynced && rate.param != target?.key) {
			val rateParam = effect.params.find { it.key == rate.param } as? Param.Range
			if (rateParam != null) {
				val baseSpeed = (values[rateParam.key] as? Number)?.toDouble() ?: rateParam.default
				if (abs(baseSpeed) > 1e-6) {
					val restSpeed = baseSpeed * (1.0 - 0.45 * amt)
					val peakSpeed = baseSpeed * (1.0 + 1.40 * amt)
					val modulatedSpeed = (restSpeed + (peakSpeed - restSpeed) * band)
						.coerceIn(rateParam.min, rateParam.max)
					val map = out ?: values.toMutableMap().also { out = it }
					map[rateParam.key] = modulatedSpeed
				}
			}
		}

		return out ?: values
	}

	private const val BEAT_DECAY = 4.5
}
