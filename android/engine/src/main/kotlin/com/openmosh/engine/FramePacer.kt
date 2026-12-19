package com.openmosh.engine

/**
 * Picks a working short-side cap from recent frame intervals so heavy chains and slower GPUs
 * step down resolution before dropping frames, and climb back up when headroom returns.
 */
class FramePacer(
	private val steps: IntArray = DEFAULT_STEPS,
) {
	init {
		require(steps.isNotEmpty()) { "steps must not be empty" }
	}

	private var level = 0
	private var slowStreak = 0
	private var fastStreak = 0
	private var skipFrames = 0
	private var ceilingForPage = 0

	val maxShortSide: Int get() = steps[level]

	/** Resets the per-page oscillation guard and skips a couple of transition frames. */
	fun onPageChanged() {
		ceilingForPage = 0
		slowStreak = 0
		fastStreak = 0
		skipFrames = SETTLE_SKIP
	}

	/** Ignores the next [count] frames (e.g. after compiling a shader or pre-rendering a page). */
	fun ignoreNextFrames(count: Int = SETTLE_SKIP) {
		skipFrames = maxOf(skipFrames, count)
		slowStreak = 0
	}

	/**
	 * Feeds one steady animated frame's wall interval [frameNanos] against [refreshNanos].
	 * Returns true when [maxShortSide] changed.
	 */
	fun record(frameNanos: Long, refreshNanos: Long): Boolean {
		if (refreshNanos <= 0L || frameNanos <= 0L) return false
		if (skipFrames > 0) {
			skipFrames--
			return false
		}
		val slowThreshold = refreshNanos * 4 / 3
		if (frameNanos > slowThreshold) {
			fastStreak = 0
			slowStreak++
			if (slowStreak >= SLOW_TO_DROP && level < steps.lastIndex) {
				ceilingForPage = maxOf(ceilingForPage, level + 1)
				level++
				slowStreak = 0
				skipFrames = SETTLE_SKIP
				return true
			}
		} else {
			slowStreak = 0
			if (level > ceilingForPage) {
				fastStreak++
				if (fastStreak >= FAST_TO_RAISE) {
					level--
					fastStreak = 0
					skipFrames = SETTLE_SKIP
					return true
				}
			}
		}
		return false
	}

	companion object {
		val DEFAULT_STEPS = intArrayOf(720, 540, 420, 320)
		private const val SLOW_TO_DROP = 4
		private const val FAST_TO_RAISE = 90
		private const val SETTLE_SKIP = 2
	}
}
