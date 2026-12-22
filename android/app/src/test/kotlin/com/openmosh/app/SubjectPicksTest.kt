package com.openmosh.app

import com.openmosh.engine.PhotoSegmentation
import com.openmosh.engine.SubjectMaskData
import com.openmosh.engine.SubjectStroke
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SubjectPicksTest {
	private val asked = mutableListOf<Int>()
	private val picks = SubjectPicks(PhotoSegmentation.empty(100, 100))

	private fun dab(x: Float, y: Float) = SubjectStroke(floatArrayOf(x, y), 0.05f)

	/** Finds a 20 px square around every stroke. */
	private fun squares(strokes: List<SubjectStroke>, w: Int, h: Int): SubjectMaskData {
		asked += strokes.size
		return SubjectMaskData(
			w,
			h,
			ByteArray(w * h) { i ->
				val inside = strokes.any {
					i % w in (it.points[0] * w).toInt().let { x -> x - 10..x + 10 } &&
						i / w in (it.points[1] * h).toInt().let { y -> y - 10..y + 10 }
				}
				if (inside) 255.toByte() else 0
			},
		)
	}

	private fun draw(x: Float, y: Float) = runBlocking { picks.draw(dab(x, y), ::squares) }

	@Test
	fun aStrokeApartFromTheLastIsItsOwnSubject() {
		draw(0.2f, 0.2f)
		draw(0.8f, 0.8f)
		assertEquals(listOf(1, 1), asked)
		assertEquals(2, picks.segmentation.subjects.size)
		assertEquals(2, picks.selectedIds.size)
	}

	@Test
	fun aStrokeOnTheLastDrawingAddsToItsSubject() {
		draw(0.2f, 0.2f)
		draw(0.28f, 0.2f)
		assertEquals(listOf(1, 2), asked)
		assertEquals(1, picks.segmentation.subjects.size)
		assertEquals(29, picks.segmentation.subjects.single().width)
	}

	@Test
	fun undoTakesBackOneStrokeOrTapAtATime() {
		draw(0.2f, 0.2f)
		draw(0.28f, 0.2f)
		picks.toggle(picks.segmentation.subjects.single().id)
		assertTrue(picks.selectedIds.isEmpty())
		picks.undo()
		assertEquals(1, picks.selectedIds.size)
		picks.undo()
		assertEquals(21, picks.segmentation.subjects.single().width)
		draw(0.28f, 0.2f)
		assertEquals("the drawing taken back to is still the one added to", 2, asked.last())
		picks.undo()
		picks.undo()
		assertTrue(picks.segmentation.subjects.isEmpty())
		assertFalse(picks.canUndo)
		assertFalse(picks.edited)
	}

	@Test
	fun aDeletedSubjectIsGoneUntilUndone() {
		draw(0.2f, 0.2f)
		draw(0.8f, 0.8f)
		picks.delete(picks.segmentation.subjects.last().id)
		assertEquals(1, picks.segmentation.subjects.size)
		picks.pickAll()
		assertEquals(1, picks.selectedIds.size)
		draw(0.8f, 0.8f)
		assertEquals("drawing there again starts over", 1, asked.last())
		picks.undo()
		picks.undo()
		assertEquals(2, picks.segmentation.subjects.size)
	}

	@Test
	fun aFailedSearchChangesNothing() {
		assertFalse(runBlocking { picks.draw(dab(0.5f, 0.5f)) { _, _, _ -> null } })
		assertFalse(picks.edited)
		assertFalse(picks.busy)
	}
}
