package com.openmosh.app

import android.graphics.Bitmap
import android.media.Image
import android.util.Log
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.segmentation.Segmentation
import com.google.mlkit.vision.segmentation.Segmenter
import com.google.mlkit.vision.segmentation.selfie.SelfieSegmenterOptions
import com.openmosh.engine.SubjectMaskData
import com.openmosh.engine.SubjectMaskProcessor
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import kotlin.coroutines.resume
import kotlin.math.max
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext

/**
 * On-device ML Kit Selfie Segmentation for both live camera frames (stream mode)
 * and gallery photos (single-image mode).
 */
class SubjectSegmenter {
	private val lock = Any()
	private var streamClient: Segmenter? = null
	private var singleClient: Segmenter? = null
	private var lastStreamMask: SubjectMaskData? = null
	private val closed = AtomicBoolean(false)
	private val streamBusy = AtomicBoolean(false)
	private val streamGeneration = AtomicInteger(0)
	private val worker = Executors.newSingleThreadExecutor { r ->
		Thread(r, "OpenMosh-Seg").apply { isDaemon = true }
	}

	private fun getStreamClient(): Segmenter? = synchronized(lock) {
		if (closed.get()) return null
		streamClient ?: Segmentation.getClient(
			SelfieSegmenterOptions.Builder()
				.setDetectorMode(SelfieSegmenterOptions.STREAM_MODE)
				.build(),
		).also { streamClient = it }
	}

	private fun getSingleClient(): Segmenter? = synchronized(lock) {
		if (closed.get()) return null
		singleClient ?: Segmentation.getClient(
			SelfieSegmenterOptions.Builder()
				.setDetectorMode(SelfieSegmenterOptions.SINGLE_IMAGE_MODE)
				.build(),
		).also { singleClient = it }
	}

	/** Clears live camera smoothing history and drops any in-flight camera mask result. */
	fun resetStream() {
		streamGeneration.incrementAndGet()
		synchronized(lock) { lastStreamMask = null }
	}

	/**
	 * Segments a single camera [Image] asynchronously off the main thread. Always takes ownership
	 * of [image] and closes it, dropping frames cleanly when an earlier inference is still running.
	 */
	fun processCameraImage(
		image: Image,
		rotationDegrees: Int,
		frontFacing: Boolean,
		onMask: (SubjectMaskData) -> Unit,
	) {
		if (closed.get() || !streamBusy.compareAndSet(false, true)) {
			quietly { image.close() }
			return
		}
		val client = getStreamClient()
		if (client == null) {
			quietly { image.close() }
			streamBusy.set(false)
			return
		}
		val gen = streamGeneration.get()
		val input = runCatching { InputImage.fromMediaImage(image, rotationDegrees) }.getOrNull()
		if (input == null) {
			quietly { image.close() }
			streamBusy.set(false)
			return
		}
		client.process(input)
			.addOnSuccessListener(worker) { mask ->
				if (closed.get() || streamGeneration.get() != gen) return@addOnSuccessListener
				val fresh = SubjectMaskProcessor.fromConfidenceBuffer(
					mask.buffer,
					mask.width,
					mask.height,
					mirrorX = frontFacing,
				)
				val smoothed = synchronized(lock) {
					if (streamGeneration.get() != gen) return@addOnSuccessListener
					SubjectMaskProcessor.blend(lastStreamMask, fresh).also { lastStreamMask = it }
				}
				onMask(smoothed)
			}
			.addOnFailureListener(worker) { err ->
				Log.w(TAG, "live segmentation failed", err)
			}
			.addOnCompleteListener(worker) {
				quietly { image.close() }
				streamBusy.set(false)
			}
	}

	/** Segments a still gallery [bitmap] once, downscaling oversized inputs for fast mask extraction. */
	suspend fun segmentPhoto(bitmap: Bitmap): SubjectMaskData? = withContext(Dispatchers.Default) {
		val client = getSingleClient() ?: return@withContext null
		val work = downscaleForMask(bitmap)
		try {
			val input = InputImage.fromBitmap(work, 0)
			suspendCancellableCoroutine { cont ->
				client.process(input)
					.addOnSuccessListener(worker) { mask ->
						val data = runCatching {
							SubjectMaskProcessor.fromConfidenceBuffer(
								mask.buffer,
								mask.width,
								mask.height,
								mirrorX = false,
							)
						}.getOrNull()
						if (cont.isActive) cont.resume(data)
					}
					.addOnFailureListener(worker) { err ->
						Log.w(TAG, "photo segmentation failed", err)
						if (cont.isActive) cont.resume(null)
					}
			}
		} finally {
			if (work !== bitmap) work.recycle()
		}
	}

	fun close() {
		if (!closed.compareAndSet(false, true)) return
		streamGeneration.incrementAndGet()
		synchronized(lock) {
			lastStreamMask = null
			quietly { streamClient?.close() }
			quietly { singleClient?.close() }
			streamClient = null
			singleClient = null
		}
		worker.shutdown()
	}

	private inline fun quietly(block: () -> Unit) {
		try {
			block()
		} catch (_: Throwable) {
		}
	}

	private fun downscaleForMask(bitmap: Bitmap): Bitmap {
		val maxDim = max(bitmap.width, bitmap.height)
		if (maxDim <= PHOTO_MAX_SIDE) return bitmap
		val scale = PHOTO_MAX_SIDE.toFloat() / maxDim
		val w = max(1, (bitmap.width * scale).roundToInt())
		val h = max(1, (bitmap.height * scale).roundToInt())
		return Bitmap.createScaledBitmap(bitmap, w, h, true)
	}

	private companion object {
		const val TAG = "SubjectSegmenter"
		const val PHOTO_MAX_SIDE = 512
	}
}
