package com.openmosh.engine

/** Undo and redo over whole states: [past] holds the state before each edit, newest last. */
data class EditHistory<T>(val past: List<T> = emptyList(), val future: List<T> = emptyList()) {
	val canUndo: Boolean get() = past.isNotEmpty()
	val canRedo: Boolean get() = future.isNotEmpty()

	/** An edit was made to [before]. */
	fun record(before: T): EditHistory<T> = EditHistory((past + listOf(before)).takeLast(LIMIT))

	/** The state one step back from [current], and the history then. */
	fun undo(current: T): Pair<T, EditHistory<T>>? =
		past.lastOrNull()?.let { it to EditHistory(past.dropLast(1), future + listOf(current)) }

	fun redo(current: T): Pair<T, EditHistory<T>>? =
		future.lastOrNull()?.let { it to EditHistory(past + listOf(current), future.dropLast(1)) }

	private companion object {
		const val LIMIT = 50
	}
}
