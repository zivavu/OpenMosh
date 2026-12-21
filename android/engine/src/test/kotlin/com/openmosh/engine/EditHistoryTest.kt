package com.openmosh.engine

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test

class EditHistoryTest {
	@Test
	fun walksBackAndForth() {
		val edited = EditHistory<String>().record("a").record("b")
		val (one, afterUndo) = edited.undo("c")!!
		assertEquals("b", one)
		val (two, afterSecond) = afterUndo.undo(one)!!
		assertEquals("a", two)
		assertNull(afterSecond.undo(two))
		val (again, _) = afterSecond.redo(two)!!
		assertEquals("b", again)
	}

	@Test
	fun aNewEditDropsWhatWasUndone() {
		val (state, history) = EditHistory<String>().record("a").undo("b")!!
		assertFalse(history.record(state).canRedo)
	}

	@Test
	fun forgetsTheOldestPastItsLimit() {
		var history = EditHistory<Int>()
		repeat(80) { history = history.record(it) }
		assertEquals(50, history.past.size)
		assertEquals(79, history.past.last())
	}
}
