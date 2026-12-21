package com.openmosh.app

import com.openmosh.engine.EffectPack
import com.openmosh.engine.gl.ChainLink
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TweakStateTest {
	private val pack = EffectPack.parse(File("../engine/src/main/assets/effects.json").readText())
	private val pushed = mutableListOf<Pair<List<ChainLink>, Boolean>>()

	private fun link(id: String) = pack.effect(id)!!.let { ChainLink(it, it.defaults()) }

	private fun state(vararg ids: String, openAt: Int? = null) =
		TweakState(ids.map(::link), openAt) { links, settled -> pushed += links to settled }

	private fun TweakState.names() = links.map { it.effect.id }

	@Test
	fun aGestureIsOneStepBack() {
		val state = state("wobble", "vhs")
		val id = state.entries[0].id
		val before = state.links
		assertTrue(state.beginGesture())
		for (amount in 1..5) state.setValue(id, "amount", amount.toDouble())
		state.endGesture()
		assertEquals(5.0, state.links[0].values["amount"])
		assertEquals(1, state.history.past.size)
		assertEquals(listOf(false, false, false, false, false, true), pushed.map { it.second })
		state.undo()
		assertEquals(before, state.links)
		assertEquals(before to true, pushed.last())
		state.redo()
		assertEquals(5.0, state.links[0].values["amount"])
	}

	@Test
	fun entriesWaitForTheFingerToLift() {
		val state = state("wobble", "vhs")
		val before = state.entries
		state.beginGesture()
		state.setValue(before[0].id, "amount", 7.0)
		assertEquals(before, state.entries)
		assertEquals(7.0, state.live(before[0]).link.values["amount"])
		assertEquals(before[1], state.live(before[1]))
		state.endGesture()
		assertEquals(7.0, state.entries[0].link.values["amount"])
	}

	@Test
	fun aGestureThatChangesNothingLeavesNoStep() {
		val state = state("wobble")
		state.beginGesture()
		state.endGesture()
		assertFalse(state.history.canUndo)
		assertTrue(pushed.isEmpty())
	}

	@Test
	fun aHeldGestureKeepsOthersOut() {
		val state = state("wobble", "vhs")
		assertTrue(state.beginGesture())
		assertFalse(state.beginGesture())
		state.remove(state.entries[1].id)
		state.undo()
		assertEquals(listOf("wobble", "vhs"), state.names())
	}

	@Test
	fun movesKeepTheirEffects() {
		val state = state("wobble", "vhs", "bleach")
		val id = state.entries[0].id
		state.beginGesture()
		state.move(id, 1)
		state.move(id, 1)
		state.move(id, 1)
		state.endGesture()
		assertEquals(listOf("vhs", "bleach", "wobble"), state.names())
		assertEquals(id, state.entries[2].id)
		state.undo()
		assertEquals(listOf("wobble", "vhs", "bleach"), state.names())
	}

	@Test
	fun tryingAnEffectIsNoEditUntilItIsAdded() {
		val state = state("wobble")
		state.screen = TweakScreen.Add
		state.attempt(link("vhs"))
		state.attempt(link("bleach"))
		assertEquals(listOf("wobble", "bleach"), state.names())
		assertFalse(state.history.canUndo)

		state.cancelAdding()
		assertEquals(listOf("wobble"), state.names())
		assertEquals(TweakScreen.Chain, state.screen)

		state.attempt(link("vhs"))
		state.addAttempt()
		assertNull(state.trying)
		assertEquals(listOf("wobble", "vhs"), state.names())
		assertEquals(TweakScreen.Settings(state.entries[1].id), state.screen)
		state.undo()
		assertEquals(listOf("wobble"), state.names())
		assertEquals(TweakScreen.Chain, state.screen)
	}

	@Test
	fun hidingKeepsTheEffectInPlace() {
		val state = state("wobble", "vhs")
		state.toggleHidden(state.entries[0].id)
		assertEquals(listOf(true, false), state.links.map { it.hidden })
		state.undo()
		assertEquals(listOf(false, false), state.links.map { it.hidden })
	}

	@Test
	fun opensOnTheTappedEffectAndLeavesItWhenRemoved() {
		val state = state("wobble", "vhs", openAt = 1)
		val id = state.entries[1].id
		assertEquals(TweakScreen.Settings(id), state.screen)
		state.remove(id)
		assertEquals(TweakScreen.Chain, state.screen)
		assertEquals(listOf("wobble"), state.names())
	}
}
