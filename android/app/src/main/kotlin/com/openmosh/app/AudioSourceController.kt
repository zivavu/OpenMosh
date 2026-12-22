package com.openmosh.app

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaRecorder
import android.net.Uri
import android.os.Process
import android.provider.OpenableColumns
import android.util.Log
import com.openmosh.engine.AudioAnalyzer
import com.openmosh.engine.BeatState
import com.openmosh.engine.MicBpmScanner
import com.openmosh.engine.SongProfile
import com.openmosh.engine.SongProfileBuilder
import com.openmosh.engine.TapTempo
import com.openmosh.engine.TempoEstimator
import com.openmosh.engine.TrackLoop
import com.openmosh.engine.TrackWaveformBuilder
import com.openmosh.engine.gl.AudioRecordConfig
import java.io.File
import java.nio.ByteOrder
import java.util.ArrayDeque
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference
import kotlin.math.abs
import kotlin.math.roundToLong
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.isActive
import kotlinx.coroutines.withContext

sealed interface AudioSourceState {
	data object Off : AudioSourceState
	data class Mic(
		val bpm: Double? = null,
		val scanningBpm: Boolean = false,
		val scanProgress: Float = 0f,
		val scanFailed: Boolean = false,
	) : AudioSourceState
	data class Track(
		val title: String,
		val fromVideo: Boolean,
		val sampleRate: Int,
		val channels: Int,
		val playing: Boolean,
		val durationSec: Double = 0.0,
		val loopStartSec: Double = 0.0,
		val loopEndSec: Double = durationSec,
		val waveform: List<Float> = emptyList(),
		val bpm: Double? = null,
		val beatOffsetSec: Double = 0.0,
		val detectingBpm: Boolean = false,
	) : AudioSourceState
}

/**
 * Unified live audio source for Android: drives [AudioAnalyzer] (real-time FFT & band levels)
 * and an optional PCM recording sink from either the microphone, a gallery video's audio track,
 * or a local audio file.
 */
class AudioSourceController(private val context: Context) {
	val analyzer = AudioAnalyzer()

	@Volatile
	var state: AudioSourceState = AudioSourceState.Off
		private set

	@Volatile
	var onStateChanged: ((AudioSourceState) -> Unit)? = null

	@Volatile
	private var pcmSink: ((samples: ShortArray, sampleCount: Int, channels: Int) -> Unit)? = null

	@Volatile
	private var suppressed = false

	private val workerRunning = AtomicBoolean(false)
	private val trackPaused = AtomicBoolean(false)
	private val pendingSeekSec = AtomicReference<Double?>(null)
	private val activeMicScan = AtomicReference<ActiveMicScan?>(null)
	private val bpmGeneration = AtomicInteger(0)
	private val stateLock = Any()
	private val tapLock = Any()
	private val tapWallMs = ArrayDeque<Double>()
	private val tapSongSec = ArrayDeque<Double>()
	private var workerThread: Thread? = null
	private var activeTrackFile: File? = null
	private var micSampleRate = DEFAULT_MIC_SAMPLE_RATE

	@Volatile
	private var syncedTrackTimeSec = 0.0

	@Volatile
	private var syncedAtNanos = 0L

	@Volatile
	private var trackDurationSec = 0.0

	@Volatile
	private var trackLoopStartSec = 0.0

	@Volatile
	private var trackLoopEndSec = 0.0

	@Volatile
	private var trackBpm: Double? = null

	@Volatile
	private var trackBeatOffsetSec = 0.0

	@Volatile
	private var micBpm: Double? = null

	@Volatile
	private var micBeatOriginNanos = 0L

	@Volatile
	private var bpmOverriddenByUser = false

	val isProducingAudio: Boolean
		get() = !suppressed && when (val s = state) {
			AudioSourceState.Off -> false
			is AudioSourceState.Mic -> true
			is AudioSourceState.Track -> s.playing
		}

	fun setPcmSink(sink: ((samples: ShortArray, sampleCount: Int, channels: Int) -> Unit)?) {
		pcmSink = sink
	}

	/** Audio track settings for [com.openmosh.engine.gl.VideoRecorder], or null when silent. */
	fun activeRecordConfig(): AudioRecordConfig? = when (val s = state) {
		AudioSourceState.Off -> null
		is AudioSourceState.Mic -> AudioRecordConfig(sampleRate = micSampleRate, channelCount = 1)
		is AudioSourceState.Track -> if (s.playing) {
			AudioRecordConfig(sampleRate = s.sampleRate, channelCount = s.channels)
		} else {
			null
		}
	}

	/** Current beat phase and tempo for beat-synced effects, or null if no BPM is set. */
	fun currentBeatState(): BeatState? = when (val s = state) {
		AudioSourceState.Off -> null
		is AudioSourceState.Mic -> {
			val bpm = micBpm ?: return null
			val elapsed = ((System.nanoTime() - micBeatOriginNanos) / 1e9).coerceAtLeast(0.0)
			BeatState(beatPhase = elapsed * bpm / 60.0, beatsPerSecond = bpm / 60.0)
		}
		is AudioSourceState.Track -> {
			val bpm = trackBpm ?: return null
			val tSec = currentTrackTimeSec()
			BeatState(beatPhase = (tSec - trackBeatOffsetSec) * bpm / 60.0, beatsPerSecond = bpm / 60.0)
		}
	}

