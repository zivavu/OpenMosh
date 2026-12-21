package com.openmosh.app

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.ImageFormat
import android.graphics.SurfaceTexture
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CaptureRequest
import android.media.Image
import android.media.ImageReader
import android.os.Handler
import android.os.HandlerThread
import android.util.Log
import android.util.Size
import android.view.Surface
import com.openmosh.engine.CameraTransform
import kotlin.math.abs
import kotlin.math.max

/** Streams a Camera2 preview directly into [MoshView]'s [SurfaceTexture]. */
class CameraFeed(context: Context) {
	private val manager = context.getSystemService(CameraManager::class.java)
	private var thread: HandlerThread? = null
	private var handler: Handler? = null
	private var device: CameraDevice? = null
	private var session: CameraCaptureSession? = null
	private var surface: Surface? = null
	private var imageReader: ImageReader? = null
	private var generation = 0

	@Volatile
	var analysisEnabled: Boolean = false

	fun hasCamera(frontFacing: Boolean): Boolean = findCameraId(frontFacing) != null

	@SuppressLint("MissingPermission")
	fun start(
		surfaceTexture: SurfaceTexture,
		frontFacing: Boolean,
		displayRotationDegrees: Int,
		onConfigured: (width: Int, height: Int, sensorOrientation: Int, displayRotation: Int, frontFacing: Boolean) -> Unit,
		onError: (String) -> Unit,
		onAnalysisImage: ((image: Image, rotationDegrees: Int, frontFacing: Boolean) -> Unit)? = null,
	) {
		stop()
		val mgr = manager ?: run {
			onError("No camera available on this device.")
			return
		}
		val wantFront = frontFacing
		val cameraId = findCameraId(wantFront) ?: findCameraId(!wantFront) ?: run {
			onError("No camera found.")
			return
		}
		val chars = runCatching { mgr.getCameraCharacteristics(cameraId) }.getOrNull() ?: run {
			onError("Could not inspect camera.")
			return
		}
		val actualFront = chars.get(CameraCharacteristics.LENS_FACING) == CameraCharacteristics.LENS_FACING_FRONT
		val sensorOrientation = chars.get(CameraCharacteristics.SENSOR_ORIENTATION) ?: 90
		val map = chars.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)
		val sizes = map?.getOutputSizes(SurfaceTexture::class.java).orEmpty()
		val chosen = pickSize(sizes) ?: Size(1280, 720)
		surfaceTexture.setDefaultBufferSize(chosen.width, chosen.height)
		onConfigured(chosen.width, chosen.height, sensorOrientation, displayRotationDegrees, actualFront)

		val bgThread = HandlerThread("openmosh-camera").apply { start() }
		val bgHandler = Handler(bgThread.looper)
		thread = bgThread
		handler = bgHandler
		val token = ++generation

		val outSurface = Surface(surfaceTexture)
		surface = outSurface

		val reader = if (onAnalysisImage != null) {
			pickAnalysisSize(map?.getOutputSizes(ImageFormat.YUV_420_888).orEmpty(), chosen)?.let { sz ->
				val rotation = CameraTransform.rotationDegrees(sensorOrientation, displayRotationDegrees, actualFront)
				ImageReader.newInstance(sz.width, sz.height, ImageFormat.YUV_420_888, 2).apply {
					setOnImageAvailableListener({ r ->
						val img = runCatching { r.acquireLatestImage() }.getOrNull() ?: return@setOnImageAvailableListener
						if (token != generation || !analysisEnabled) {
							img.close()
							return@setOnImageAvailableListener
						}
						onAnalysisImage(img, rotation, actualFront)
					}, bgHandler)
				}
			}
		} else {
			null
		}
		imageReader = reader

