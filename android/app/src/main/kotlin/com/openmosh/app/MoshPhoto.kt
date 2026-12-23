package com.openmosh.app

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RectF
import com.openmosh.engine.PhotoFraming
import com.openmosh.engine.SubjectMaskDetector

/** The photo in the feed. [full] stays as it came, so its framing can always be changed. */
class MoshPhoto(val full: Bitmap, val framing: PhotoFraming = PhotoFraming()) {
	/** What the feed moshes. */
	val shown: Bitmap = full.framed(framing)

	/** Its subjects by detector, so drawn ones survive a look at the other. */
	val picks = mutableMapOf<SubjectMaskDetector, SubjectPicks>()

	fun framed(next: PhotoFraming) = MoshPhoto(full, next)
}

val FramingPaint = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)

private fun Bitmap.framed(framing: PhotoFraming): Bitmap {
	if (framing.keepsAll) return this
	val (w, h) = framing.outputSize(width, height)
	return Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).also {
		Canvas(it).drawBitmap(this, framing.matrixInto(RectF(0f, 0f, w.toFloat(), h.toFloat()), width, height), FramingPaint)
	}
}

/** Draws a [width] x [height] photo so that the part this framing keeps fills [frame]. */
fun PhotoFraming.matrixInto(frame: RectF, width: Int, height: Int): Matrix {
	val cut = cut(width, height)
	val (turnedW, turnedH) = turnedSize(width, height)
	val scaleX = frame.width() / cut.width
	val scaleY = frame.height() / cut.height
	val corners = floatArrayOf(0f, 0f, width.toFloat(), 0f, 0f, height.toFloat())
	val placed = FloatArray(6)
	for (i in 0 until 3) {
		val (x, y) = place(corners[i * 2] / width, corners[i * 2 + 1] / height)
		placed[i * 2] = frame.left + (x * turnedW - cut.left) * scaleX
		placed[i * 2 + 1] = frame.top + (y * turnedH - cut.top) * scaleY
	}
	return Matrix().apply { setPolyToPoly(corners, 0, placed, 0, 3) }
}
