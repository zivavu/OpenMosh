package com.openmosh.app

import android.content.Context
import androidx.core.content.edit
import com.openmosh.engine.CuratedMosh

/** The feed's choices that outlast the app. */
class FeedSettings(context: Context) {
	private val prefs = context.getSharedPreferences("feed", Context.MODE_PRIVATE)

	/** How many effects one mosh holds. */
	var count: IntRange
		get() = prefs.getInt(MIN, CuratedMosh.DEFAULT_COUNT.first)..prefs.getInt(MAX, CuratedMosh.DEFAULT_COUNT.last)
		set(value) = prefs.edit {
			putInt(MIN, value.first)
			putInt(MAX, value.last)
		}

	var cameraEnabled: Boolean
		get() = prefs.getBoolean(CAMERA_ENABLED, false)
		set(value) = prefs.edit { putBoolean(CAMERA_ENABLED, value) }

	var cameraFrontFacing: Boolean
		get() = prefs.getBoolean(CAMERA_FRONT, false)
		set(value) = prefs.edit { putBoolean(CAMERA_FRONT, value) }

	private companion object {
		const val MIN = "minEffects"
		const val MAX = "maxEffects"
		const val CAMERA_ENABLED = "cameraEnabled"
		const val CAMERA_FRONT = "cameraFront"
	}
}
