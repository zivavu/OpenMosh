package com.openmosh.engine

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class FramePacerTest {
	private val hz90 = 11_111_111L

	@Test
	fun holdsFullSizeWhenWithinBudget() {
		val pacer = FramePacer()
		repeat(200) { assertFalse(pacer.record(hz90, hz90)) }
		assertEquals(720, pacer.maxShortSide)
	}

	@Test
	fun ignoresIsolatedSpikes() {
		val pacer = FramePacer()
		repeat(50) {
			pacer.record(25_000_000L, hz90)
			pacer.record(hz90, hz90)
		}
		assertEquals(720, pacer.maxShortSide)
	}

	@Test
	fun stepsDownOnSustainedSlowFramesWithoutOscillatingOnSamePage() {
		val pacer = FramePacer()
		repeat(3) { assertFalse(pacer.record(20_000_000L, hz90)) }
		assertTrue(pacer.record(20_000_000L, hz90))
		assertEquals(540, pacer.maxShortSide)
		// Stays at 540 on the same page even after many fast frames.
		repeat(300) { assertFalse(pacer.record(hz90, hz90)) }
		assertEquals(540, pacer.maxShortSide)
	}

	@Test
	fun climbsBackUpAfterMovingToALighterPage() {
		val pacer = FramePacer()
		repeat(4) { pacer.record(20_000_000L, hz90) }
		assertEquals(540, pacer.maxShortSide)
		pacer.onPageChanged()
		var raised = false
		repeat(120) { if (pacer.record(hz90, hz90)) raised = true }
		assertTrue(raised)
		assertEquals(720, pacer.maxShortSide)
	}

	@Test
	fun skipsIgnoredFramesAfterCompiles() {
		val pacer = FramePacer()
		pacer.ignoreNextFrames(4)
		repeat(4) { assertFalse(pacer.record(40_000_000L, hz90)) }
		assertEquals(720, pacer.maxShortSide)
	}
}
