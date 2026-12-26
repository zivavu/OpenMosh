package com.openmosh.app

import android.app.Activity
import android.content.Context
import android.util.Log
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.ClearCredentialException
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.firebase.auth.AuthCredential
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseAuthInvalidUserException
import com.google.firebase.auth.FirebaseAuthUserCollisionException
import com.google.firebase.auth.GoogleAuthProvider
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Source
import com.openmosh.engine.Nickname
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withTimeoutOrNull

class NicknameTakenException : Exception()

/** Signing in, and what an account is: a Google sign-in holding a nickname. */
class AccountClient(
	context: Context,
	private val db: FirebaseFirestore,
	private val auth: FirebaseAuth = FirebaseAuth.getInstance(),
) {
	private val credentials = CredentialManager.create(context)

	val uid: String? get() = auth.currentUser?.uid

	/** Asks for a Google account. False where the user backed out. */
	suspend fun signIn(activity: Activity): Boolean {
		val google = askGoogle(activity) ?: return false
		auth.signInWithCredential(google).await()
		return true
	}

	suspend fun signOut() {
		auth.signOut()
		try {
			withTimeoutOrNull(CLEAR_MILLIS) { credentials.clearCredentialState(ClearCredentialStateRequest()) }
		} catch (e: ClearCredentialException) {
			Log.w(TAG, "couldn't clear the credential state", e)
		}
	}

	suspend fun nickname(uid: String): String? =
		user(uid).get(Source.SERVER).await().getString("nickname")

	/** Takes [nickname], letting the old one go. Picking the first one also agrees to the rules shown with it. */
	suspend fun claimNickname(uid: String, nickname: String) {
		val key = Nickname.key(nickname)
		if (Nickname.isReserved(nickname)) throw NicknameTakenException()
		db.runTransaction { change ->
			val old = change.get(user(uid)).getString("nickname")
			val holder = change.get(holder(key)).getString("uid")
			if (holder != null && holder != uid) return@runTransaction false
			if (holder == null) change.set(holder(key), mapOf("uid" to uid))
			if (old == null) {
				change.set(user(uid), mapOf("nickname" to nickname, "agreedAt" to FieldValue.serverTimestamp()))
			} else {
				change.update(user(uid), "nickname", nickname)
				if (Nickname.key(old) != key) change.delete(holder(Nickname.key(old)))
			}
			true
		}.await().let { claimed -> if (!claimed) throw NicknameTakenException() }
	}

	/** Google wants a fresh sign-in before an account goes. False where the user backed out. */
	suspend fun confirmIdentity(activity: Activity): Boolean {
		val google = askGoogle(activity) ?: return false
		checkNotNull(auth.currentUser).reauthenticate(google).await()
		return true
	}

	/** Ends the account. Its presets and reports have to be gone already. */
	suspend fun delete(uid: String) {
		db.runTransaction { change ->
			val nickname = change.get(user(uid)).getString("nickname") ?: return@runTransaction
			change.delete(holder(Nickname.key(nickname)))
			change.delete(user(uid))
		}.await()
		auth.currentUser?.delete()?.await()
		signOut()
	}

	private suspend fun askGoogle(activity: Activity): AuthCredential? {
		val option = GetSignInWithGoogleOption.Builder(activity.getString(R.string.default_web_client_id)).build()
		val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
		return try {
			val picked = credentials.getCredential(activity, request).credential
			GoogleAuthProvider.getCredential(GoogleIdTokenCredential.createFrom(picked.data).idToken, null)
		} catch (e: GetCredentialCancellationException) {
			null
		}
	}

	private fun user(uid: String) = db.collection("users").document(uid)

	private fun holder(key: String) = db.collection("nicknames").document(key)

	private companion object {
		const val TAG = "AccountClient"
		const val CLEAR_MILLIS = 3000L
	}
}

/** What to tell someone when an account action fails. */
fun accountTrouble(e: Exception): String = when (e) {
	is NicknameTakenException -> "That nickname is taken"
	is PresetTakenDownException -> "This preset was taken down, so it can't be public"
	is NoCredentialException -> "Add a Google account to this phone first"
	is FirebaseAuthInvalidUserException -> "This account is closed"
	is FirebaseAuthUserCollisionException -> "Pick the account you're signed in with"
	else -> "Could not reach OpenMosh. Check your connection"
}
