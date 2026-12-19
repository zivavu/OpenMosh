package com.openmosh.engine

import kotlin.math.cos
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.random.Random
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class FrameCheckTest {
	private val w = 64
	private val h = 36

	private fun frame(lum: (x: Int, y: Int) -> Double): ByteArray {
		val px = ByteArray(w * h * 4)
		for (y in 0 until h)
			for (x in 0 until w) {
				val v = (lum(x, y).coerceIn(0.0, 1.0) * 255).roundToInt().toByte()
				val i = (y * w + x) * 4
				px[i] = v
				px[i + 1] = v
				px[i + 2] = v
				px[i + 3] = 255.toByte()
			}
		return px
	}

	private fun shapes(x: Int, y: Int) = 0.5 + 0.35 * sin(x / 7.0) * cos(y / 5.0)

	@Test
	fun keepsAPictureWithShapesAndShading() {
		assertFalse(FrameCheck.looksDead(frame(::shapes), w, h))
	}

	@Test
	fun throwsOutBlackWhiteAndOneFlatColour() {
		assertTrue(FrameCheck.looksDead(frame { _, _ -> 0.01 }, w, h))
		assertTrue(FrameCheck.looksDead(frame { _, _ -> 0.99 }, w, h))
		assertTrue(FrameCheck.looksDead(frame { _, _ -> 0.5 }, w, h))
	}

	@Test
	fun throwsOutPureNoise() {
		val random = Random(3)
		assertTrue(FrameCheck.looksDead(frame { _, _ -> random.nextDouble() }, w, h))
	}

	@Test
	fun keepsAPictureUnderLightGrain() {
		val random = Random(4)
		val grainy = frame { x, y -> shapes(x, y) + (random.nextDouble() - 0.5) * 0.1 }
		assertFalse(FrameCheck.looksDead(grainy, w, h))
	}
}
