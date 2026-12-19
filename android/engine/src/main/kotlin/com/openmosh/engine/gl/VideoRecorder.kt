package com.openmosh.engine.gl

import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.media.MediaMuxer
import android.opengl.EGL14
import android.opengl.EGLConfig
import android.opengl.EGLContext
import android.opengl.EGLDisplay
import android.opengl.EGLExt
import android.opengl.EGLSurface
import android.util.Log
import android.view.Surface
import java.io.File

/**
 * Hardware H.264 MP4 recorder that attaches a [MediaCodec] input [Surface] to the active
 * GLES 3 [EGLContext] so frames blit straight from GPU textures without CPU readbacks.
 * Call every method on the GL thread.
 */
class VideoRecorder {
	private var codec: MediaCodec? = null
	private var muxer: MediaMuxer? = null
	private var inputSurface: Surface? = null
	private var encoderSurface: EGLSurface = EGL14.EGL_NO_SURFACE
	private var eglDisplay: EGLDisplay = EGL14.EGL_NO_DISPLAY
	private var eglContext: EGLContext = EGL14.EGL_NO_CONTEXT
	private var outputFile: File? = null
	private var bufferInfo = MediaCodec.BufferInfo()
	private var trackIndex = -1
	private var muxerStarted = false
	private var width = 0
	private var height = 0
	private var minIntervalNanos = 31_000_000L
	private var startNanos = -1L
	private var lastFrameNanos = 0L
	private var lastPtsNanos = -1L
	private var frameCount = 0

	val isRecording: Boolean get() = codec != null

	fun start(file: File, width: Int, height: Int, fps: Int = 30, bitrate: Int = 6_000_000): Boolean {
		if (isRecording) stop()
		val display = EGL14.eglGetCurrentDisplay()
		val context = EGL14.eglGetCurrentContext()
		if (display == EGL14.EGL_NO_DISPLAY || context == EGL14.EGL_NO_CONTEXT) return false
		val config = activeEglConfig(display, context) ?: return false

		return runCatching {
			val format = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, width, height).apply {
				setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
				setInteger(MediaFormat.KEY_BIT_RATE, bitrate)
				setInteger(MediaFormat.KEY_FRAME_RATE, fps)
				setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
			}
			val enc = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC)
			enc.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
			val surf = enc.createInputSurface()
			val eglSurf = EGL14.eglCreateWindowSurface(display, config, surf, intArrayOf(EGL14.EGL_NONE), 0)
			if (eglSurf == null || eglSurf == EGL14.EGL_NO_SURFACE) {
				surf.release()
				enc.release()
				error("eglCreateWindowSurface failed: 0x${Integer.toHexString(EGL14.eglGetError())}")
			}
			enc.start()
			val mux = MediaMuxer(file.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)

