package com.openmosh.engine

import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.PI
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sqrt

/** Floor/ceiling range for placing a band reading in 0..1. */
data class LevelRange(val floor: Float, val ceil: Float) {
	fun place(value: Float): Float {
		val span = ceil - floor
		if (span <= 1e-6f) return 0f
		return ((value - floor) / span).coerceIn(0f, 1f)
	}
}

/** Per-band whole-song profile for body level, transient hits, and dynamically computed ride ranges. */
class BandProfile internal constructor(
	val level: LevelRange,
	val hits: LevelRange,
	private val levels: FloatArray,
	private val hitLevels: FloatArray,
	private val loudIndices: IntArray,
) {
	private val rideCache = object : LinkedHashMap<Long, LevelRange>(16, 0.75f, true) {
		override fun removeEldestEntry(eldest: MutableMap.MutableEntry<Long, LevelRange>?): Boolean =
			size > MAX_RIDE_CACHE
	}

	/**
	 * Range of the smoothed band blend across loud parts for [smoothing] and [punch],
	 * mirroring `song-profile.ts:songRideRange`. Cached per quantized (smoothing, punch).
	 */
	fun rideRange(smoothing: Double, punch: Double): LevelRange {
		val qSmooth = (smoothing.coerceIn(0.0, 1.0) * 1000.0).roundToInt()
		val qPunch = (punch.coerceIn(0.0, 1.0) * 1000.0).roundToInt()
		val key = (qSmooth.toLong() shl 16) or (qPunch.toLong() and 0xFFFFL)
		synchronized(rideCache) {
			rideCache[key]?.let { return it }
		}
		val computed = computeRideRange(smoothing, punch)
		synchronized(rideCache) {
			rideCache[key] = computed
		}
		return computed
	}

	private fun computeRideRange(smoothing: Double, punch: Double): LevelRange {
		val count = levels.size
		val (attack, release) = AudioAnalyzer.followerTaus(smoothing)
		val upK = if (attack > 0.0) (1.0 - exp(-FRAME_DT / attack)).toFloat() else 1f
		val downK = (1.0 - exp(-FRAME_DT / release)).toFloat()
		val punchF = punch.coerceIn(0.0, 1.0).toFloat()
		val ride = FloatArray(count)
		var env = -1f
		for (i in 0 until count) {
			val body = level.place(levels[i])
			val hit = hits.place(hitLevels[i])
			val v = body + (hit - body) * punchF
			env = if (env < 0f) v else env + (v - env) * if (v >= env) upK else downK
			ride[i] = env
		}
		return SongProfileBuilder.rangeAt(
			SongProfileBuilder.gather(ride, loudIndices),
			RIDE_LO,
			RIDE_HI,
			maxSpan = 1f,
		)
	}

	private companion object {
		const val MAX_RIDE_CACHE = 16
		const val RIDE_LO = 0.05
		const val RIDE_HI = 0.97
		const val FRAME_DT = 1.0 / SongProfile.PROFILE_FPS
	}
}

/**
 * Whole-song level profile across the four analyzer bands, mirroring `src/lib/audio/song-profile.ts`.
 * Places each live moment against the song's own loud stretches so loud/compressed masters
 * keep dynamic headroom and quiet intros stay calm.
 */
class SongProfile(
	val bass: BandProfile,
	val mid: BandProfile,
	val high: BandProfile,
	val all: BandProfile,
) {
	companion object {
		const val PROFILE_FPS = 60
		const val BASS_MIN_HZ = 30f
		const val BASS_MAX_HZ = 200f
		const val MID_MIN_HZ = 200f
		const val MID_MAX_HZ = 2000f
		const val HIGH_MIN_HZ = 2000f
		const val HIGH_MAX_HZ = 12000f
		const val ALL_MIN_HZ = 30f
		const val ALL_MAX_HZ = 12000f

		internal const val HIT_FLOOR_FALL = 0.03
		internal const val HIT_FLOOR_RISE = 0.25

		private val DB_PER_BYTE = (AudioAnalyzer.SPECTRUM_MAX_DB - AudioAnalyzer.SPECTRUM_MIN_DB) / 255.0
		private val BYTE_POWER = DoubleArray(256) { b ->
			if (b == 0) 0.0 else 10.0.pow((b * DB_PER_BYTE) / 10.0)
		}

		fun powerToLevel(power: Double): Float {
			if (power <= 1.0) return 0f
			return min(1.0, (10.0 * log10(power)) / (DB_PER_BYTE * 255.0)).toFloat()
		}

		/** Inclusive FFT bin range covering [freqMin, freqMax], clamped to [0, binCount - 1]. */
		fun bandBins(
			binCount: Int,
			sampleRate: Int,
			fftSize: Int,
			freqMin: Float,
			freqMax: Float,
		): Pair<Int, Int> {
			val first = floor(freqMin.toDouble() / sampleRate * fftSize).toInt().coerceAtLeast(0)
			val last = ceil(freqMax.toDouble() / sampleRate * fftSize).toInt().coerceAtMost(binCount - 1)
			return first to last
		}

		/** Mean power over [first..last] mapped back onto the 0..1 spectrum byte scale. */
		fun bandLevel(bins: ByteArray, first: Int, last: Int): Float {
			if (first > last || bins.isEmpty()) return 0f
			var sum = 0.0
			for (i in first..last) {
				sum += BYTE_POWER[bins[i].toInt() and 0xff]
			}
			return powerToLevel(sum / (last - first + 1))
		}

		/**
		 * Excess power gained above each bin's recent floor over [first..last], on the 0..1 scale.
		 * [floors] holds per-bin power floors (initialized to -1.0) and carries over between frames.
		 */
		fun stepBandHits(
			bins: ByteArray,
			first: Int,
			last: Int,
			floors: DoubleArray,
			dt: Double,
		): Float {
			if (first > last || bins.isEmpty()) return 0f
			val fall = 1.0 - exp(-dt / HIT_FLOOR_FALL)
			val rise = 1.0 - exp(-dt / HIT_FLOOR_RISE)
			var sum = 0.0
			for (i in first..last) {
				val p = BYTE_POWER[bins[i].toInt() and 0xff]
				val j = i - first
				val floor = if (floors[j] < 0.0) p else floors[j]
				if (p > floor) sum += p - floor
				floors[j] = floor + (p - floor) * if (p < floor) fall else rise
			}
			return powerToLevel(sum / (last - first + 1))
		}
	}
}

