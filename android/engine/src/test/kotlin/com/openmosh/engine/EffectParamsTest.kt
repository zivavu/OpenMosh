package com.openmosh.engine

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class EffectParamsTest {
	private val pack = EffectPack.parse(File("src/main/assets/effects.json").readText())

	private fun shown(id: String, vararg values: Pair<String, Any>): List<String> {
		val effect = pack.effect(id)!!
		return EffectParams.shown(effect, effect.defaults() + values).map { it.key }
	}

	@Test
	fun everyRunnableEffectHasAMainSlider() {
		for (effect in pack.effects.filter { it.isSupported }) {
			val main = EffectParams.main(effect)
			assertNotNull(effect.id, main)
			assertEquals(effect.id, main, EffectParams.shown(effect, effect.defaults()).first())
		}
	}

	@Test
	fun showsOnlySettingsThatDoSomething() {
		assertFalse("edgeColor" in shown("edges"))
		assertTrue("edgeColor" in shown("edges", "colorMode" to "custom"))
		assertEquals(listOf("amount", "mode", "falloff"), shown("channel-split", "mode" to "radial"))
		assertTrue(shown("strobe", "sync" to "beat").let { "division" in it && "speed" !in it })
		assertTrue(shown("strobe", "sync" to "free").let { "division" !in it && "speed" in it })
		assertFalse("centerX" in shown("resize-glitch", "randomCenter" to 1.0))
		assertTrue("centerX" in shown("resize-glitch", "randomCenter" to 0.0))
	}

	/** A new conditional param on the web needs its rule in [EffectParams] too. */
	@Test
	fun knowsEveryConditionalParam() {
		val known = setOf(
			"edges.edgeColor", "channel-split.angle", "channel-split.falloff", "channel-split.saturation",
			"resize-glitch.centerX", "resize-glitch.centerY",
		)
		val unknown = pack.effects.filter { it.isSupported }.flatMap { e ->
			e.params.filter { it.conditional && it.key != "speed" && it.key != "division" }.map { "${e.id}.${it.key}" }
		} - known
		assertEquals(emptyList<String>(), unknown)
	}

	@Test
	fun readsValuesOutShort() {
		fun range(min: Double, max: Double, step: Double) = Param.Range("k", "K", min, max, step, min)
		assertEquals("42", EffectParams.text(range(0.0, 1.0, 0.01), 0.42))
		assertEquals("-55", EffectParams.text(range(-1.0, 1.0, 0.01), -0.55))
		assertEquals("0", EffectParams.text(range(-1.0, 1.0, 0.01), -0.001))
		assertEquals("14", EffectParams.text(range(0.0, 60.0, 0.5), 14.0))
		assertEquals("2.6", EffectParams.text(range(0.0, 10.0, 0.1), 2.6))
		assertEquals("1.25", EffectParams.text(range(0.0, 3.0, 0.05), 1.25))
	}

	@Test
	fun snapsToTheStepInsideTheRange() {
		val p = Param.Range("k", "K", -1.0, 1.0, 0.25, 0.0)
		assertEquals(0.5, EffectParams.snap(p, 0.6), 1e-9)
		assertEquals(1.0, EffectParams.snap(p, 4.0), 1e-9)
	}

	@Test
	fun noCategoryIsEmpty() {
		val used = pack.effects.filter { it.isSupported }.map(EffectCategory::of).toSet()
		assertEquals(EffectCategory.entries.toSet(), used)
	}
}
