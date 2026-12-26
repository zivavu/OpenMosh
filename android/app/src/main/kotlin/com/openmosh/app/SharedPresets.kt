package com.openmosh.app

import android.content.Context
import android.util.Log
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.edit
import com.google.firebase.firestore.DocumentSnapshot
import com.openmosh.engine.EffectPack
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.json.Json

/** Whose presets and which ones this phone never shows. */
class HiddenPresets(context: Context) {
	private val prefs = context.getSharedPreferences("shared", Context.MODE_PRIVATE)

	/** Blocked people: the nickname each had, by uid. */
	var blocked by mutableStateOf(load())
		private set
	private var reported by mutableStateOf(prefs.getStringSet(REPORTED, emptySet()).orEmpty().toSet())

	fun hides(shared: SharedPreset) = shared.owner in blocked || shared.id in reported

	fun block(owner: String, nickname: String) = saveBlocked(blocked + (owner to nickname))

	fun unblock(owner: String) = saveBlocked(blocked - owner)

	fun markReported(shared: SharedPreset) {
		reported = reported + shared.id
		prefs.edit { putStringSet(REPORTED, reported) }
	}

	private fun saveBlocked(people: Map<String, String>) {
		blocked = people
		prefs.edit { putString(BLOCKED, Json.encodeToString(people)) }
	}

	private fun load(): Map<String, String> =
		runCatching { Json.decodeFromString<Map<String, String>>(prefs.getString(BLOCKED, null) ?: "{}") }.getOrDefault(emptyMap())

	private companion object {
		const val BLOCKED = "blocked"
		const val REPORTED = "reported"
	}
}

/** Everyone's public presets, newest first, fetched a page at a time as the feed nears their end. */
class SharedPresets(
	private val cloud: PresetCloud,
	private val pack: EffectPack,
	private val hidden: HiddenPresets,
	private val myUid: () -> String?,
	private val hasSaved: (presetId: String) -> Boolean,
) {
	private val fetched = mutableStateListOf<SharedPreset>()
	private var next: DocumentSnapshot? = null
	private var retryAt = 0L

	var loading by mutableStateOf(false)
		private set

	/** There is nothing more to fetch. */
	var ended by mutableStateOf(false)
		private set

	/** The user's own are in the feed already. */
	val shown: List<SharedPreset> get() = fetched.filter { it.owner != myUid() && !hidden.hides(it) }

	suspend fun loadMore() {
		if (loading || ended || System.currentTimeMillis() < retryAt) return
		loading = true
		try {
			val before = shown.size
			var pages = 0
			// A page can be all blocked or made for a newer app, which would strand the feed at its end.
			while (!ended && shown.size == before && pages++ < PAGES_AT_ONCE) {
				val page = cloud.shared(after = next)
				val known = fetched.mapTo(HashSet()) { it.id }
				fetched += page.presets.filter { it.id !in known && !hasSaved(it.copyId) && it.preset.runsWhole(pack) }
				next = page.next
				ended = page.next == null
			}
		} catch (e: CancellationException) {
			throw e
		} catch (e: Exception) {
			Log.w(TAG, "couldn't fetch shared presets", e)
			retryAt = System.currentTimeMillis() + RETRY_MILLIS
		} finally {
			loading = false
		}
	}

	private companion object {
		const val TAG = "SharedPresets"
		const val PAGES_AT_ONCE = 3
		const val RETRY_MILLIS = 15_000L
	}
}
