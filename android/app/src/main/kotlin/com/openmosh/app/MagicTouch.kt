package com.openmosh.app

import android.content.res.AssetManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import com.openmosh.engine.HintedSegmenter
import com.openmosh.engine.PhotoCrop
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.channels.FileChannel
import org.tensorflow.lite.Interpreter

/** MediaPipe's MagicTouch model: finds the object under a hint, on the device and offline. */
class MagicTouch(private val assets: AssetManager) {
	private var interpreter: Interpreter? = null
	private var closed = false

	/** Runs [block] with the model looking at [photo]; one caller at a time. */
	@Synchronized
	fun <T> lookingAt(photo: Bitmap, block: (HintedSegmenter) -> T): T {
		check(!closed) { "the model is closed" }
		val model = interpreter ?: load().also { interpreter = it }
		val size = HintedSegmenter.SIZE
		val square = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
		val pixels = IntArray(size * size)
		val input = floats(size * size * INPUT_CHANNELS)
		val output = floats(size * size)
		try {
			return block { crop, hint ->
				square.fillWith(photo, crop)
				square.getPixels(pixels, 0, size, 0, 0, size, size)
				input.rewind()
				for (i in pixels.indices) {
					val color = pixels[i]
					input.putFloat(Color.red(color) / 255f)
					input.putFloat(Color.green(color) / 255f)
					input.putFloat(Color.blue(color) / 255f)
					input.putFloat(hint[i])
				}
				input.rewind()
				output.rewind()
				model.run(input, output)
				output.rewind()
				FloatArray(size * size).also { output.asFloatBuffer().get(it) }
			}
		} finally {
			square.recycle()
		}
	}

	@Synchronized
	fun close() {
		closed = true
		interpreter?.close()
		interpreter = null
	}

	private fun load(): Interpreter = assets.openFd(MODEL).use { file ->
		file.createInputStream().channel.use { channel ->
			val model = channel.map(FileChannel.MapMode.READ_ONLY, file.startOffset, file.declaredLength)
			Interpreter(model, Interpreter.Options().setNumThreads(THREADS))
		}
	}

	private fun Bitmap.fillWith(photo: Bitmap, crop: PhotoCrop) {
		val toSquare = Matrix().apply {
			setTranslate(-crop.left * photo.width, -crop.top * photo.height)
			postScale(
				width / ((crop.right - crop.left) * photo.width),
				height / ((crop.bottom - crop.top) * photo.height),
			)
		}
		eraseColor(Color.BLACK)
		Canvas(this).drawBitmap(photo, toSquare, Paint(Paint.FILTER_BITMAP_FLAG))
	}

	private fun floats(count: Int) = ByteBuffer.allocateDirect(count * Float.SIZE_BYTES).order(ByteOrder.nativeOrder())

	private companion object {
		const val MODEL = "magic_touch.tflite"
		const val INPUT_CHANNELS = 4
		const val THREADS = 4
	}
}
