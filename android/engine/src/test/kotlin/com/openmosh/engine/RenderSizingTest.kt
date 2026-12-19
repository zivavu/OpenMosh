package com.openmosh.engine

import org.junit.Assert.assertEquals
import org.junit.Test

class RenderSizingTest {
	@Test
	fun fitsPortraitAndLandscapeInsideView() {
		assertEquals(1080 to 1920, RenderSizing.fitSize(720, 1280, 1080, 2340))
		assertEquals(1080 to 810, RenderSizing.fitSize(1280, 960, 1080, 2340))
	}

	@Test
	fun capsWorkingShortSideWithoutUpscalingPastView() {
		assertEquals(720 to 1280, RenderSizing.workSize(720, 1280, 1080, 2340, maxShortSide = 720))
		assertEquals(540 to 960, RenderSizing.workSize(720, 1280, 1080, 2340, maxShortSide = 540))
		assertEquals(960 to 720, RenderSizing.workSize(1280, 960, 1080, 2340, maxShortSide = 720))
		// On a smaller view, never supersample past the screen fit.
		assertEquals(480 to 853, RenderSizing.workSize(720, 1280, 480, 960, maxShortSide = 720))
	}
}
