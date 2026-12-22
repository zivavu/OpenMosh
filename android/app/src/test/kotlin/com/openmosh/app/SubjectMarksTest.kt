package com.openmosh.app

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SubjectMarksTest {
	private val area = Rect(10f, 100f, 390f, 700f)

	private fun marks(vararg boxes: Rect) =
		placeMarks(boxes.mapIndexed { i, box -> Triple(i, box, box.center) }, area, spacing = 28f)

	private fun List<SubjectMark>.closest(): Float {
		val points = map { it.delete } + map { it.badge }
		return points.indices.minOf { a -> points.indices.filter { it != a }.minOf { (points[a] - points[it]).getDistance() } }
	}

	@Test
	fun theDeleteMarkSitsOnTheCornerWhenThereIsRoom() {
		assertEquals(Offset(300f, 200f), marks(Rect(100f, 200f, 300f, 400f)).single().delete)
	}

	@Test
	fun aBoxAsBigAsTheScreenKeepsItsMarkInReach() {
		assertEquals(Offset(390f, 100f), marks(Rect(0f, 0f, 400f, 800f)).single().delete)
	}

	@Test
	fun smallAndStackedBoxesKeepTheirMarksApart() {
		val tiny = Rect(200f, 300f, 210f, 310f)
		assertTrue(marks(tiny).closest() >= 28f)
		val full = Rect(0f, 0f, 400f, 800f)
		val stacked = placeMarks(List(7) { Triple(it, full, Offset(60f + it * 40f, 400f)) }, area, spacing = 28f)
		assertTrue(stacked.closest() >= 28f)
	}

	@Test
	fun aTapDeletesOnlyOnTheMark() {
		val marks = marks(Rect(100f, 200f, 300f, 400f))
		assertEquals(0, marks.deleteAt(Offset(305f, 195f), reach = 22f))
		assertNull(marks.deleteAt(Offset(250f, 250f), reach = 22f))
		val tiny = marks(Rect(200f, 300f, 210f, 310f))
		assertNull("the badge is closer", tiny.deleteAt(tiny.single().badge, reach = 60f))
	}
}
