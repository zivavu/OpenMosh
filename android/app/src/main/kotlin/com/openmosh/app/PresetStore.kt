package com.openmosh.app

import android.content.Context
import android.util.Log
import androidx.core.content.edit
import com.openmosh.engine.Preset
import com.openmosh.engine.PresetJson
import java.io.File

/** Stores user-saved presets locally as JSON and tracks bookmarked starter preset IDs. */
class PresetStore(context: Context) {
	private val file = File(context.filesDir, "saved_presets.json")
	private val prefs = context.getSharedPreferences("presets", Context.MODE_PRIVATE)

	fun loadSaved(): List<Preset> {
		if (!file.exists()) return emptyList()
		return runCatching { PresetJson.decodeList(file.readText()) }
			.onFailure { Log.w(TAG, "couldn't read saved presets", it) }
			.getOrDefault(emptyList())
	}

	fun saveAll(presets: List<Preset>) {
		runCatching {
			val tmp = File(file.parentFile, "${file.name}.tmp")
			tmp.writeText(PresetJson.encodeList(presets))
			if (!tmp.renameTo(file)) {
				file.writeText(PresetJson.encodeList(presets))
				tmp.delete()
			}
		}.onFailure { Log.w(TAG, "couldn't write saved presets", it) }
	}

	fun loadLikedIds(): Set<String> = prefs.getStringSet(KEY_LIKED, emptySet()).orEmpty().toSet()

	fun saveLikedIds(ids: Set<String>) {
		prefs.edit { putStringSet(KEY_LIKED, ids.toSet()) }
	}

	private companion object {
		const val TAG = "PresetStore"
		const val KEY_LIKED = "likedIds"
	}
}
