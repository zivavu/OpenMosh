package com.openmosh.engine

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

/** Normalized 0..1 audio-reactive levels extracted from the live FFT. */
data class AudioLevels(
	val bass: Float = 0f,
	val mid: Float = 0f,
	val high: Float = 0f,
	val all: Float = 0f,
) {
	companion object {
		val SILENT = AudioLevels()
	}
}

/** Snapshot handed from the audio pipeline to the GL renderer each frame. */
data class AudioSnapshot(
	val bins: ByteArray?,
	val sampleRate: Int,
	val levels: AudioLevels,
	val active: Boolean,
) {
	companion object {
		val INACTIVE = AudioSnapshot(bins = null, sampleRate = 44100, levels = AudioLevels.SILENT, active = false)
	}
}

/**
 * Pure-Kotlin real-time FFT and band envelope follower mirroring the web audio pipeline
 * (`offline-audio.ts`, `auto-range.ts`). Call [pushPcm] from the audio thread and
 * [stepSnapshot] from the GL thread.
 */
class AudioAnalyzer(private val fftSize: Int = DEFAULT_FFT_SIZE) {
	init {
		require(fftSize > 0 && (fftSize and (fftSize - 1)) == 0) { "fftSize must be a power of 2" }
	}

	private val lock = Any()
	private val binCount = fftSize / 2
	private val ring = FloatArray(fftSize)
	private var ringPos = 0
	private var samplesSeen = 0
	private var sampleRate = 44100

	private val window = FloatArray(fftSize) { i ->
		(0.5 * (1.0 - cos(2.0 * PI * i / (fftSize - 1)))).toFloat()
	}
	private val re = FloatArray(fftSize)
	private val im = FloatArray(fftSize)
	private val latestBins = ByteArray(binCount)
	private val outBins = ByteArray(binCount)
	private var hasSignal = false

	private val bassTracker = BandTracker()
	private val midTracker = BandTracker()
	private val highTracker = BandTracker()
	private val allTracker = BandTracker()

	fun reset() {
		synchronized(lock) {
			ring.fill(0f)
			ringPos = 0
			samplesSeen = 0
			latestBins.fill(0)
			hasSignal = false
			bassTracker.reset()
			midTracker.reset()
			highTracker.reset()
			allTracker.reset()
		}
	}

	/** Feeds interleaved 16-bit PCM samples, downmixing to mono for spectral analysis. */
	fun pushPcm(samples: ShortArray, sampleCount: Int, sampleRate: Int, channels: Int) {
		val ch = max(1, channels)
		val frames = min(sampleCount, samples.size) / ch
		if (frames <= 0) return
		synchronized(lock) {
			this.sampleRate = max(8000, sampleRate)
			val invScale = 1f / (32768f * ch)
			var idx = 0
			for (f in 0 until frames) {
				var sum = 0f
				for (c in 0 until ch) {
					sum += samples[idx++]
				}
				ring[ringPos] = sum * invScale
				ringPos = (ringPos + 1) and (fftSize - 1)
			}
			samplesSeen = min(samplesSeen + frames, fftSize)
			if (samplesSeen >= fftSize) {
				computeSpectrumLocked()
				hasSignal = true
			}
		}
	}

	/** Advances band envelopes by [dt] seconds and returns a snapshot safe to read on the GL thread. */
	fun stepSnapshot(dt: Double, active: Boolean, smoothing: Double = DEFAULT_SMOOTHING, punch: Double = DEFAULT_PUNCH): AudioSnapshot {
		synchronized(lock) {
			val sr = sampleRate
			val step = dt.coerceIn(0.0, 0.25)
			if (!active || !hasSignal) {
				val levels = AudioLevels(
					bass = bassTracker.step(0f, step, smoothing, punch),
					mid = midTracker.step(0f, step, smoothing, punch),
					high = highTracker.step(0f, step, smoothing, punch),
					all = allTracker.step(0f, step, smoothing, punch),
				)
				return AudioSnapshot(bins = null, sampleRate = sr, levels = levels, active = active)
			}
			latestBins.copyInto(outBins)
			val rawBass = bandAverage(outBins, sr, 30f, 200f)
			val rawMid = bandAverage(outBins, sr, 200f, 2000f)
			val rawHigh = bandAverage(outBins, sr, 2000f, 12000f)
			val rawAll = bandAverage(outBins, sr, 30f, 12000f)
			val levels = AudioLevels(
				bass = bassTracker.step(rawBass, step, smoothing, punch),
				mid = midTracker.step(rawMid, step, smoothing, punch),
				high = highTracker.step(rawHigh, step, smoothing, punch),
				all = allTracker.step(rawAll, step, smoothing, punch),
			)
			return AudioSnapshot(bins = outBins.copyOf(), sampleRate = sr, levels = levels, active = true)
		}
	}

	private fun computeSpectrumLocked() {
		val mask = fftSize - 1
		var r = ringPos
		for (i in 0 until fftSize) {
			re[i] = ring[r] * window[i]
			im[i] = 0f
			r = (r + 1) and mask
		}
		fftInPlace(re, im)

		// Normalize by fftSize/2 so a full-scale sine wave peaks near 0 dB, matching Web Audio.
		val norm = 2f / fftSize
		val rangeDb = SPECTRUM_MAX_DB - SPECTRUM_MIN_DB
		for (k in 0 until binCount) {
			val mag = sqrt(re[k] * re[k] + im[k] * im[k]) * norm
			val db = if (mag > 1e-7f) 20f * log10(mag) else SPECTRUM_MIN_DB
			val t = ((db - SPECTRUM_MIN_DB) / rangeDb).coerceIn(0f, 1f)
			latestBins[k] = (t * 255f + 0.5f).toInt().coerceIn(0, 255).toByte()
		}
	}

