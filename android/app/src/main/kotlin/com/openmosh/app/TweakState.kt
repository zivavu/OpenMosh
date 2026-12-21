package com.openmosh.app

import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.openmosh.engine.EditHistory
import com.openmosh.engine.gl.ChainLink

/** One effect in the chain being tweaked; its [id] stays with it as it moves. */
@Immutable
data class TweakEntry(val id: Int, val link: ChainLink)

sealed interface TweakScreen {
	data object Chain : TweakScreen
	data class Settings(val id: Int) : TweakScreen
	data object Add : TweakScreen
}

/**
 * The chain while it is tweaked, with undo. A gesture runs from [beginGesture] to [endGesture]
 * and is one step back however far it went. [push] hands the chain on; `settled` marks the end
 * of an edit, when it is worth storing.
 */
class TweakState(
	links: List<ChainLink>,
	openAt: Int?,
	private val push: (links: List<ChainLink>, settled: Boolean) -> Unit,
) {
	private var nextId = 0

	var entries by mutableStateOf(links.map(::entry))
		private set
	var history by mutableStateOf(EditHistory<List<TweakEntry>>())
		private set

	/** The effect the picker shows at the chain's end without having added it. */
	var trying by mutableStateOf<ChainLink?>(null)
		private set
	var screen by mutableStateOf(
		openAt?.let(entries::getOrNull)?.let { TweakScreen.Settings(it.id) } ?: TweakScreen.Chain,
	)

	private var gestureStart: List<TweakEntry>? = null

	/** The entry a slider moves, at its value now. [entries] get it when the gesture ends, so a tick redraws one row. */
	private var sliding by mutableStateOf<TweakEntry?>(null)

	val links: List<ChainLink> get() = entries.map { live(it).link } + listOfNotNull(trying)

	fun live(entry: TweakEntry): TweakEntry = sliding?.takeIf { it.id == entry.id } ?: entry

	fun find(id: Int): TweakEntry? = entries.find { it.id == id }

	/** False while another finger already holds a gesture. */
	fun beginGesture(): Boolean {
		if (gestureStart != null) return false
		gestureStart = entries
		return true
	}

	fun endGesture() {
		val start = gestureStart ?: return
		gestureStart = null
		entries = entries.map(::live)
		sliding = null
		if (start == entries) return
		history = history.record(start)
		push(links, true)
	}

	fun setValue(id: Int, key: String, value: Any) {
		val now = live(find(id) ?: return)
		sliding = now.copy(link = now.link.with(key, value))
		push(links, false)
	}

	fun move(id: Int, by: Int) {
		val from = entries.indexOfFirst { it.id == id }
		val to = from + by
		if (from < 0 || to !in entries.indices) return
		entries = entries.toMutableList().apply { add(to, removeAt(from)) }
		push(links, false)
	}

	fun replace(id: Int, link: ChainLink) = edit { list -> list.map { if (it.id == id) it.copy(link = link) else it } }

	fun toggleHidden(id: Int) {
		val link = find(id)?.link ?: return
		replace(id, link.copy(hidden = !link.hidden))
	}

	fun remove(id: Int) {
		edit { list -> list.filter { it.id != id } }
		screen = TweakScreen.Chain
	}

	fun attempt(link: ChainLink?) {
		trying = link
		push(links, false)
	}

	fun addAttempt() {
		val added = entry(trying ?: return)
		trying = null
		edit { it + added }
		screen = TweakScreen.Settings(added.id)
	}

	fun cancelAdding() {
		screen = TweakScreen.Chain
		if (trying == null) return
		trying = null
		push(links, true)
	}

	fun undo() = travel(history.undo(entries))

	fun redo() = travel(history.redo(entries))

	fun append(link: ChainLink) = edit { it + entry(link) }

	private fun edit(transform: (List<TweakEntry>) -> List<TweakEntry>) {
		if (gestureStart != null) return
		val next = transform(entries)
		if (next == entries) return
		history = history.record(entries)
		entries = next
		push(links, true)
	}

	private fun travel(step: Pair<List<TweakEntry>, EditHistory<List<TweakEntry>>>?) {
		if (step == null || gestureStart != null) return
		entries = step.first
		history = step.second
		val open = screen
		if (open is TweakScreen.Settings && find(open.id) == null) screen = TweakScreen.Chain
		push(links, true)
	}

	private fun entry(link: ChainLink) = TweakEntry(nextId++, link)

	private fun ChainLink.with(key: String, value: Any) = copy(values = values + (key to value))
}
