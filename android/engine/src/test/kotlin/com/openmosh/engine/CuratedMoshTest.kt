package com.openmosh.engine

import java.io.File
import kotlin.random.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CuratedMoshTest {
	private val pack = EffectPack.parse(File("src/main/assets/effects.json").readText())
	private val pool = CuratedMosh.pool(pack)

	private fun stageOf(e: Effect) = pack.stages.indexOf(e.curation!!.stage)

	@Test
	fun poolHoldsOnlyWhatAStillCanRun() {
		assertTrue(pool.size > 30)
		assertTrue("glow should be in curated pool", pool.any { it.id == "glow" })
		for (e in pool) {
			assertTrue(e.id, e.isSupported && e.moshable && !e.neverRolled)
			assertFalse(e.id, e.needsPlayback)
			assertFalse(e.id, e.id in CuratedMosh.LEFT_OUT)
		}
		val ids = pack.effects.map { it.id }.toSet()
		for (id in CuratedMosh.LEFT_OUT) assertTrue("$id isn't in the pack", id in ids)
	}

	@Test
	fun staysWithinTheCountAndUnderEveryFamilysCap() {
		repeat(300) { seed ->
			val chain = CuratedMosh.roll(pack, Random(seed), 3..5)
			assertTrue("seed $seed: ${chain.size}", chain.size in 3..5)
			for ((family, n) in chain.groupingBy { it.effect.curation!!.family }.eachCount())
				assertTrue("$family x$n", n <= pack.families.getValue(family).cap)
		}
	}

	@Test
	fun runsInSignalChainOrderButForTheOddSwappedPair() {
		var swapped = 0
		repeat(500) { seed ->
			val stages = CuratedMosh.roll(pack, Random(seed)).map { stageOf(it.effect) }
			val inversions = stages.zipWithNext().count { (a, b) -> a > b }
			assertTrue(inversions <= 1)
			if (inversions == 1) swapped++
		}
		assertTrue("$swapped of 500", swapped in 1..100)
	}

	@Test
	fun leadsWithAnEffectThatCanCarryALook() {
		repeat(200) { seed ->
			val hero = CuratedMosh.pick(pack, pool, 3, Random(seed)).first()
			assertTrue(hero.id, pack.families.getValue(hero.curation!!.family).hero)
		}
	}

	@Test
	fun neverBendsAPictureThatARedrawnLookLeads() {
		var led = 0
		repeat(500) { seed ->
			val families = CuratedMosh.pick(pack, pool, 5, Random(seed)).map { it.curation!!.family }
			if (families.first() != "redraw") return@repeat
			led++
			assertTrue("seed $seed: $families", families.none { it == "warp" || it == "symmetry" })
		}
		assertTrue("$led of 500 led by a redrawn look", led in 150..350)
	}

	@Test
	fun setsEachAmountWhereAHeroOrASupportLands() {
		repeat(200) { seed ->
			val chain = CuratedMosh.roll(pack, Random(seed))
			for (link in chain) {
				val amount = link.effect.curation!!.amount ?: continue
				if (amount.centered) continue
				val p = link.effect.params.first { it.key == amount.key } as Param.Range
				val lo = p.moshMin ?: p.min
				val hi = p.moshMax ?: p.max
				val share = ((link.values.getValue(p.key) as Double) - lo) / (hi - lo)
				val slack = if (p.step > 0) p.step / (hi - lo) + 1e-9 else 1e-9
				val held = share <= 0.4 + slack && share >= 0.12 - slack
				val pushed = share <= 0.9 + slack && share >= 0.6 - slack
				assertTrue("${link.effect.id} at $share", held || pushed)
			}
		}
	}

	@Test
	fun keepsEveryRangeInsideItsLimits() {
		repeat(300) { seed ->
			for (link in CuratedMosh.roll(pack, Random(seed)))
				for (p in link.effect.params.filterIsInstance<Param.Range>()) {
					val v = link.values.getValue(p.key) as Double
					assertTrue("${link.effect.id}.${p.key}=$v", v >= p.min - 1e-9 && v <= p.max + 1e-9)
				}
		}
	}

	@Test
	fun isRepeatableForASeed() {
		val a = CuratedMosh.roll(pack, Random(7))
		val b = CuratedMosh.roll(pack, Random(7))
		assertEquals(a, b)
	}
}