	/** Records a user beat tap to set/align BPM and beat phase for the active source. */
	fun tapTempo() {
		val nowNanos = System.nanoTime()
		val nowMs = nowNanos / 1e6
		val songNow = currentTrackTimeSec()
		synchronized(tapLock) {
			val last = tapWallMs.peekLast()
			if (last != null && nowMs - last > TAP_RESET_MS) {
				tapWallMs.clear()
				tapSongSec.clear()
			}
			tapWallMs.addLast(nowMs)
			tapSongSec.addLast(songNow)
			while (tapWallMs.size > TapTempo.TAPS_KEPT) {
				tapWallMs.removeFirst()
				tapSongSec.removeFirst()
			}
			val measured = TapTempo.tappedBpm(tapWallMs.toList())
			when (val cur = state) {
				is AudioSourceState.Track -> {
					bpmOverriddenByUser = true
					val bpm = measured ?: trackBpm
					if (bpm != null) {
						val offset = TapTempo.tappedBeatOffset(tapSongSec.toList(), bpm) ?: trackBeatOffsetSec
						trackBpm = bpm
						trackBeatOffsetSec = offset
						updateTrackState { it.copy(bpm = bpm, beatOffsetSec = offset, detectingBpm = false) }
					}
				}
				is AudioSourceState.Mic -> {
					activeMicScan.set(null)
					bpmGeneration.incrementAndGet()
					micBeatOriginNanos = nowNanos
					val bpm = measured ?: micBpm
					if (bpm != null) {
						micBpm = bpm
						updateMicState { it.copy(bpm = bpm, scanningBpm = false, scanProgress = 0f, scanFailed = false) }
					} else {
						updateMicState { it.copy(scanningBpm = false, scanProgress = 0f, scanFailed = false) }
					}
				}
				AudioSourceState.Off -> Unit
			}
		}
	}

	/** Halves (0.5) or doubles (2.0) the active BPM. */
	fun scaleBpm(factor: Double) {
		synchronized(tapLock) {
			when (state) {
				is AudioSourceState.Track -> {
					val bpm = trackBpm ?: return
					bpmOverriddenByUser = true
					val next = TapTempo.scaledBpm(bpm, factor)
					val beat = 60.0 / next
					val offset = ((trackBeatOffsetSec % beat) + beat) % beat
					trackBpm = next
					trackBeatOffsetSec = offset
					updateTrackState { it.copy(bpm = next, beatOffsetSec = offset, detectingBpm = false) }
				}
				is AudioSourceState.Mic -> {
					val bpm = micBpm ?: return
					val next = TapTempo.scaledBpm(bpm, factor)
					micBpm = next
					updateMicState { it.copy(bpm = next, scanFailed = false) }
				}
				AudioSourceState.Off -> Unit
			}
		}
	}

	/** Current track playback position in seconds, interpolated smoothly between speaker drains. */
	fun currentTrackTimeSec(): Double {
		val base = syncedTrackTimeSec
		val s = state as? AudioSourceState.Track ?: return base
		val raw = if (!s.playing || suppressed || syncedAtNanos == 0L) {
			base
		} else {
			val dt = ((System.nanoTime() - syncedAtNanos) / 1e9).coerceIn(0.0, 0.2)
			base + dt
		}
		val dur = trackDurationSec
		return if (dur > 0.0) raw.coerceIn(0.0, dur) else raw.coerceAtLeast(0.0)
	}

	/** Jumps playback of the active track to [seconds], clamped to the active loop range. */
	fun seekTo(seconds: Double) {
		val cur = state as? AudioSourceState.Track ?: return
		if (cur.durationSec <= 0.0) return
		val target = TrackLoop.clampSeek(
			targetSec = seconds,
			loop = TrackLoop(cur.loopStartSec, cur.loopEndSec),
			durationSec = cur.durationSec,
		)
		syncedTrackTimeSec = target
		syncedAtNanos = 0L
		pendingSeekSec.set(target)
		analyzer.reset()
	}

	/** Sets the active loop bounds [startSec]..[endSec] on the loaded track. */
	fun setLoopRange(startSec: Double, endSec: Double, seekToStart: Boolean = false) {
		val clamped = synchronized(stateLock) {
			val cur = state as? AudioSourceState.Track ?: return
			if (cur.durationSec <= 0.0) return
			val loop = TrackLoop.clamp(startSec, endSec, cur.durationSec)
			trackLoopStartSec = loop.startSec
			trackLoopEndSec = loop.endSec
			updateState(cur.copy(loopStartSec = loop.startSec, loopEndSec = loop.endSec))
			loop
		}
		if (seekToStart) {
			seekTo(clamped.startSec)
		} else {
			val now = currentTrackTimeSec()
			if (now < clamped.startSec - 0.05 || now >= clamped.endSec - 0.05) {
				seekTo(clamped.startSec)
			}
		}
	}

	private fun resetTapState() {
		synchronized(tapLock) {
			tapWallMs.clear()
			tapSongSec.clear()
		}
	}

	/** Temporarily suspends capture/playback (e.g. during capture preview or onPause). */
	fun setSuppressed(value: Boolean) {
		if (suppressed == value) return
		suppressed = value
		if (value) {
			if (activeMicScan.get() != null) cancelMicBpmScan()
			analyzer.reset()
		}
	}

	/**
	 * Captures a short window of live microphone audio once and estimates the song's BPM
	 * and beat phase. Invokes [onResult] with the detected BPM, or null if no beat was found.
	 */
	fun startMicBpmScan(onResult: ((Double?) -> Unit)? = null) {
		if (suppressed || state !is AudioSourceState.Mic) return
		val gen = bpmGeneration.incrementAndGet()
		val scan = ActiveMicScan(gen, MicBpmScanner(micSampleRate), onResult)
		activeMicScan.set(scan)
		updateMicState { it.copy(scanningBpm = true, scanProgress = 0f, scanFailed = false) }
	}

