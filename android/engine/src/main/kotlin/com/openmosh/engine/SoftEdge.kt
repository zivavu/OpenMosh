package com.openmosh.engine

import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min

/**
 * Fades [mask] at the edge of its subjects: outwards around what's solid in [from], which stays solid,
 * or inwards from the edge, with nothing outside it. Each way is measured once, so another amount is cheap.
 */
class SoftEdge(private val mask: SubjectMaskData, private val from: SubjectMaskData = mask) {
	init {
		require(from.width == mask.width && from.height == mask.height) { "both masks must be the same size" }
	}

	private val toSolid by lazy { distances(from, toSolid = true) }
	private val toClear by lazy { distances(mask, toSolid = false) }
	private val deepest by lazy { toClear.max() }
	private val maxReach = MAX_REACH * min(mask.width, mask.height) * PIXEL

	/** The mask with its fade at [amount] of its full reach: 1 all the way out, -1 all the way in, 0 as it came. */
	fun at(amount: Float): SubjectMaskData = when {
		amount > 0f -> outwards(min(amount, 1f))
		amount < 0f -> inwards(min(-amount, 1f))
		else -> mask
	}

	private fun outwards(amount: Float): SubjectMaskData {
		val rise = rise(amount * maxReach)
		return blend { alpha, i -> max(alpha, 255 - rise[min(toSolid[i], rise.lastIndex)]) }
	}

	/** Reaches no further than the subject is deep, so a small one keeps a solid middle. */
	private fun inwards(amount: Float): SubjectMaskData {
		val rise = rise(amount * min(maxReach, deepest.toFloat()))
		return blend { alpha, i -> min(alpha, rise[min(toClear[i], rise.lastIndex)]) }
	}

	/** Eases from 0 to 255 over [reach], by distance; the last entry is 255. */
	private fun rise(reach: Float): IntArray {
		val end = max(PIXEL.toFloat(), reach)
		return IntArray(ceil(end).toInt() + 1) { distance ->
			val t = min(distance / end, 1f)
			(255f * t * t * (3f - 2f * t) + 0.5f).toInt()
		}
	}

	private inline fun blend(alphaAt: (alpha: Int, i: Int) -> Int) = SubjectMaskData(
		mask.width,
		mask.height,
		ByteArray(mask.alpha.size) { i -> alphaAt(mask.alpha[i].toInt() and 0xff, i).toByte() },
	)

	companion object {
		/** The widest fade, as a share of the picture's shorter side. */
		const val MAX_REACH = 0.25f

		/** One pixel in the distances' whole numbers. */
		private const val PIXEL = 5
		private const val DIAGONAL = 7
		private const val KNIGHT = 11
		private const val PAD = 2
		private const val FAR = Int.MAX_VALUE / 2

		/** A 5-7-11 chamfer: within 2% of the true distance in two passes, quick enough for the live camera. */
		private fun distances(mask: SubjectMaskData, toSolid: Boolean): IntArray {
			val w = mask.width
			val h = mask.height
			val stride = w + PAD * 2
			val grid = IntArray(stride * (h + PAD * 2)) { FAR }
			fun at(x: Int, y: Int) = (y + PAD) * stride + x + PAD
			for (y in 0 until h) {
				for (x in 0 until w) {
					if (SubjectMaskProcessor.isSolid(mask.alpha[y * w + x]) == toSolid) grid[at(x, y)] = 0
				}
			}
			val steps = intArrayOf(
				-1, -stride, -stride - 1, -stride + 1,
				-stride - 2, -stride + 2, -stride * 2 - 1, -stride * 2 + 1,
			)
			val costs = intArrayOf(PIXEL, PIXEL, DIAGONAL, DIAGONAL, KNIGHT, KNIGHT, KNIGHT, KNIGHT)
			fun relax(cell: Int, direction: Int) {
				var best = grid[cell]
				for (k in steps.indices) best = min(best, grid[cell + steps[k] * direction] + costs[k])
				grid[cell] = best
			}
			for (y in 0 until h) for (x in 0 until w) relax(at(x, y), 1)
			for (y in h - 1 downTo 0) for (x in w - 1 downTo 0) relax(at(x, y), -1)
			return IntArray(w * h) { grid[at(it % w, it / w)] }
		}
	}
}
