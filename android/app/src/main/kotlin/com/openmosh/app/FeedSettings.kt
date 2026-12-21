package com.openmosh.app

import android.content.Context
import androidx.core.content.edit
import com.openmosh.engine.AudioAnalyzer
import com.openmosh.engine.AudioReactiveMode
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

	var audioReactiveMode: AudioReactiveMode
		get() {
			val saved = prefs.getString(AUDIO_REACTIVE_MODE, null)
			return AudioReactiveMode.entries.find { it.name == saved } ?: AudioReactiveMode.AUTO
		}
		set(value) = prefs.edit { putString(AUDIO_REACTIVE_MODE, value.name) }

	var audioReactiveIntensity: Float
		get() = prefs.getFloat(AUDIO_REACTIVE_INTENSITY, DEFAULT_REACTIVE_INTENSITY).coerceIn(0.1f, 1f)
		set(value) = prefs.edit { putFloat(AUDIO_REACTIVE_INTENSITY, value.coerceIn(0.1f, 1f)) }

	var audioSmoothing: Float
		get() = prefs.getFloat(AUDIO_SMOOTHING, AudioAnalyzer.DEFAULT_SMOOTHING.toFloat()).coerceIn(0f, 1f)
		set(value) = prefs.edit { putFloat(AUDIO_SMOOTHING, value.coerceIn(0f, 1f)) }

	var audioPunch: Float
		get() = prefs.getFloat(AUDIO_PUNCH, AudioAnalyzer.DEFAULT_PUNCH.toFloat()).coerceIn(0f, 1f)
		set(value) = prefs.edit { putFloat(AUDIO_PUNCH, value.coerceIn(0f, 1f)) }

	private companion object {
		const val MIN = "minEffects"
		const val MAX = "maxEffects"
		const val CAMERA_ENABLED = "cameraEnabled"
		const val CAMERA_FRONT = "cameraFront"
		const val AUDIO_REACTIVE_MODE = "audioReactiveMode"
		const val AUDIO_REACTIVE_INTENSITY = "audioReactiveIntensity"
		const val AUDIO_SMOOTHING = "audioSmoothing"
		const val AUDIO_PUNCH = "audioPunch"
		const val DEFAULT_REACTIVE_INTENSITY = 0.8f
	}
}
