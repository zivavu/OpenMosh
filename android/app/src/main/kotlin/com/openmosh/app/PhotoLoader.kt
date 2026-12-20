package com.openmosh.app

import android.content.ContentResolver
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import kotlin.math.roundToInt

/** Decodes user-selected photos upright and scaled to at most [maxSide] on the long edge. */
object PhotoLoader {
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