	private fun bandAverage(bins: ByteArray, sampleRate: Int, loHz: Float, hiHz: Float): Float {
		val binHz = sampleRate / 2f / bins.size
		val start = (loHz / binHz).toInt().coerceIn(0, bins.size - 1)
		val end = (hiHz / binHz).toInt().coerceIn(start, bins.size - 1)
		var sum = 0f
		var peak = 0f
		for (k in start..end) {
			val v = (bins[k].toInt() and 0xff) / 255f
			sum += v
			if (v > peak) peak = v
		}
		val avg = sum / (end - start + 1)
		// Blend average with peak so narrow kicks/snares register clearly without jittering.
		return avg * 0.65f + peak * 0.35f
	}

	private class BandTracker {
		private var floor = 0f
		private var ceil = MIN_SPAN
		private var initialized = false
		private var smoothed = 0f

		fun reset() {
			floor = 0f
			ceil = MIN_SPAN
			initialized = false
			smoothed = 0f
		}

		fun step(raw: Float, dt: Double, smoothing: Double, punch: Double): Float {
			if (!initialized) {
				floor = raw
				ceil = max(raw, MIN_SPAN)
				initialized = true
			} else if (dt > 0.0) {
				floor = approach(floor, raw, if (raw < floor) FLOOR_FALL_TAU else FLOOR_RISE_TAU, dt)
				ceil = approach(ceil, raw, if (raw > ceil) CEIL_RISE_TAU else CEIL_DECAY_TAU, dt)
				if (ceil < floor + MIN_SPAN) ceil = floor + MIN_SPAN
			}
			val span = max(ceil - floor, MIN_SPAN)
			val norm = ((raw - floor) / span).coerceIn(0f, 1f)
			val shaped = norm.toDouble().pow(rideExponent(punch)).toFloat()
			val (attack, release) = followerTaus(smoothing)
			smoothed = if (dt <= 0.0) {
				shaped
			} else if (shaped >= smoothed) {
				if (attack <= 0.0) shaped else approach(smoothed, shaped, attack, dt)
			} else {
				approach(smoothed, shaped, release, dt)
			}
			return smoothed.coerceIn(0f, 1f)
		}

		private fun approach(current: Float, target: Float, tau: Double, dt: Double): Float =
			(current + (target - current) * (1.0 - exp(-dt / tau))).toFloat()
	}

	companion object {
		const val DEFAULT_FFT_SIZE = 1024
		const val SPECTRUM_MIN_DB = -100f
		const val SPECTRUM_MAX_DB = -30f
		const val DEFAULT_SMOOTHING = 0.32
		const val DEFAULT_PUNCH = 0.4

		private const val CEIL_DECAY_TAU = 2.5
		private const val FLOOR_RISE_TAU = 4.0
		private const val CEIL_RISE_TAU = 0.3
		private const val FLOOR_FALL_TAU = 0.3
		private const val MIN_SPAN = 0.06f

		/** Audio Bars' curve on its bar heights (`auto-range.ts:punchExponent`). */
		fun punchExponent(punch: Double): Double = 0.5 + punch.coerceIn(0.0, 1.0) * 2.5

		/** Band ride curve (`auto-range.ts:rideExponent`). */
		fun rideExponent(punch: Double): Double = 0.7 * (1.6 / 0.7).pow(punch.coerceIn(0.0, 1.0))

		/** Attack/release time constants in seconds (`auto-range.ts:followerTaus`). */
		fun followerTaus(smoothing: Double): Pair<Double, Double> {
			val s = smoothing.coerceIn(0.0, 1.0)
			val attack = if (s <= 0.5) 0.0 else 0.3 * ((s - 0.5) / 0.5).pow(2.0)
			val release = 0.03 * 30.0.pow(s)
			return attack to release
		}

		/** Iterative radix-2 Cooley-Tukey FFT in place. */
		internal fun fftInPlace(re: FloatArray, im: FloatArray) {
			val n = re.size
			var j = 0
			for (i in 1 until n) {
				var bit = n shr 1
				while ((j and bit) != 0) {
					j = j xor bit
					bit = bit shr 1
				}
				j = j xor bit
				if (i < j) {
					val tr = re[i]; re[i] = re[j]; re[j] = tr
					val ti = im[i]; im[i] = im[j]; im[j] = ti
				}
			}
			var len = 2
			while (len <= n) {
				val half = len shr 1
				val ang = -2.0 * PI / len
				val wLenRe = cos(ang).toFloat()
				val wLenIm = sin(ang).toFloat()
				var i = 0
				while (i < n) {
					var wRe = 1f
					var wIm = 0f
					for (k in 0 until half) {
						val uRe = re[i + k]
						val uIm = im[i + k]
						val vRe = re[i + k + half] * wRe - im[i + k + half] * wIm
						val vIm = re[i + k + half] * wIm + im[i + k + half] * wRe
						re[i + k] = uRe + vRe
						im[i + k] = uIm + vIm
						re[i + k + half] = uRe - vRe
						im[i + k + half] = uIm - vIm
						val nextRe = wRe * wLenRe - wIm * wLenIm
						wIm = wRe * wLenIm + wIm * wLenRe
						wRe = nextRe
					}
					i += len
				}
				len = len shl 1
			}
		}
	}
}