	/** Cancels any in-flight microphone BPM scan without changing the current BPM. */
	fun cancelMicBpmScan() {
		activeMicScan.set(null)
		bpmGeneration.incrementAndGet()
		updateMicState {
			if (it.scanningBpm || it.scanProgress != 0f || it.scanFailed) {
				it.copy(scanningBpm = false, scanProgress = 0f, scanFailed = false)
			} else {
				it
			}
		}
	}

	private fun finishMicBpmScan(scan: ActiveMicScan) {
		updateMicState { if (it.scanningBpm) it.copy(scanProgress = 1f) else it }
		Thread({
			val result = runCatching { scan.scanner.estimate() }.getOrNull()
			val delivered: Double?
			synchronized(tapLock) {
				if (bpmGeneration.get() != scan.gen || state !is AudioSourceState.Mic) return@Thread
				if (result != null) {
					micBpm = result.bpm
					micBeatOriginNanos = result.beatOriginNanos
					updateMicState { it.copy(bpm = result.bpm, scanningBpm = false, scanProgress = 0f, scanFailed = false) }
					delivered = result.bpm
				} else {
					updateMicState { it.copy(scanningBpm = false, scanProgress = 0f, scanFailed = true) }
					delivered = null
				}
			}
			scan.onResult?.invoke(delivered)
		}, "OpenMosh-MicBpm").start()
	}

	/** Starts live microphone capture (caller must hold RECORD_AUDIO permission). */
	@SuppressLint("MissingPermission")
	fun startMic(): Boolean {
		stopWorker()
		analyzer.setSongProfile(null)
		analyzer.reset()
		val sr = preferredNativeSampleRate()
		val minBuf = AudioRecord.getMinBufferSize(
			sr,
			AudioFormat.CHANNEL_IN_MONO,
			AudioFormat.ENCODING_PCM_16BIT,
		)
		if (minBuf <= 0) return false
		val bufferBytes = maxOf(minBuf, MIC_CHUNK_FRAMES * 4)
		// VOICE_RECOGNITION bypasses OEM AEC/NS/AGC DSP pipelines that add 150-300ms of capture lag.
		val record = createMicRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, sr, bufferBytes)
			?: createMicRecord(MediaRecorder.AudioSource.MIC, sr, bufferBytes)
			?: return false
		micSampleRate = sr
		activeMicScan.set(null)
		bpmGeneration.incrementAndGet()
		resetTapState()
		trackBpm = null
		trackBeatOffsetSec = 0.0
		micBpm = null
		micBeatOriginNanos = System.nanoTime()

