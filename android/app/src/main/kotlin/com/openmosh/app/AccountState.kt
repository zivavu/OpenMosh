package com.openmosh.app

import android.app.Activity
import android.util.Log
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.google.firebase.firestore.FirebaseFirestoreException
import com.openmosh.engine.Preset
import com.openmosh.engine.PresetSync
import com.openmosh.engine.SyncPlan
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

data class Account(val uid: String, val nickname: String?)

/** The user's presets on this phone, as the feed holds them. */
interface SavedPresets {
	fun all(): List<Preset>
	fun replace(presets: List<Preset>)
}

/** Who is signed in, and their presets kept the same here and in the account. */
class AccountState(
	private val scope: CoroutineScope,
	private val client: AccountClient,
	private val cloud: PresetCloud,
	private val store: PresetStore,
	private val saved: SavedPresets,
	private val say: (String) -> Unit,
) {
	var account by mutableStateOf(client.uid?.let { Account(it, store.nickname) })
		private set

	/** An account action is under way; another can't start. */
	var busy by mutableStateOf(false)
		private set

	/** Why the last account action failed. */
	var trouble by mutableStateOf<String?>(null)
		private set

	/** The preset whose visibility is being changed. */
	var changingVisibility by mutableStateOf<String?>(null)
		private set
	var backedUp by mutableStateOf(false)
		private set

	private val oneSyncAtATime = Mutex()
	private var pendingBackup: Job? = null
	private var lookedUp = false

	/** Matches both sides, taking in what other phones changed. */
	fun refresh() {
		if (account == null) return
		scope.launch { quietly { sync(pull = true) } }
	}

	/** Sends the user's edits off once they pause. */
	fun presetsChanged() {
		if (account == null) return
		backedUp = false
		pendingBackup?.cancel()
		pendingBackup = scope.launch {
			delay(BACKUP_PAUSE_MILLIS)
			quietly { sync(pull = false) }
		}
	}

	fun signIn(activity: Activity) = act {
		if (!client.signIn(activity)) return@act
		val uid = checkNotNull(client.uid)
		try {
			know(Account(uid, client.nickname(uid)))
		} catch (e: Exception) {
			client.signOut()
			throw e
		}
		scope.launch { quietly { sync(pull = true) } }
	}

	fun signOut(onDone: () -> Unit) = act {
		client.signOut()
		forget()
		onDone()
	}

	fun claimNickname(nickname: String, onDone: () -> Unit) = act {
		val current = account ?: return@act
		client.claimNickname(current.uid, nickname)
		know(current.copy(nickname = nickname))
		onDone()
		// Public presets still carry the old one.
		scope.launch { quietly { sync(pull = true) } }
	}

	fun setPublic(preset: Preset, public: Boolean) {
		val current = account ?: return
		val nickname = current.nickname ?: return
		if (changingVisibility != null) return
		if (public && preset.effects.size > Preset.MAX_SHARED_EFFECTS) {
			say("A public preset can hold ${Preset.MAX_SHARED_EFFECTS} effects at most")
			return
		}
		changingVisibility = preset.id
		scope.launch {
			try {
				orSay(say) {
					sync(pull = false)
					oneSyncAtATime.withLock {
						cloud.setPublic(current.uid, nickname, preset.id, public)
						fun List<Preset>.flipped() = map { if (it.id == preset.id) it.copy(isPublic = public) else it }
						saved.replace(saved.all().flipped())
						store.saveBackedUp(current.uid, store.loadBackedUp(current.uid).orEmpty().flipped())
					}
					say(if (public) "\"${preset.name}\" is public now" else "\"${preset.name}\" is private now")
				}
			} finally {
				changingVisibility = null
			}
		}
	}

	fun report(shared: SharedPreset, reason: ReportReason, onDone: () -> Unit) = act {
		cloud.report((account ?: return@act).uid, shared, reason)
		onDone()
	}

	fun deleteAccount(activity: Activity, onDone: () -> Unit) = act {
		val uid = (account ?: return@act).uid
		if (!client.confirmIdentity(activity)) return@act
		pendingBackup?.cancel()
		oneSyncAtATime.withLock {
			cloud.clear(uid)
			client.delete(uid)
			store.forgetBackedUp()
			forget()
			saved.replace(saved.all().map { it.copy(isPublic = false) })
		}
		onDone()
	}

	fun clearTrouble() {
		trouble = null
	}

	private fun know(found: Account) {
		account = found
		store.nickname = found.nickname
		lookedUp = true
	}

	private fun forget() {
		pendingBackup?.cancel()
		account = null
		store.nickname = null
		lookedUp = false
		backedUp = false
	}

	private suspend fun sync(pull: Boolean) = oneSyncAtATime.withLock {
		val uid = account?.uid ?: return@withLock
		if (pull || store.loadBackedUp(uid) == null || !lookedUp) {
			syncWith(uid, fresh = true)
		} else {
			try {
				syncWith(uid, fresh = false)
			} catch (e: FirebaseFirestoreException) {
				// Another phone changed something under this one: look again before giving up.
				if (e.code == FirebaseFirestoreException.Code.UNAVAILABLE) throw e
				syncWith(uid, fresh = true)
			}
		}
		backedUp = true
	}

	private suspend fun syncWith(uid: String, fresh: Boolean) {
		val base = store.loadBackedUp(uid).orEmpty()
		var remote = base
		var misnamed = emptyList<Preset>()
		if (fresh) {
			val nickname = client.nickname(uid)
			know(Account(uid, nickname))
			cloud.own(uid, nickname).let {
				remote = it.presets
				misnamed = it.misnamed
			}
		}
		val plan = PresetSync.plan(saved.all(), remote, base)
		if (plan.merged != saved.all()) saved.replace(plan.merged)
		cloud.apply(uid, account?.nickname, plan.renaming(misnamed))
		store.saveBackedUp(uid, plan.merged)
	}

	private fun SyncPlan.renaming(misnamed: List<Preset>): SyncPlan {
		val handled = update.mapTo(HashSet(delete)) { it.id }
		return copy(update = update + misnamed.filter { it.id !in handled })
	}

	private fun act(work: suspend () -> Unit) {
		if (busy) return
		busy = true
		trouble = null
		scope.launch {
			try {
				orSay({ trouble = it }, work)
			} finally {
				busy = false
			}
		}
	}

	private suspend fun orSay(tell: (String) -> Unit, work: suspend () -> Unit) {
		try {
			work()
		} catch (e: CancellationException) {
			throw e
		} catch (e: Exception) {
			Log.w(TAG, "account action failed", e)
			tell(accountTrouble(e))
		}
	}

	private suspend fun quietly(work: suspend () -> Unit) {
		try {
			work()
		} catch (e: CancellationException) {
			throw e
		} catch (e: Exception) {
			Log.w(TAG, "couldn't back up; the next change or start tries again", e)
		}
	}

	private companion object {
		const val TAG = "AccountState"
		const val BACKUP_PAUSE_MILLIS = 3000L
	}
}
