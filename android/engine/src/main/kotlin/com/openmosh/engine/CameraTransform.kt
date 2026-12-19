package com.openmosh.engine

import kotlin.math.abs

/**
 * Pure UV and dimension math for turning a Camera2 [android.graphics.SurfaceTexture] into an
 * upright top-down FBO texture matching OpenMosh's row-0-is-top convention.
 */
object CameraTransform {
	/** Clockwise degrees needed to rotate a raw unrotated sensor buffer to screen orientation. */
	fun rotationDegrees(sensorOrientation: Int, displayRotation: Int, frontFacing: Boolean): Int {
		val raw = if (frontFacing) sensorOrientation + displayRotation else sensorOrientation - displayRotation
		return ((raw % 360) + 360) % 360
	}

	/**
	 * True when [stMatrix] (from `SurfaceTexture.getTransformMatrix`) already bakes a 90/270-degree
	 * quarter turn from the camera HAL, as Camera2 does on phones in natural portrait orientation.
	 */
	fun stMatrixHasQuarterTurn(stMatrix: FloatArray): Boolean =
		abs(stMatrix[1]) > abs(stMatrix[0])

	/**
	 * Clockwise degrees of extra rotation to apply on top of [stMatrix]. When Camera2 has already
	 * rotated the SurfaceTexture to natural orientation, only UI [displayRotation] needs compensation.
	 */
	fun extraRotationDegrees(
		stMatrix: FloatArray,
		sensorOrientation: Int,
		displayRotation: Int,
		frontFacing: Boolean,
	): Int {
		if (stMatrixHasQuarterTurn(stMatrix)) {
			return ((360 - displayRotation) % 360 + 360) % 360
		}
		return rotationDegrees(sensorOrientation, displayRotation, frontFacing)
	}

	/**
	 * True when a front-facing preview still needs a horizontal selfie mirror on top of [stMatrix].
	 * A SurfaceTexture matrix with only the top-down-to-GL Y flip has negative 2x2 determinant;
	 * when the platform also bakes horizontal mirroring, the two flips cancel to a positive determinant.
	 */
	fun needsMirrorX(stMatrix: FloatArray, frontFacing: Boolean): Boolean {
		if (!frontFacing) return false
		val det = stMatrix[0] * stMatrix[5] - stMatrix[1] * stMatrix[4]
		return det < 0f
	}

	/** Upright texture dimensions for a camera buffer of [bufferW]x[bufferH]. */
	fun uprightSize(bufferW: Int, bufferH: Int, sensorOrientation: Int, displayRotation: Int): Pair<Int, Int> =
		if (((sensorOrientation + displayRotation) % 180 + 180) % 180 != 0) bufferH to bufferW
		else bufferW to bufferH

	/**
	 * Maps a top-down FBO UV ([fx], [fy], where fy=0 is picture top) to pre-SurfaceTexture
	 * bottom-up GL coordinates, applying [extraRotation] clockwise and optional [mirrorX].
	 */
	fun mapUv(fx: Float, fy: Float, extraRotation: Int, mirrorX: Boolean): Pair<Float, Float> {
		val ux = if (mirrorX) 1f - fx else fx
		val uy = 1f - fy
		return when (((extraRotation % 360) + 360) % 360) {
			90 -> (1f - uy) to ux
			180 -> (1f - ux) to (1f - uy)
			270 -> uy to (1f - ux)
			else -> ux to uy
		}
	}

	/** Column-major 4x4 matrix encoding [mapUv]. */
	fun uvMatrix(extraRotation: Int, mirrorX: Boolean): FloatArray {
		val (x0, y0) = mapUv(0f, 0f, extraRotation, mirrorX)
		val (x1, y1) = mapUv(1f, 0f, extraRotation, mirrorX)
		val (x2, y2) = mapUv(0f, 1f, extraRotation, mirrorX)
		val dxX = x1 - x0
		val dxY = y1 - y0
		val dyX = x2 - x0
		val dyY = y2 - y0
		return floatArrayOf(
			dxX, dxY, 0f, 0f,
			dyX, dyY, 0f, 0f,
			0f, 0f, 1f, 0f,
			x0, y0, 0f, 1f,
		)
	}

	/** Column-major 4x4 matrix multiplication: returns [a] * [b]. */
	fun multiply4x4(a: FloatArray, b: FloatArray, out: FloatArray = FloatArray(16)): FloatArray {
		for (col in 0 until 4) {
			val b0 = b[col * 4]
			val b1 = b[col * 4 + 1]
			val b2 = b[col * 4 + 2]
			val b3 = b[col * 4 + 3]
			for (row in 0 until 4) {
				out[col * 4 + row] =
					a[row] * b0 +
					a[4 + row] * b1 +
					a[8 + row] * b2 +
					a[12 + row] * b3
			}
		}
		return out
	}
}
