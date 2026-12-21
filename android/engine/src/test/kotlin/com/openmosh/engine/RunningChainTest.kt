package com.openmosh.engine

import com.openmosh.engine.gl.ChainLink
import com.openmosh.engine.gl.RunningChain
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertSame
import org.junit.Test

class RunningChainTest {
	private val pack = EffectPack.parse(File("src/main/assets/effects.json").readText())

	private fun link(id: String, hidden: Boolean = false) =
		pack.effect(id)!!.let { ChainLink(it, it.defaults(), hidden) }

	@Test
	fun leavesHiddenLinksOut() {
		val page = listOf(link("wobble", hidden = true), link("bleach"))
		val chain = RunningChain(page)
		assertSame(page, chain.page)
		assertEquals(listOf("bleach"), chain.links.map { it.effect.id })
		assertEquals(-1, chain.firstAnimated)
		assertEquals(chain.links.size, chain.clocks.size)
	}

	@Test
	fun anEditKeepsTheClocksRunning() {
		val before = RunningChain(listOf(link("wobble"), link("vhs"), link("wobble")))
		val after = RunningChain(listOf(link("vhs"), link("wobble"), link("grain"), link("wobble")), before)
		assertSame(before.clocks[1], after.clocks[0])
		assertSame(before.clocks[0], after.clocks[1])
		assertSame(before.clocks[2], after.clocks[3])
		assertNotSame(after.clocks[1], after.clocks[2])
	}
}
