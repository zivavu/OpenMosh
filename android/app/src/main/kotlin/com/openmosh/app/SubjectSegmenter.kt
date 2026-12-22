package com.openmosh.app

import android.content.res.AssetManager
import android.graphics.Bitmap
import android.media.Image
import android.util.Log
import com.google.mlkit.common.MlKitException
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.segmentation.Segmentation
import com.google.mlkit.vision.segmentation.Segmenter
import com.google.mlkit.vision.segmentation.selfie.SelfieSegmenterOptions
import com.google.mlkit.vision.segmentation.subject.SubjectSegmentation
import com.google.mlkit.vision.segmentation.subject.SubjectSegmenter as MlKitSubjectSegmenter
import com.google.mlkit.vision.segmentation.subject.SubjectSegmenterOptions
import com.openmosh.engine.DrawnSubjectFinder
import com.openmosh.engine.PhotoSegmentation
import com.openmosh.engine.SubjectMaskData
import com.openmosh.engine.SubjectMaskDetector
import com.openmosh.engine.SubjectMaskProcessor
import com.openmosh.engine.SubjectStroke
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import kotlin.coroutines.resume
import kotlin.math.max
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext

/** Result of running static-photo subject segmentation. */
sealed interface PhotoMaskResult {
	data class Ready(val segmentation: PhotoSegmentation) : PhotoMaskResult
	data object ModelDownloading : PhotoMaskResult
	data object Failed : PhotoMaskResult
}

/**
 * On-device ML Kit segmentation:
 * - Selfie Segmentation (`STREAM_MODE`) for fast real-time live camera person masking
 * - Selfie Segmentation (`SINGLE_IMAGE_MODE`) for static portrait photos
 * - Subject Segmentation (Play Services) for cutting out any foreground object, pet, or person on static photos
 * - [MagicTouch] for whatever the user draws over on a static photo
 */
class SubjectSegmenter(assets: AssetManager) {
	private val magicTouch = MagicTouch(assets)
	private val lock = Any()
	private var streamClient: Segmenter? = null
	private var singleClient: Segmenter? = null
	private var subjectClient: MlKitSubjectSegmenter? = null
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

	// Only request the foreground confidence mask; GMS's native multi-subject path SIGSEGVs on Pixel/Android 14,
	// so disconnected subjects are split in Kotlin via SubjectMaskProcessor.extractSubjects instead.
	private fun getSubjectClient(): MlKitSubjectSegmenter? = synchronized(lock) {
		if (closed.get()) return null
		subjectClient ?: SubjectSegmentation.getClient(
			SubjectSegmenterOptions.Builder()
				.enableForegroundConfidenceMask()
				.build(),
		).also { subjectClient = it }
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

	/** Segments a still photo using [detector], downscaling oversized bitmaps for fast mask extraction. */
	suspend fun segmentPhoto(bitmap: Bitmap, detector: SubjectMaskDetector): PhotoMaskResult =
		when (detector) {
			SubjectMaskDetector.PERSON -> segmentPhotoPerson(bitmap)
			SubjectMaskDetector.ANY -> segmentPhotoSubject(bitmap)
		}

	private suspend fun segmentPhotoPerson(bitmap: Bitmap): PhotoMaskResult = withContext(Dispatchers.Default) {
		val client = getSingleClient() ?: return@withContext PhotoMaskResult.Failed
		val work = downscaleForMask(bitmap, PHOTO_PERSON_MAX_SIDE)
		val ownsWork = work !== bitmap
		val input = InputImage.fromBitmap(work, 0)
		suspendCancellableCoroutine<PhotoMaskResult> { cont ->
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
					if (cont.isActive) {
						val out = if (data != null) {
							PhotoMaskResult.Ready(
								PhotoSegmentation(
									maskWidth = data.width,
									maskHeight = data.height,
									combinedMask = data,
									subjects = SubjectMaskProcessor.extractSubjects(data),
								),
							)
						} else {
							PhotoMaskResult.Failed
						}
						cont.resume(out)
					}
				}
				.addOnFailureListener(worker) { err ->
					Log.w(TAG, "person photo segmentation failed", err)
					if (cont.isActive) cont.resume(PhotoMaskResult.Failed)
				}
				.addOnCompleteListener(worker) {
					if (ownsWork) work.recycle()
				}
		}
	}

