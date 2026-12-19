package com.openmosh.engine

import kotlin.math.roundToInt

/** Picks hardware-encoder-safe H.264 dimensions preserving the source aspect ratio. */
object VideoSizing {
	/**
	 * Scales [srcW]x[srcH] so its short side is at most [maxShortSide] and long side is at most
	 * [maxLongSide], rounded to multiples of 16 so hardware AVC encoders accept it everywhere.
	 */
	fun encodeSize(
		srcW: Int,
		srcH: Int,
		maxShortSide: Int = 720,
		maxLongSide: Int = 1280,
	): Pair<Int, Int> {
		if (srcW <= 0 || srcH <= 0) return maxShortSide to maxLongSide
		val short = minOf(srcW, srcH)
		val long = maxOf(srcW, srcH)
		val scale = minOf(1f, maxShortSide.toFloat() / short, maxLongSide.toFloat() / long)
		val w = roundTo16((srcW * scale).roundToInt())
		val h = roundTo16((srcH * scale).roundToInt())
		return w to h
	}

	private fun roundTo16(v: Int): Int = ((v + 8) / 16).coerceAtLeast(1) * 16
}
