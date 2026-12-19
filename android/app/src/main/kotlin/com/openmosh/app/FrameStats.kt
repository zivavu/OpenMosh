package com.openmosh.app

import android.util.Log

/**
 * Frame pacing, logged once a second: `adb logcat -s MoshFrames`. A frame counts as
 * dropped when it took over 1.5 refreshes. Call [frame] on the GL thread.
 */
class FrameStats(private val refreshNanos: () -> Long) {
	private var windowStart = 0L
	private var last = 0L
	private var frames = 0
	private var dropped = 0
	private var worst = 0L
	private var swiping = false

	fun frame(now: Long, moving: Boolean) {
		if (last != 0L) {
			val took = now - last
			if (took > refreshNanos() * 3 / 2) dropped++
			if (took > worst) worst = took
		}
		last = now
		frames++
		swiping = swiping || moving
		if (windowStart == 0L) windowStart = now
		if (now - windowStart < 1_000_000_000L) return
		val hz = 1e9 / refreshNanos()
		Log.d(
			TAG,
			"%s%d fps of %.0f Hz, %d dropped, worst %.1f ms".format(
				if (swiping) "swipe  " else "",
				frames,
				hz,
				dropped,
				worst / 1e6,
			),
		)
		windowStart = now
		frames = 0
		dropped = 0
		worst = 0
		swiping = false
	}

	private companion object {
		const val TAG = "MoshFrames"
	}
}