	private suspend fun segmentPhotoSubject(bitmap: Bitmap): PhotoMaskResult = withContext(Dispatchers.Default) {
		val client = getSubjectClient() ?: return@withContext PhotoMaskResult.Failed
		val work = downscaleForMask(bitmap, PHOTO_SUBJECT_MAX_SIDE)
		val ownsWork = work !== bitmap
		val input = InputImage.fromBitmap(work, 0)
		suspendCancellableCoroutine<PhotoMaskResult> { cont ->
			client.process(input)
				.addOnSuccessListener(worker) { result ->
					val floats = result.foregroundConfidenceMask
					val combined = if (floats != null) {
						runCatching {
							SubjectMaskProcessor.fromConfidenceFloats(
								floats,
								work.width,
								work.height,
								mirrorX = false,
							)
						}.getOrNull()
					} else {
						null
					}
					if (cont.isActive) {
						val out = if (combined != null) {
							PhotoMaskResult.Ready(
								PhotoSegmentation(
									maskWidth = combined.width,
									maskHeight = combined.height,
									combinedMask = combined,
									subjects = SubjectMaskProcessor.extractSubjects(combined),
								),
							)
						} else {
							PhotoMaskResult.Failed
						}
						cont.resume(out)
					}
				}
				.addOnFailureListener(worker) { err ->
					Log.w(TAG, "subject photo segmentation failed", err)
					val downloading = isModelDownloading(err)
					if (cont.isActive) {
						cont.resume(if (downloading) PhotoMaskResult.ModelDownloading else PhotoMaskResult.Failed)
					}
				}
				.addOnCompleteListener(worker) {
					if (ownsWork) work.recycle()
				}
		}
	}

	/** No subjects yet, at the size [segmentPhoto] would find them in. */
	fun emptySegmentation(bitmap: Bitmap): PhotoSegmentation {
		val (w, h) = maskSize(bitmap, PHOTO_SUBJECT_MAX_SIDE)
		return PhotoSegmentation.empty(w, h)
	}

	/** The subject under [strokes] as a [width] x [height] mask, or null when the model can't run. */
	suspend fun segmentDrawn(bitmap: Bitmap, strokes: List<SubjectStroke>, width: Int, height: Int): SubjectMaskData? =
		withContext(Dispatchers.Default) {
			runCatching {
				magicTouch.lookingAt(bitmap) { model -> DrawnSubjectFinder(width, height, model).find(strokes) }
			}.onFailure { Log.w(TAG, "drawn subject segmentation failed", it) }.getOrNull()
		}

	private fun isModelDownloading(err: Exception): Boolean {
		if (err is MlKitException && err.errorCode == MlKitException.UNAVAILABLE) return true
		val msg = err.message.orEmpty()
		return msg.contains("optional module", ignoreCase = true) || msg.contains("download", ignoreCase = true)
	}

	fun close() {
		if (!closed.compareAndSet(false, true)) return
		streamGeneration.incrementAndGet()
		synchronized(lock) {
			lastStreamMask = null
			quietly { streamClient?.close() }
			quietly { singleClient?.close() }
			quietly { subjectClient?.close() }
			streamClient = null
			singleClient = null
			subjectClient = null
		}
		// Off the main thread: closing waits for a drawing still being worked out.
		worker.execute { magicTouch.close() }
		worker.shutdown()
	}

	private fun downscaleForMask(bitmap: Bitmap, maxSide: Int): Bitmap {
		val (w, h) = maskSize(bitmap, maxSide)
		if (w == bitmap.width && h == bitmap.height) return bitmap
		return Bitmap.createScaledBitmap(bitmap, w, h, true)
	}

	private fun maskSize(bitmap: Bitmap, maxSide: Int): Pair<Int, Int> {
		val maxDim = max(bitmap.width, bitmap.height)
		if (maxDim <= maxSide) return bitmap.width to bitmap.height
		val scale = maxSide.toFloat() / maxDim
		return max(1, (bitmap.width * scale).roundToInt()) to max(1, (bitmap.height * scale).roundToInt())
	}

	private inline fun quietly(block: () -> Unit) {
		try {
			block()
		} catch (_: Throwable) {
		}
	}

	private companion object {
		const val TAG = "SubjectSegmenter"
		const val PHOTO_PERSON_MAX_SIDE = 512
		const val PHOTO_SUBJECT_MAX_SIDE = 768
	}
}
