package com.openmosh.engine

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.roundToLong

/** Result of a one-shot microphone BPM scan, anchored to [System.nanoTime]. */
data class MicTempoResult(
	val bpm: Double,
	/** Monotonic timestamp (ns) of a beat downbeat matching [System.nanoTime]. */
	val beatOriginNanos: Long,
)

/**
 * Buffers a short window of live mono microphone PCM, removes DC offset, normalizes quiet
 * room audio, and runs [TempoEstimator] once the window fills.
 */
class MicBpmScanner(
	private val inputSampleRate: Int,
	scanSeconds: Double = DEFAULT_SCAN_SECONDS,
	targetRate: Int = TARGET_SAMPLE_RATE,
	private val captureLatencyNanos: Long = DEFAULT_CAPTURE_LATENCY_NANOS,
) {
	private val safeInputRate = inputSampleRate.coerceIn(8000, 96000)
	private val decimate = (safeInputRate / targetRate.coerceAtLeast(8000)).coerceAtLeast(1)
	val outputSampleRate: Int = safeInputRate / decimate
	private val targetSamples = max(outputSampleRate, (outputSampleRate * scanSeconds).roundToInt())
	private val buffer = FloatArray(targetSamples)
	private var count = 0
	private var frameCounter = 0L
	private var started = false
	private var startNanos = 0L

	val isComplete: Boolean get() = count >= targetSamples

	val progress: Float get() = (count.toFloat() / targetSamples).coerceIn(0f, 1f)

	/**
	 * Appends interleaved 16-bit PCM captured at [nowNanos] (end of chunk in [System.nanoTime]).
	 * Returns true once enough audio has been collected to run [estimate].
	 */
	fun pushPcm(samples: ShortArray, sampleCount: Int, channels: Int, nowNanos: Long): Boolean {
		if (isComplete) return true
		val ch = max(1, channels)
		val frames = min(sampleCount, samples.size) / ch
		if (frames <= 0) return false
		if (!started) {
			val chunkDurNanos = (frames * 1_000_000_000.0 / safeInputRate).roundToLong()
			startNanos = nowNanos - chunkDurNanos - captureLatencyNanos
			started = true
		}
		val invScale = 1f / (32768f * ch)
		var idx = 0
		for (f in 0 until frames) {
			var sum = 0f
			for (c in 0 until ch) sum += samples[idx++]
			if (frameCounter % decimate == 0L && count < targetSamples) {
				buffer[count++] = sum * invScale
			}
			frameCounter++
		}
		return isComplete
	}

	/** Estimates BPM and beat phase from the captured window, or null if no steady beat exists. */
	fun estimate(): MicTempoResult? {
		if (count < outputSampleRate) return null
		var sum = 0.0
		for (i in 0 until count) sum += buffer[i]
		val mean = (sum / count).toFloat()

		var acPeak = 0f
		for (i in 0 until count) {
			val v = abs(buffer[i] - mean)
			if (v > acPeak) acPeak = v
		}
		if (acPeak < MIN_SIGNAL_PEAK) return null

		val gain = NORMALIZE_PEAK / acPeak
		val normalized = FloatArray(count) { i ->
			((buffer[i] - mean) * gain).coerceIn(-1f, 1f)
		}
		val est = TempoEstimator.estimate(normalized, outputSampleRate) ?: return null
		val originNanos = startNanos + (est.offsetSeconds * 1_000_000_000.0).roundToLong()
		return MicTempoResult(bpm = est.bpm, beatOriginNanos = originNanos)
	}

	companion object {
		const val DEFAULT_SCAN_SECONDS = 6.0
		const val TARGET_SAMPLE_RATE = 22050
		const val DEFAULT_CAPTURE_LATENCY_NANOS = 25_000_000L
		private const val MIN_SIGNAL_PEAK = 0.003f
		private const val NORMALIZE_PEAK = 0.9f
	}
}
