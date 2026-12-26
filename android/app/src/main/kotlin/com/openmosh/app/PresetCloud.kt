package com.openmosh.app

import com.google.firebase.Timestamp
import com.google.firebase.firestore.DocumentReference
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Query
import com.google.firebase.firestore.Source
import com.google.firebase.firestore.Transaction
import com.google.firebase.firestore.firestoreSettings
import com.google.firebase.firestore.memoryCacheSettings
import com.openmosh.engine.Preset
import com.openmosh.engine.PresetJson
import com.openmosh.engine.SyncPlan
import kotlinx.coroutines.tasks.await

class PresetTakenDownException : Exception()

/** A preset someone else made public. */
data class SharedPreset(val owner: String, val preset: Preset) {
	val id = "$owner/${preset.id}"

	/** The id a saved copy of it gets, so that one is recognized. */
	val copyId = "by-$owner-${preset.id}"
	val nickname get() = preset.author.orEmpty()
}

class SharedPage(val presets: List<SharedPreset>, val next: DocumentSnapshot?)

/** An account's own presets, and the public ones that still carry an old nickname. */
class OwnPresets(val presets: List<Preset>, val misnamed: List<Preset>)

enum class ReportReason(val key: String, val label: String) {
	PRESET_NAME("presetName", "Offensive preset name"),
	NICKNAME("nickname", "Offensive nickname"),
	FLASHING("flashing", "Dangerous flashing"),
	SPAM("spam", "Spam"),
	OTHER("other", "Something else"),
}

/** Without Firestore's own disk copy: [PresetStore] is what works offline. */
val PresetDatabase: FirebaseFirestore by lazy {
	FirebaseFirestore.getInstance().apply {
		firestoreSettings = firestoreSettings { setLocalCacheSettings(memoryCacheSettings {}) }
	}
}

/**
 * Presets in Firestore. Every write is a transaction: those fail while offline, where a plain write
 * would wait and go through after the user was told it hadn't.
 */
class PresetCloud(private val db: FirebaseFirestore) {
	suspend fun own(uid: String, nickname: String?): OwnPresets {
		val docs = presets(uid).get(Source.SERVER).await().documents.sortedByDescending { it.getTimestamp("updatedAt") ?: Timestamp.now() }
		val misnamed = mutableListOf<Preset>()
		val own = docs.mapNotNull { doc ->
			val read = doc.toPreset() ?: return@mapNotNull null
			val isMine = read.isPublic || read.author == nickname
			val preset = if (isMine) read.copy(author = null) else read
			preset.also { if (read.isPublic && read.author != nickname) misnamed += it }
		}
		return OwnPresets(own, misnamed)
	}

	suspend fun apply(uid: String, nickname: String?, plan: SyncPlan) {
		write(plan.create) { set(presets(uid).document(it.id), it.work(null) + Hidden) }
		write(plan.update) { update(presets(uid).document(it.id), it.work(nickname)) }
		write(plan.delete) { delete(presets(uid).document(it)) }
	}

	suspend fun setPublic(uid: String, nickname: String, presetId: String, public: Boolean) {
		val doc = presets(uid).document(presetId)
		db.runTransaction { change ->
			if (public && change.get(doc).getBoolean("takenDown") == true) return@runTransaction false
			val visibility = if (public) {
				mapOf("public" to true, "author" to nickname, "publishedAt" to FieldValue.serverTimestamp())
			} else {
				Hidden + ("author" to null)
			}
			change.update(doc, visibility + ("updatedAt" to FieldValue.serverTimestamp()))
			true
		}.await().let { allowed -> if (!allowed) throw PresetTakenDownException() }
	}

	suspend fun shared(after: DocumentSnapshot?): SharedPage {
		val newest = db.collectionGroup("presets")
			.whereEqualTo("public", true)
			.orderBy("publishedAt", Query.Direction.DESCENDING)
			.limit(PAGE)
		val docs = (if (after == null) newest else newest.startAfter(after)).get(Source.SERVER).await().documents
		val presets = docs.mapNotNull { doc ->
			val owner = doc.reference.parent.parent?.id ?: return@mapNotNull null
			doc.toPreset()?.let { SharedPreset(owner, it) }
		}
		return SharedPage(presets, docs.lastOrNull()?.takeIf { docs.size == PAGE.toInt() })
	}

	suspend fun report(reporter: String, shared: SharedPreset, reason: ReportReason) {
		val report = db.collection("reports").document("${reporter}_${shared.owner}_${shared.preset.id}")
		db.runTransaction { change ->
			if (change.get(report).exists()) return@runTransaction
			change.set(
				report,
				mapOf(
					"reporter" to reporter,
					"owner" to shared.owner,
					"presetId" to shared.preset.id,
					"nickname" to shared.nickname,
					"name" to shared.preset.name,
					"reason" to reason.key,
					"createdAt" to FieldValue.serverTimestamp(),
				),
			)
		}.await()
	}

	/** Removes everything [uid] stored here except the nickname. */
	suspend fun clear(uid: String) {
		val reports = db.collection("reports").whereEqualTo("reporter", uid).get(Source.SERVER).await()
		val stored = presets(uid).get(Source.SERVER).await().documents + reports.documents
		write(stored) { delete(it.reference) }
	}

	private fun presets(uid: String) = db.collection("users").document(uid).collection("presets")

	/** The rules look things up for each document, and allow only so many lookups at once. */
	private suspend fun <T> write(items: List<T>, each: Transaction.(T) -> Unit) {
		for (chunk in items.chunked(WRITES_AT_ONCE)) {
			db.runTransaction { change -> chunk.forEach { change.each(it) } }.await()
		}
	}

	/** The part of a preset its owner edits. A public one is signed with [nickname]. */
	private fun Preset.work(nickname: String?) = mapOf(
		"name" to name.take(Preset.NAME_LENGTH),
		"effects" to PresetJson.encodeEffects(effects),
		"author" to if (isPublic) nickname else author,
		"updatedAt" to FieldValue.serverTimestamp(),
	)

	private fun DocumentSnapshot.toPreset(): Preset? = runCatching {
		Preset(
			id = id,
			name = checkNotNull(getString("name")).take(Preset.NAME_LENGTH),
			author = getString("author"),
			effects = PresetJson.decodeEffects(checkNotNull(getString("effects"))),
			isPublic = getBoolean("public") == true,
		)
	}.getOrNull()

	private companion object {
		const val PAGE = 20L
		const val WRITES_AT_ONCE = 10
		val Hidden = mapOf("public" to false, "publishedAt" to null)
	}
}
