package com.openmosh.engine

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.min
import kotlin.math.round
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.random.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TempoEstimatorTest {
	/** Kicks on the beat, quieter hats on the off-beat, matching `tempo.test.ts`. */
	private fun beatTrack(bpm: Double, sampleRate: Int, seconds: Int, offset: Double): FloatArray {
		val out = FloatArray(seconds * sampleRate)
		val beat = 60.0 / bpm
		fun hit(at: Double, freq: Double, gain: Double) {
			val start = (at * sampleRate).roundToInt()
			val length = (0.08 * sampleRate).roundToInt()
			for (i in 0 until length) {
				if (start + i >= out.size) break
				val t = i.toDouble() / sampleRate
				out[start + i] += (gain * exp(-t * 40.0) * sin(2.0 * PI * freq * t)).toFloat()
			}
		}
		var t = offset
		while (t < seconds) {
			hit(t, 60.0, 0.8)
			hit(t + beat / 2.0, 8000.0, 0.3)
			t += beat
		}
		return out
	}

	@Test
	fun findsExactTempoAndBeatOffset() {
		val cases = listOf(
			128.0 to 44100,
			174.0 to 48000,
			95.0 to 44100,
			140.5 to 22050,
		)
		val offset = 0.23
		for ((bpm, rate) in cases) {
			val result = TempoEstimator.estimate(beatTrack(bpm, rate, 30, offset), rate)
			assertNotNull("$bpm BPM @ $rate Hz", result)
			result!!
			assertTrue("got ${result.bpm}, expected $bpm", abs(result.bpm - bpm) < 0.15)
			val beat = 60.0 / bpm
			val gap = abs(result.offsetSeconds - (offset % beat))
			assertTrue("offset gap $gap for $bpm BPM", min(gap, beat - gap) < 0.03)
		}
	}

	@Test
	fun foldsTemposIntoOctave() {
		val fast = TempoEstimator.estimate(beatTrack(200.0, 22050, 25, 0.0), 22050)
		assertNotNull(fast)
		assertEquals(100.0, round(fast!!.bpm), 1e-6)

		val slow = TempoEstimator.estimate(beatTrack(70.0, 22050, 25, 0.0), 22050)
		assertNotNull(slow)
		assertEquals(140.0, round(slow!!.bpm), 1e-6)
	}

	@Test
	fun returnsNullForSilenceToneOrHiss() {
		assertNull(TempoEstimator.estimate(FloatArray(44100 * 5), 44100))
		assertNull(TempoEstimator.estimate(FloatArray(1000), 44100))
		val rate = 22050
		val tone = FloatArray(rate * 10) { i -> (0.5 * sin(2.0 * PI * 440.0 * i / rate)).toFloat() }
		assertNull(TempoEstimator.estimate(tone, rate))
		val rng = Random(42)
		val hiss = FloatArray(rate * 10) { (rng.nextDouble() - 0.5).toFloat() * 0.5f }
		assertNull(TempoEstimator.estimate(hiss, rate))
	}

	@Test
	fun tapTempoMeasuresBpmOffsetAndScaling() {
		// 120 BPM = 500 ms per beat
		val taps = listOf(1000.0, 1500.0, 2000.0, 2500.0)
		assertEquals(120.0, TapTempo.tappedBpm(taps)!!, 1e-6)
		assertEquals(60.0, TapTempo.scaledBpm(120.0, 0.5), 1e-6)
		assertEquals(240.0, TapTempo.scaledBpm(120.0, 2.0), 1e-6)
		val offset = TapTempo.tappedBeatOffset(listOf(0.12, 0.62, 1.12), 120.0)!!
		assertEquals(0.12, offset, 0.01)
	}

	@Test
	fun effectClockLocksToBeatGridWhenSynced() {
		val clock = EffectClock(Rate("speed", 1.0, restsAtZero = false))
		val beat = BeatState(beatPhase = 4.25, beatsPerSecond = 2.0)
		clock.advance(dt = 0.016, values = mapOf("sync" to "beat", "division" to "2", "speed" to 5.0), beat = beat)
		assertEquals(8.5, clock.time, 1e-9)
		assertEquals(0.064, clock.delta, 1e-9)

		// Without a beat grid, beat sync falls back cleanly to free-running speed.
		val freeClock = EffectClock(Rate("speed", 1.0, restsAtZero = false))
		freeClock.advance(dt = 0.5, values = mapOf("sync" to "beat", "division" to "2", "speed" to 3.0), beat = null)
		assertEquals(1.5, freeClock.time, 1e-9)
	}

	@Test
	fun micScannerDetectsBpmAndPhaseFromShortQuietNoisyClip() {
		val sampleRate = 48000
		val cases = listOf(96.0, 128.0, 168.0)
		val offset = 0.19
		val startWallNanos = 10_000_000_000L

		for (bpm in cases) {
			val raw = beatTrack(bpm, sampleRate, seconds = 7, offset = offset)
			val rng = Random(bpm.toInt())
			// Simulate quiet room mic with mild ambient noise and DC bias.
			val pcm = ShortArray(raw.size) { i ->
				val room = raw[i] * 0.05f + (rng.nextFloat() - 0.5f) * 0.006f + 0.015f
				(room.coerceIn(-1f, 1f) * 32767f).toInt().toShort()
			}
			val scanner = MicBpmScanner(
				inputSampleRate = sampleRate,
				scanSeconds = MicBpmScanner.DEFAULT_SCAN_SECONDS,
				captureLatencyNanos = 0L,
			)
			val chunk = 256
			var pos = 0
			var done = false
			while (pos + chunk <= pcm.size && !done) {
				val slice = pcm.copyOfRange(pos, pos + chunk)
				val chunkEndNanos = startWallNanos + ((pos + chunk) * 1_000_000_000L / sampleRate)
				done = scanner.pushPcm(slice, slice.size, channels = 1, nowNanos = chunkEndNanos)
				pos += chunk
			}
			assertTrue("scanner should complete within 7s for $bpm BPM", done)
			assertEquals(1f, scanner.progress, 1e-5f)

			val result = scanner.estimate()
			assertNotNull("should detect $bpm BPM from quiet noisy mic clip", result)
			result!!
			assertTrue("got ${result.bpm}, expected $bpm", abs(result.bpm - bpm) < 0.6)

			val beat = 60.0 / bpm
			val measuredOffset = ((result.beatOriginNanos - startWallNanos) / 1e9) % beat
			val normalizedOffset = if (measuredOffset < 0.0) measuredOffset + beat else measuredOffset
			val gap = abs(normalizedOffset - (offset % beat))
			assertTrue("phase gap $gap too large for $bpm BPM", min(gap, beat - gap) < 0.04)
		}
	}

	@Test
	fun micScannerRejectsSilenceAndSteadyNoise() {
		val sampleRate = 48000
		val silentScanner = MicBpmScanner(sampleRate, scanSeconds = 6.0, captureLatencyNanos = 0L)
		val zeros = ShortArray(sampleRate * 6)
		silentScanner.pushPcm(zeros, zeros.size, channels = 1, nowNanos = 6_000_000_000L)
		assertNull(silentScanner.estimate())

		val rng = Random(7)
		val noise = ShortArray(sampleRate * 6) { ((rng.nextDouble() - 0.5) * 4000.0).toInt().toShort() }
		val noiseScanner = MicBpmScanner(sampleRate, scanSeconds = 6.0, captureLatencyNanos = 0L)
		noiseScanner.pushPcm(noise, noise.size, channels = 1, nowNanos = 6_000_000_000L)
		assertNull(noiseScanner.estimate())
	}
}
