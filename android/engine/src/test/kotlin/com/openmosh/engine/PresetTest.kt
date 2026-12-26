package com.openmosh.engine

import com.openmosh.engine.gl.ChainLink
import java.io.File
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PresetTest {
	private val pack = EffectPack.parse(File("src/main/assets/effects.json").readText())

	@Test
	fun starterPresetsResolveEveryEffectInRange() {
		assertTrue(StarterPresets.ALL.size >= 10)
		val ids = StarterPresets.ALL.map { it.id }
		assertEquals(ids.distinct().size, ids.size)
		for (preset in StarterPresets.ALL) {
			val chain = preset.toChain(pack)
			assertEquals(preset.name, preset.effects.size, chain.size)
			for (link in chain) {
				assertTrue("${preset.name}:${link.effect.id}", link.effect.isSupported)
				Uniforms.resolve(link.effect, link.values)
				for (p in link.effect.params.filterIsInstance<Param.Range>()) {
					val v = link.values.getValue(p.key) as Double
					assertTrue("${preset.name}:${link.effect.id}.${p.key}=$v", v in p.min..p.max)
				}
			}
		}
	}

	@Test
	fun roundTripsChainThroughJson() {
		val preset = StarterPresets.ALL.first()
		val chain = preset.toChain(pack)
		val encoded = PresetJson.encode(Preset.fromChain("u-1", "My Look", chain, "@me"))
		val decoded = PresetJson.decode(encoded)
		assertEquals("u-1", decoded.id)
		assertEquals("My Look", decoded.name)
		assertEquals("@me", decoded.author)
		assertEquals(chain, decoded.toChain(pack))
	}

	@Test
	fun keepsHandPortedEffects() {
		val chain = listOf("glow", "audio-bars").map { id -> pack.effect(id)!!.let { ChainLink(it, it.defaults()) } }
		assertEquals(chain, Preset.fromChain("u-2", "Bars", chain).toChain(pack))
	}

	@Test
	fun clampsRangesSkipsUnknownAndHidesDisabledEffects() {
		val preset = Preset(
			id = "edge",
			name = "Edge",
			effects = listOf(
				PresetEffect("nope", mapOf("x" to JsonPrimitive(1.0))),
				PresetEffect("scanlines", mapOf("count" to JsonPrimitive(9999.0), "amount" to JsonPrimitive(-5.0))),
				PresetEffect("bleach", mapOf("amount" to JsonPrimitive(0.5)), enabled = false),
			),
		)
		val chain = preset.toChain(pack)
		assertEquals(listOf(false, true), chain.map { it.hidden })
		assertEquals(chain, Preset.fromChain("edge", "Edge", chain).toChain(pack))
		val scanlines = chain.first()
		assertEquals("scanlines", scanlines.effect.id)
		assertEquals(500.0, scanlines.values["count"])
		assertEquals(0.0, scanlines.values["amount"])
	}

	@Test
	fun fallsBackToDefaultsForInvalidSelectOrColor() {
		val preset = Preset(
			id = "fallback",
			name = "Fallback",
			effects = listOf(
				PresetEffect(
					"duotone",
					mapOf("shadowColor" to JsonPrimitive("bad"), "intensity" to JsonPrimitive(0.5)),
				),
				PresetEffect(
					"thermal",
					mapOf("palette" to JsonPrimitive("not-a-palette")),
				),
			),
		)
		val chain = preset.toChain(pack)
		assertEquals(2, chain.size)
		assertEquals("#00194d", chain[0].values["shadowColor"])
		assertEquals("thermal", chain[1].values["palette"])
	}

	@Test
	fun aBlankNameKeepsTheOldOne() {
		val preset = Preset(id = "p", name = "Glitch Mix", effects = emptyList())
		assertEquals("Night bus", preset.renamed("  Night bus ").name)
		assertEquals(preset, preset.renamed("   "))
		assertEquals(Preset.NAME_LENGTH, preset.renamed("x".repeat(90)).name.length)
	}

	@Test
	fun aNumberThatIsNotOneFallsBackToTheDefault() {
		for (bad in listOf("NaN", "Infinity", "-Infinity")) {
			val preset = Preset("nan", "NaN", effects = listOf(PresetEffect("scanlines", mapOf("count" to JsonPrimitive(bad)))))
			val count = pack.effect("scanlines")!!.params.first { it.key == "count" }.defaultValue
			assertEquals(count, preset.toChain(pack).single().values["count"])
		}
	}

	@Test
	fun runsWholeOnlyWithEveryEffectAndNotTooMany() {
		fun of(vararg ids: String) = Preset("p", "P", effects = ids.map { PresetEffect(it) })
		assertTrue(of("scanlines", "bleach").runsWhole(pack))
		assertFalse(of("scanlines", "from-a-newer-app").runsWhole(pack))
		assertFalse(of().runsWhole(pack))
		assertFalse(of(*Array(Preset.MAX_SHARED_EFFECTS + 1) { "bleach" }).runsWhole(pack))
	}
}
