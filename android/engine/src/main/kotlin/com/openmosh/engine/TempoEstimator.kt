package com.openmosh.engine

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.ln1p
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.round
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

/** Estimated tempo and beat-grid phase (`src/lib/audio/tempo.ts`). */
data class TempoEstimate(
	val bpm: Double,
	/** Seconds from track start to the first beat (0..60/bpm). */
	val offsetSeconds: Double,
)

/**
 * Pure-Kotlin port of `src/lib/audio/tempo.ts`: computes spectral-flux onset envelopes,
 * autocorrelation tempo candidates folded into [90, 180) BPM, whole-excerpt beat-grid
 * refinement to 0.01 BPM, and kick-weighted phase disambiguation.
 */
object TempoEstimator {
	private const val OCTAVE_LOW = 90.0
	private const val FRAMES_PER_SECOND = 100
	private const val MAX_ONSET_FLATNESS = 0.12

	/** Estimates BPM and beat offset from mono float PCM in [-1, 1], or null if no clear beat exists. */
	fun estimate(samples: FloatArray, sampleRate: Int): TempoEstimate? {
		if (sampleRate <= 0 || samples.size < sampleRate) return null
		val (env, low) = onsetEnvelopes(samples, sampleRate)
		if (env.size < FRAMES_PER_SECOND || !hasOnsets(env)) return null

		val fps = FRAMES_PER_SECOND.toDouble()
		val maxLag = min(env.size - 1, ceil(fps * 60.0 * 4.0 / OCTAVE_LOW).toInt())
		if (maxLag < 4) return null
		val acf = autocorrelate(env, maxLag)

		fun score(bpm: Double): Double {
			val p = fps * 60.0 / bpm
			return sampleAt(acf, p) +
				0.5 * sampleAt(acf, 2.0 * p) +
				0.25 * sampleAt(acf, 4.0 * p) +
				0.5 * sampleAt(acf, p / 2.0)
		}

		var best = OCTAVE_LOW
		var bestScore = Double.NEGATIVE_INFINITY
		var cand = OCTAVE_LOW
		while (cand < OCTAVE_LOW * 2.0) {
			val s = score(cand)
			if (s > bestScore) {
				bestScore = s
				best = cand
			}
			cand += 0.1
		}
		if (!(bestScore > 0.0)) return null

		val envMean = meanOf(env)
		val loBpm = best * 0.98
		val hiBpm = best * 1.02
		val coarseStep = 0.08
		val coarse = ArrayList<GridCandidate>()
		var b = loBpm
		while (b <= hiBpm + 1e-9) {
			val f = gridFit(env, fps * 60.0 / b, envMean)
			coarse += GridCandidate(b, f.score, f.phase)
			b += coarseStep
		}
		coarse.sortByDescending { it.score }
		val seeds = ArrayList<Double>(4)
		seeds += best
		for (c in coarse) {
			if (seeds.size >= 4) break
			if (seeds.all { abs(it - c.bpm) >= coarseStep * 1.5 }) seeds += c.bpm
		}

		var fit = gridFit(env, fps * 60.0 / best, envMean)
		var refined = best
		for (seed in seeds) {
			val start = max(loBpm, seed - coarseStep * 1.5)
			val end = min(hiBpm, seed + coarseStep * 1.5)
			var cur = start
			while (cur <= end + 1e-9) {
				val f = gridFit(env, fps * 60.0 / cur, envMean)
				if (f.score > fit.score) {
					fit = f
					refined = cur
				}
				cur += 0.01
			}
		}

		// Disambiguate on-beat vs off-beat using low-frequency (kick) flux.
		val period = fps * 60.0 / refined
		var phase = fit.phase
		val offbeat = (phase + period / 2.0) % period
		if (gridSum(low, period, offbeat) > gridSum(low, period, phase)) phase = offbeat

		val beat = 60.0 / refined
		val offset = (phase / fps + frameSize(sampleRate) / 2.0 / sampleRate) % beat
		return TempoEstimate(bpm = refined, offsetSeconds = if (offset < 0.0) offset + beat else offset)
	}

	private data class GridCandidate(val bpm: Double, val score: Double, val phase: Double)
	private data class GridResult(val score: Double, val phase: Double)

	private fun frameSize(sampleRate: Int): Int {
		val exp = round(ln(sampleRate * 0.046) / LN2).toInt().coerceIn(7, 13)
		return 1 shl exp
	}

