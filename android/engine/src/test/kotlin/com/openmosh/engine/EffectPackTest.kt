package com.openmosh.engine

import java.io.File
import org.junit.Assert.assertTrue
import org.junit.Test

class EffectPackTest {
	private val pack = EffectPack.parse(File("src/main/assets/effects.json").readText())

	@Test
	fun readsEveryExportedEffect() {
		assertTrue(pack.effects.size > 60)
		assertTrue(pack.effects.all { it.main.fragment.startsWith("#version 300 es") })
	}

	@Test
	fun bindsOnlyParamsThatExist() {
		for (effect in pack.effects) {
			val keys = effect.params.map { it.key }.toSet()
			for (b in effect.uniforms.orEmpty()) assertTrue("${effect.id}.${b.param}", b.param in keys)
		}
	}
}
