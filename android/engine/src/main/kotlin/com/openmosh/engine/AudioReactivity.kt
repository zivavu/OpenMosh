package com.openmosh.engine

import kotlin.math.abs

/** How live audio modulates effect parameters across a chain. */
enum class AudioReactiveMode {
	OFF,
	AUTO,
	BASS,
	FULL,
}

/**
 * Modulates an effect's primary amount parameter using live [AudioLevels], so any
 * mosh in the feed pulses with mic or track audio without editing its stored values.
 */
object AudioReactivity {
	/** Returns the band reading (0..1) assigned to [effect] for the given [mode]. */
	fun bandFor(effect: Effect, levels: AudioLevels, mode: AudioReactiveMode): Float =
		when (mode) {
			AudioReactiveMode.OFF -> 0f
			AudioReactiveMode.BASS -> levels.bass
			AudioReactiveMode.FULL -> levels.all
			AudioReactiveMode.AUTO -> when (effect.curation?.family) {
				"warp", "displace", "rgb", "symmetry", "time" -> levels.bass
				"texture", "frame", "edges" -> levels.high
				else -> levels.mid
			}
		}

	/**
	 * Returns [values] with the effect's curated amount param modulated by live audio,
	 * or [values] unchanged when audio reactivity doesn't apply.
	 */
	fun modulateValues(
		effect: Effect,
		values: Map<String, Any>,
		levels: AudioLevels,
		mode: AudioReactiveMode,
		intensity: Float,
	): Map<String, Any> {
		if (mode == AudioReactiveMode.OFF || intensity <= 0.001f || effect.isAudioBars) return values
		val amount = effect.curation?.amount ?: return values
		val param = effect.params.find { it.key == amount.key } as? Param.Range ?: return values
		val band = bandFor(effect, levels, mode).coerceIn(0f, 1f)
		val base = (values[param.key] as? Number)?.toDouble() ?: param.default
		val lo = param.moshMin ?: param.min
		val hi = param.moshMax ?: param.max
		val amt = intensity.coerceIn(0f, 1f).toDouble()

		// Pull the resting level down slightly and surge up on hits so beats read clearly.
		val modulated = if (amount.centered) {
			val reach = maxOf(abs(lo), abs(hi))
			val sign = if (base < 0.0) -1.0 else 1.0
			val rest = base * (1.0 - 0.55 * amt)
			val peak = sign * minOf(reach, abs(base) + reach * 0.45 * amt)
			rest + (peak - rest) * band
		} else {
			val span = (hi - lo).coerceAtLeast(0.0)
			val rest = lo + (base - lo) * (1.0 - 0.65 * amt)
			val peak = minOf(hi, base + span * 0.45 * amt)
			rest + (peak - rest) * band
		}
		val clamped = modulated.coerceIn(param.min, param.max)
		return values.toMutableMap().apply { put(param.key, clamped) }
	}
}
