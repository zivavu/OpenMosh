package com.openmosh.engine

/** The rules a nickname keeps. `firebase/firestore.rules` holds the same ones. */
object Nickname {
	const val MAX_LENGTH = 20
	private val Allowed = Regex("[A-Za-z0-9_]{3,$MAX_LENGTH}")
	private val Reserved = setOf("openmosh", "admin", "administrator", "moderator", "support", "official", "you")

	fun isValid(nickname: String) = Allowed.matches(nickname)

	fun isReserved(nickname: String) = key(nickname) in Reserved

	/** What two nicknames can't share. */
	fun key(nickname: String) = nickname.lowercase()
}