/**
 * Shared Blackman-windowed FFT matching Web Audio's `AnalyserNode` (`1 / fftSize` normalization
 * onto `[SPECTRUM_MIN_DB, SPECTRUM_MAX_DB]`), used by both live analysis and offline song profiling.
 */
internal class SpectrumFft(val fftSize: Int) {
	val binCount = fftSize / 2
	private val window = FloatArray(fftSize) { i ->
		(0.42 - 0.5 * cos(2.0 * PI * i / fftSize) + 0.08 * cos(4.0 * PI * i / fftSize)).toFloat()
	}
	private val re = FloatArray(fftSize)
	private val im = FloatArray(fftSize)

	fun compute(ring: FloatArray, ringPos: Int, outBins: ByteArray) {
		val mask = fftSize - 1
		var r = ringPos
		for (i in 0 until fftSize) {
			re[i] = ring[r] * window[i]
			im[i] = 0f
			r = (r + 1) and mask
		}
		AudioAnalyzer.fftInPlace(re, im)

		val invN = 1f / fftSize
		val minDb = AudioAnalyzer.SPECTRUM_MIN_DB
		val rangeDb = AudioAnalyzer.SPECTRUM_MAX_DB - minDb
		for (k in 0 until binCount) {
			val mag = sqrt(re[k] * re[k] + im[k] * im[k]) * invN
			val db = if (mag > 1e-7f) 20f * log10(mag) else minDb
			val t = ((db - minDb) / rangeDb).coerceIn(0f, 1f)
			outBins[k] = (t * 255f + 0.5f).toInt().coerceIn(0, 255).toByte()
		}
	}
}

/**
 * Streaming whole-song analyzer: feed mono PCM in chunks via [pushMono] as a track decodes,
 * then call [build] to produce a [SongProfile] without holding the whole song's PCM in memory.
 */
