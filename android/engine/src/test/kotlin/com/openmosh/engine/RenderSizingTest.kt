package com.openmosh.engine

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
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

	@Test
	fun previewCutCoversItsBoxAndStaysInside() {
		for ((w, h) in listOf(1080 to 1920, 4000 to 3000, 720 to 720, 9000 to 600)) {
			for ((outW, outH) in listOf(216 to 216, 540 to 84)) {
				val cut = RenderSizing.previewCut(w, h, outW, outH)
				assertTrue(cut.x >= 0 && cut.x + outW <= cut.renderW)
				assertTrue(cut.y >= 0 && cut.y + outH <= cut.renderH)
			}
		}
		assertEquals(PreviewCut(540, 960, 0, 350, 540, 84), RenderSizing.previewCut(1080, 1920, 540, 84))
	}
}
