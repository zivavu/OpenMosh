package com.openmosh.engine

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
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

	@Test
	fun everySinglePassShaderUniformIsProvided() {
		val builtins = setOf("u_texture", "u_flipY", "u_resolution", "u_time", "u_delta", "u_mediaFill")
		val uniformRegex = Regex("""uniform\s+\w+\s+(u_\w+)\s*;""")
		for (effect in pack.effects.filter { it.isSinglePass }) {
			val declared = uniformRegex.findAll(effect.main.fragment).map { it.groupValues[1] }.toSet()
			val bound = effect.uniforms.orEmpty().map { it.uniform }.toSet()
			val missing = declared - bound - builtins
			assertTrue("${effect.id} missing uniforms: $missing", missing.isEmpty())
		}
	}

	@Test
	fun resolvesDefaultsForEverySinglePassEffect() {
		val runnable = pack.effects.filter { it.isSinglePass }
		assertTrue(runnable.size > 40)
		for (effect in runnable) Uniforms.resolve(effect, effect.defaults())
	}

	@Test
	fun everyMultiPassShaderUniformIsProvided() {
		val builtins = setOf("u_texture", "u_original", "u_flipY", "u_resolution", "u_time", "u_delta", "u_mediaFill")
		val uniformRegex = Regex("""uniform\s+(?:highp\s+)?\w+\s+(u_\w+)\s*;""")
		val multiPass = pack.effects.filter { it.isMultiPass }
		assertTrue(multiPass.isNotEmpty())
		for (effect in multiPass) {
			val bound = effect.uniforms.orEmpty().map { it.uniform }.toSet()
			for (pass in effect.prePasses + effect.main) {
				val declared = uniformRegex.findAll(pass.fragment).map { it.groupValues[1] }.toSet()
				val missing = declared - bound - builtins
				assertTrue("${effect.id} missing uniforms: $missing", missing.isEmpty())
			}
			Uniforms.resolve(effect, effect.defaults())
		}
	}

	@Test
	fun leavesOutMultiPassEffectsWithRulesOfTheirOwn() {
		for (id in listOf("blur", "neon-edges", "datamosh")) assertFalse(id, pack.effect(id)!!.isSupported)
	}

	@Test
	fun recognizesAndResolvesGlowEffect() {
		val glow = pack.effect("glow")!!
		assertTrue(glow.isGlow)
		assertTrue(glow.isSupported)
		val resolved = Uniforms.resolve(glow, glow.defaults())
		assertEquals(listOf("u_amount", "u_cutoff", "u_radius"), resolved.map { it.name })
	}

	@Test
	fun readsAChoiceThroughItsTable() {
		val effect = pack.effects.first { e -> e.uniforms.orEmpty().any { it is Binding.Choice } }
		val choice = effect.uniforms!!.filterIsInstance<Binding.Choice>().first()
		val select = effect.params.first { it.key == choice.param } as Param.Select
		val last = select.options.last().value
		val set = Uniforms.resolve(effect, effect.defaults() + (choice.param to last))
			.first { it.name == choice.uniform }
		val want = choice.table.last()
		when (set) {
			is UniformValue.I1 -> assertEquals(want.toInt(), set.value)
			is UniformValue.F1 -> assertEquals(want.toFloat(), set.value)
			else -> error("a choice is never a vec3")
		}
	}

	@Test
	fun parsesColorsLikeTheWeb() {
		assertEquals(Triple(1f, 128 / 255f, 0f), Uniforms.hexToVec3("#ff8000"))
		assertEquals(Triple(1f, 1f, 0f), Uniforms.hexToVec3("#ff0"))
		assertEquals(Triple(0f, 0f, 0f), Uniforms.hexToVec3("nope"))
	}

	@Test
	fun clockRunsAtTheRateParam() {
		val clock = EffectClock(Rate("speed", 2.0, restsAtZero = true))
		clock.advance(0.5, mapOf("speed" to -2.0))
		assertEquals(2.0, clock.time, 1e-9)
		clock.advance(0.5, mapOf("speed" to 0.0))
		assertEquals(0.0, clock.time, 1e-9)
	}
}
