package com.openmosh.engine

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class VideoSizingTest {
	@Test
	fun keepsPortrait720pAsMultiplesOf16() {
		assertEquals(720 to 1280, VideoSizing.encodeSize(720, 1280))
		assertEquals(720 to 1280, VideoSizing.encodeSize(1080, 1920))
	}

	@Test
	fun capsWideAndOddSourcesToMultiplesOf16() {
		val (w, h) = VideoSizing.encodeSize(1923, 1081)
		assertEquals(0, w % 16)
		assertEquals(0, h % 16)
		assertTrue(w <= 1280 && h <= 720)
	}

	@Test
	fun handlesSquareAndTinySourcesSafely() {
		assertEquals(720 to 720, VideoSizing.encodeSize(1200, 1200))
		assertEquals(16 to 16, VideoSizing.encodeSize(5, 7))
	}
}
