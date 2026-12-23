package com.openmosh.engine

import kotlin.math.roundToInt

/** The shapes a photo can be cut to, as width over height. Null keeps the photo's own. */
enum class PhotoRatio(val label: String, val value: Float?) {
	ORIGINAL("Original", null),
	SQUARE("1:1", 1f),
	PORTRAIT_4_5("4:5", 4f / 5f),
	PORTRAIT_3_4("3:4", 3f / 4f),
	PORTRAIT_9_16("9:16", 9f / 16f),
	LANDSCAPE_4_3("4:3", 4f / 3f),
	LANDSCAPE_16_9("16:9", 16f / 9f),
}

/** The part of a turned photo that is kept, in its pixels. */
data class PhotoCut(val left: Float, val top: Float, val width: Float, val height: Float)

/**
 * How a photo is turned, mirrored and cut before it is moshed. The turn comes first, then the
 * mirror, and the center is a share of the photo as it stands after both.
 */
data class PhotoFraming(
	val ratio: PhotoRatio = PhotoRatio.ORIGINAL,
	val quarterTurns: Int = 0,
	val mirrored: Boolean = false,
	val centerX: Float = 0.5f,
	val centerY: Float = 0.5f,
	val zoom: Float = 1f,
) {
	val keepsAll: Boolean
		get() = ratio == PhotoRatio.ORIGINAL && quarterTurns == 0 && !mirrored && zoom == 1f

	/** The size of a [width] x [height] photo once turned. */
	fun turnedSize(width: Int, height: Int): Pair<Int, Int> =
		if (quarterTurns % 2 == 0) width to height else height to width

	/** What is kept of a [width] x [height] photo: the largest cut of the ratio, less the zoom. */
	fun cut(width: Int, height: Int): PhotoCut {
		val (w, h) = turnedSize(width, height)
		val shape = ratio.value ?: (w.toFloat() / h)
		val cutW = minOf(w.toFloat(), h * shape) / zoom
		val cutH = minOf(h.toFloat(), w / shape) / zoom
		return PhotoCut(
			left = (centerX * w - cutW / 2).coerceIn(0f, maxOf(0f, w - cutW)),
			top = (centerY * h - cutH / 2).coerceIn(0f, maxOf(0f, h - cutH)),
			width = cutW,
			height = cutH,
		)
	}

	/** The size of the picture this makes from a [width] x [height] photo. */
	fun outputSize(width: Int, height: Int): Pair<Int, Int> =
		cut(width, height).let { maxOf(1, it.width.roundToInt()) to maxOf(1, it.height.roundToInt()) }

	/** Where a point of the photo ends up once turned and mirrored, both as shares of its sides. */
	fun place(x: Float, y: Float): Pair<Float, Float> {
		val (turnedX, turnedY) = when (quarterTurns) {
			1 -> 1f - y to x
			2 -> 1f - x to 1f - y
			3 -> y to 1f - x
			else -> x to y
		}
		return (if (mirrored) 1f - turnedX else turnedX) to turnedY
	}

	/** Moves the cut by turned pixels, stopping at the photo's edges. */
	fun moved(dx: Float, dy: Float, width: Int, height: Int): PhotoFraming {
		val (w, h) = turnedSize(width, height)
		val now = cut(width, height)
		val left = (now.left + dx).coerceIn(0f, maxOf(0f, w - now.width))
		val top = (now.top + dy).coerceIn(0f, maxOf(0f, h - now.height))
		return copy(centerX = (left + now.width / 2) / w, centerY = (top + now.height / 2) / h)
	}

	fun zoomedBy(by: Float) = copy(zoom = (zoom * by).coerceIn(1f, MAX_ZOOM))

	/** A quarter turn clockwise as seen, so a mirrored photo turns the other way underneath. */
	fun turned() = copy(
		quarterTurns = (quarterTurns + if (mirrored) 3 else 1) % 4,
		centerX = 1f - centerY,
		centerY = centerX,
	)

	/** Left and right swapped as seen. */
	fun flipped() = copy(mirrored = !mirrored, centerX = 1f - centerX)

	private companion object {
		const val MAX_ZOOM = 5f
	}
}