		workerRunning.set(true)
		updateState(AudioSourceState.Mic(bpm = null))
		val thread = Thread({
			quietly { Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO) }
			val buf = ShortArray(MIC_CHUNK_FRAMES)
			var recording = false
			var lastScanProgressNanos = 0L
			try {
				while (workerRunning.get()) {
					if (suppressed) {
						if (recording) {
							quietly { record.stop() }
							recording = false
						}
						Thread.sleep(25)
						continue
					}
					if (!recording) {
						record.startRecording()
						recording = true
					}
					val read = record.read(buf, 0, buf.size, AudioRecord.READ_BLOCKING)
					if (read > 0) {
						val nowNanos = System.nanoTime()
						analyzer.pushPcm(buf, read, sr, channels = 1)
						pcmSink?.invoke(buf, read, 1)
						val scan = activeMicScan.get()
						if (scan != null) {
							val complete = scan.scanner.pushPcm(buf, read, channels = 1, nowNanos = nowNanos)
							if (complete) {
								if (activeMicScan.compareAndSet(scan, null)) {
									finishMicBpmScan(scan)
								}
							} else if (nowNanos - lastScanProgressNanos >= SCAN_PROGRESS_INTERVAL_NS) {
								lastScanProgressNanos = nowNanos
								val p = scan.scanner.progress
								updateMicState { if (it.scanningBpm) it.copy(scanProgress = p) else it }
							}
						}
					} else if (read < 0) {
						Thread.sleep(10)
					}
				}
			} catch (t: Throwable) {
				Log.e(TAG, "mic capture loop failed", t)
			} finally {
				quietly { if (recording) record.stop() }
				quietly { record.release() }
			}
		}, "OpenMosh-Mic")
		workerThread = thread
		thread.start()
		return true
	}

	@SuppressLint("MissingPermission")
	private fun createMicRecord(source: Int, sampleRate: Int, bufferBytes: Int): AudioRecord? {
		val rec = runCatching {
			AudioRecord(
				source,
				sampleRate,
				AudioFormat.CHANNEL_IN_MONO,
				AudioFormat.ENCODING_PCM_16BIT,
				bufferBytes,
			)
		}.getOrNull() ?: return null
		if (rec.state != AudioRecord.STATE_INITIALIZED) {
			rec.release()
			return null
		}
		return rec
	}

	private fun preferredNativeSampleRate(): Int {
		val am = context.getSystemService(AudioManager::class.java)
		val prop = am?.getProperty(AudioManager.PROPERTY_OUTPUT_SAMPLE_RATE)?.toIntOrNull()
		return prop?.takeIf { it in 16000..96000 } ?: DEFAULT_MIC_SAMPLE_RATE
	}

	/**
	 * Copies [uri] (an audio file or gallery video) into app cache, verifies it contains an
	 * audio track, and begins looping playback + real-time analysis.
	 */
	suspend fun loadTrack(uri: Uri, fromVideo: Boolean): Result<AudioSourceState.Track> = withContext(Dispatchers.IO) {
		val title = resolveTitle(uri, fromVideo)
		val dir = File(context.cacheDir, "audio").apply { mkdirs() }
		val staged = File(dir, "track_${System.currentTimeMillis()}")
		val copied = runCatching {
			context.contentResolver.openInputStream(uri)?.use { input ->
				staged.outputStream().use { out -> input.copyTo(out) }
			} ?: error("Cannot open selected file")
		}
		if (copied.isFailure || !staged.exists() || staged.length() == 0L) {
			staged.delete()
			return@withContext Result.failure(IllegalStateException("Could not read selected file"))
		}

		val probe = probeAudioTrack(staged)
		if (probe == null) {
			staged.delete()
			val msg = if (fromVideo) "That video has no audio track" else "No readable audio found in that file"
			return@withContext Result.failure(IllegalStateException(msg))
		}

		if (!isActive) staged.delete()
		ensureActive()
		stopWorker()
		activeTrackFile?.delete()
		activeTrackFile = staged
		// Clean up any leftover files from earlier sessions.
		dir.listFiles()?.filter { it != staged }?.forEach { it.delete() }
		analyzer.setSongProfile(null)
		analyzer.reset()
		resetTapState()
		trackPaused.set(false)
		pendingSeekSec.set(null)
		syncedTrackTimeSec = 0.0
		syncedAtNanos = 0L
		trackDurationSec = probe.durationSec
		trackLoopStartSec = 0.0
		trackLoopEndSec = probe.durationSec
		trackBpm = null
		trackBeatOffsetSec = 0.0
		bpmOverriddenByUser = false
		activeMicScan.set(null)
		val gen = bpmGeneration.incrementAndGet()

		val trackState = AudioSourceState.Track(
			title = title,
			fromVideo = fromVideo,
			sampleRate = probe.sampleRate,
			channels = probe.outputChannels,
			playing = true,
			durationSec = probe.durationSec,
			loopStartSec = 0.0,
			loopEndSec = probe.durationSec,
			waveform = emptyList(),
			bpm = null,
			beatOffsetSec = 0.0,
			detectingBpm = true,
		)
		workerRunning.set(true)
		synchronized(stateLock) { updateState(trackState) }
		val thread = Thread({
			runTrackLoop(staged, probe)
		}, "OpenMosh-Track")
		workerThread = thread
		thread.start()
		startTrackAnalysis(staged, probe, gen)
		Result.success(trackState)
	}

	private fun startTrackAnalysis(file: File, probe: TrackProbe, gen: Int) {
		Thread({
			val decoded = runCatching { decodeTrackForAnalysis(file, probe, gen) }.getOrNull()
			if (bpmGeneration.get() != gen) return@Thread
			if (decoded != null) {
				if (decoded.profile != null) {
					analyzer.setSongProfile(decoded.profile)
				}
				updateTrackState { cur ->
					val nextDur = when {
						cur.durationSec <= 0.0 && decoded.decodedDurationSec > 0.0 -> decoded.decodedDurationSec
						decoded.reachedEos && decoded.decodedDurationSec > 0.0 &&
							abs(decoded.decodedDurationSec - cur.durationSec) > 0.25 -> decoded.decodedDurationSec
						else -> cur.durationSec
					}
					val wasUntrimmed = !TrackLoop(cur.loopStartSec, cur.loopEndSec).isTrimmed(cur.durationSec)
					val loop = if (wasUntrimmed) {
						TrackLoop.full(nextDur)
					} else {
						TrackLoop.clamp(cur.loopStartSec, cur.loopEndSec, nextDur)
					}
					trackDurationSec = nextDur
					trackLoopStartSec = loop.startSec
					trackLoopEndSec = loop.endSec
					cur.copy(
						durationSec = nextDur,
						loopStartSec = loop.startSec,
						loopEndSec = loop.endSec,
						waveform = decoded.waveform,
					)
				}
			}
			val estimate = runCatching {
				val tempoPcm = decoded?.tempoMono ?: return@runCatching null
				if (bpmGeneration.get() != gen) return@runCatching null
				TempoEstimator.estimate(tempoPcm, decoded.tempoRate)
			}.getOrNull()
			synchronized(tapLock) {
				if (bpmGeneration.get() != gen || bpmOverriddenByUser) return@synchronized
				if (estimate != null) {
					trackBpm = estimate.bpm
					trackBeatOffsetSec = estimate.offsetSeconds
					updateTrackState {
						it.copy(
							bpm = estimate.bpm,
							beatOffsetSec = estimate.offsetSeconds,
							detectingBpm = false,
						)
					}
				} else {
					updateTrackState { it.copy(detectingBpm = false) }
				}
			}
		}, "OpenMosh-Analyze").start()
	}

	private class TrackAnalysis(
		val profile: SongProfile?,
		val waveform: List<Float>,
		val decodedDurationSec: Double,
		val reachedEos: Boolean,
		val tempoMono: FloatArray?,
		val tempoRate: Int,
	)

	/**
	 * Decodes the track once in the background: feeds every frame into [SongProfileBuilder]
	 * and [TrackWaveformBuilder] (up to 10 min), while capturing the first 45s decimated
	 * toward ~22 kHz for BPM estimation.
	 */
	private fun decodeTrackForAnalysis(file: File, probe: TrackProbe, gen: Int): TrackAnalysis? {
		val extractor = MediaExtractor()
		var decoder: MediaCodec? = null
		return try {
			extractor.setDataSource(file.absolutePath)
			extractor.selectTrack(probe.trackIndex)
			val format = extractor.getTrackFormat(probe.trackIndex)
			val dec = MediaCodec.createDecoderByType(probe.mime)
			dec.configure(format, null, null, 0)
			dec.start()
			decoder = dec

			var sampleRate = probe.sampleRate
			var srcChannels = probe.sourceChannels
			var decimate = (sampleRate / TEMPO_TARGET_RATE).coerceAtLeast(1)
			var outRate = sampleRate / decimate
			var tempoOut = FloatArray(outRate * TEMPO_MAX_SECONDS)
			var tempoCount = 0
			var frameCounter = 0
			var profileBuilder: SongProfileBuilder? = null
			var waveformBuilder: TrackWaveformBuilder? = null
			val monoBuf = FloatArray(4096)

			val info = MediaCodec.BufferInfo()
			var inputEos = false
			var reachedEos = false
			while (bpmGeneration.get() == gen && (profileBuilder == null || !profileBuilder.isFull)) {
				if (!inputEos) {
					val inIdx = dec.dequeueInputBuffer(10_000L)
					if (inIdx >= 0) {
						val inBuf = dec.getInputBuffer(inIdx)
						if (inBuf != null) {
							inBuf.clear()
							val read = extractor.readSampleData(inBuf, 0)
							if (read < 0) {
								dec.queueInputBuffer(inIdx, 0, 0, 0L, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
								inputEos = true
							} else {
								val pts = extractor.sampleTime.coerceAtLeast(0L)
								dec.queueInputBuffer(inIdx, 0, read, pts, 0)
								extractor.advance()
							}
						}
					}
				}
				val outIdx = dec.dequeueOutputBuffer(info, 10_000L)
				when {
					outIdx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
						val outFmt = dec.outputFormat
						if (outFmt.containsKey(MediaFormat.KEY_SAMPLE_RATE)) {
							val nextSr = outFmt.getInteger(MediaFormat.KEY_SAMPLE_RATE).coerceIn(8000, 96000)
							if (nextSr != sampleRate) {
								sampleRate = nextSr
								decimate = (sampleRate / TEMPO_TARGET_RATE).coerceAtLeast(1)
								outRate = sampleRate / decimate
								if (tempoCount == 0) tempoOut = FloatArray(outRate * TEMPO_MAX_SECONDS)
								profileBuilder = null
								waveformBuilder = null
							}
						}
						if (outFmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) {
							srcChannels = outFmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT).coerceAtLeast(1)
						}
					}
					outIdx >= 0 -> {
						val outBuf = dec.getOutputBuffer(outIdx)
						if (outBuf != null && info.size > 0) {
							val pb = profileBuilder ?: SongProfileBuilder(sampleRate).also { profileBuilder = it }
							val wb = waveformBuilder ?: TrackWaveformBuilder(sampleRate).also { waveformBuilder = it }
							outBuf.position(info.offset)
							outBuf.limit(info.offset + info.size)
							val sb = outBuf.slice().order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
							val frames = sb.remaining() / srcChannels
							val invScale = 1f / (32768f * srcChannels)
							var monoPos = 0
							var f = 0
							while (f < frames) {
								var sum = 0f
								for (c in 0 until srcChannels) sum += sb.get()
								val mono = sum * invScale
								monoBuf[monoPos++] = mono
								if (monoPos == monoBuf.size) {
									pb.pushMono(monoBuf, monoPos)
									wb.pushMono(monoBuf, monoPos)
									monoPos = 0
								}
								if (tempoCount < tempoOut.size && frameCounter % decimate == 0) {
									tempoOut[tempoCount++] = mono
								}
								frameCounter++
								f++
							}
							if (monoPos > 0) {
								pb.pushMono(monoBuf, monoPos)
								wb.pushMono(monoBuf, monoPos)
							}
						}
						val eos = (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0
						dec.releaseOutputBuffer(outIdx, false)
						if (eos) {
							reachedEos = true
							break
						}
					}
					outIdx == MediaCodec.INFO_TRY_AGAIN_LATER && inputEos -> {
						reachedEos = true
						break
					}
				}
			}
			if (bpmGeneration.get() != gen) return null
			val profile = profileBuilder?.build()
			val waveform = waveformBuilder?.build() ?: emptyList()
			val decodedDur = waveformBuilder?.durationSec ?: 0.0
			val tempoMono = if (tempoCount >= outRate) tempoOut.copyOf(tempoCount) else null
			TrackAnalysis(
				profile = profile,
				waveform = waveform,
				decodedDurationSec = decodedDur,
				reachedEos = reachedEos,
				tempoMono = tempoMono,
				tempoRate = outRate,
			)
		} catch (t: Throwable) {
			Log.e(TAG, "track analysis decode failed", t)
			null
		} finally {
			quietly { decoder?.stop() }
			quietly { decoder?.release() }
			quietly { extractor.release() }
		}
	}

	fun togglePlayPause() {
		updateTrackState { cur ->
			val nextPlaying = !cur.playing
			trackPaused.set(!nextPlaying)
			if (!nextPlaying) analyzer.reset()
			cur.copy(playing = nextPlaying)
		}
	}

	fun restartTrack() {
		val cur = state as? AudioSourceState.Track ?: return
		val start = cur.loopStartSec
		syncedTrackTimeSec = start
		syncedAtNanos = 0L
		pendingSeekSec.set(start)
		analyzer.reset()
	}

	fun stop() {
		activeMicScan.set(null)
		bpmGeneration.incrementAndGet()
		stopWorker()
		activeTrackFile?.delete()
		activeTrackFile = null
		resetTapState()
		pendingSeekSec.set(null)
		trackDurationSec = 0.0
		trackLoopStartSec = 0.0
		trackLoopEndSec = 0.0
		trackBpm = null
		trackBeatOffsetSec = 0.0
		micBpm = null
		syncedTrackTimeSec = 0.0
		syncedAtNanos = 0L
		analyzer.setSongProfile(null)
		analyzer.reset()
		synchronized(stateLock) { updateState(AudioSourceState.Off) }
	}

	fun release() {
		stop()
	}

	private fun stopWorker() {
		workerRunning.set(false)
		val t = workerThread
		workerThread = null
		if (t != null && t !== Thread.currentThread()) {
			t.interrupt()
			quietly { t.join(500) }
		}
	}

	private fun updateMicState(transform: (AudioSourceState.Mic) -> AudioSourceState.Mic) {
		synchronized(stateLock) {
			val cur = state as? AudioSourceState.Mic ?: return
			updateState(transform(cur))
		}
	}

	private fun updateTrackState(transform: (AudioSourceState.Track) -> AudioSourceState.Track) {
		synchronized(stateLock) {
			val cur = state as? AudioSourceState.Track ?: return
			updateState(transform(cur))
		}
	}

	private fun updateState(next: AudioSourceState) {
		state = next
		onStateChanged?.invoke(next)
	}

	private data class TrackProbe(
		val trackIndex: Int,
		val mime: String,
		val sampleRate: Int,
		val sourceChannels: Int,
		val durationSec: Double,
	) {
		val outputChannels: Int get() = if (sourceChannels <= 1) 1 else 2
	}

	private fun probeAudioTrack(file: File): TrackProbe? {
		val extractor = MediaExtractor()
		return try {
			extractor.setDataSource(file.absolutePath)
			for (i in 0 until extractor.trackCount) {
				val fmt = extractor.getTrackFormat(i)
				val mime = fmt.getString(MediaFormat.KEY_MIME) ?: continue
				if (!mime.startsWith("audio/")) continue
				val sr = if (fmt.containsKey(MediaFormat.KEY_SAMPLE_RATE)) fmt.getInteger(MediaFormat.KEY_SAMPLE_RATE) else 44100
				val ch = if (fmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) fmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT) else 2
				val durUs = if (fmt.containsKey(MediaFormat.KEY_DURATION)) fmt.getLong(MediaFormat.KEY_DURATION) else 0L
				val durSec = (durUs / 1_000_000.0).coerceAtLeast(0.0)
				return TrackProbe(i, mime, sr.coerceIn(8000, 96000), ch.coerceAtLeast(1), durSec)
			}
			null
		} catch (t: Throwable) {
			Log.e(TAG, "probeAudioTrack failed", t)
			null
		} finally {
			quietly { extractor.release() }
		}
	}

	private class QueuedPcm(
		val startFrame: Long,
		val trackTimeSec: Double,
		val samples: ShortArray,
		val sampleCount: Int,
		val sampleRate: Int,
		val channels: Int,
	)

	private fun runTrackLoop(file: File, probe: TrackProbe) {
		quietly { Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO) }
		val extractor = MediaExtractor()
		var decoder: MediaCodec? = null
		var audioTrack: AudioTrack? = null
		try {
			extractor.setDataSource(file.absolutePath)
			extractor.selectTrack(probe.trackIndex)
			val format = extractor.getTrackFormat(probe.trackIndex)
			val dec = MediaCodec.createDecoderByType(probe.mime)
			dec.configure(format, null, null, 0)
			dec.start()
			decoder = dec

			var sampleRate = probe.sampleRate
			var srcChannels = probe.sourceChannels
			var outChannels = probe.outputChannels
			audioTrack = buildAudioTrack(sampleRate, outChannels)
			audioTrack.play()

			val info = MediaCodec.BufferInfo()
			var inputEos = false
			var trackWasPaused = false
			val sliceBuf = ShortArray(TRACK_CHUNK_FRAMES * 2)
			val syncQueue = ArrayDeque<QueuedPcm>()
			var framesWritten = 0L
			var songFramesWritten = 0L
			var lastHeadRaw = 0L
			var headWrapOffset = 0L
			var seekTargetSec: Double? = null
			var seekPrerollSkipped = 0

			fun seekDecoder(targetSec: Double, flushSpeaker: Boolean) {
				val clamped = targetSec.coerceAtLeast(0.0)
				val targetUs = (clamped * 1_000_000.0).roundToLong().coerceAtLeast(0L)
				extractor.seekTo(targetUs, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
				dec.flush()
				inputEos = false
				seekTargetSec = clamped
				seekPrerollSkipped = 0
				songFramesWritten = (clamped * sampleRate).roundToLong()
				if (flushSpeaker) {
					quietly {
						audioTrack?.pause()
						audioTrack?.flush()
						audioTrack?.play()
					}
					syncQueue.clear()
					framesWritten = 0L
					syncedTrackTimeSec = clamped
					syncedAtNanos = 0L
					lastHeadRaw = 0L
					headWrapOffset = 0L
				}
			}

			fun currentPlayHead(track: AudioTrack?): Long {
				if (track == null) return framesWritten
				val raw = track.playbackHeadPosition.toLong() and 0xFFFF_FFFFL
				if (raw < lastHeadRaw) headWrapOffset += 1L shl 32
				lastHeadRaw = raw
				return headWrapOffset + raw
			}

			fun drainSyncedToSpeaker(track: AudioTrack?) {
				val head = currentPlayHead(track)
				while (syncQueue.isNotEmpty() && (syncQueue.peekFirst()!!.startFrame <= head || syncQueue.size > MAX_SYNC_QUEUE)) {
					val item = syncQueue.removeFirst()
					syncedTrackTimeSec = item.trackTimeSec
					syncedAtNanos = System.nanoTime()
					analyzer.pushPcm(item.samples, item.sampleCount, item.sampleRate, item.channels)
					pcmSink?.invoke(item.samples, item.sampleCount, item.channels)
				}
			}

			while (workerRunning.get()) {
				val shouldPause = suppressed || trackPaused.get()
				if (shouldPause) {
					if (!trackWasPaused) {
						quietly { audioTrack?.pause() }
						trackWasPaused = true
					}
					Thread.sleep(20)
					continue
				}
				if (trackWasPaused) {
					quietly { audioTrack?.play() }
					trackWasPaused = false
				}

				val requestedSeek = pendingSeekSec.getAndSet(null)
				if (requestedSeek != null) {
					seekDecoder(requestedSeek, flushSpeaker = true)
				}

				if (!inputEos) {
					val inIdx = dec.dequeueInputBuffer(5_000L)
					if (inIdx >= 0) {
						val inBuf = dec.getInputBuffer(inIdx)
						if (inBuf != null) {
							inBuf.clear()
							val read = extractor.readSampleData(inBuf, 0)
							if (read < 0) {
								dec.queueInputBuffer(inIdx, 0, 0, 0L, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
								inputEos = true
							} else {
								val pts = extractor.sampleTime.coerceAtLeast(0L)
								dec.queueInputBuffer(inIdx, 0, read, pts, 0)
								extractor.advance()
							}
						}
					}
				}

				val outIdx = dec.dequeueOutputBuffer(info, 5_000L)
				when {
					outIdx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
						val outFmt = dec.outputFormat
						val newSr = if (outFmt.containsKey(MediaFormat.KEY_SAMPLE_RATE)) {
							outFmt.getInteger(MediaFormat.KEY_SAMPLE_RATE).coerceIn(8000, 96000)
						} else {
							sampleRate
						}
						val newSrcCh = if (outFmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) {
							outFmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT).coerceAtLeast(1)
						} else {
							srcChannels
						}
						val newOutCh = if (newSrcCh <= 1) 1 else 2
						srcChannels = newSrcCh
						if (newSr != sampleRate || newOutCh != outChannels) {
							sampleRate = newSr
							outChannels = newOutCh
							quietly {
								audioTrack?.stop()
								audioTrack?.release()
							}
							audioTrack = buildAudioTrack(sampleRate, outChannels).also { it.play() }
							syncQueue.clear()
							framesWritten = 0L
							songFramesWritten = 0L
							syncedTrackTimeSec = 0.0
							syncedAtNanos = 0L
							lastHeadRaw = 0L
							headWrapOffset = 0L
							updateTrackState { it.copy(sampleRate = sampleRate, channels = outChannels) }
						}
					}
					outIdx >= 0 -> {
						val eos = (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0
						var hitLoopEnd = false
						val outBuf = dec.getOutputBuffer(outIdx)
						if (outBuf != null && info.size > 0) {
							outBuf.position(info.offset)
							outBuf.limit(info.offset + info.size)
							val shortBuf = outBuf.slice().order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
							val totalSrcSamples = shortBuf.remaining()
							val totalFrames = totalSrcSamples / srcChannels

							var framePos = 0
							var dropPreroll = false
							val target = seekTargetSec
							if (target != null) {
								val ptsSec = if (info.presentationTimeUs >= 0L) info.presentationTimeUs / 1_000_000.0 else target
								val bufDurSec = totalFrames.toDouble() / sampleRate
								if (ptsSec + bufDurSec <= target - 0.005 && seekPrerollSkipped < MAX_SEEK_PREROLL_BUFFERS) {
									seekPrerollSkipped++
									dropPreroll = true
								} else {
									val skipFrames = if (ptsSec < target) {
										((target - ptsSec) * sampleRate).toInt().coerceIn(0, totalFrames)
									} else {
										0
									}
									framePos = skipFrames
									val actualStartSec = if (info.presentationTimeUs >= 0L) {
										ptsSec + skipFrames.toDouble() / sampleRate
									} else {
										target
									}
									songFramesWritten = (actualStartSec * sampleRate).roundToLong()
									seekTargetSec = null
								}
							}

							if (!dropPreroll && framePos < totalFrames) {
								val raw = ShortArray(totalSrcSamples)
								shortBuf.get(raw)

								val loopStart = trackLoopStartSec
								val loopEnd = trackLoopEndSec
								val loopTrimmed = trackDurationSec > 0.0 &&
									loopEnd > loopStart &&
									loopEnd < trackDurationSec - 0.05

								// Slice into ~11ms chunks and align analyzer/recorder with the speaker's playback head.
								while (framePos < totalFrames && workerRunning.get() && !suppressed && !trackPaused.get()) {
									if (pendingSeekSec.get() != null) break
									val chunkTrackSec = songFramesWritten.toDouble() / sampleRate
									var maxFrames = totalFrames - framePos
									if (loopTrimmed) {
										val remFrames = ((loopEnd - chunkTrackSec) * sampleRate).roundToLong()
										if (remFrames <= 0L) {
											hitLoopEnd = true
											break
										}
										if (remFrames < maxFrames) {
											maxFrames = remFrames.toInt()
										}
									}
									val takeFrames = minOf(TRACK_CHUNK_FRAMES, maxFrames)
									val outSamples = takeFrames * outChannels
									convertChannels(raw, framePos, takeFrames, srcChannels, outChannels, sliceBuf)
									val chunkStart = framesWritten
									val writtenSamples = audioTrack?.write(sliceBuf, 0, outSamples, AudioTrack.WRITE_BLOCKING) ?: outSamples
									if (writtenSamples > 0) {
										val writtenFrames = writtenSamples / outChannels
										framesWritten += writtenFrames
										songFramesWritten += writtenFrames
										syncQueue.addLast(
											QueuedPcm(
												startFrame = chunkStart,
												trackTimeSec = chunkTrackSec,
												samples = sliceBuf.copyOf(writtenSamples),
												sampleCount = writtenSamples,
												sampleRate = sampleRate,
												channels = outChannels,
											),
										)
									}
									drainSyncedToSpeaker(audioTrack)
									framePos += takeFrames
									if (loopTrimmed && songFramesWritten.toDouble() / sampleRate >= loopEnd - 1.0 / sampleRate) {
										hitLoopEnd = true
										break
									}
								}
							}
						}
						dec.releaseOutputBuffer(outIdx, false)
						if (pendingSeekSec.get() == null && (hitLoopEnd || eos)) {
							// Loop seamlessly back to the active section's start without flushing speaker audio.
							seekDecoder(trackLoopStartSec, flushSpeaker = false)
						}
					}
					else -> drainSyncedToSpeaker(audioTrack)
				}
			}
		} catch (_: InterruptedException) {
			// Normal stop
		} catch (t: Throwable) {
			Log.e(TAG, "track playback loop failed", t)
		} finally {
			quietly { audioTrack?.stop() }
			quietly { audioTrack?.release() }
			quietly { decoder?.stop() }
			quietly { decoder?.release() }
			quietly { extractor.release() }
		}
	}

	private fun convertChannels(
		src: ShortArray,
		startFrame: Int,
		frames: Int,
		srcCh: Int,
		dstCh: Int,
		dst: ShortArray,
	) {
		if (srcCh == dstCh) {
			System.arraycopy(src, startFrame * srcCh, dst, 0, frames * dstCh)
			return
		}
		if (dstCh == 2 && srcCh > 2) {
			// Fold surround/multi-channel audio cleanly into stereo (L + center, R + center).
			var outIdx = 0
			for (f in 0 until frames) {
				val base = (startFrame + f) * srcCh
				val c = if (srcCh >= 3) src[base + 2] / 2 else 0
				val l = (src[base] + c).coerceIn(Short.MIN_VALUE.toInt(), Short.MAX_VALUE.toInt()).toShort()
				val r = (src[base + 1] + c).coerceIn(Short.MIN_VALUE.toInt(), Short.MAX_VALUE.toInt()).toShort()
				dst[outIdx++] = l
				dst[outIdx++] = r
			}
			return
		}
		var outIdx = 0
		for (f in 0 until frames) {
			val s = src[(startFrame + f) * srcCh]
			for (c in 0 until dstCh) dst[outIdx++] = s
		}
	}

	private fun buildAudioTrack(sampleRate: Int, channels: Int): AudioTrack {
		val chMask = if (channels <= 1) AudioFormat.CHANNEL_OUT_MONO else AudioFormat.CHANNEL_OUT_STEREO
		val minBuf = AudioTrack.getMinBufferSize(sampleRate, chMask, AudioFormat.ENCODING_PCM_16BIT)
		val bufBytes = maxOf(minBuf, TRACK_CHUNK_FRAMES * channels * 4)
		return AudioTrack.Builder()
			.setAudioAttributes(
				AudioAttributes.Builder()
					.setUsage(AudioAttributes.USAGE_MEDIA)
					.setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
					.build(),
			)
			.setAudioFormat(
				AudioFormat.Builder()
					.setEncoding(AudioFormat.ENCODING_PCM_16BIT)
					.setSampleRate(sampleRate)
					.setChannelMask(chMask)
					.build(),
			)
			.setBufferSizeInBytes(bufBytes)
			.setTransferMode(AudioTrack.MODE_STREAM)
			.setPerformanceMode(AudioTrack.PERFORMANCE_MODE_LOW_LATENCY)
			.build()
	}

	private fun resolveTitle(uri: Uri, fromVideo: Boolean): String {
		val queried = runCatching {
			context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
				if (c.moveToFirst()) c.getString(0) else null
			}
		}.getOrNull()
		val cleaned = queried?.substringBeforeLast('.')?.trim()?.takeIf { it.isNotEmpty() }
		return cleaned ?: if (fromVideo) "Video audio" else "Audio track"
	}

	private inline fun quietly(block: () -> Unit) {
		try {
			block()
		} catch (_: Throwable) {
		}
	}

	private class ActiveMicScan(
		val gen: Int,
		val scanner: MicBpmScanner,
		val onResult: ((Double?) -> Unit)?,
	)

	private companion object {
		const val TAG = "AudioSourceController"
		const val DEFAULT_MIC_SAMPLE_RATE = 48000
		const val MIC_CHUNK_FRAMES = 256
		const val TRACK_CHUNK_FRAMES = 512
		const val MAX_SYNC_QUEUE = 48
		const val MAX_SEEK_PREROLL_BUFFERS = 250
		const val TEMPO_TARGET_RATE = 22050
		const val TEMPO_MAX_SECONDS = 45
		const val TAP_RESET_MS = 2000.0
		const val SCAN_PROGRESS_INTERVAL_NS = 75_000_000L
	}
}