	private fun onsetEnvelopes(samples: FloatArray, sampleRate: Int): Pair<DoubleArray, DoubleArray> {
		val hop = sampleRate.toDouble() / FRAMES_PER_SECOND
		val frame = frameSize(sampleRate)
		val half = frame shr 1
		val quarter = half shr 1
		val count = max(0, floor((samples.size - frame) / hop).toInt() + 1)
		if (count <= 0) return DoubleArray(0) to DoubleArray(0)
		val bins = min(half, round(11000.0 * frame / sampleRate).toInt())
		val lowBins = max(2, round(150.0 * frame / sampleRate).toInt())
		val window = DoubleArray(frame) { i -> 0.5 - 0.5 * cos(2.0 * PI * i / frame) }

		val re = DoubleArray(half)
		val im = DoubleArray(half)
		val plan = FftPlan(half)
		var prev = DoubleArray(bins)
		var cur = DoubleArray(bins)
		val full = DoubleArray(count)
		val low = DoubleArray(count)

		for (f in 0 until count) {
			val start = round(f * hop).toInt()
			for (i in 0 until half) {
				val j = i shl 1
				re[i] = samples[start + j] * window[j]
				im[i] = samples[start + j + 1] * window[j + 1]
			}
			plan.fft(re, im, inverse = false)
			for (k in 1..quarter) {
				val kp = half - k
				val zrk = re[k]
				val zik = im[k]
				val zrp = re[kp]
				val zip = im[kp]
				val er = 0.5 * (zrk + zrp)
				val ei = 0.5 * (zik - zip)
				val or = 0.5 * (zik + zip)
				val oi = -0.5 * (zrk - zrp)
				val wr = plan.rRe[k]
				val wi = plan.rIm[k]
				val tr = wr * or - wi * oi
				val ti = wr * oi + wi * or
				if (k < bins) {
					val xr = er + tr
					val xi = ei + ti
					cur[k] = ln1p(100.0 * sqrt(xr * xr + xi * xi))
				}
				if (kp < bins && kp != k) {
					val xr = er - tr
					val xi = ti - ei
					cur[kp] = ln1p(100.0 * sqrt(xr * xr + xi * xi))
				}
			}
			var sum = 0.0
			var lowSum = 0.0
			if (f > 0) {
				for (k in 1 until bins) {
					val diff = cur[k] - prev[k]
					if (diff > 0.0) {
						sum += diff
						if (k <= lowBins) lowSum += diff
					}
				}
			}
			full[f] = sum
			low[f] = lowSum
			val tmp = prev
			prev = cur
			cur = tmp
		}
		return detrend(full) to detrend(low)
	}

	private fun detrend(flux: DoubleArray): DoubleArray {
		val count = flux.size
		val half = (FRAMES_PER_SECOND * 0.25).roundToInt()
		val out = DoubleArray(count)
		var acc = 0.0
		for (i in 0 until min(count, half)) acc += flux[i]
		for (i in 0 until count) {
			if (i + half < count) acc += flux[i + half]
			if (i - half - 1 >= 0) acc -= flux[i - half - 1]
			val n = min(count - 1, i + half) - max(0, i - half) + 1
			out[i] = max(0.0, flux[i] - acc / n)
		}
		return out
	}

	private fun autocorrelate(x: DoubleArray, maxLag: Int): DoubleArray {
		var n = 1
		while (n < x.size * 2) n = n shl 1
		val re = DoubleArray(n)
		val im = DoubleArray(n)
		x.copyInto(re)
		val plan = FftPlan(n)
		plan.fft(re, im, inverse = false)
		for (i in 0 until n) {
			re[i] = re[i] * re[i] + im[i] * im[i]
			im[i] = 0.0
		}
		plan.fft(re, im, inverse = true)
		val out = DoubleArray(maxLag + 1)
		val zero = (re[0] / x.size).let { if (it == 0.0) 1.0 else it }
		val limit = min(maxLag, x.size - 1)
		for (lag in 0..limit) {
			out[lag] = re[lag] / (x.size - lag) / zero
		}
		return out
	}

	private fun hasOnsets(env: DoubleArray): Boolean {
		var peak = 0.0
		for (v in env) if (v > peak) peak = v
		if (!(peak > 0.0)) return false
		val cutoff = peak * MAX_ONSET_FLATNESS
		val target = floor(env.size * 0.75).toInt()
		var below = 0
		for (v in env) {
			if (v <= cutoff && ++below > target) return true
		}
		return false
	}

	private fun sampleAt(a: DoubleArray, pos: Double): Double {
		val i = floor(pos).toInt()
		if (i < 0 || i + 1 >= a.size) return 0.0
		val t = pos - i
		return a[i] * (1.0 - t) + a[i + 1] * t
	}

	private fun meanOf(env: DoubleArray): Double {
		var sum = 0.0
		for (v in env) sum += v
		return sum / max(1, env.size)
	}