		runCatching {
			mgr.openCamera(
				cameraId,
				object : CameraDevice.StateCallback() {
					override fun onOpened(camera: CameraDevice) {
						if (token != generation) {
							camera.close()
							return
						}
						device = camera
						openSession(camera, outSurface, reader?.surface, bgHandler, token, onError)
					}

					override fun onDisconnected(camera: CameraDevice) {
						camera.close()
						if (device === camera) device = null
					}

					override fun onError(camera: CameraDevice, error: Int) {
						camera.close()
						if (device === camera) device = null
						if (token == generation) onError("Camera stopped ($error).")
					}
				},
				bgHandler,
			)
		}.onFailure {
			Log.w(TAG, "openCamera failed", it)
			stop()
			onError("Could not open camera.")
		}
	}

	@Suppress("DEPRECATION")
	private fun openSession(
		camera: CameraDevice,
		outSurface: Surface,
		analysisSurface: Surface?,
		bgHandler: Handler,
		token: Int,
		onError: (String) -> Unit,
	) {
		val targets = listOfNotNull(outSurface, analysisSurface)
		runCatching {
			camera.createCaptureSession(
				targets,
				object : CameraCaptureSession.StateCallback() {
					override fun onConfigured(captureSession: CameraCaptureSession) {
						if (token != generation || device !== camera) {
							captureSession.close()
							return
						}
						session = captureSession
						runCatching {
							val req = camera.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW).apply {
								addTarget(outSurface)
								if (analysisSurface != null) addTarget(analysisSurface)
								set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE)
								set(CaptureRequest.CONTROL_AE_MODE, CaptureRequest.CONTROL_AE_MODE_ON)
							}
							captureSession.setRepeatingRequest(req.build(), null, bgHandler)
						}.onFailure {
							Log.w(TAG, "setRepeatingRequest failed", it)
						}
					}

					override fun onConfigureFailed(captureSession: CameraCaptureSession) {
						if (token != generation) return
						if (analysisSurface != null) {
							// Fall back to preview-only if a device refuses the second YUV stream.
							openSession(camera, outSurface, null, bgHandler, token, onError)
						} else {
							onError("Could not start camera preview.")
						}
					}
				},
				bgHandler,
			)
		}.onFailure {
			Log.w(TAG, "createCaptureSession failed", it)
			if (token == generation && analysisSurface != null) {
				openSession(camera, outSurface, null, bgHandler, token, onError)
			} else if (token == generation) {
				onError("Could not start camera preview.")
			}
		}
	}

	fun stop() {
		generation++
		try { session?.close() } catch (_: Throwable) {}
		session = null
		try { device?.close() } catch (_: Throwable) {}
		device = null
		try { surface?.release() } catch (_: Throwable) {}
		surface = null
		try { imageReader?.close() } catch (_: Throwable) {}
		imageReader = null
		thread?.quitSafely()
		thread = null
		handler = null
	}

	private fun findCameraId(frontFacing: Boolean): String? {
		val mgr = manager ?: return null
		val want = if (frontFacing) CameraCharacteristics.LENS_FACING_FRONT else CameraCharacteristics.LENS_FACING_BACK
		return runCatching {
			mgr.cameraIdList.firstOrNull { id ->
				mgr.getCameraCharacteristics(id).get(CameraCharacteristics.LENS_FACING) == want
			}
		}.getOrNull()
	}

	private fun pickSize(sizes: Array<out Size>): Size? {
		if (sizes.isEmpty()) return null
		val preferred = sizes.filter { maxOf(it.width, it.height) in 720..1280 }
		val candidates = preferred.ifEmpty { sizes.toList() }
		return candidates.minByOrNull { size ->
			val longSide = maxOf(size.width, size.height)
			val ratio = longSide.toFloat() / minOf(size.width, size.height).coerceAtLeast(1)
			abs(longSide - 1280) + (abs(ratio - (16f / 9f)) * 400f).toInt()
		}
	}

	/** Picks a compact YUV analysis size matching [previewSize]'s exact aspect ratio so masks align 1:1. */
	private fun pickAnalysisSize(sizes: Array<out Size>, previewSize: Size): Size? {
		if (sizes.isEmpty()) return null
		val previewRatio = previewSize.width.toFloat() / max(1, previewSize.height)
		val previewLong = maxOf(previewSize.width, previewSize.height)
		val exactRatio = sizes.filter { size ->
			val ratio = size.width.toFloat() / max(1, size.height)
			abs(ratio - previewRatio) <= 0.02f && maxOf(size.width, size.height) <= previewLong
		}
		if (exactRatio.isNotEmpty()) {
			val comfortable = exactRatio.filter { maxOf(it.width, it.height) >= 320 }
			val pool = comfortable.ifEmpty { exactRatio }
			return pool.minByOrNull { abs(maxOf(it.width, it.height) - 480) }
		}
		return sizes.minByOrNull { size ->
			val ratio = size.width.toFloat() / max(1, size.height)
			val longSide = maxOf(size.width, size.height)
			(abs(ratio - previewRatio) * 5000f).toInt() + abs(longSide - 480)
		}
	}

	private companion object {
		const val TAG = "CameraFeed"
	}
}
