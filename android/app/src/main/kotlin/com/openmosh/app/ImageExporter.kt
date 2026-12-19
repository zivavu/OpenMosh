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

/** Saves moshed frames to the device gallery or prepares a temporary PNG for Android's share sheet. */
object ImageExporter {
	suspend fun saveToGallery(context: Context, bitmap: Bitmap): Uri? = withContext(Dispatchers.IO) {
		val filename = "OpenMosh_${timestamp()}.png"
		val resolver = context.contentResolver
		val values = ContentValues().apply {
			put(MediaStore.Images.Media.DISPLAY_NAME, filename)
			put(MediaStore.Images.Media.MIME_TYPE, "image/png")
			if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
				put(MediaStore.Images.Media.RELATIVE_PATH, "${Environment.DIRECTORY_PICTURES}/OpenMosh")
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

	suspend fun createShareIntent(context: Context, bitmap: Bitmap): Intent? = withContext(Dispatchers.IO) {
		val dir = File(context.cacheDir, "shared").apply { mkdirs() }
		dir.listFiles()?.forEach { it.delete() }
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

	private fun timestamp(): String =
		SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date())
}
