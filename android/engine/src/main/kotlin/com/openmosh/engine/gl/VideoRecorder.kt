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
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** Audio track settings passed to [VideoRecorder.start] when recording with sound. */
data class AudioRecordConfig(
	val sampleRate: Int,
	val channelCount: Int,
	val bitrate: Int = 128_000,
)

private class PendingSample(
	val isAudio: Boolean,
	val data: ByteArray,
	val ptsUs: Long,
	val flags: Int,
)

/**
 * Hardware H.264 (+ optional AAC audio) MP4 recorder that attaches a [MediaCodec] input
 * [Surface] to the active GLES 3 [EGLContext] so frames blit straight from GPU textures
 * without CPU readbacks. Video methods run on the GL thread; [pushAudioPcm] may be called
 * from any audio thread.
 */
class VideoRecorder {
	private val muxerLock = Any()
	private val audioLock = Any()

	private var codec: MediaCodec? = null
	private var audioCodec: MediaCodec? = null
	private var muxer: MediaMuxer? = null
	private var inputSurface: Surface? = null
	private var encoderSurface: EGLSurface = EGL14.EGL_NO_SURFACE
	private var eglDisplay: EGLDisplay = EGL14.EGL_NO_DISPLAY
	private var eglContext: EGLContext = EGL14.EGL_NO_CONTEXT
	private var outputFile: File? = null
	private val videoBufferInfo = MediaCodec.BufferInfo()
	private val audioBufferInfo = MediaCodec.BufferInfo()

	private var expectedTracks = 1
	private var videoTrackIndex = -1
	private var audioTrackIndex = -1
	private var muxerStarted = false
	private val pendingSamples = ArrayList<PendingSample>()

	private var width = 0
	private var height = 0
	private var minIntervalNanos = 31_000_000L

	@Volatile
	private var recordingActive = false

	@Volatile
	private var startNanos = -1L
	private var lastFrameNanos = 0L
	private var lastVideoPtsNanos = -1L
	private var frameCount = 0

	private var audioSampleRate = 44100
	private var audioChannels = 1
	private var audioBasePtsUs = -1L
	private var audioFramesEncoded = 0L
	private var lastAudioPtsUs = -1L

	val isRecording: Boolean get() = recordingActive

