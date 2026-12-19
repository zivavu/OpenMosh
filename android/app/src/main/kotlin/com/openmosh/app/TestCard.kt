package com.openmosh.app

import android.content.ContentResolver
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.ImageDecoder
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Shader
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import kotlin.math.roundToInt

/** Something to mosh before a photo is picked. */
object TestCard {
	fun draw(width: Int, height: Int): Bitmap {
		val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
		val canvas = Canvas(bitmap)
		val paint = Paint(Paint.ANTI_ALIAS_FLAG)
		paint.shader = LinearGradient(
			0f, 0f, width.toFloat(), height.toFloat(),
			intArrayOf(0xff1b0b3a.toInt(), 0xffd6246e.toInt(), 0xfff5b700.toInt()),
			null, Shader.TileMode.CLAMP,
		)
		canvas.drawRect(0f, 0f, width.toFloat(), height.toFloat(), paint)
		paint.shader = null
		val rings = intArrayOf(0xff6ee7c0.toInt(), 0xff2ec4f1.toInt(), 0xfffdfdfd.toInt())
		for (i in 0 until 9) {
			paint.color = rings[i % rings.size]
			paint.alpha = 200
			canvas.drawCircle(width * (0.2f + 0.08f * i), height * (0.25f + 0.06f * i), width * 0.09f, paint)
		}
		paint.color = 0xffffffff.toInt()
		paint.textSize = width * 0.14f
		paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
		paint.textAlign = Paint.Align.CENTER
		canvas.drawText("OpenMosh", width / 2f, height * 0.82f, paint)
		return bitmap
	}

	/** A picked photo, decoded upright and at most [maxSide] on its long side. */
	fun load(resolver: ContentResolver, uri: Uri, maxSide: Int = 1280): Bitmap? {
		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
			return runCatching {
				val src = ImageDecoder.createSource(resolver, uri)
				ImageDecoder.decodeBitmap(src) { decoder, info, _ ->
					decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
					val w = info.size.width
					val h = info.size.height
					val long = maxOf(w, h)
					if (long > maxSide) {
						val scale = maxSide.toFloat() / long
						decoder.setTargetSize(
							maxOf(1, (w * scale).roundToInt()),
							maxOf(1, (h * scale).roundToInt()),
						)
					}
				}
			}.getOrNull()
		}
		val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
		resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
		if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
		var sample = 1
		while (maxOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= maxSide) sample *= 2
		val opts = BitmapFactory.Options().apply {
			inSampleSize = sample
			inPreferredConfig = Bitmap.Config.ARGB_8888
		}
		val decoded = resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, opts) } ?: return null
		val long = maxOf(decoded.width, decoded.height)
		if (long <= maxSide) return decoded
		val scale = maxSide.toFloat() / long
		val scaled = Bitmap.createScaledBitmap(
			decoded,
			maxOf(1, (decoded.width * scale).roundToInt()),
			maxOf(1, (decoded.height * scale).roundToInt()),
			true,
		)
		if (scaled !== decoded) decoded.recycle()
		return scaled
	}
}
