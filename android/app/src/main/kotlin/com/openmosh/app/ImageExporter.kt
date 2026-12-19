package com.openmosh.app

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.core.content.FileProvider
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Saves moshed photos and MP4 clips to the device gallery or prepares share intents. */
object ImageExporter {
	val PHOTO_FOLDER: String = "${Environment.DIRECTORY_PICTURES}/OpenMosh"
	val VIDEO_FOLDER: String = "${Environment.DIRECTORY_MOVIES}/OpenMosh"

	fun newRecordingFile(context: Context): File {
		val dir = File(context.cacheDir, "shared").apply { mkdirs() }
		dir.listFiles()?.filter { it.name.endsWith(".mp4") }?.forEach { it.delete() }
		return File(dir, "OpenMosh_${timestamp()}.mp4")
	}

	suspend fun saveToGallery(context: Context, bitmap: Bitmap): Uri? = withContext(Dispatchers.IO) {
		val filename = "OpenMosh_${timestamp()}.png"
		val resolver = context.contentResolver
		val values = ContentValues().apply {
			put(MediaStore.Images.Media.DISPLAY_NAME, filename)
			put(MediaStore.Images.Media.MIME_TYPE, "image/png")
			if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
				put(MediaStore.Images.Media.RELATIVE_PATH, PHOTO_FOLDER)
				put(MediaStore.Images.Media.IS_PENDING, 1)
			}
		}
		val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values) ?: return@withContext null
		val ok = runCatching {
			resolver.openOutputStream(uri)?.use { out ->
				bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
			} ?: false
		}.getOrDefault(false)
		if (!ok) {
			resolver.delete(uri, null, null)
			return@withContext null
		}
		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
			values.clear()
			values.put(MediaStore.Images.Media.IS_PENDING, 0)
			resolver.update(uri, values, null, null)
		}
		uri
	}

	suspend fun saveVideoToGallery(context: Context, file: File): Uri? = withContext(Dispatchers.IO) {
		if (!file.exists() || file.length() == 0L) return@withContext null
		val filename = "OpenMosh_${timestamp()}.mp4"
		val resolver = context.contentResolver
		val values = ContentValues().apply {
			put(MediaStore.Video.Media.DISPLAY_NAME, filename)
			put(MediaStore.Video.Media.MIME_TYPE, "video/mp4")
			if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
				put(MediaStore.Video.Media.RELATIVE_PATH, VIDEO_FOLDER)
				put(MediaStore.Video.Media.IS_PENDING, 1)
			}
		}
		val uri = resolver.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, values) ?: return@withContext null
		val ok = runCatching {
			resolver.openOutputStream(uri)?.use { out ->
				file.inputStream().use { input -> input.copyTo(out) }
			} != null
		}.getOrDefault(false)
		if (!ok) {
			resolver.delete(uri, null, null)
			return@withContext null
		}
		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
			values.clear()
			values.put(MediaStore.Video.Media.IS_PENDING, 0)
			resolver.update(uri, values, null, null)
		}
		uri
	}

	suspend fun createShareIntent(context: Context, bitmap: Bitmap): Intent? = withContext(Dispatchers.IO) {
		val dir = File(context.cacheDir, "shared").apply { mkdirs() }
		dir.listFiles()?.filter { it.name.endsWith(".png") }?.forEach { it.delete() }
		val outFile = File(dir, "OpenMosh_${timestamp()}.png")
		val ok = runCatching {
			outFile.outputStream().use { out ->
				bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
			}
		}.getOrDefault(false)
		if (!ok) return@withContext null
		val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", outFile)
		Intent(Intent.ACTION_SEND).apply {
			type = "image/png"
			putExtra(Intent.EXTRA_STREAM, uri)
			addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
		}
	}

	fun createVideoShareIntent(context: Context, file: File): Intent? {
		if (!file.exists() || file.length() == 0L) return null
		val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
		return Intent(Intent.ACTION_SEND).apply {
			type = "video/mp4"
			putExtra(Intent.EXTRA_STREAM, uri)
			addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
		}
	}

	fun createViewIntent(uri: Uri, isVideo: Boolean): Intent =
		Intent(Intent.ACTION_VIEW).apply {
			setDataAndType(uri, if (isVideo) "video/mp4" else "image/png")
			addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
		}

	private fun timestamp(): String =
		SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date())
}