	fun start(
		file: File,
		width: Int,
		height: Int,
		fps: Int = 30,
		bitrate: Int = 6_000_000,
		audio: AudioRecordConfig? = null,
	): Boolean {
		if (codec != null) stop()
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

			var aEnc: MediaCodec? = null
			if (audio != null) {
				val sr = audio.sampleRate.coerceIn(8000, 96000)
				val ch = audio.channelCount.coerceIn(1, 2)
				val aFmt = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, sr, ch).apply {
					setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
					setInteger(MediaFormat.KEY_BIT_RATE, audio.bitrate)
					setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 32768)
				}
				val created = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC)
				try {
					created.configure(aFmt, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
					created.start()
					aEnc = created
					audioSampleRate = sr
					audioChannels = ch
				} catch (t: Throwable) {
					Log.e(TAG, "couldn't start AAC encoder; falling back to video-only", t)
					try { created.release() } catch (_: Throwable) {}
				}
			}

			val mux = MediaMuxer(file.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)

			synchronized(audioLock) {
				audioCodec = aEnc
				audioBasePtsUs = -1L
				audioFramesEncoded = 0L
				lastAudioPtsUs = -1L
			}
			synchronized(muxerLock) {
				muxer = mux
				expectedTracks = if (aEnc != null) 2 else 1
				videoTrackIndex = -1
				audioTrackIndex = -1
				muxerStarted = false
				pendingSamples.clear()
			}
			codec = enc
			inputSurface = surf
			encoderSurface = eglSurf
			eglDisplay = display
			eglContext = context
			outputFile = file
			this.width = width
			this.height = height
			minIntervalNanos = (1_000_000_000L / fps) - 2_000_000L
			startNanos = -1L
			lastFrameNanos = 0L
			lastVideoPtsNanos = -1L
			frameCount = 0
			recordingActive = true
			true
		}.onFailure {
			Log.e(TAG, "couldn't start recording", it)
			cleanup()
		}.getOrDefault(false)
	}

	/** Blits one frame into the encoder surface if the frame-rate budget has elapsed. */
	fun recordFrame(nowNanos: Long, draw: (recW: Int, recH: Int) -> Unit) {
		val encSurf = encoderSurface
		if (!recordingActive || codec == null || encSurf == EGL14.EGL_NO_SURFACE) return
		if (lastFrameNanos != 0L && nowNanos - lastFrameNanos < minIntervalNanos) return

		val prevDraw = EGL14.eglGetCurrentSurface(EGL14.EGL_DRAW)
		val prevRead = EGL14.eglGetCurrentSurface(EGL14.EGL_READ)
		try {
			drainVideo(endOfStream = false)
			if (!EGL14.eglMakeCurrent(eglDisplay, encSurf, encSurf, eglContext)) return
			draw(width, height)
			if (startNanos < 0L) startNanos = nowNanos
			var pts = (nowNanos - startNanos).coerceAtLeast(0L)
			if (lastVideoPtsNanos >= 0L && pts <= lastVideoPtsNanos) pts = lastVideoPtsNanos + 1_000_000L
			EGLExt.eglPresentationTimeANDROID(eglDisplay, encSurf, pts)
			EGL14.eglSwapBuffers(eglDisplay, encSurf)
			lastFrameNanos = nowNanos
			lastVideoPtsNanos = pts
			frameCount++
		} catch (t: Throwable) {
			Log.e(TAG, "recordFrame failed", t)
		} finally {
			EGL14.eglMakeCurrent(eglDisplay, prevDraw, prevRead, eglContext)
		}
	}

	/** Feeds interleaved 16-bit PCM into the AAC encoder (safe from any audio thread). */
	fun pushAudioPcm(samples: ShortArray, sampleCount: Int, channels: Int) {
		if (!recordingActive) return
		val originNanos = startNanos
		if (originNanos < 0L) return
		synchronized(audioLock) {
			val enc = audioCodec ?: return
			if (!recordingActive) return
			val srcCh = channels.coerceAtLeast(1)
			val frames = (sampleCount.coerceAtMost(samples.size)) / srcCh
			if (frames <= 0) return

			if (audioBasePtsUs < 0L) {
				audioBasePtsUs = ((System.nanoTime() - originNanos) / 1000L).coerceAtLeast(0L)
			}

			val pcmBytes = toEncoderPcmBytes(samples, frames, srcCh, audioChannels)
			enqueuePcmBytesLocked(enc, pcmBytes, frames)
			drainAudioLocked(enc, endOfStream = false)
		}
	}

	/** Finalizes the MP4 and returns the file, or null if no frames were encoded. */
	fun stop(): File? {
		if (codec == null) return null
		recordingActive = false
		val file = outputFile
		var ok = false
		try {
			synchronized(audioLock) {
				val aEnc = audioCodec
				if (aEnc != null) {
					if (audioFramesEncoded == 0L) {
						// Feed one silent AAC frame so the encoder emits its output format before EOS.
						val silenceFrames = 1024
						val silence = ByteArray(silenceFrames * audioChannels * 2)
						if (audioBasePtsUs < 0L) audioBasePtsUs = 0L
						enqueuePcmBytesLocked(aEnc, silence, silenceFrames)
					}
					val inIdx = aEnc.dequeueInputBuffer(50_000L)
					if (inIdx >= 0) {
						val eosPts = (audioBasePtsUs.coerceAtLeast(0L)) +
							(audioFramesEncoded * 1_000_000L / audioSampleRate)
						aEnc.queueInputBuffer(inIdx, 0, 0, eosPts, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
					}
					drainAudioLocked(aEnc, endOfStream = true)
				}
			}
			codec?.signalEndOfInputStream()
			drainVideo(endOfStream = true)
			ok = synchronized(muxerLock) { muxerStarted } && frameCount > 0
		} catch (t: Throwable) {
			Log.e(TAG, "error stopping recording", t)
		} finally {
			cleanup()
		}
		if (ok && file != null && file.exists() && file.length() > 0L) return file
		file?.delete()
		return null
	}

	private fun toEncoderPcmBytes(samples: ShortArray, frames: Int, srcCh: Int, dstCh: Int): ByteArray {
		val out = ByteArray(frames * dstCh * 2)
		val bb = ByteBuffer.wrap(out).order(ByteOrder.LITTLE_ENDIAN)
		if (srcCh == dstCh) {
			for (i in 0 until frames * srcCh) bb.putShort(samples[i])
		} else if (srcCh == 1 && dstCh == 2) {
			for (f in 0 until frames) {
				val s = samples[f]
				bb.putShort(s)
				bb.putShort(s)
			}
		} else {
			// Downmix multi-channel to mono
			for (f in 0 until frames) {
				var sum = 0
				val base = f * srcCh
				for (c in 0 until srcCh) sum += samples[base + c]
				bb.putShort((sum / srcCh).coerceIn(Short.MIN_VALUE.toInt(), Short.MAX_VALUE.toInt()).toShort())
			}
		}
		return out
	}

	private fun enqueuePcmBytesLocked(enc: MediaCodec, bytes: ByteArray, totalFrames: Int) {
		val bytesPerFrame = audioChannels * 2
		var byteOffset = 0
		var framesRemaining = totalFrames
		while (framesRemaining > 0) {
			val inIdx = enc.dequeueInputBuffer(10_000L)
			if (inIdx < 0) {
				drainAudioLocked(enc, endOfStream = false)
				val retry = enc.dequeueInputBuffer(10_000L)
				if (retry < 0) return
				val buf = enc.getInputBuffer(retry) ?: return
				val chunkFrames = minOf(framesRemaining, buf.capacity() / bytesPerFrame)
				val chunkBytes = chunkFrames * bytesPerFrame
				buf.clear()
				buf.put(bytes, byteOffset, chunkBytes)
				val ptsUs = audioBasePtsUs + (audioFramesEncoded * 1_000_000L / audioSampleRate)
				enc.queueInputBuffer(retry, 0, chunkBytes, ptsUs, 0)
				audioFramesEncoded += chunkFrames
				byteOffset += chunkBytes
				framesRemaining -= chunkFrames
				continue
			}
			val buf = enc.getInputBuffer(inIdx) ?: return
			val chunkFrames = minOf(framesRemaining, buf.capacity() / bytesPerFrame)
			val chunkBytes = chunkFrames * bytesPerFrame
			buf.clear()
			buf.put(bytes, byteOffset, chunkBytes)
			val ptsUs = audioBasePtsUs + (audioFramesEncoded * 1_000_000L / audioSampleRate)
			enc.queueInputBuffer(inIdx, 0, chunkBytes, ptsUs, 0)
			audioFramesEncoded += chunkFrames
			byteOffset += chunkBytes
			framesRemaining -= chunkFrames
		}
	}

	private fun drainAudioLocked(enc: MediaCodec, endOfStream: Boolean) {
		var spins = 0
		while (true) {
			val timeoutUs = if (endOfStream) 10_000L else 0L
			val idx = enc.dequeueOutputBuffer(audioBufferInfo, timeoutUs)
			when {
				idx == MediaCodec.INFO_TRY_AGAIN_LATER -> {
					if (!endOfStream || ++spins > 200) return
				}
				idx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
					onTrackFormat(isAudio = true, format = enc.outputFormat)
				}
				idx >= 0 -> {
					val data = enc.getOutputBuffer(idx)
					val isConfig = (audioBufferInfo.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0
					if (data != null && !isConfig && audioBufferInfo.size > 0) {
						var pts = audioBufferInfo.presentationTimeUs.coerceAtLeast(0L)
						if (lastAudioPtsUs >= 0L && pts <= lastAudioPtsUs) pts = lastAudioPtsUs + 1L
						lastAudioPtsUs = pts
						writeOrQueueSample(isAudio = true, data = data, info = audioBufferInfo, ptsUs = pts)
					}
					val eos = (audioBufferInfo.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0
					enc.releaseOutputBuffer(idx, false)
					if (eos) return
				}
			}
		}
	}

	private fun drainVideo(endOfStream: Boolean) {
		val enc = codec ?: return
		var spins = 0
		while (true) {
			val timeoutUs = if (endOfStream) 10_000L else 0L
			val idx = enc.dequeueOutputBuffer(videoBufferInfo, timeoutUs)
			when {
				idx == MediaCodec.INFO_TRY_AGAIN_LATER -> {
					if (!endOfStream || ++spins > 200) return
				}
				idx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
					onTrackFormat(isAudio = false, format = enc.outputFormat)
				}
				idx >= 0 -> {
					val data = enc.getOutputBuffer(idx)
					val isConfig = (videoBufferInfo.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0
					if (data != null && !isConfig && videoBufferInfo.size > 0) {
						writeOrQueueSample(
							isAudio = false,
							data = data,
							info = videoBufferInfo,
							ptsUs = videoBufferInfo.presentationTimeUs.coerceAtLeast(0L),
						)
					}
					val eos = (videoBufferInfo.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0
					enc.releaseOutputBuffer(idx, false)
					if (eos) return
				}
			}
		}
	}

	private fun onTrackFormat(isAudio: Boolean, format: MediaFormat) {
		synchronized(muxerLock) {
			val mux = muxer ?: return
			if (muxerStarted) return
			if (isAudio) {
				if (audioTrackIndex < 0) audioTrackIndex = mux.addTrack(format)
			} else {
				if (videoTrackIndex < 0) videoTrackIndex = mux.addTrack(format)
			}
			val added = (if (videoTrackIndex >= 0) 1 else 0) + (if (audioTrackIndex >= 0) 1 else 0)
			if (added == expectedTracks) {
				mux.start()
				muxerStarted = true
				flushPendingLocked(mux)
			}
		}
	}

	private fun writeOrQueueSample(isAudio: Boolean, data: ByteBuffer, info: MediaCodec.BufferInfo, ptsUs: Long) {
		synchronized(muxerLock) {
			val mux = muxer ?: return
			if (!muxerStarted) {
				if (pendingSamples.size < MAX_PENDING_SAMPLES) {
					val copy = ByteArray(info.size)
					data.position(info.offset)
					data.limit(info.offset + info.size)
					data.get(copy)
					pendingSamples += PendingSample(isAudio, copy, ptsUs, info.flags)
				}
				return
			}
			val track = if (isAudio) audioTrackIndex else videoTrackIndex
			if (track < 0) return
			data.position(info.offset)
			data.limit(info.offset + info.size)
			val outInfo = MediaCodec.BufferInfo().apply {
				set(info.offset, info.size, ptsUs, info.flags)
			}
			mux.writeSampleData(track, data, outInfo)
		}
	}

	private fun flushPendingLocked(mux: MediaMuxer) {
		val info = MediaCodec.BufferInfo()
		for (sample in pendingSamples) {
			val track = if (sample.isAudio) audioTrackIndex else videoTrackIndex
			if (track < 0) continue
			info.set(0, sample.data.size, sample.ptsUs, sample.flags)
			mux.writeSampleData(track, ByteBuffer.wrap(sample.data), info)
		}
		pendingSamples.clear()
	}

	private fun cleanup() {
		recordingActive = false
		synchronized(audioLock) {
			try { audioCodec?.stop() } catch (_: Throwable) {}
			try { audioCodec?.release() } catch (_: Throwable) {}
			audioCodec = null
		}
		synchronized(muxerLock) {
			try {
				if (muxerStarted) muxer?.stop()
			} catch (_: Throwable) {}
			try { muxer?.release() } catch (_: Throwable) {}
			muxer = null
			muxerStarted = false
			videoTrackIndex = -1
			audioTrackIndex = -1
			pendingSamples.clear()
		}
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
		const val MAX_PENDING_SAMPLES = 96
	}
}
