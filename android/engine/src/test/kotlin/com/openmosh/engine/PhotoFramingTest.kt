package com.openmosh.engine

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PhotoFramingTest {
	@Test
	fun keepsTheWholePhotoUntilAskedOtherwise() {
		assertEquals(PhotoCut(0f, 0f, 720f, 1280f), PhotoFraming().cut(720, 1280))
		assertEquals(1280 to 720, PhotoFraming(quarterTurns = 1).outputSize(720, 1280))
	}

	@Test
	fun cutsTheLargestPieceOfARatioFromTheMiddle() {
		assertEquals(PhotoCut(0f, 280f, 720f, 720f), PhotoFraming(PhotoRatio.SQUARE).cut(720, 1280))
		assertEquals(PhotoCut(280f, 0f, 720f, 720f), PhotoFraming(PhotoRatio.SQUARE).cut(1280, 720))
		for (ratio in PhotoRatio.entries) {
			val shape = ratio.value ?: continue
			for ((w, h) in listOf(720 to 1280, 1280 to 960, 900 to 900)) {
				val (outW, outH) = PhotoFraming(ratio).outputSize(w, h)
				assertTrue(outW <= w && outH <= h)
				assertTrue(outW == w || outH == h)
				assertEquals(shape, outW.toFloat() / outH, 0.01f)
			}
		}
	}

	@Test
	fun movesOnlyAsFarAsThePhotoGoes() {
		val square = PhotoFraming(PhotoRatio.SQUARE)
		assertEquals(380f, square.moved(50f, 100f, 720, 1280).cut(720, 1280).top, 0.01f)
		val end = square.moved(0f, 5000f, 720, 1280)
		assertEquals(560f, end.cut(720, 1280).top, 0.01f)
		// Nothing past the edge is remembered, so moving back starts at once.
		assertEquals(550f, end.moved(0f, -10f, 720, 1280).cut(720, 1280).top, 0.01f)
	}

	@Test
	fun staysInsideWhenZoomingOutAtAnEdge() {
		val corner = PhotoFraming(PhotoRatio.SQUARE).zoomedBy(4f).moved(5000f, 5000f, 720, 1280)
		val cut = corner.zoomedBy(0.01f).cut(720, 1280)
		assertEquals(PhotoCut(0f, 560f, 720f, 720f), cut)
	}

	@Test
	fun fourTurnsAndTwoFlipsComeBack() {
		val framing = PhotoFraming(PhotoRatio.PORTRAIT_4_5, centerX = 0.25f, centerY = 0.75f)
		assertEquals(framing, framing.turned().turned().turned().turned())
		assertEquals(framing, framing.flipped().flipped())
	}

	@Test
	fun turnsClockwiseAsSeenEvenWhenMirrored() {
		for (start in listOf(PhotoFraming(), PhotoFraming(mirrored = true), PhotoFraming(quarterTurns = 1, mirrored = true))) {
			val (x, y) = start.place(0.2f, 0.1f)
			val (turnedX, turnedY) = start.turned().place(0.2f, 0.1f)
			assertEquals(1f - y, turnedX, 0.0001f)
			assertEquals(x, turnedY, 0.0001f)
		}
	}

	@Test
	fun theCenterFollowsItsSpotThroughATurn() {
		val spot = PhotoFraming(centerX = 0.3f, centerY = 0.2f)
		assertEquals(spot.turned().place(0.3f, 0.2f), spot.turned().centerX to spot.turned().centerY)
		assertEquals(spot.flipped().place(0.3f, 0.2f), spot.flipped().centerX to spot.flipped().centerY)
	}
}
