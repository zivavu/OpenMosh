package com.openmosh.engine

import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min

/**
 * Fades [mask] out around its subjects. The fade only goes outwards: the subject itself stays solid.
 * It starts at what's solid in [from], and is measured once, so another amount is cheap.
 */
class SoftEdge(private val mask: SubjectMaskData, private val from: SubjectMaskData = mask) {
	init {
		require(from.width == mask.width && from.height == mask.height) { "both masks must be the same size" }
	}

	private val distances by lazy { distancesToSolid(from) }

	/** The mask with its fade reaching [amount] (0..1) of the way to [MAX_REACH]; 0 is the mask as it came. */
	fun at(amount: Float): SubjectMaskData {
		if (amount <= 0f) return mask
		val reach = max(1f, min(amount, 1f) * MAX_REACH * min(mask.width, mask.height)) * PIXEL
		val fade = IntArray(ceil(reach).toInt()) { distance ->
			val left = 1f - distance / reach
			(255f * left * left * (3f - 2f * left) + 0.5f).toInt()
		}
		val out = ByteArray(mask.alpha.size) { i ->
			val faded = distances[i].let { if (it < fade.size) fade[it] else 0 }
			max(mask.alpha[i].toInt() and 0xff, faded).toByte()
		}
		return SubjectMaskData(mask.width, mask.height, out)
	}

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
		private fun distancesToSolid(mask: SubjectMaskData): IntArray {
			val w = mask.width
			val h = mask.height
			val stride = w + PAD * 2
			val grid = IntArray(stride * (h + PAD * 2)) { FAR }
			fun at(x: Int, y: Int) = (y + PAD) * stride + x + PAD
			for (y in 0 until h) {
				for (x in 0 until w) {
					if (SubjectMaskProcessor.isSolid(mask.alpha[y * w + x])) grid[at(x, y)] = 0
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
