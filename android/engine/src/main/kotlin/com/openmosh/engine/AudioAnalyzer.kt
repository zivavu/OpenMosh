package com.openmosh.engine

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin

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
 * (`offline-audio.ts`, `auto-range.ts`, `song-profile.ts`). Call [pushPcm] from the audio
 * thread and [stepSnapshot] from the GL thread.
 */
class AudioAnalyzer(private val fftSize: Int = DEFAULT_FFT_SIZE) {
	init {
		require(fftSize > 0 && (fftSize and (fftSize - 1)) == 0) { "fftSize must be a power of 2" }
	}

	private val lock = Any()
	private val fft = SpectrumFft(fftSize)
	private val binCount = fft.binCount
	private val ring = FloatArray(fftSize)
	private var ringPos = 0
	private var samplesSeen = 0
	private var sampleRate = 44100
	private val latestBins = ByteArray(binCount)
	private val outBins = ByteArray(binCount)
	private var hasSignal = false
	private var songProfile: SongProfile? = null

	private val bassBand = BandTracker(SongProfile.BASS_MIN_HZ, SongProfile.BASS_MAX_HZ)
	private val midBand = BandTracker(SongProfile.MID_MIN_HZ, SongProfile.MID_MAX_HZ)
	private val highBand = BandTracker(SongProfile.HIGH_MIN_HZ, SongProfile.HIGH_MAX_HZ)
	private val allBand = BandTracker(SongProfile.ALL_MIN_HZ, SongProfile.ALL_MAX_HZ)

	/** Sets or clears the whole-song profile; kept across [reset] for pauses and restarts. */
	fun setSongProfile(profile: SongProfile?) {
		synchronized(lock) {
			songProfile = profile
		}
	}

