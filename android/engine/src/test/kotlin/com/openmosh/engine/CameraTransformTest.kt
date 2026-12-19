package com.openmosh.engine

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CameraTransformTest {
	// Typical Camera2 portrait SurfaceTexture matrix (HAL already baked 90-deg rotation + Y-flip, det = -1).
	private val halRotatedBack = floatArrayOf(
		0f, -1f, 0f, 0f,
		-1f, 0f, 0f, 0f,
		0f, 0f, 1f, 0f,
		1f, 1f, 0f, 1f,
	)

	// Typical Camera2 front camera SurfaceTexture matrix (HAL baked 270-deg rotation + Y-flip + H-mirror, det = +1).
	private val halRotatedMirroredFront = floatArrayOf(
		0f, 1f, 0f, 0f,
		-1f, 0f, 0f, 0f,
		0f, 0f, 1f, 0f,
		1f, 0f, 0f, 1f,
	)

	// Unrotated SurfaceTexture matrix (Y-flip only, det = -1).
	private val unrotatedFlipY = floatArrayOf(
		1f, 0f, 0f, 0f,
		0f, -1f, 0f, 0f,
		0f, 0f, 1f, 0f,
		0f, 1f, 0f, 1f,
	)

	@Test
	fun skipsSensorRotationWhenStMatrixAlreadyRotated() {
		assertTrue(CameraTransform.stMatrixHasQuarterTurn(halRotatedBack))
		assertEquals(0, CameraTransform.extraRotationDegrees(halRotatedBack, 90, 0, frontFacing = false))
		assertEquals(270, CameraTransform.extraRotationDegrees(halRotatedBack, 90, 90, frontFacing = false))
		assertEquals(180, CameraTransform.extraRotationDegrees(halRotatedBack, 90, 180, frontFacing = false))
		assertEquals(90, CameraTransform.extraRotationDegrees(halRotatedBack, 90, 270, frontFacing = false))
	}

	@Test
	fun appliesSensorRotationWhenStMatrixIsUnrotated() {
		assertFalse(CameraTransform.stMatrixHasQuarterTurn(unrotatedFlipY))
		assertEquals(90, CameraTransform.extraRotationDegrees(unrotatedFlipY, 90, 0, frontFacing = false))
		assertEquals(0, CameraTransform.extraRotationDegrees(unrotatedFlipY, 90, 90, frontFacing = false))
		assertEquals(270, CameraTransform.extraRotationDegrees(unrotatedFlipY, 270, 0, frontFacing = true))
	}

	@Test
	fun detectsWhetherFrontCameraIsAlreadyMirrored() {
		assertFalse(CameraTransform.needsMirrorX(halRotatedBack, frontFacing = false))
		assertFalse(CameraTransform.needsMirrorX(halRotatedMirroredFront, frontFacing = true))
		assertTrue(CameraTransform.needsMirrorX(halRotatedBack, frontFacing = true))
		assertTrue(CameraTransform.needsMirrorX(unrotatedFlipY, frontFacing = true))
	}

	@Test
	fun uprightSizeSwapsForPortraitSensors() {
		assertEquals(720 to 1280, CameraTransform.uprightSize(1280, 720, sensorOrientation = 90, displayRotation = 0))
		assertEquals(1280 to 720, CameraTransform.uprightSize(1280, 720, sensorOrientation = 90, displayRotation = 90))
		assertEquals(720 to 1280, CameraTransform.uprightSize(1280, 720, sensorOrientation = 270, displayRotation = 0))
		assertEquals(1280 to 720, CameraTransform.uprightSize(1280, 720, sensorOrientation = 0, displayRotation = 0))
	}

	@Test
	fun uvMatrixMatchesDirectMappingAcrossAllOrientations() {
		val corners = listOf(0f to 0f, 1f to 0f, 0f to 1f, 1f to 1f, 0.25f to 0.75f)
		for (mirror in listOf(false, true)) {
			for (rot in listOf(0, 90, 180, 270)) {
				val m = CameraTransform.uvMatrix(rot, mirror)
				for ((fx, fy) in corners) {
					val (wantX, wantY) = CameraTransform.mapUv(fx, fy, rot, mirror)
					val gotX = m[0] * fx + m[4] * fy + m[12]
					val gotY = m[1] * fx + m[5] * fy + m[13]
					assertEquals("rot=$rot mirror=$mirror ($fx,$fy).x", wantX, gotX, 1e-5f)
					assertEquals("rot=$rot mirror=$mirror ($fx,$fy).y", wantY, gotY, 1e-5f)
				}
			}
		}
	}
}
