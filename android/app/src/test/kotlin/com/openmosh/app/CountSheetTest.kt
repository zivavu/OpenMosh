package com.openmosh.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CountSheetTest {
	@Test
	fun aFingerTakesTheNearerEnd() {
		assertTrue((2..5).pullsMost(4))
		assertFalse((2..5).pullsMost(3))
		assertTrue((2..5).pullsMost(8))
		assertFalse((2..5).pullsMost(1))
	}

	@Test
	fun aSingleCountOpensEitherWay() {
		assertTrue((3..3).pullsMost(6))
		assertFalse((3..3).pullsMost(1))
	}

	@Test
	fun anEndStopsAtTheOther() {
		assertEquals(2..2, (2..5).pulled(most = true, to = 1))
		assertEquals(5..5, (2..5).pulled(most = false, to = 7))
		assertEquals(2..7, (2..5).pulled(most = true, to = 7))
	}
}
