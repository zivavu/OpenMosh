package com.openmosh.engine

import kotlin.math.ceil
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt

/**
 * Turns FFT bins into Audio Bars heights + falling peak caps (interleaved RG8 bytes),
 * mirroring the web's `src/lib/audio/spectrum-bars.ts`.
 */
class SpectrumBars {
	private var count = 0
	private var ceilDb = CEIL_START_DB
	private var bandCeil = FloatArray(0)
	private var target = FloatArray(0)
	private var level = FloatArray(0)
	private var velocity = FloatArray(0)
	private var peak = FloatArray(0)
	private var peakVelocity = FloatArray(0)
	private var peakHold = FloatArray(0)
	private var out = ByteArray(0)

	private var layoutBars = -1
	private var layoutBins = -1
	private var layoutRate = -1
	private var i0 = IntArray(0)
	private var i1 = IntArray(0)
	private var frac = FloatArray(0)
	private var kStart = IntArray(0)
	private var kEnd = IntArray(0)
	private var tiltDb = FloatArray(0)

	fun reset() {
		ceilDb = CEIL_START_DB
		bandCeil.fill(CEIL_START_DB)
		target.fill(0f)
		level.fill(0f)
		velocity.fill(0f)
		peak.fill(0f)
		peakVelocity.fill(0f)
		peakHold.fill(0f)
		out.fill(0)
	}

	/** Steps bars by [dt] seconds and returns interleaved (level, peak) bytes, 2 per bar. */
	fun step(
		bins: ByteArray?,
		sampleRate: Int,
		dt: Double,
		barCount: Int,
		smoothing: Double,
	): ByteArray {
		val bars = barCount.coerceIn(1, 128)
		ensureState(bars)
		val step = dt.coerceIn(0.0, 0.25).toFloat()
		target.fill(0f)

		if (bins != null && bins.size > 1 && sampleRate > 0) {
			ensureLayout(bars, bins.size, sampleRate)
			var loudest = Float.NEGATIVE_INFINITY
			for (b in 0 until bars) {
				val db = readBandDb(bins, b)
				target[b] = db
				if (db > loudest) loudest = db
			}
			val tau = if (loudest > ceilDb) CEIL_RISE_TAU else CEIL_FALL_TAU
			ceilDb += (loudest - ceilDb) * (1f - exp(-step / tau))
			val riseK = 1f - exp(-step / CEIL_RISE_TAU)
			val fallK = 1f - exp(-step / CEIL_FALL_TAU)
			for (b in 0 until bars) {
				val db = target[b]
				val bc = bandCeil[b]
				bandCeil[b] = bc + (db - bc) * if (db > bc) riseK else fallK
				val top = topOf(ceilDb, bandCeil[b])
				target[b] = ((db - (top - RANGE_DB)) / RANGE_DB).coerceIn(0f, 1f)
			}
		}

		val s = smoothing.coerceIn(0.0, 1.0).toFloat()
		val attack = 0.1f * s * s
		val attackK = if (attack > 0f) 1f - exp(-step / attack) else 1f
		val fall = 0.15f + s * s * 0.95f
		val gravity = 2f / (fall * fall)

		for (b in 0 until bars) {
			if (target[b] >= level[b]) {
				level[b] += (target[b] - level[b]) * attackK
				velocity[b] = 0f
			} else {
				velocity[b] += gravity * step
				level[b] = max(target[b], level[b] - velocity[b] * step)
			}

			if (level[b] >= peak[b]) {
				peak[b] = level[b]
				peakVelocity[b] = 0f
				peakHold[b] = PEAK_HOLD
			} else if (peakHold[b] > 0f) {
				peakHold[b] -= step
			} else {
				peakVelocity[b] += PEAK_GRAVITY * step
				peak[b] = max(level[b], peak[b] - peakVelocity[b] * step)
			}

			out[b * 2] = (level[b] * 255f).roundToInt().coerceIn(0, 255).toByte()
			out[b * 2 + 1] = (peak[b] * 255f).roundToInt().coerceIn(0, 255).toByte()
		}
		return out
	}

