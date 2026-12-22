package com.openmosh.engine

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class DrawnSubjectTest {
	private val size = 200

	private class Box(val left: Float, val top: Float, val right: Float, val bottom: Float) {
		fun contains(x: Float, y: Float) = x in left..right && y in top..bottom
	}

	/** Stands in for the model: returns every box that holds a hinted pixel, and records its crops. */
	private class Boxes(vararg val boxes: Box) : HintedSegmenter {
		val crops = ArrayList<PhotoCrop>()

		override fun segment(crop: PhotoCrop, hint: FloatArray): FloatArray {
			crops.add(crop)
			val n = HintedSegmenter.SIZE
			fun x(i: Int) = crop.left + (i % n + 0.5f) / n * (crop.right - crop.left)
			fun y(i: Int) = crop.top + (i / n + 0.5f) / n * (crop.bottom - crop.top)
			val hinted = boxes.filter { box -> hint.indices.any { hint[it] > 0f && box.contains(x(it), y(it)) } }
			return FloatArray(n * n) { i -> if (hinted.any { it.contains(x(i), y(i)) }) 1f else 0f }
		}
	}

	private fun stroke(vararg points: Float, radius: Float = 0.03f) = SubjectStroke(points, radius)

	private fun circle(cx: Float, cy: Float, r: Float, turn: Double = 1.0) = SubjectStroke(
		FloatArray(66) {
			val angle = it / 2 / 32f * 2 * Math.PI * turn
			(if (it % 2 == 0) cx + r * Math.cos(angle) else cy + r * Math.sin(angle)).toFloat()
		},
		0.03f,
	)

	private fun find(model: HintedSegmenter, vararg strokes: SubjectStroke) =
		DrawnSubjectFinder(size, size, model).find(strokes.toList())

	private fun SubjectMaskData.at(x: Float, y: Float) =
		alpha[(y * height).toInt() * width + (x * width).toInt()].toInt() and 0xff

	@Test
	fun aLineTakesTheWholeObject() {
		val mask = find(Boxes(Box(0.1f, 0.1f, 0.9f, 0.9f)), stroke(0.4f, 0.5f, 0.6f, 0.5f))
		assertEquals(255, mask.at(0.15f, 0.15f))
		assertEquals(255, mask.at(0.85f, 0.85f))
		assertEquals(0, mask.at(0.05f, 0.5f))
	}

	@Test
	fun aSmallObjectIsLookedAtUpClose() {
		val model = Boxes(Box(0.4f, 0.4f, 0.6f, 0.6f))
		val mask = find(model, stroke(0.45f, 0.5f, 0.55f, 0.5f))
		assertTrue(model.crops.last().right - model.crops.last().left < 0.6f)
		assertEquals(255, mask.at(0.5f, 0.42f))
		assertEquals(0, mask.at(0.5f, 0.35f))
	}

	@Test
	fun aCircledObjectLosesTheBackgroundInsideTheCircle() {
		val mask = find(Boxes(Box(0.4f, 0.4f, 0.6f, 0.6f)), circle(0.5f, 0.5f, 0.25f))
		assertEquals(255, mask.at(0.5f, 0.5f))
		assertEquals(255, mask.at(0.42f, 0.42f))
		assertEquals(0, mask.at(0.5f, 0.3f))
	}

	@Test
	fun aCircleLeftSlightlyOpenStillCounts() {
		val mask = find(Boxes(Box(0.4f, 0.4f, 0.6f, 0.6f)), circle(0.5f, 0.5f, 0.25f, turn = 0.9))
		assertEquals(255, mask.at(0.42f, 0.42f))
		assertEquals(0, mask.at(0.5f, 0.3f))
	}

	@Test
	fun aLooseScribbleHasNoGaps() {
		val mask = find(Boxes(), stroke(0.3f, 0.3f, 0.7f, 0.3f, 0.7f, 0.42f, 0.3f, 0.42f, 0.3f, 0.54f, 0.7f, 0.54f))
		assertEquals(255, mask.at(0.35f, 0.36f))
		assertEquals(255, mask.at(0.65f, 0.48f))
	}

	@Test
	fun aPaintedPartStaysAPartAndKeepsToTheObject() {
		val mask = find(Boxes(Box(0.1f, 0.3f, 0.9f, 1f)), circle(0.5f, 0.4f, 0.12f))
		assertEquals(255, mask.at(0.5f, 0.4f))
		assertEquals("the rest of the object stays out", 0, mask.at(0.5f, 0.8f))
		assertEquals("paint spilled past the object is trimmed", 0, mask.at(0.5f, 0.27f))
	}

	@Test
	fun whereNothingIsFoundThePaintIsTheSubject() {
		val mask = find(Boxes(), stroke(0.3f, 0.5f, 0.7f, 0.5f))
		assertEquals(255, mask.at(0.5f, 0.5f))
		assertEquals(0, mask.at(0.5f, 0.6f))
	}

	@Test
	fun aShardOfAScribbledAreaIsNotTheSubject() {
		val scribble = stroke(0.3f, 0.4f, 0.7f, 0.4f, 0.7f, 0.45f, 0.3f, 0.45f, 0.3f, 0.5f, 0.7f, 0.5f, 0.7f, 0.55f, 0.3f, 0.55f)
		val mask = find(Boxes(Box(0.46f, 0.44f, 0.54f, 0.52f)), scribble)
		assertEquals(255, mask.at(0.35f, 0.5f))
	}

	@Test
	fun aSingleTouchAndAStrokeOffThePhotoAreHarmless() {
		assertEquals(255, find(Boxes(), stroke(0.5f, 0.5f)).at(0.5f, 0.5f))
		assertFalse(SubjectMaskProcessor.hasSubject(find(Boxes(), stroke(-0.5f, -0.5f, -0.4f, -0.5f))))
	}

	@Test
	fun strokesTouchWhenTheirPaintOverlaps() {
		val line = stroke(0.2f, 0.5f, 0.8f, 0.5f)
		assertTrue(line.touches(stroke(0.5f, 0.55f), aspect = 1f))
		assertFalse(line.touches(stroke(0.5f, 0.55f), aspect = 2f))
		assertTrue("a line crossed between its points", stroke(0.5f, 0.52f).touches(line, aspect = 1f))
	}

	private fun box(left: Int, top: Int, right: Int, bottom: Int) = SubjectMaskData(
		100,
		100,
		ByteArray(100 * 100) { if (it % 100 in left until right && it / 100 in top until bottom) 255.toByte() else 0 },
	)

	private fun selectionOf(vararg masks: SubjectMaskData) = masks.fold(
		SubjectSelection(PhotoSegmentation.empty(100, 100), emptySet()),
		SubjectMaskProcessor::addDrawn,
	)

	@Test
	fun drawnSubjectsJoinTheSelection() {
		val both = selectionOf(box(0, 0, 20, 20), box(50, 50, 80, 80))
		assertEquals(setOf(0, 1), both.selectedIds)
		assertEquals(255, both.segmentation.combinedMask.at(0.1f, 0.1f))
		assertEquals(255, both.segmentation.combinedMask.at(0.6f, 0.6f))
	}

	@Test
	fun everythingPickedKeepsTheMaskAsFound() {
		val found = box(0, 0, 50, 50).also { it.alpha[99 * 100 + 99] = 255.toByte() }
		val seg = PhotoSegmentation(100, 100, found, SubjectMaskProcessor.extractSubjects(found))
		assertEquals(255, SubjectSelection(seg, setOf(0)).mask().at(0.99f, 0.99f))
		assertEquals(0, SubjectSelection(seg, emptySet()).mask().at(0.1f, 0.1f))
	}

	@Test
	fun drawingOverAnUnpickedSubjectPicksIt() {
		val one = selectionOf(box(10, 10, 60, 60))
		val again = SubjectMaskProcessor.addDrawn(SubjectSelection(one.segmentation, emptySet()), box(10, 10, 61, 61))
		assertEquals(1, again.segmentation.subjects.size)
		assertEquals(setOf(0), again.selectedIds)
	}

	@Test
	fun aPartDrawnOutOfASubjectReplacesItInTheSelection() {
		val cut = selectionOf(box(0, 0, 80, 80), box(20, 20, 40, 40))
		assertEquals(setOf(1), cut.selectedIds)
		assertEquals(0, SubjectMaskProcessor.hitTestSubject(cut.segmentation, 0.7f, 0.7f))
		assertEquals(1, SubjectMaskProcessor.hitTestSubject(cut.segmentation, 0.3f, 0.3f))
		val whole = SubjectMaskProcessor.composeSubjects(cut.segmentation, setOf(0, 1))
		assertEquals(255, whole.at(0.2f, 0.2f))
	}

	@Test
	fun aBiggerDrawingTakesInWhatItCovers() {
		val grown = selectionOf(box(20, 20, 40, 40), box(10, 22, 80, 80))
		assertEquals(1, grown.segmentation.subjects.size)
		assertEquals(255, grown.segmentation.combinedMask.at(0.3f, 0.2f))
	}

	@Test
	fun aRemovedSubjectLeavesTheMaskEvenWithEverythingPicked() {
		val both = selectionOf(box(0, 0, 20, 20), box(50, 50, 80, 80))
		val one = SubjectMaskProcessor.remove(both, 0)
		assertEquals(setOf(1), one.selectedIds)
		assertEquals(0, one.mask().at(0.1f, 0.1f))
		assertEquals(255, one.mask().at(0.6f, 0.6f))
		val none = SubjectMaskProcessor.remove(one, 1)
		assertTrue(none.segmentation.subjects.isEmpty())
		assertFalse(SubjectMaskProcessor.hasSubject(none.mask()))
	}

	@Test
	fun aMarkerSitsOnTheSubjectEvenWithAHoleInTheMiddle() {
		val ring = selectionOf(box(0, 0, 80, 80), box(20, 20, 60, 60)).segmentation.subjects.first { it.id == 0 }
		val (x, y) = ring.anchor
		assertEquals(255, ring.alphaAt(x, y))
	}
}
