package com.openmosh.engine

import kotlin.math.roundToInt

/** A preview's render size and the part of it that is kept. */
data class PreviewCut(val renderW: Int, val renderH: Int, val x: Int, val y: Int, val w: Int, val h: Int)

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

	/** The picture covering [outW]x[outH], cut a little above its middle, where faces tend to be. */
	fun previewCut(srcW: Int, srcH: Int, outW: Int, outH: Int): PreviewCut {
		val scale = maxOf(outW.toFloat() / srcW, outH.toFloat() / srcH)
		val renderW = (srcW * scale).roundToInt().coerceIn(outW, maxOf(outW, MAX_PREVIEW_SIDE))
		val renderH = (srcH * scale).roundToInt().coerceIn(outH, maxOf(outH, MAX_PREVIEW_SIDE))
		return PreviewCut(renderW, renderH, (renderW - outW) / 2, ((renderH - outH) * PREVIEW_FOCUS).roundToInt(), outW, outH)
	}

	private const val MAX_PREVIEW_SIDE = 2048
	private const val PREVIEW_FOCUS = 0.4f
}