	private fun ensureState(bars: Int) {
		if (count == bars) return
		count = bars
		ceilDb = CEIL_START_DB
		bandCeil = FloatArray(bars) { CEIL_START_DB }
		target = FloatArray(bars)
		level = FloatArray(bars)
		velocity = FloatArray(bars)
		peak = FloatArray(bars)
		peakVelocity = FloatArray(bars)
		peakHold = FloatArray(bars)
		out = ByteArray(bars * 2)
	}

	private fun ensureLayout(bars: Int, binCount: Int, sampleRate: Int) {
		if (bars == layoutBars && binCount == layoutBins && sampleRate == layoutRate) return
		layoutBars = bars
		layoutBins = binCount
		layoutRate = sampleRate
		i0 = IntArray(bars)
		i1 = IntArray(bars)
		frac = FloatArray(bars)
		kStart = IntArray(bars)
		kEnd = IntArray(bars)
		tiltDb = FloatArray(bars)

		val loScale = ln(1.0 + FREQ_MIN / SCALE_KNEE)
		val hiScale = ln(1.0 + FREQ_MAX / SCALE_KNEE)
		val edges = FloatArray(bars + 1) { i ->
			(SCALE_KNEE * (exp(loScale + (hiScale - loScale) * i / bars) - 1.0)).toFloat()
		}
		val binHz = sampleRate / 2f / binCount
		val last = binCount - 1
		for (b in 0 until bars) {
			val lo = edges[b]
			val hi = edges[b + 1]
			val centre = sqrt(lo * hi)
			val x = min(centre / binHz, last.toFloat())
			val idx0 = floor(x).toInt()
			i0[b] = idx0
			i1[b] = min(idx0 + 1, last)
			frac[b] = x - idx0
			kStart[b] = ceil(lo / binHz).toInt().coerceIn(0, last)
			kEnd[b] = min(floor(hi / binHz).toInt(), last)
			tiltDb[b] = (TILT_DB_PER_OCTAVE * (ln(centre / TILT_PIVOT) / LN2)).toFloat()
		}
	}

	private fun readBandDb(bins: ByteArray, b: Int): Float {
		val t = frac[b]
		val b0 = bins[i0[b]].toInt() and 0xff
		val b1 = bins[i1[b]].toInt() and 0xff
		var byte = b0 * (1f - t) + b1 * t
		val end = kEnd[b]
		for (k in kStart[b]..end) {
			val v = (bins[k].toInt() and 0xff).toFloat()
			if (v > byte) byte = v
		}
		return AudioAnalyzer.SPECTRUM_MIN_DB + byte * DB_SCALE + tiltDb[b]
	}

	private fun topOf(ceil: Float, own: Float): Float {
		val shared = max(ceil, MIN_CEIL_DB)
		return shared + (max(own, MIN_CEIL_DB) - shared) * BAND_CONTRAST
	}

	private companion object {
		const val FREQ_MIN = 30.0
		const val FREQ_MAX = 16000.0
		const val SCALE_KNEE = 50.0
		const val TILT_DB_PER_OCTAVE = 3.0
		const val TILT_PIVOT = 1000.0
		const val RANGE_DB = 36f
		const val BAND_CONTRAST = 0.5f
		const val CEIL_START_DB = -24f
		const val CEIL_RISE_TAU = 1f
		const val CEIL_FALL_TAU = 60f
		const val MIN_CEIL_DB = -30f
		const val PEAK_HOLD = 0.35f
		const val PEAK_GRAVITY = 2.5f
		const val DB_SCALE = (AudioAnalyzer.SPECTRUM_MAX_DB - AudioAnalyzer.SPECTRUM_MIN_DB) / 255f
		val LN2 = ln(2.0)
	}
}
