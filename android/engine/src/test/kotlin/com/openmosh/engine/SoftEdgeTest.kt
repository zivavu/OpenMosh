package com.openmosh.engine

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

class SoftEdgeTest {
	private val size = 100

	private fun mask(alphaAt: (x: Int, y: Int) -> Int) =
		SubjectMaskData(size, size, ByteArray(size * size) { alphaAt(it % size, it / size).toByte() })

	private fun SubjectMaskData.at(x: Int, y: Int) = alpha[y * width + x].toInt() and 0xff

	private fun square(x: Int, y: Int) = if (x in 40..59 && y in 40..59) 255 else 0

	@Test
	fun zeroLeavesTheMaskAsItCame() {
		val found = mask(::square)
		assertSame(found, SoftEdge(found).at(0f))
	}

	@Test
	fun fadesOutwardsAndKeepsTheSubjectSolid() {
		val soft = SoftEdge(mask(::square)).at(0.4f) // reaches 10 px
		for (y in 40..59) for (x in 40..59) assertEquals(255, soft.at(x, y))
		for (x in 60..69) assertTrue("fades at $x", soft.at(x, 50) < soft.at(x - 1, 50))
		assertEquals(127.5, soft.at(64, 50).toDouble(), 1.0)
		assertEquals(0, soft.at(69, 50))
	}

	@Test
	fun fadesInwardsAndLeavesTheOutsideAlone() {
		val soft = SoftEdge(mask { x, _ -> if (x < 50) 255 else 0 }).at(-0.4f) // reaches 10 px
		for (x in 50 until size) assertEquals(0, soft.at(x, 50))
		for (x in 41..49) assertTrue("fades at $x", soft.at(x, 50) < soft.at(x - 1, 50))
		assertEquals(127.5, soft.at(45, 50).toDouble(), 1.0)
		for (x in 0..40) assertEquals(255, soft.at(x, 50))
	}

	@Test
	fun aSmallSubjectKeepsItsMiddleWhenFadedInwards() {
		val soft = SoftEdge(mask { x, y -> if (x in 45..55 && y in 45..55) 255 else 0 }).at(-1f)
		assertEquals(255, soft.at(50, 50))
		assertTrue(soft.at(45, 50) < 40)
	}

	@Test
	fun aMaskWithNoEdgeStaysSolidWhenFadedInwards() {
		val full = mask { _, _ -> 255 }
		assertArrayEquals(full.alpha, SoftEdge(full).at(-1f).alpha)
	}

	@Test
	fun fadesTheSameInEveryDirection() {
		val soft = SoftEdge(mask { x, y -> if (x == 50 && y == 50) 255 else 0 }).at(1f)
		assertEquals(soft.at(60, 50), soft.at(40, 50))
		assertEquals(soft.at(50, 60), soft.at(50, 40))
		assertEquals(soft.at(60, 50).toDouble(), soft.at(56, 58).toDouble(), 6.0)
		assertEquals(soft.at(60, 50).toDouble(), soft.at(57, 57).toDouble(), 6.0)
	}

	@Test
	fun aSoftRimDoesNotLeaveADarkLine() {
		val soft = SoftEdge(mask { x, _ -> if (x < 50) 255 else if (x == 50) 140 else 0 }).at(0.4f)
		for (x in 1 until size) assertTrue("rises at $x", soft.at(x, 50) <= soft.at(x - 1, 50))
	}

	@Test
	fun nothingFoundStaysEmpty() {
		assertArrayEquals(ByteArray(size * size), SoftEdge(mask { _, _ -> 0 }).at(1f).alpha)
		assertArrayEquals(ByteArray(size * size), SoftEdge(mask { _, _ -> 0 }).at(-1f).alpha)
	}

	@Test
	fun specksTooSmallToBeSubjectsDoNotSpread() {
		val found = mask { x, y -> if (x in 5..6 && y in 5..6) 255 else square(x, y) }
		val subjects = SubjectMaskProcessor.extractSubjects(found)
		val seg = PhotoSegmentation(size, size, found, subjects)
		val soft = SubjectSelection(seg, subjects.mapTo(HashSet()) { it.id }).softEdge().at(0.4f)
		assertEquals(255, soft.at(5, 5))
		assertEquals(0, soft.at(8, 5))
		assertTrue(soft.at(62, 50) > 0)

		val onlySpecks = SubjectSelection(PhotoSegmentation(size, size, found), emptySet())
		assertArrayEquals(found.alpha, onlySpecks.softEdge().at(0.4f).alpha)
	}
}
