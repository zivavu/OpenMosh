package com.openmosh.app

import android.content.Context
import android.util.Log
import androidx.core.content.edit
import com.openmosh.engine.Preset
import com.openmosh.engine.PresetJson
import java.io.File

/** Stores user-saved presets locally as JSON, what was last backed up, and bookmarked starter preset IDs. */
class PresetStore(context: Context) {
	private val file = File(context.filesDir, "saved_presets.json")
	private val prefs = context.getSharedPreferences("presets", Context.MODE_PRIVATE)

	private val backedUpFile = File(context.filesDir, "backed_up_presets.json")

	fun loadSaved(): List<Preset> = read(file).orEmpty()

	fun saveAll(presets: List<Preset>) = write(file, presets)

	/** What [uid]'s account held when this phone last matched it; null where it never has. */
	fun loadBackedUp(uid: String): List<Preset>? =
		if (prefs.getString(KEY_BACKED_UP_BY, null) == uid) read(backedUpFile) else null

	fun saveBackedUp(uid: String, presets: List<Preset>) {
		// Written under no name first, so another account's list is never taken for this one's.
		if (prefs.getString(KEY_BACKED_UP_BY, null) != uid) forgetBackedUp()
		write(backedUpFile, presets)
		prefs.edit { putString(KEY_BACKED_UP_BY, uid) }
	}

	/** The signed-in account's, for when it can't be asked. */
	var nickname: String?
		get() = prefs.getString(KEY_NICKNAME, null)
		set(value) = prefs.edit { putString(KEY_NICKNAME, value) }

	fun forgetBackedUp() = prefs.edit(commit = true) { remove(KEY_BACKED_UP_BY) }

	private fun read(from: File): List<Preset>? {
		if (!from.exists()) return null
		return runCatching { PresetJson.decodeList(from.readText()) }
			.onFailure { Log.w(TAG, "couldn't read ${from.name}", it) }
			.getOrNull()
	}

	private fun write(to: File, presets: List<Preset>) {
		runCatching {
			val tmp = File(to.parentFile, "${to.name}.tmp")
			tmp.writeText(PresetJson.encodeList(presets))
			if (!tmp.renameTo(to)) {
				to.writeText(PresetJson.encodeList(presets))
				tmp.delete()
			}
		}.onFailure { Log.w(TAG, "couldn't write ${to.name}", it) }
	}

	fun loadLikedIds(): Set<String> = prefs.getStringSet(KEY_LIKED, emptySet()).orEmpty().toSet()

	fun saveLikedIds(ids: Set<String>) {
		prefs.edit { putStringSet(KEY_LIKED, ids.toSet()) }
	}

	private companion object {
		const val TAG = "PresetStore"
		const val KEY_LIKED = "likedIds"
		const val KEY_BACKED_UP_BY = "backedUpBy"
		const val KEY_NICKNAME = "nickname"
	}
}