			codec = enc
			muxer = mux
			inputSurface = surf
			encoderSurface = eglSurf
			eglDisplay = display
			eglContext = context
			outputFile = file
			trackIndex = -1
			muxerStarted = false
			this.width = width
			this.height = height
			minIntervalNanos = (1_000_000_000L / fps) - 2_000_000L
			startNanos = -1L
			lastFrameNanos = 0L
			lastPtsNanos = -1L
			frameCount = 0
			true
		}.onFailure {
			Log.e(TAG, "couldn't start recording", it)
			cleanup()
		}.getOrDefault(false)
	}

	/** Blits one frame into the encoder surface if the frame-rate budget has elapsed. */
	fun recordFrame(nowNanos: Long, draw: (recW: Int, recH: Int) -> Unit) {
		val encSurf = encoderSurface
		if (codec == null || encSurf == EGL14.EGL_NO_SURFACE) return
		if (lastFrameNanos != 0L && nowNanos - lastFrameNanos < minIntervalNanos) return

		val prevDraw = EGL14.eglGetCurrentSurface(EGL14.EGL_DRAW)
		val prevRead = EGL14.eglGetCurrentSurface(EGL14.EGL_READ)
		try {
			drain(endOfStream = false)
			if (!EGL14.eglMakeCurrent(eglDisplay, encSurf, encSurf, eglContext)) return
			draw(width, height)
			if (startNanos < 0L) startNanos = nowNanos
			var pts = (nowNanos - startNanos).coerceAtLeast(0L)
			if (lastPtsNanos >= 0L && pts <= lastPtsNanos) pts = lastPtsNanos + 1_000_000L
			EGLExt.eglPresentationTimeANDROID(eglDisplay, encSurf, pts)
			EGL14.eglSwapBuffers(eglDisplay, encSurf)
			lastFrameNanos = nowNanos
			lastPtsNanos = pts
			frameCount++
		} catch (t: Throwable) {
			Log.e(TAG, "recordFrame failed", t)
		} finally {
			EGL14.eglMakeCurrent(eglDisplay, prevDraw, prevRead, eglContext)
		}
	}

	/** Finalizes the MP4 and returns the file, or null if no frames were encoded. */
	fun stop(): File? {
		if (codec == null) return null
		val file = outputFile
		var ok = false
		try {
			codec?.signalEndOfInputStream()
			drain(endOfStream = true)
			ok = muxerStarted && frameCount > 0
		} catch (t: Throwable) {
			Log.e(TAG, "error stopping recording", t)
		} finally {
			cleanup()
		}
		if (ok && file != null && file.exists() && file.length() > 0L) return file
		file?.delete()
		return null
	}

	private fun drain(endOfStream: Boolean) {
		val enc = codec ?: return
		val mux = muxer ?: return
		var spins = 0
		while (true) {
			val timeoutUs = if (endOfStream) 10_000L else 0L
			val idx = enc.dequeueOutputBuffer(bufferInfo, timeoutUs)
			when {
				idx == MediaCodec.INFO_TRY_AGAIN_LATER -> {
					if (!endOfStream || ++spins > 200) return
				}
				idx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
					if (!muxerStarted) {
						trackIndex = mux.addTrack(enc.outputFormat)
						mux.start()
						muxerStarted = true
					}
				}
				idx >= 0 -> {
					val data = enc.getOutputBuffer(idx)
					val isConfig = (bufferInfo.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0
					if (data != null && !isConfig && bufferInfo.size > 0 && muxerStarted) {
						data.position(bufferInfo.offset)
						data.limit(bufferInfo.offset + bufferInfo.size)
						mux.writeSampleData(trackIndex, data, bufferInfo)
					}
					val eos = (bufferInfo.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0
					enc.releaseOutputBuffer(idx, false)
					if (eos) return
				}
			}
		}
	}

	private fun cleanup() {
		try {
			if (muxerStarted) muxer?.stop()
		} catch (_: Throwable) {}
		try { muxer?.release() } catch (_: Throwable) {}
		muxer = null
		muxerStarted = false
		trackIndex = -1
		try { codec?.stop() } catch (_: Throwable) {}
		try { codec?.release() } catch (_: Throwable) {}
		codec = null
		if (encoderSurface != EGL14.EGL_NO_SURFACE && eglDisplay != EGL14.EGL_NO_DISPLAY) {
			EGL14.eglDestroySurface(eglDisplay, encoderSurface)
		}
		encoderSurface = EGL14.EGL_NO_SURFACE
		try { inputSurface?.release() } catch (_: Throwable) {}
		inputSurface = null
		outputFile = null
	}

	private fun activeEglConfig(display: EGLDisplay, context: EGLContext): EGLConfig? {
		val configId = IntArray(1)
		if (EGL14.eglQueryContext(display, context, EGL14.EGL_CONFIG_ID, configId, 0)) {
			val configs = arrayOfNulls<EGLConfig>(1)
			val count = IntArray(1)
			val attrs = intArrayOf(EGL14.EGL_CONFIG_ID, configId[0], EGL14.EGL_NONE)
			if (EGL14.eglChooseConfig(display, attrs, 0, configs, 0, 1, count, 0) && count[0] > 0) {
				return configs[0]
			}
		}
		val fallback = arrayOfNulls<EGLConfig>(1)
		val count = IntArray(1)
		val attrs = intArrayOf(
			EGL14.EGL_RED_SIZE, 8,
			EGL14.EGL_GREEN_SIZE, 8,
			EGL14.EGL_BLUE_SIZE, 8,
			EGL14.EGL_RENDERABLE_TYPE, EGLExt.EGL_OPENGL_ES3_BIT_KHR,
			EGLExt.EGL_RECORDABLE_ANDROID, 1,
			EGL14.EGL_NONE,
		)
		if (EGL14.eglChooseConfig(display, attrs, 0, fallback, 0, 1, count, 0) && count[0] > 0) {
			return fallback[0]
		}
		return null
	}

	private companion object {
		const val TAG = "VideoRecorder"
	}
}
