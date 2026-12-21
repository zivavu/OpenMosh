package com.openmosh.engine

import java.nio.ByteBuffer
import java.nio.FloatBuffer
import kotlin.math.roundToInt

/** How a detected subject mask splits the source and the moshed chain output. */
enum class SubjectMaskMode {
	OFF,
	/** Keep the subject clean and apply effects to the background. */
	BACKGROUND,
	/** Apply effects to the subject and keep the background clean. */
	SUBJECT,
	;

	fun next(): SubjectMaskMode = when (this) {
		OFF -> BACKGROUND
		BACKGROUND -> SUBJECT
		SUBJECT -> OFF
	}
}

/** Which segmentation model to use on static photos (live camera always uses PERSON). */
enum class SubjectMaskDetector {
	/** ML Kit Selfie Segmentation: fast, offline, tuned for people and portraits. */
	PERSON,
	/** ML Kit Subject Segmentation: cuts out any foreground object, pet, or person. */
	ANY,
}

/** Single-channel row-0-is-top subject alpha mask (0 = background, 255 = subject). */
class SubjectMaskData(
	val width: Int,
	val height: Int,
	val alpha: ByteArray,
) {
	init {
		require(width > 0 && height > 0) { "mask dimensions must be positive" }
		require(alpha.size == width * height) { "alpha length (${alpha.size}) must equal $width*$height" }
	}
}

/**
 * Pure-Kotlin helpers for turning ML Kit foreground confidence buffers into clean,
 * orientation-matched [SubjectMaskData] masks with smooth edges and optional temporal blending.
 */
object SubjectMaskProcessor {
	private const val EDGE_LO = 0.15f
	private const val EDGE_HI = 0.65f
	private const val DEFAULT_BLEND_ALPHA = 0.65f
	private const val SUBJECT_PIXEL_THRESHOLD = 128
	private const val MIN_SUBJECT_FRACTION = 0.005f

	/** Smoothstep shaping that drops faint background haze and solidifies the subject interior. */
	fun shapeConfidence(confidence: Float): Float {
		val t = ((confidence - EDGE_LO) / (EDGE_HI - EDGE_LO)).coerceIn(0f, 1f)
		return t * t * (3f - 2f * t)
	}

	/**
	 * Converts a row-major float confidence [buffer] (width * height floats in 0..1) into
	 * an 8-bit [SubjectMaskData], optionally mirroring horizontally for front-camera selfie previews.
	 */
	fun fromConfidenceBuffer(
		buffer: ByteBuffer,
		width: Int,
		height: Int,
		mirrorX: Boolean = false,
	): SubjectMaskData {
		val dup = buffer.duplicate().order(buffer.order())
		dup.rewind()
		return fromConfidenceFloats(dup.asFloatBuffer(), width, height, mirrorX)
	}

	/**
	 * Converts a row-major [FloatBuffer] of foreground confidences (width * height floats in 0..1)
	 * into an 8-bit [SubjectMaskData], optionally mirroring horizontally.
	 */
	fun fromConfidenceFloats(
		floats: FloatBuffer,
		width: Int,
		height: Int,
		mirrorX: Boolean = false,
	): SubjectMaskData {
		val dup = floats.duplicate()
		dup.rewind()
		val out = ByteArray(width * height)
		for (y in 0 until height) {
			val rowBase = y * width
			for (x in 0 until width) {
				val shaped = shapeConfidence(dup.get(rowBase + x))
				val dstX = if (mirrorX) width - 1 - x else x
				out[rowBase + dstX] = (shaped * 255f).roundToInt().coerceIn(0, 255).toByte()
			}
		}
		return SubjectMaskData(width, height, out)
	}

	/**
	 * Temporally smooths [current] against [previous] to suppress frame-to-frame edge jitter on live camera.
	 * Returns [current] unchanged if [previous] is null or has different dimensions.
	 */
	fun blend(
		previous: SubjectMaskData?,
		current: SubjectMaskData,
		alpha: Float = DEFAULT_BLEND_ALPHA,
	): SubjectMaskData {
		if (previous == null || previous.width != current.width || previous.height != current.height) {
			return current
		}
		val k = alpha.coerceIn(0f, 1f)
		val inv = 1f - k
		val prev = previous.alpha
		val cur = current.alpha
		val out = ByteArray(cur.size)
		for (i in cur.indices) {
			val p = prev[i].toInt() and 0xff
			val c = cur[i].toInt() and 0xff
			out[i] = (p * inv + c * k).roundToInt().coerceIn(0, 255).toByte()
		}
		return SubjectMaskData(current.width, current.height, out)
	}

	/** True when at least a small fraction of pixels belong to a detected subject. */
	fun hasSubject(mask: SubjectMaskData): Boolean {
		var foreground = 0
		val bytes = mask.alpha
		for (i in bytes.indices) {
			if ((bytes[i].toInt() and 0xff) >= SUBJECT_PIXEL_THRESHOLD) foreground++
		}
		return foreground.toFloat() / bytes.size >= MIN_SUBJECT_FRACTION
	}
}
