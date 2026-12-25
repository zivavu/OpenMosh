package com.openmosh.app

import android.content.Context
import androidx.core.content.edit
import com.openmosh.engine.AudioAnalyzer
import com.openmosh.engine.AudioReactiveMode
import com.openmosh.engine.CuratedMosh
import com.openmosh.engine.PhotoRatio
import com.openmosh.engine.SubjectMaskDetector
import com.openmosh.engine.SubjectMaskMode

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

	/** The shape a taken photo starts in. */
	var photoRatio: PhotoRatio
		get() {
			val saved = prefs.getString(PHOTO_RATIO, null)
			return PhotoRatio.entries.find { it.name == saved } ?: PhotoRatio.ORIGINAL
		}
		set(value) = prefs.edit { putString(PHOTO_RATIO, value.name) }

	/** Seconds between the shutter and the photo; 0 takes it at once. */
	var photoTimer: Int
		get() = prefs.getInt(PHOTO_TIMER, 0)
		set(value) = prefs.edit { putInt(PHOTO_TIMER, value) }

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

	var subjectMaskMode: SubjectMaskMode
		get() {
			val saved = prefs.getString(SUBJECT_MASK_MODE, null)
			return SubjectMaskMode.entries.find { it.name == saved } ?: SubjectMaskMode.OFF
		}
		set(value) = prefs.edit { putString(SUBJECT_MASK_MODE, value.name) }

	var subjectMaskDetector: SubjectMaskDetector
		get() {
			val saved = prefs.getString(SUBJECT_MASK_DETECTOR, null)
			return SubjectMaskDetector.entries.find { it.name == saved } ?: SubjectMaskDetector.ANY
		}
		set(value) = prefs.edit { putString(SUBJECT_MASK_DETECTOR, value.name) }

	/** How far the mask fades at its subject's edge: up to 1 outwards, down to -1 inwards. */
	var maskSoftEdge: Float
		get() = prefs.getFloat(MASK_SOFT_EDGE, 0f).coerceIn(-1f, 1f)
		set(value) = prefs.edit { putFloat(MASK_SOFT_EDGE, value.coerceIn(-1f, 1f)) }

	private companion object {
		const val MIN = "minEffects"
		const val MAX = "maxEffects"
		const val CAMERA_ENABLED = "cameraEnabled"
		const val CAMERA_FRONT = "cameraFront"
		const val PHOTO_RATIO = "photoRatio"
		const val PHOTO_TIMER = "photoTimer"
		const val AUDIO_REACTIVE_MODE = "audioReactiveMode"
		const val AUDIO_REACTIVE_INTENSITY = "audioReactiveIntensity"
		const val AUDIO_SMOOTHING = "audioSmoothing"
		const val AUDIO_PUNCH = "audioPunch"
		const val SUBJECT_MASK_MODE = "subjectMaskMode"
		const val SUBJECT_MASK_DETECTOR = "subjectMaskDetector"
		const val MASK_SOFT_EDGE = "maskSoftEdge"
		const val DEFAULT_REACTIVE_INTENSITY = 0.8f
	}
}
