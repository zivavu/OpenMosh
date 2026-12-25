package com.openmosh.engine

import com.openmosh.engine.gl.ChainLink
import kotlin.math.abs
import kotlin.math.floor
import kotlin.random.Random

/**
 * A mosh that composes rather than scatters: effects from families that don't fight,
 * in signal-chain order, one hero carrying the look while the rest support it.
 * Mirrors the web's curated style (`editor/curated-mosh.ts`, `rollCurated` in
 * `editor/mosh.ts`) for a still; change them together.
 */
object CuratedMosh {
	val DEFAULT_COUNT = 3..5

	/** How often the chain order is broken on purpose: some of the best accidents live there. */
	private const val RULE_BREAK_CHANCE = 0.1

	/** Share of an amount param's mosh range the hero and the supports land in. */
	private val HERO_AMOUNT = 0.6 to 0.9
	private val SUPPORT_AMOUNT = 0.12 to 0.4

	/** Where every other range param lands in its mosh range. */
	private val PARAM_SHARE = 0.15 to 0.7

	/** Effects that don't suit a feed of photos: flashes, camera moves, looks that wear thin, and Ghosting, which burns bright faces out. */
	val LEFT_OUT = setOf(
		"strobe", "rgb-strobe", "shake", "zoom", "tile", "jitter", "resize-glitch", "ghosting",
		"emboss", "relief", "posterize", "pixelate", "ink-fade",
		"edges", "sobel-neon", "pixel-shifter", "fiber-displace", "swirl", "kaleido",
	)

	/** The feed is mostly faces, so what restyles one outweighs what bends it, unlike on the web. */
	private val WEIGHTS = mapOf("redraw" to 3.2, "warp" to 0.4, "symmetry" to 0.25)

	/** Families that bend the picture, kept out of a roll that a redrawn one leads. */
	private val BENDING = setOf("warp", "symmetry")

	/** Effects a roll for a still photo may pick, and the engine can run. */
	fun pool(pack: EffectPack): List<Effect> =
		pack.effects.filter {
			it.isSupported && it.moshable && !it.neverRolled && !it.needsPlayback &&
				it.curation != null && it.id !in LEFT_OUT
		}

	fun roll(pack: EffectPack, random: Random, count: IntRange = DEFAULT_COUNT): List<ChainLink> {
		val pool = pool(pack)
		val lo = count.first.coerceIn(0, pool.size)
		val hi = count.last.coerceIn(lo, pool.size)
		val picked = pick(pack, pool, random.nextInt(lo, hi + 1), random)
		val links = picked.mapIndexed { i, effect ->
			val values = values(effect, random).toMutableMap()
			setAmount(effect, values, if (i == 0) HERO_AMOUNT else SUPPORT_AMOUNT, random)
			ChainLink(effect, values)
		}
		return order(pack, links, random)
	}

	/** Up to [target] of [pool], drawn family by family, no family past its cap. The first is the hero. */
	fun pick(pack: EffectPack, pool: List<Effect>, target: Int, random: Random): List<Effect> {
		val counts = HashMap<String, Int>()
		val left = pool.toMutableList()
		val picked = mutableListOf<Effect>()
		fun family(e: Effect) = e.curation!!.family
		fun rule(e: Effect) = pack.families.getValue(family(e))
		while (picked.size < target) {
			var open = left.filter { (counts[family(it)] ?: 0) < rule(it).cap }
			if (picked.isEmpty()) {
				val heroes = open.filter { rule(it).hero }
				if (heroes.isNotEmpty()) open = heroes
			}
			if (picked.firstOrNull()?.let(::family) == "redraw") open = open.filter { family(it) !in BENDING }
			if (open.isEmpty()) break
			val families = open.map(::family).distinct()
			val chosen = weightedPick(families, random) { WEIGHTS[it] ?: pack.families.getValue(it).weight }
			val members = open.filter { family(it) == chosen }
			val effect = members[floor(random.nextDouble() * members.size).toInt()]
			picked += effect
			left -= effect
			counts[chosen] = (counts[chosen] ?: 0) + 1
		}
		return picked
	}

	private fun <T> weightedPick(items: List<T>, random: Random, weight: (T) -> Double): T {
		var r = random.nextDouble() * items.sumOf(weight)
		for (item in items) {
			r -= weight(item)
			if (r < 0) return item
		}
		return items.last()
	}

	/** In signal-chain order, ties shuffled; now and then one pair swaps. */
	fun order(pack: EffectPack, links: List<ChainLink>, random: Random): List<ChainLink> {
		val ordered = links.shuffled(random)
			.sortedBy { pack.stages.indexOf(it.effect.curation!!.stage) }
			.toMutableList()
		if (ordered.size > 1 && random.nextDouble() < RULE_BREAK_CHANCE) {
			val i = random.nextInt(ordered.size - 1)
			ordered[i] = ordered[i + 1].also { ordered[i + 1] = ordered[i] }
		}
		return ordered
	}

	/** Ranges and selects rolled; checkboxes and colours stay at their defaults, as on the web. */
	fun values(effect: Effect, random: Random): Map<String, Any> =
		effect.params.associate { p ->
			p.key to when (p) {
				is Param.Range -> {
					val share = PARAM_SHARE.first + random.nextDouble() * (PARAM_SHARE.second - PARAM_SHARE.first)
					snap(p.moshLo + share * (p.moshHi - p.moshLo), p)
				}
				is Param.Select -> {
					val allowed = p.moshOptions.orEmpty()
					val options = p.options.map { it.value }.filter { allowed.isEmpty() || it in allowed }
					options.ifEmpty { p.options.map { it.value } }.random(random)
				}
				else -> p.defaultValue
			}
		}

	/** The effect's amount param at a share of its mosh range. */
	private fun setAmount(
		effect: Effect,
		values: MutableMap<String, Any>,
		share: Pair<Double, Double>,
		random: Random,
	) {
		val amount = effect.curation?.amount ?: return
		val p = effect.params.find { it.key == amount.key } as? Param.Range ?: return
		val t = share.first + random.nextDouble() * (share.second - share.first)
		val value = if (amount.centered) {
			val reach = maxOf(abs(p.moshLo), abs(p.moshHi)) * t
			if (random.nextDouble() < 0.5 && p.moshLo < 0) maxOf(p.moshLo, -reach) else minOf(p.moshHi, reach)
		} else {
			p.moshLo + t * (p.moshHi - p.moshLo)
		}
		values[p.key] = snap(value, p)
	}

	/** To the param's step, rounding half up like JS's Math.round. */
	private fun snap(v: Double, p: Param.Range): Double =
		if (p.step <= 0) v else floor((v - p.min) / p.step + 0.5) * p.step + p.min

	private val Param.Range.moshLo get() = moshMin ?: min
	private val Param.Range.moshHi get() = moshMax ?: max
}
