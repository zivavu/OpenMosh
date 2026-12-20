package com.openmosh.engine

import kotlin.math.PI
import kotlin.math.sin
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SongProfileTest {
	private val sampleRate = 44100

	/**
	 * Synthesizes a brick-walled loud track: heavy constant bed across bass (70 Hz),
	 * mid (800 Hz), and high (5000 Hz), plus rhythmic hits every 0.5s across all three bands.
	 */
	private fun hardTrackMono(durationSec: Double, bedGain: Double = 0.28, hitGain: Double = 0.65): FloatArray {
		val n = (durationSec * sampleRate).toInt()
		return FloatArray(n) { i ->
			val t = i.toDouble() / sampleRate
			val beatPos = t % 0.5
			val hitEnv = if (beatPos < 0.08) (1.0 - beatPos / 0.08) else 0.0
			val bassAmp = bedGain + hitGain * hitEnv
			val midAmp = bedGain * 0.8 + hitGain * 0.75 * hitEnv
			val highAmp = bedGain * 0.6 + hitGain * 0.65 * hitEnv
			val s =
				bassAmp * sin(2.0 * PI * 70.0 * t) +
					midAmp * sin(2.0 * PI * 800.0 * t) +
					highAmp * sin(2.0 * PI * 5000.0 * t)
			s.coerceIn(-0.98, 0.98).toFloat()
		}
	}

	private fun toPcm16(mono: FloatArray): ShortArray =
		ShortArray(mono.size) { i -> (mono[i].coerceIn(-1f, 1f) * 32767f).toInt().toShort() }

	@Test
	fun loudHardTrackKeepsDynamicRangeAcrossAllBands() {
		val mono = hardTrackMono(durationSec = 6.0)
		val builder = SongProfileBuilder(sampleRate)
		builder.pushMono(mono)
		val profile = builder.build()
		assertNotNull("loud track should produce a SongProfile", profile)

		val analyzer = AudioAnalyzer()
		analyzer.setSongProfile(profile)

		// Replay the track in ~16ms hops and record the min (between hits) and max (on hits)
		// after a brief 1s warmup.
		val pcm = toPcm16(mono)
		val hop = sampleRate / 60
		var bassMin = 1f; var bassMax = 0f
		var midMin = 1f; var midMax = 0f
		var highMin = 1f; var highMax = 0f
		var pos = 0
		var frame = 0
		while (pos + hop <= pcm.size) {
			val chunk = pcm.copyOfRange(pos, pos + hop)
			analyzer.pushPcm(chunk, chunk.size, sampleRate, channels = 1)
			val snap = analyzer.stepSnapshot(dt = 1.0 / 60.0, active = true)
			if (frame >= 60) {
				bassMin = minOf(bassMin, snap.levels.bass)
				bassMax = maxOf(bassMax, snap.levels.bass)
				midMin = minOf(midMin, snap.levels.mid)
				midMax = maxOf(midMax, snap.levels.mid)
				highMin = minOf(highMin, snap.levels.high)
				highMax = maxOf(highMax, snap.levels.high)
			}
			pos += hop
			frame++
		}

		assertTrue("bass should drop between hits ($bassMin)", bassMin < 0.35f)
		assertTrue("bass should peak on hits ($bassMax)", bassMax > 0.7f)
		assertTrue("mid should drop between hits ($midMin)", midMin < 0.35f)
		assertTrue("mid should peak on hits ($midMax)", midMax > 0.7f)
		assertTrue("high should drop between hits ($highMin)", highMin < 0.35f)
		assertTrue("high should peak on hits ($highMax)", highMax > 0.7f)
	}

	@Test
	fun quietIntroReadsLowerThanLoudDrop() {
		val intro = hardTrackMono(durationSec = 4.0, bedGain = 0.03, hitGain = 0.06)
		val drop = hardTrackMono(durationSec = 6.0, bedGain = 0.25, hitGain = 0.65)
		val song = FloatArray(intro.size + drop.size)
		intro.copyInto(song, 0)
		drop.copyInto(song, intro.size)

		val builder = SongProfileBuilder(sampleRate)
		builder.pushMono(song)
		val profile = builder.build()
		assertNotNull(profile)

		val analyzer = AudioAnalyzer()
		analyzer.setSongProfile(profile)
		val pcm = toPcm16(song)
		val hop = sampleRate / 60
		var introPeak = 0f
		var dropPeak = 0f
		var pos = 0
		var frame = 0
		while (pos + hop <= pcm.size) {
			val chunk = pcm.copyOfRange(pos, pos + hop)
			analyzer.pushPcm(chunk, chunk.size, sampleRate, channels = 1)
			val snap = analyzer.stepSnapshot(dt = 1.0 / 60.0, active = true)
			val tSec = frame / 60.0
			if (tSec in 1.0..3.5) introPeak = maxOf(introPeak, snap.levels.bass)
			if (tSec in 5.0..9.0) dropPeak = maxOf(dropPeak, snap.levels.bass)
			pos += hop
			frame++
		}

		assertTrue("drop ($dropPeak) should read much higher than quiet intro ($introPeak)", dropPeak > introPeak + 0.4f)
	}

	@Test
	fun quietTrackScalesUpToStrongHits() {
		val quiet = hardTrackMono(durationSec = 6.0, bedGain = 0.015, hitGain = 0.05)
		val builder = SongProfileBuilder(sampleRate)
		builder.pushMono(quiet)
		val profile = builder.build()
		assertNotNull(profile)

		val analyzer = AudioAnalyzer()
		analyzer.setSongProfile(profile)
		val pcm = toPcm16(quiet)
		val hop = sampleRate / 60
		var bassMax = 0f
		var bassMin = 1f
		var pos = 0
		var frame = 0
		while (pos + hop <= pcm.size) {
			val chunk = pcm.copyOfRange(pos, pos + hop)
			analyzer.pushPcm(chunk, chunk.size, sampleRate, channels = 1)
			val snap = analyzer.stepSnapshot(dt = 1.0 / 60.0, active = true)
			if (frame >= 60) {
				bassMax = maxOf(bassMax, snap.levels.bass)
				bassMin = minOf(bassMin, snap.levels.bass)
			}
			pos += hop
			frame++
		}

		assertTrue("quiet track hits should still scale up ($bassMax)", bassMax > 0.7f)
		assertTrue("quiet track dips should still stay low ($bassMin)", bassMin < 0.35f)
	}

	@Test
	fun rideRangeAdaptsToSmoothingChanges() {
		val mono = hardTrackMono(durationSec = 6.0)
		val builder = SongProfileBuilder(sampleRate)
		builder.pushMono(mono)
		val profile = builder.build()
		assertNotNull(profile)

		val lowRange = profile!!.bass.rideRange(smoothing = 0.05, punch = AudioAnalyzer.DEFAULT_PUNCH)
		val highRange = profile.bass.rideRange(smoothing = 0.95, punch = AudioAnalyzer.DEFAULT_PUNCH)
		assertTrue(
			"high smoothing should tighten ride ceiling (${highRange.ceil} < ${lowRange.ceil})",
			highRange.ceil < lowRange.ceil,
		)

		// Replaying with high smoothing still reaches strong peaks because rideRange re-normalizes it,
		// while producing smaller frame-to-frame jumps than low smoothing.
		fun replay(smoothing: Double): Pair<Float, Double> {
			val analyzer = AudioAnalyzer()
			analyzer.setSongProfile(profile)
			val pcm = toPcm16(mono)
			val hop = sampleRate / 60
			var peak = 0f
			var prev = 0f
			var deltaSum = 0.0
			var deltaCount = 0
			var pos = 0
			var frame = 0
			while (pos + hop <= pcm.size) {
				val chunk = pcm.copyOfRange(pos, pos + hop)
				analyzer.pushPcm(chunk, chunk.size, sampleRate, channels = 1)
				val v = analyzer.stepSnapshot(dt = 1.0 / 60.0, active = true, smoothing = smoothing).levels.bass
				if (frame >= 60) {
					peak = maxOf(peak, v)
					if (frame > 60) {
						deltaSum += kotlin.math.abs(v - prev)
						deltaCount++
					}
					prev = v
				}
				pos += hop
				frame++
			}
			return peak to (deltaSum / deltaCount)
		}

		val (lowPeak, lowAvgDelta) = replay(0.05)
		val (highPeak, highAvgDelta) = replay(0.95)
		assertTrue("low smoothing should peak cleanly ($lowPeak)", lowPeak > 0.7f)
		assertTrue("high smoothing should still reach peaks ($highPeak)", highPeak > 0.65f)
		assertTrue(
			"high smoothing should glide more smoothly ($highAvgDelta < $lowAvgDelta)",
			highAvgDelta < lowAvgDelta,
		)
	}

	@Test
	fun silentAudioProducesNullProfile() {
		val builder = SongProfileBuilder(sampleRate)
		builder.pushMono(FloatArray(sampleRate * 2))
		assertNull(builder.build())
	}
}
