package com.openmosh.engine

import kotlin.math.sqrt

/**
 * Whether a rolled frame is worth keeping, judged from a small RGBA sample of it.
 * Mirrors the web's `editor/frame-check.ts`; change them together.
 */
object FrameCheck {
	private const val MIN_MEAN = 0.04
	private const val MAX_MEAN = 0.96

	/** Luminance spread below this is one flat colour. */
	private const val MIN_SPREAD = 0.035

	/** Neighbouring pixels of a picture move together; noise doesn't. */
	private const val MIN_NEIGHBOUR_CORRELATION = 0.25

	/** True when the frame is near black, near white, flat, or pure noise. */
	fun looksDead(rgba: ByteArray, width: Int, height: Int): Boolean {
		val n = width * height
		if (n == 0) return false
		val lum = DoubleArray(n) { i ->
			val r = rgba[i * 4].toInt() and 0xff
			val g = rgba[i * 4 + 1].toInt() and 0xff
			val b = rgba[i * 4 + 2].toInt() and 0xff
			(0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
		}
		val mean = lum.average()
		if (mean < MIN_MEAN || mean > MAX_MEAN) return true
		val variance = lum.sumOf { (it - mean) * (it - mean) } / n
		if (sqrt(variance) < MIN_SPREAD) return true
		if (width < 2) return false
		var covariance = 0.0
		var pairs = 0
		for (y in 0 until height) {
			for (x in 0 until width - 1) {
				val i = y * width + x
				covariance += (lum[i] - mean) * (lum[i + 1] - mean)
				pairs++
			}
		}
		return covariance / pairs / variance < MIN_NEIGHBOUR_CORRELATION
	}
}