class SongProfileBuilder(
	private val sampleRate: Int,
	private val fftSize: Int = AudioAnalyzer.DEFAULT_FFT_SIZE,
	private val maxFrames: Int = MAX_FRAMES,
) {
	private val fft = SpectrumFft(fftSize)
	private val ring = FloatArray(fftSize)
	private val bins = ByteArray(fft.binCount)
	private val hopSamples = max(1, (sampleRate.toDouble() / SongProfile.PROFILE_FPS).roundToInt())
	private var ringPos = 0
	private var samplesSeen = 0
	private var sinceLastHop = 0
	private var frameCount = 0

	private val bass = BandCollector(SongProfile.BASS_MIN_HZ, SongProfile.BASS_MAX_HZ)
	private val mid = BandCollector(SongProfile.MID_MIN_HZ, SongProfile.MID_MAX_HZ)
	private val high = BandCollector(SongProfile.HIGH_MIN_HZ, SongProfile.HIGH_MAX_HZ)
	private val all = BandCollector(SongProfile.ALL_MIN_HZ, SongProfile.ALL_MAX_HZ)

	val isFull: Boolean get() = frameCount >= maxFrames

	fun pushMono(samples: FloatArray, count: Int = samples.size) {
		val n = min(count, samples.size)
		val mask = fftSize - 1
		var i = 0
		while (i < n && frameCount < maxFrames) {
			ring[ringPos] = samples[i++]
			ringPos = (ringPos + 1) and mask
			if (samplesSeen < fftSize) samplesSeen++
			sinceLastHop++
			if (samplesSeen >= fftSize && sinceLastHop >= hopSamples) {
				sinceLastHop -= hopSamples
				analyzeFrame()
			}
		}
	}

	private fun analyzeFrame() {
		fft.compute(ring, ringPos, bins)
		var maxBin = 0
		for (k in bins.indices) {
			val v = bins[k].toInt() and 0xff
			if (v > maxBin) maxBin = v
		}
		if (maxBin < SILENT_BYTE) return
		bass.record(bins)
		mid.record(bins)
		high.record(bins)
		all.record(bins)
		frameCount++
	}

	fun build(): SongProfile? {
		if (frameCount == 0) return null
		return SongProfile(
			bass = bass.finish(frameCount),
			mid = mid.finish(frameCount),
			high = high.finish(frameCount),
			all = all.finish(frameCount),
		)
	}

	private inner class BandCollector(loHz: Float, hiHz: Float) {
		private val first: Int
		private val last: Int
		private val hitFloors: DoubleArray
		private var levels = FloatArray(1024)
		private var hitLevels = FloatArray(1024)
		private var size = 0

		init {
			val (f, l) = SongProfile.bandBins(fft.binCount, sampleRate, fftSize, loHz, hiHz)
			first = f
			last = l
			hitFloors = DoubleArray(max(0, l - f + 1)) { -1.0 }
		}

		fun record(bins: ByteArray) {
			if (size >= levels.size) {
				val nextCap = levels.size * 2
				levels = levels.copyOf(nextCap)
				hitLevels = hitLevels.copyOf(nextCap)
			}
			levels[size] = SongProfile.bandLevel(bins, first, last)
			hitLevels[size] = SongProfile.stepBandHits(bins, first, last, hitFloors, FRAME_DT)
			size++
		}

		fun finish(count: Int): BandProfile {
			val stretchCount = (count + STRETCH - 1) / STRETCH
			val stretches = FloatArray(stretchCount)
			for (s in 0 until stretchCount) {
				val start = s * STRETCH
				val end = min(count, start + STRETCH)
				var sum = 0f
				for (i in start until end) sum += levels[i]
				stretches[s] = sum / (end - start)
			}
			val cut = if (stretchCount > 0) {
				val sorted = stretches.copyOf().also { it.sort() }
				sorted[((stretchCount - 1) * LOUD_STRETCH_RANK).toInt().coerceIn(0, stretchCount - 1)]
			} else {
				0f
			}
			var loudCount = 0
			for (s in 0 until stretchCount) {
				if (stretches[s] < cut) continue
				loudCount += min(count, (s + 1) * STRETCH) - s * STRETCH
			}
			val loudIndices = IntArray(loudCount)
			var pos = 0
			for (s in 0 until stretchCount) {
				if (stretches[s] < cut) continue
				val end = min(count, (s + 1) * STRETCH)
				for (i in s * STRETCH until end) loudIndices[pos++] = i
			}

			val trimmedLevels = levels.copyOf(count)
			val trimmedHits = hitLevels.copyOf(count)
			val levelRange = rangeAt(gather(trimmedLevels, loudIndices), LEVEL_LO, LEVEL_HI, MAX_LEVEL_SPAN)
			val hitsRange = rangeAt(gather(trimmedHits, loudIndices), HIT_LO, HIT_HI, MAX_LEVEL_SPAN)
			return BandProfile(
				level = levelRange,
				hits = hitsRange,
				levels = trimmedLevels,
				hitLevels = trimmedHits,
				loudIndices = loudIndices,
			)
		}
	}

	internal companion object {
		const val SILENT_BYTE = 12
		const val STRETCH = 2 * SongProfile.PROFILE_FPS
		const val LOUD_STRETCH_RANK = 0.6
		const val LEVEL_LO = 0.10
		const val LEVEL_HI = 0.97
		const val HIT_LO = 0.50
		const val HIT_HI = 0.97
		const val MIN_SPAN = 0.03f
		const val MAX_LEVEL_SPAN_DB = 24f
		const val MAX_FRAMES = SongProfile.PROFILE_FPS * 600 // 10 minutes cap
		const val FRAME_DT = 1.0 / SongProfile.PROFILE_FPS
		val MAX_LEVEL_SPAN = MAX_LEVEL_SPAN_DB / (AudioAnalyzer.SPECTRUM_MAX_DB - AudioAnalyzer.SPECTRUM_MIN_DB)

		fun gather(values: FloatArray, indices: IntArray): FloatArray =
			FloatArray(indices.size) { i -> values[indices[i]] }

		fun rangeAt(values: FloatArray, lo: Double, hi: Double, maxSpan: Float): LevelRange {
			val n = values.size
			if (n == 0) return LevelRange(-MIN_SPAN, 0f)
			values.sort()
			val hiIdx = ((n - 1) * hi).toInt().coerceIn(0, n - 1)
			val loIdx = ((n - 1) * lo).toInt().coerceIn(0, hiIdx)
			val ceil = values[hiIdx]
			val loVal = values[loIdx]
			val floor = max(loVal, ceil - maxSpan)
			return LevelRange(floor = min(floor, ceil - MIN_SPAN), ceil = ceil)
		}
	}
}