	fun reset() {
		synchronized(lock) {
			ring.fill(0f)
			ringPos = 0
			samplesSeen = 0
			latestBins.fill(0)
			hasSignal = false
			bassBand.reset()
			midBand.reset()
			highBand.reset()
			allBand.reset()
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
				fft.compute(ring, ringPos, latestBins)
				hasSignal = true
			}
		}
	}

	/** Advances band envelopes by [dt] seconds and returns a snapshot safe to read on the GL thread. */
	fun stepSnapshot(
		dt: Double,
		active: Boolean,
		smoothing: Double = DEFAULT_SMOOTHING,
		punch: Double = DEFAULT_PUNCH,
	): AudioSnapshot {
		synchronized(lock) {
			val sr = sampleRate
			val step = dt.coerceIn(0.0, 0.25)
			if (!active || !hasSignal) {
				val levels = AudioLevels(
					bass = bassBand.decay(step, smoothing, punch),
					mid = midBand.decay(step, smoothing, punch),
					high = highBand.decay(step, smoothing, punch),
					all = allBand.decay(step, smoothing, punch),
				)
				return AudioSnapshot(bins = null, sampleRate = sr, levels = levels, active = active)
			}
			latestBins.copyInto(outBins)
			val profile = songProfile
			val levels = AudioLevels(
				bass = bassBand.step(outBins, sr, fftSize, step, smoothing, punch, profile?.bass),
				mid = midBand.step(outBins, sr, fftSize, step, smoothing, punch, profile?.mid),
				high = highBand.step(outBins, sr, fftSize, step, smoothing, punch, profile?.high),
				all = allBand.step(outBins, sr, fftSize, step, smoothing, punch, profile?.all),
			)
			return AudioSnapshot(bins = outBins.copyOf(), sampleRate = sr, levels = levels, active = true)
		}
	}

	private class BandTracker(private val loHz: Float, private val hiHz: Float) {
		private var hitFloors = DoubleArray(0)
		private val levelAuto = RollingRange()
		private val hitsAuto = RollingRange()
		private val rideAuto = RollingRange(
			minSpan = MIN_RIDE_SPAN,
			confidenceSpan = RIDE_CONFIDENCE_SPAN,
			seedHalfSpan = 0f,
		)
		private var smoothed = 0f

		fun reset() {
			hitFloors.fill(-1.0)
			levelAuto.reset()
			hitsAuto.reset()
			rideAuto.reset()
			smoothed = 0f
		}

		fun decay(dt: Double, smoothing: Double, punch: Double): Float {
			smoothed = follow(smoothed, 0f, dt, smoothing)
			return smoothed.toDouble().pow(rideExponent(punch)).toFloat().coerceIn(0f, 1f)
		}

		fun step(
			bins: ByteArray,
			sampleRate: Int,
			fftSize: Int,
			dt: Double,
			smoothing: Double,
			punch: Double,
			profile: BandProfile?,
		): Float {
			val (first, last) = SongProfile.bandBins(bins.size, sampleRate, fftSize, loHz, hiHz)
			val width = max(0, last - first + 1)
			if (hitFloors.size != width) {
				hitFloors = DoubleArray(width) { -1.0 }
			}
			val rawLevel = SongProfile.bandLevel(bins, first, last)
			val rawHits = SongProfile.stepBandHits(bins, first, last, hitFloors, dt)
			val punchF = punch.coerceIn(0.0, 1.0).toFloat()

			val ranged = if (profile != null) {
				val body = profile.level.place(rawLevel)
				val hit = profile.hits.place(rawHits)
				val blend = body + (hit - body) * punchF
				smoothed = follow(smoothed, blend, dt, smoothing)
				profile.rideRange(smoothing, punch).place(smoothed)
			} else {
				val body = levelAuto.step(rawLevel, dt)
				val hit = hitsAuto.step(rawHits, dt)
				val blend = body + (hit - body) * punchF
				smoothed = follow(smoothed, blend, dt, smoothing)
				rideAuto.step(smoothed, dt)
			}
			return ranged.toDouble().pow(rideExponent(punch)).toFloat().coerceIn(0f, 1f)
		}

		private fun follow(current: Float, target: Float, dt: Double, smoothing: Double): Float {
			if (dt <= 0.0) return target
			val (attack, release) = followerTaus(smoothing)
			return if (target >= current) {
				if (attack <= 0.0) target else approach(current, target, attack, dt)
			} else {
				approach(current, target, release, dt)
			}
		}
	}

	private class RollingRange(
		private val minSpan: Float = MIN_SPAN,
		private val confidenceSpan: Float = minSpan,
		private val seedHalfSpan: Float = minSpan / 2f,
	) {
		private var floor = 0f
		private var ceil = minSpan
		private var initialized = false

		fun reset() {
			floor = 0f
			ceil = minSpan
			initialized = false
		}

		fun step(level: Float, dt: Double): Float {
			if (!initialized) {
				floor = level - seedHalfSpan
				ceil = level + seedHalfSpan
				initialized = true
			} else if (dt > 0.0) {
				ceil = approach(ceil, level, if (level > ceil) CEIL_RISE_TAU else CEIL_DECAY_TAU, dt)
				floor = approach(floor, level, if (level < floor) FLOOR_FALL_TAU else FLOOR_RISE_TAU, dt)
			}
			val span = ceil - floor
			val pos = ((level - floor) / max(span, minSpan)).coerceIn(0f, 1f)
			val confidence = (span / confidenceSpan).coerceIn(0f, 1f)
			return pos * confidence + level.coerceIn(0f, 1f) * (1f - confidence)
		}
	}

	companion object {
		const val DEFAULT_FFT_SIZE = 1024
		const val SPECTRUM_MIN_DB = -100f
		const val SPECTRUM_MAX_DB = -10f
		const val DEFAULT_SMOOTHING = 0.32
		const val DEFAULT_PUNCH = 0.65

		private const val CEIL_DECAY_TAU = 2.5
		private const val FLOOR_RISE_TAU = 4.0
		private const val CEIL_RISE_TAU = 0.3
		private const val FLOOR_FALL_TAU = 0.3
		private const val MIN_SPAN = 0.06f
		private const val MIN_RIDE_SPAN = 0.35f
		private const val RIDE_CONFIDENCE_SPAN = 0.15f

		private fun approach(current: Float, target: Float, tau: Double, dt: Double): Float =
			(current + (target - current) * (1.0 - exp(-dt / tau))).toFloat()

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
