package com.openmosh.engine

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class PresetSyncTest {
	private fun preset(id: String, name: String = id, isPublic: Boolean = false) =
		Preset(id, name, effects = listOf(PresetEffect("bleach")), isPublic = isPublic)

	private val a = preset("a")
	private val b = preset("b")

	@Test
	fun aFirstSignInKeepsBothSides() {
		val plan = PresetSync.plan(local = listOf(a), remote = listOf(b), base = emptyList())
		assertEquals(SyncPlan(listOf(a, b), create = listOf(a), update = emptyList(), delete = emptyList()), plan)
	}

	@Test
	fun nothingHappensOnceBothAgree() {
		val both = listOf(a, b)
		val plan = PresetSync.plan(both, both.reversed(), both)
		assertEquals(both, plan.merged)
		assertFalse(plan.changesAccount)
	}

	@Test
	fun aRemovalOnEitherSideCarriesOver() {
		val here = PresetSync.plan(local = listOf(a), remote = listOf(a, b), base = listOf(a, b))
		assertEquals(listOf(a), here.merged)
		assertEquals(listOf("b"), here.delete)

		val there = PresetSync.plan(local = listOf(a, b), remote = listOf(a), base = listOf(a, b))
		assertEquals(listOf(a), there.merged)
		assertFalse(there.changesAccount)
	}

	@Test
	fun anEditBeatsARemoval() {
		val edited = preset("a", "Night bus")
		val here = PresetSync.plan(local = listOf(edited), remote = emptyList(), base = listOf(a))
		assertEquals(listOf(edited), here.create)

		val there = PresetSync.plan(local = emptyList(), remote = listOf(edited), base = listOf(a))
		assertEquals(listOf(edited), there.merged)
		assertFalse(there.changesAccount)
	}

	@Test
	fun theSideThatChangedWinsAndThisPhoneWinsATie() {
		val mine = preset("a", "Mine")
		val theirs = preset("a", "Theirs")
		assertEquals(listOf(mine), PresetSync.plan(listOf(mine), listOf(a), listOf(a)).update)
		assertEquals(listOf(theirs), PresetSync.plan(listOf(a), listOf(theirs), listOf(a)).merged)
		assertEquals(listOf(mine), PresetSync.plan(listOf(mine), listOf(theirs), listOf(a)).update)
	}

	@Test
	fun whoSeesAPresetComesFromTheAccount() {
		val shared = preset("a", isPublic = true)
		assertEquals(listOf(a), PresetSync.plan(listOf(shared), listOf(a), listOf(shared)).merged)
		assertEquals(listOf(shared), PresetSync.plan(listOf(a), listOf(shared), listOf(a)).merged)
		assertEquals(listOf(a), PresetSync.plan(listOf(shared), emptyList(), emptyList()).create)

		val renamed = preset("a", "Night bus")
		val plan = PresetSync.plan(listOf(renamed), listOf(shared), listOf(shared))
		assertEquals(listOf(renamed.copy(isPublic = true)), plan.update)
	}

	@Test
	fun nicknamesAreShortAndPlain() {
		for (good in listOf("abc", "Glitch_99", "x".repeat(20))) assertEquals(good, true, Nickname.isValid(good))
		for (bad in listOf("", "ab", "a b c", "Łukasz", "a-b-c", "x".repeat(21), "abc\n")) assertEquals(bad, false, Nickname.isValid(bad))
		assertEquals(true, Nickname.isReserved("OpenMosh"))
	}
}
