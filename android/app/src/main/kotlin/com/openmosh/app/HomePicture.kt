package com.openmosh.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Shader
import androidx.compose.ui.graphics.toArgb
import androidx.core.graphics.createBitmap

/** The home screen's picture: the app's name set as a poster, there to be moshed. */
fun homePicture(context: Context, width: Int, height: Int): Bitmap {
	val picture = createBitmap(width, height)
	val canvas = Canvas(picture)
	canvas.drawColor(OpenMoshColors.Ink.toArgb())
	val face = context.resources.getFont(R.font.archivo)
	val span = width * 0.9f
	val words = listOf("OPEN", "MOSH").map { word ->
		val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
			typeface = face
			fontVariationSettings = "'wght' 800, 'wdth' 125"
			textSize = 100f
			letterSpacing = -0.02f
		}
		paint.textSize *= span / paint.measureText(word)
		word to paint
	}
	val pitch = words.maxOf { (_, paint) -> paint.textSize } * 0.8f
	val left = (width - span) / 2
	val first = height * 0.34f
	val ghost = LinearGradient(
		0f,
		0f,
		width.toFloat(),
		height * 0.7f,
		intArrayOf(OpenMoshColors.Mosh.toArgb(), OpenMoshColors.Rec.toArgb(), OpenMoshColors.Live.toArgb()),
		null,
		Shader.TileMode.CLAMP,
	)
	val rows = (first / pitch).toInt() + 1
	for (row in -rows..((height - first) / pitch).toInt() + 1) {
		val (word, paint) = words[row.mod(2)]
		if (row in 0..1) {
			paint.shader = null
			paint.color = OpenMoshColors.TextPrimary.toArgb()
		} else {
			paint.shader = ghost
			paint.alpha = GHOST_ALPHA
		}
		canvas.drawText(word, left, first + row * pitch, paint)
	}
	return picture
}

private const val GHOST_ALPHA = 46
