package com.openmosh.engine

import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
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
}
