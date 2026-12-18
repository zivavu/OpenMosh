package com.openmosh.engine

import com.openmosh.engine.gl.ChainLink
import kotlin.random.Random

/**
 * A stand-in for the web's curated mosh (`editor/curated-mosh.ts`) until it's ported:
 * one to three single-pass effects from different families, in stage order, each
 * param rolled inside its mosh range.
 */
object QuickRoll {
	fun roll(pack: EffectPack, random: Random): List<ChainLink> {
		val pool = pack.effects.filter {
			it.isSinglePass && it.moshable && !it.neverRolled && it.curation != null
		}
		val picked = mutableListOf<Effect>()
		val families = mutableSetOf<String>()
		val size = random.nextInt(1, 4)
		for (effect in pool.shuffled(random)) {
			if (picked.size == size) break
			if (families.add(effect.curation!!.family)) picked += effect
		}
		return picked
			.sortedBy { pack.stages.indexOf(it.curation!!.stage) }
			.map { ChainLink(it, values(it, random)) }
	}

	fun values(effect: Effect, random: Random): Map<String, Any> =
		effect.params.associate { p ->
			p.key to when (p) {
				is Param.Range -> {
					val lo = p.moshMin ?: p.min
					val hi = p.moshMax ?: p.max
					snap(lo + random.nextDouble() * (hi - lo), p)
				}
				is Param.Select -> (p.moshOptions ?: p.options.map { it.value }).random(random)
				is Param.Checkbox -> if (random.nextBoolean()) 1.0 else 0.0
				is Param.Color -> "#%06x".format(random.nextInt(0x1000000))
			}
		}

	private fun snap(v: Double, p: Param.Range): Double =
		if (p.step <= 0) v else (p.min + Math.round((v - p.min) / p.step) * p.step).coerceIn(p.min, p.max)
}
