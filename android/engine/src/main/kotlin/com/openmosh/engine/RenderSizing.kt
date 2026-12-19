package com.openmosh.engine

import kotlin.math.roundToInt

/** Display and working resolutions for a source picture inside a view. */
object RenderSizing {
	/** Default cap on the working render target's short side in pixels. */
	const val DEFAULT_MAX_SHORT_SIDE = 720

	/** The picture's size letterboxed into the view at its own aspect. */
	fun fitSize(srcW: Int, srcH: Int, viewW: Int, viewH: Int): Pair<Int, Int> {
		if (srcW <= 0 || srcH <= 0 || viewW <= 0 || viewH <= 0) return 1 to 1
		val scale = minOf(viewW.toFloat() / srcW, viewH.toFloat() / srcH)
		return maxOf(1, (srcW * scale).roundToInt()) to maxOf(1, (srcH * scale).roundToInt())
	}

	/**
	 * Working size for effect passes: never larger than the on-screen [fitSize] and with its
	 * short side capped at [maxShortSide], preserving the picture's aspect ratio.
	 */
	fun workSize(
		srcW: Int,
		srcH: Int,
		viewW: Int,
		viewH: Int,
		maxShortSide: Int = DEFAULT_MAX_SHORT_SIDE,
	): Pair<Int, Int> {
		val (fitW, fitH) = fitSize(srcW, srcH, viewW, viewH)
		val short = minOf(fitW, fitH)
		if (maxShortSide <= 0 || short <= maxShortSide) return fitW to fitH
		val scale = maxShortSide.toFloat() / short
		return maxOf(1, (fitW * scale).roundToInt()) to maxOf(1, (fitH * scale).roundToInt())
	}
}
