package com.openmosh.engine

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sqrt

/** Active playback loop section within a track, in seconds. */
data class TrackLoop(
	val startSec: Double,
	val endSec: Double,
) {
	val spanSec: Double get() = (endSec - startSec).coerceAtLeast(0.0)

	fun isTrimmed(durationSec: Double): Boolean {
		if (durationSec <= 0.0) return false
		return startSec > TRIM_EPSILON_SEC || endSec < durationSec - TRIM_EPSILON_SEC
	}

	companion object {
		const val MIN_SPAN_SEC = 1.0
		private const val TRIM_EPSILON_SEC = 0.05
		private const val SEEK_END_MARGIN_SEC = 0.05

		fun full(durationSec: Double): TrackLoop =
			TrackLoop(0.0, durationSec.coerceAtLeast(0.0))

		fun clamp(startSec: Double, endSec: Double, durationSec: Double): TrackLoop {
			val dur = durationSec.coerceAtLeast(0.0)
			if (dur <= 0.0) return TrackLoop(0.0, 0.0)
			val minSpan = min(MIN_SPAN_SEC, dur)
			var s = startSec.coerceIn(0.0, (dur - minSpan).coerceAtLeast(0.0))
			var e = endSec.coerceIn(minSpan, dur)
			if (e - s < minSpan) {
				e = (s + minSpan).coerceAtMost(dur)
				s = (e - minSpan).coerceAtLeast(0.0)
			}
			return TrackLoop(s, e)
		}

		/** Moves the start handle while keeping [currentEnd] fixed. */
		fun moveStart(newStart: Double, currentEnd: Double, durationSec: Double): TrackLoop {
			val dur = durationSec.coerceAtLeast(0.0)
			if (dur <= 0.0) return TrackLoop(0.0, 0.0)
			val minSpan = min(MIN_SPAN_SEC, dur)
			val e = currentEnd.coerceIn(minSpan, dur)
			val s = newStart.coerceIn(0.0, (e - minSpan).coerceAtLeast(0.0))
			return TrackLoop(s, e)
		}

		/** Moves the end handle while keeping [currentStart] fixed. */
		fun moveEnd(currentStart: Double, newEnd: Double, durationSec: Double): TrackLoop {
			val dur = durationSec.coerceAtLeast(0.0)
			if (dur <= 0.0) return TrackLoop(0.0, 0.0)
			val minSpan = min(MIN_SPAN_SEC, dur)
			val s = currentStart.coerceIn(0.0, (dur - minSpan).coerceAtLeast(0.0))
			val e = newEnd.coerceIn((s + minSpan).coerceAtMost(dur), dur)
			return TrackLoop(s, e)
		}

		/** Clamps a seek target inside [loop] with a tiny margin before [TrackLoop.endSec]. */
		fun clampSeek(targetSec: Double, loop: TrackLoop, durationSec: Double): Double {
			val clamped = clamp(loop.startSec, loop.endSec, durationSec)
			val maxSeek = (clamped.endSec - SEEK_END_MARGIN_SEC).coerceAtLeast(clamped.startSec)
			return targetSec.coerceIn(clamped.startSec, maxSeek)
		}
	}
}

/**
 * Streaming waveform summary built alongside track decode: folds mono PCM into short
 * amplitude windows without holding the full PCM in memory, then downsamples to [bars]
 * normalized 0..1 bar heights for UI scrubbing.
 */
class TrackWaveformBuilder(
	private val sampleRate: Int,
	private val maxWindows: Int = MAX_WINDOWS,
) {
	private val windowSamples = max(1, (sampleRate / WINDOWS_PER_SEC).coerceAtLeast(1))
	private var windows = FloatArray(512)
	private var windowCount = 0
	private var accSq = 0.0
	private var accPeak = 0f
	private var accCount = 0
	var totalFrames: Long = 0L
		private set

	val durationSec: Double
		get() = if (sampleRate > 0) totalFrames.toDouble() / sampleRate else 0.0

	fun pushMono(samples: FloatArray, count: Int = samples.size) {
		val n = min(count, samples.size)
		for (i in 0 until n) {
			val s = samples[i]
			val a = abs(s)
			if (a > accPeak) accPeak = a
			accSq += (s * s).toDouble()
			accCount++
			totalFrames++
			if (accCount >= windowSamples) {
				flushWindow()
			}
		}
	}

	private fun flushWindow() {
		if (accCount <= 0) return
		if (windowCount < maxWindows) {
			if (windowCount >= windows.size) {
				windows = windows.copyOf(windows.size * 2)
			}
			val rms = sqrt(accSq / accCount).toFloat()
			// Blend RMS and peak so both sustained energy and sharp kicks read on the waveform.
			windows[windowCount++] = rms * 0.65f + accPeak * 0.35f
		}
		accSq = 0.0
		accPeak = 0f
		accCount = 0
	}

	fun build(bars: Int = DEFAULT_BARS): List<Float> {
		if (accCount > 0) flushWindow()
		val count = bars.coerceIn(8, 256)
		if (windowCount == 0) return emptyList()

		val raw = FloatArray(count)
		for (b in 0 until count) {
			val start = (b.toLong() * windowCount / count).toInt().coerceIn(0, windowCount - 1)
			val end = max(start + 1, ((b + 1).toLong() * windowCount / count).toInt().coerceIn(start + 1, windowCount))
			var peak = 0f
			var sum = 0f
			for (i in start until end) {
				val v = windows[i]
				if (v > peak) peak = v
				sum += v
			}
			val avg = sum / (end - start)
			raw[b] = avg * 0.55f + peak * 0.45f
		}

		val sorted = raw.copyOf().also { it.sort() }
		val ref = sorted[((count - 1) * 0.96).roundToInt().coerceIn(0, count - 1)]
		if (ref <= SILENCE_EPS) return List(count) { 0f }

		return List(count) { b ->
			val norm = (raw[b] / ref).coerceIn(0f, 1f)
			norm.toDouble().pow(0.75).toFloat().coerceIn(0f, 1f)
		}
	}

	companion object {
		const val DEFAULT_BARS = 72
		private const val WINDOWS_PER_SEC = 20
		private const val MAX_WINDOWS = WINDOWS_PER_SEC * 600 // 10 minutes cap
		private const val SILENCE_EPS = 1e-4f
	}
}
