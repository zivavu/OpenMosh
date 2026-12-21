package com.openmosh.engine

import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SubjectMaskTest {
	private fun floatBuf(vararg values: Float): ByteBuffer =
		ByteBuffer.allocate(values.size * 4).order(ByteOrder.nativeOrder()).apply {
			for (v in values) putFloat(v)
			rewind()
		}

	@Test
	fun cyclesThroughAllThreeModes() {
		assertEquals(SubjectMaskMode.BACKGROUND, SubjectMaskMode.OFF.next())
		assertEquals(SubjectMaskMode.SUBJECT, SubjectMaskMode.BACKGROUND.next())
		assertEquals(SubjectMaskMode.OFF, SubjectMaskMode.SUBJECT.next())
	}

	@Test
	fun shapesConfidenceAndMirrorsRowsForFrontCamera() {
		// 2x2 mask: top-left=0.9 (subject), top-right=0.1 (bg), bottom-left=0.4 (mid-edge), bottom-right=0.0 (bg)
		val buf = floatBuf(0.9f, 0.1f, 0.4f, 0.0f)

		val normal = SubjectMaskProcessor.fromConfidenceBuffer(buf, width = 2, height = 2, mirrorX = false)
		assertEquals(255, normal.alpha[0].toInt() and 0xff)
		assertEquals(0, normal.alpha[1].toInt() and 0xff)
		assertEquals(128, normal.alpha[2].toInt() and 0xff)
		assertEquals(0, normal.alpha[3].toInt() and 0xff)

		val mirrored = SubjectMaskProcessor.fromConfidenceBuffer(buf, width = 2, height = 2, mirrorX = true)
		assertEquals(0, mirrored.alpha[0].toInt() and 0xff)
		assertEquals(255, mirrored.alpha[1].toInt() and 0xff)
		assertEquals(0, mirrored.alpha[2].toInt() and 0xff)
		assertEquals(128, mirrored.alpha[3].toInt() and 0xff)
	}

	@Test
	fun blendsTemporallyAndResetsOnSizeChange() {
		val prev = SubjectMaskData(2, 1, byteArrayOf(0, 200.toByte()))
		val cur = SubjectMaskData(2, 1, byteArrayOf(200.toByte(), 0))
		val blended = SubjectMaskProcessor.blend(prev, cur, alpha = 0.5f)
		assertEquals(100, blended.alpha[0].toInt() and 0xff)
		assertEquals(100, blended.alpha[1].toInt() and 0xff)

		val resized = SubjectMaskData(1, 2, byteArrayOf(255.toByte(), 0))
		assertEquals(resized, SubjectMaskProcessor.blend(prev, resized, alpha = 0.5f))
	}

	@Test
	fun readsConfidenceFromFloatBuffer() {
		val floats = FloatBuffer.wrap(floatArrayOf(0.05f, 0.4f, 0.85f, 1.0f))
		val mask = SubjectMaskProcessor.fromConfidenceFloats(floats, width = 2, height = 2)
		assertEquals(0, mask.alpha[0].toInt() and 0xff)
		assertEquals(128, mask.alpha[1].toInt() and 0xff)
		assertEquals(255, mask.alpha[2].toInt() and 0xff)
		assertEquals(255, mask.alpha[3].toInt() and 0xff)
	}

	@Test
	fun detectsSubjectPresence() {
		val empty = SubjectMaskData(10, 10, ByteArray(100))
		assertFalse(SubjectMaskProcessor.hasSubject(empty))

		val withPerson = SubjectMaskData(10, 10, ByteArray(100) { i -> if (i < 15) 255.toByte() else 0 })
		assertTrue(SubjectMaskProcessor.hasSubject(withPerson))
	}

	@Test
	fun composesSelectedSubjectsAndHitTestsAccurately() {
		// 100x100 frame: subject 0 on left (10..30, 10..40), subject 1 on right (60..80, 50..80)
		val left = DetectedSubject(
			id = 0,
			startX = 10,
			startY = 10,
			width = 20,
			height = 30,
			alpha = ByteArray(20 * 30) { 255.toByte() },
		)
		val right = DetectedSubject(
			id = 1,
			startX = 60,
			startY = 50,
			width = 20,
			height = 30,
			alpha = ByteArray(20 * 30) { 220.toByte() },
		)
		val seg = PhotoSegmentation(
			maskWidth = 100,
			maskHeight = 100,
			combinedMask = SubjectMaskData(100, 100, ByteArray(100 * 100)),
			subjects = listOf(left, right),
		)

		// Hit testing lands on the right subject or null on empty space.
		assertEquals(0, SubjectMaskProcessor.hitTestSubject(seg, normX = 0.20f, normY = 0.25f))
		assertEquals(1, SubjectMaskProcessor.hitTestSubject(seg, normX = 0.70f, normY = 0.65f))
		assertNull(SubjectMaskProcessor.hitTestSubject(seg, normX = 0.95f, normY = 0.05f))

		// Composing only subject 1 includes right box and excludes left box.
		val onlyRight = SubjectMaskProcessor.composeSubjects(seg, selectedIds = setOf(1))
		assertEquals(0, onlyRight.alpha[20 * 100 + 20].toInt() and 0xff)
		assertEquals(220, onlyRight.alpha[65 * 100 + 70].toInt() and 0xff)

		// Composing empty selection produces an empty mask.
		val none = SubjectMaskProcessor.composeSubjects(seg, selectedIds = emptySet())
		assertFalse(SubjectMaskProcessor.hasSubject(none))
	}

	@Test
	fun extractsDisconnectedSubjectsWithSoftEdgesAndDropsSpecks() {
		// 100x100 mask: big blob on right (20x20), smaller blob on left (10x10), plus a tiny 2x2 speck
		val alpha = ByteArray(100 * 100)
		fun fillRect(x0: Int, y0: Int, x1: Int, y1: Int, value: Int) {
			for (y in y0 until y1) {
				for (x in x0 until x1) alpha[y * 100 + x] = value.toByte()
			}
		}
		// Soft 1px halo around left blob + solid interior
		fillRect(9, 9, 21, 21, 40)
		fillRect(10, 10, 20, 20, 255)
		// Larger blob on right
		fillRect(60, 40, 80, 60, 255)
		// Tiny 2x2 noise speck
		fillRect(2, 90, 4, 92, 255)

		val subjects = SubjectMaskProcessor.extractSubjects(SubjectMaskData(100, 100, alpha))
		assertEquals(2, subjects.size)
		// Sorted largest first: right blob is id=0, left blob is id=1
		assertEquals(0, subjects[0].id)
		assertEquals(60, subjects[0].startX)
		assertEquals(40, subjects[0].startY)
		assertEquals(20, subjects[0].width)
		assertEquals(20, subjects[0].height)

		assertEquals(1, subjects[1].id)
		assertEquals(9, subjects[1].startX)
		assertEquals(9, subjects[1].startY)
		assertEquals(12, subjects[1].width)
		assertEquals(12, subjects[1].height)
		// Soft halo pixel attached to left blob is preserved
		assertEquals(40, subjects[1].alphaAt(9, 10))
		assertEquals(255, subjects[1].alphaAt(15, 15))
		// Speck is dropped
		assertEquals(0, subjects[0].alphaAt(2, 90))
		assertEquals(0, subjects[1].alphaAt(2, 90))
	}
}