	private fun gridSum(env: DoubleArray, period: Double, phase: Double): Double {
		var sum = 0.0
		val limit = env.size - 1
		var t = phase
		while (t < limit) {
			val i = t.toInt()
			val f = t - i
			sum += env[i] + (env[i + 1] - env[i]) * f
			t += period
		}
		return sum
	}

	private fun gridFit(env: DoubleArray, period: Double, mean: Double): GridResult {
		val invMean = 1.0 / if (mean == 0.0) 1.0 else mean
		val limit = env.size - 1
		var bestScore = 0.0
		var bestPhase = 0.0
		var p = 0.0
		while (p < period) {
			var sum = 0.0
			var n = 0
			var t = p
			while (t < limit) {
				val i = t.toInt()
				val f = t - i
				sum += env[i] + (env[i + 1] - env[i]) * f
				t += period
				n++
			}
			val s = (sum / max(1, n)) * invMean
			if (s > bestScore) {
				bestScore = s
				bestPhase = p
			}
			p += 0.5
		}
		return GridResult(bestScore, bestPhase)
	}

	private class FftPlan(val n: Int) {
		val bitRev = IntArray(n)
		val wRe = DoubleArray(n - 1)
		val wIm = DoubleArray(n - 1)
		val rRe = DoubleArray(n)
		val rIm = DoubleArray(n)

		init {
			var j = 0
			for (i in 1 until n) {
				var bit = n shr 1
				while ((j and bit) != 0) {
					j = j xor bit
					bit = bit shr 1
				}
				j = j xor bit
				bitRev[i] = j
			}
			var idx = 0
			var len = 2
			while (len <= n) {
				val angle = -2.0 * PI / len
				val half = len shr 1
				for (k in 0 until half) {
					wRe[idx] = cos(angle * k)
					wIm[idx] = sin(angle * k)
					idx++
				}
				len = len shl 1
			}
			val rAngle = -PI / n
			for (k in 0 until n) {
				rRe[k] = cos(rAngle * k)
				rIm[k] = sin(rAngle * k)
			}
		}

		fun fft(re: DoubleArray, im: DoubleArray, inverse: Boolean) {
			for (i in 1 until n) {
				val j = bitRev[i]
				if (i < j) {
					val tr = re[i]; re[i] = re[j]; re[j] = tr
					val ti = im[i]; im[i] = im[j]; im[j] = ti
				}
			}
			var stageBase = 0
			var len = 2
			while (len <= n) {
				val half = len shr 1
				var i = 0
				while (i < n) {
					for (k in 0 until half) {
						val a = i + k
						val b = a + half
						val cr = wRe[stageBase + k]
						val ci = if (inverse) -wIm[stageBase + k] else wIm[stageBase + k]
						val br = re[b]
						val bi = im[b]
						val vr = br * cr - bi * ci
						val vi = br * ci + bi * cr
						re[b] = re[a] - vr
						im[b] = im[a] - vi
						re[a] += vr
						im[a] += vi
					}
					i += len
				}
				stageBase += half
				len = len shl 1
			}
		}
	}

	private val LN2 = ln(2.0)
}

/** Tap-tempo helpers mirroring `src/lib/audio/tap-tempo.ts`. */
object TapTempo {
	const val MIN_BPM = 20.0
	const val MAX_BPM = 300.0
	const val TAPS_KEPT = 8

	fun clampBpm(bpm: Double): Double = bpm.coerceIn(MIN_BPM, MAX_BPM)

	fun tappedBpm(timesMs: List<Double>): Double? {
		if (timesMs.size < 2) return null
		val span = timesMs.last() - timesMs.first()
		if (!(span > 0.0)) return null
		val avgMs = span / (timesMs.size - 1)
		return clampBpm(round(60_000.0 / avgMs * 2.0) / 2.0)
	}

	fun tappedBeatOffset(songTimesSec: List<Double>, bpm: Double): Double? {
		if (songTimesSec.isEmpty() || !(bpm > 0.0)) return null
		val beat = 60.0 / bpm
		var x = 0.0
		var y = 0.0
		for (t in songTimesSec) {
			val angle = 2.0 * PI * t / beat
			x += cos(angle)
			y += sin(angle)
		}
		return wrapInBeat(atan2(y, x) / (2.0 * PI) * beat, beat)
	}

	fun scaledBpm(bpm: Double, factor: Double): Double =
		clampBpm(round(bpm * factor * 2.0) / 2.0)

	private fun wrapInBeat(t: Double, beat: Double): Double {
		val ms = round((((t % beat) + beat) % beat) * 1000.0) / 1000.0
		return if (ms >= beat) 0.0 else ms
	}
}
