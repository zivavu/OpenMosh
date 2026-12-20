package com.openmosh.engine

import kotlin.math.PI
import kotlin.math.sin
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class TrackSectionTest {
	@Test
	fun loopClampsWithinTrackDurationAndEnforcesMinSpan() {
		val full = TrackLoop.full(180.0)
		assertFalse(full.isTrimmed(180.0))

		val movedStart = TrackLoop.moveStart(newStart = 179.8, currentEnd = 180.0, durationSec = 180.0)
		assertEquals(179.0, movedStart.startSec, 1e-6)
		assertEquals(180.0, movedStart.endSec, 1e-6)
		assertTrue(movedStart.isTrimmed(180.0))

		val movedEnd = TrackLoop.moveEnd(currentStart = 45.0, newEnd = 45.2, durationSec = 180.0)
		assertEquals(45.0, movedEnd.startSec, 1e-6)
		assertEquals(46.0, movedEnd.endSec, 1e-6)

		val inverted = TrackLoop.clamp(startSec = 100.0, endSec = 50.0, durationSec = 180.0)
		assertTrue(inverted.endSec - inverted.startSec >= TrackLoop.MIN_SPAN_SEC - 1e-6)
		assertTrue(inverted.startSec >= 0.0 && inverted.endSec <= 180.0)
	}

	@Test
	fun shortTrackShorterThanMinSpanClampsCleanly() {
		val loop = TrackLoop.clamp(startSec = 0.0, endSec = 0.4, durationSec = 0.4)
		assertEquals(0.0, loop.startSec, 1e-6)
		assertEquals(0.4, loop.endSec, 1e-6)
		assertFalse(loop.isTrimmed(0.4))
	}

	@Test
	fun seekClampsInsideLoopAndLeavesTinyMarginBeforeEnd() {
		val loop = TrackLoop(startSec = 30.0, endSec = 60.0)
		assertEquals(30.0, TrackLoop.clampSeek(10.0, loop, 180.0), 1e-6)
		assertEquals(45.0, TrackLoop.clampSeek(45.0, loop, 180.0), 1e-6)
		val nearEnd = TrackLoop.clampSeek(90.0, loop, 180.0)
		assertTrue("seek should stay strictly before loop end ($nearEnd)", nearEnd < 60.0 && nearEnd > 59.0)
	}

	@Test
	fun waveformReflectsQuietVerseAndLoudDrop() {
		val sr = 44100
		val builder = TrackWaveformBuilder(sr)
		fun tone(sec: Double, amp: Double): FloatArray {
			val n = (sec * sr).toInt()
			return FloatArray(n) { i -> (sin(2.0 * PI * 120.0 * i / sr) * amp).toFloat() }
		}
		builder.pushMono(tone(3.0, amp = 0.08))
		builder.pushMono(tone(3.0, amp = 0.85))
		assertEquals(6.0, builder.durationSec, 1e-3)

		val bars = builder.build(bars = 48)
		assertEquals(48, bars.size)
		val firstHalfAvg = bars.subList(0, 22).average()
		val secondHalfAvg = bars.subList(26, 48).average()
		assertTrue(
			"loud drop ($secondHalfAvg) should stand out above quiet intro ($firstHalfAvg)",
			secondHalfAvg > firstHalfAvg + 0.5,
		)
		assertTrue(bars.all { it in 0f..1f })
	}

	@Test
	fun silentWaveformReturnsFlatZeros() {
		val builder = TrackWaveformBuilder(44100)
		builder.pushMono(FloatArray(44100))
		val bars = builder.build(bars = 24)
		assertEquals(24, bars.size)
		assertTrue(bars.all { it == 0f })
	}
}
