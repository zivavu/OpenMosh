package com.openmosh.app

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.openmosh.engine.AudioLevels
import com.openmosh.engine.AudioReactiveMode
import com.openmosh.engine.TrackLoop
import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlinx.coroutines.delay

enum class LoadingAudioKind {
	VIDEO,
	FILE,
}

/** Where the sound comes from, and how the effects follow it. */
@Composable
fun AudioSheet(
	sourceState: AudioSourceState,
	loadingKind: LoadingAudioKind?,
	reactiveMode: AudioReactiveMode,
	reactiveIntensity: Float,
	audioSmoothing: Float,
	audioPunch: Float,
	hasAudioBarsInChain: Boolean,
	readLevels: () -> AudioLevels,
	readBeatPhase: () -> Double?,
	readTrackTimeSec: () -> Double,
	onToggleMic: () -> Unit,
	onPickVideoAudio: () -> Unit,
	onPickAudioFile: () -> Unit,
	onTogglePlayPause: () -> Unit,
	onRestartTrack: () -> Unit,
	onSeekTrack: (Double) -> Unit,
	onLoopRangeChange: (startSec: Double, endSec: Double, seekToStart: Boolean) -> Unit,
	onTapTempo: () -> Unit,
	onScaleBpm: (Double) -> Unit,
	onStartMicBpmScan: () -> Unit,
	onCancelMicBpmScan: () -> Unit,
	onStopAudio: () -> Unit,
	onReactiveModeChange: (AudioReactiveMode) -> Unit,
	onReactiveIntensityChange: (Float) -> Unit,
	onAudioSmoothingChange: (Float) -> Unit,
	onAudioPunchChange: (Float) -> Unit,
	onAddAudioBars: () -> Unit,
	onDismiss: () -> Unit,
) {
	var levels by remember { mutableStateOf(AudioLevels.SILENT) }
	var beatFlash by remember { mutableStateOf(false) }
	var trackTimeSec by remember { mutableDoubleStateOf(0.0) }

	LaunchedEffect(sourceState) {
		while (sourceState != AudioSourceState.Off) {
			levels = readLevels()
			if (sourceState is AudioSourceState.Track) {
				trackTimeSec = readTrackTimeSec()
			}
			val phase = readBeatPhase()
			beatFlash = if (phase != null) {
				val frac = ((phase % 1.0) + 1.0) % 1.0
				frac < 0.22
			} else {
				false
			}
			delay(33)
		}
		levels = AudioLevels.SILENT
		beatFlash = false
		trackTimeSec = 0.0
	}

	val loading = loadingKind != null
	val track = sourceState as? AudioSourceState.Track
	MoshSheet(
		title = "Audio",
		onDismiss = onDismiss,
		action = { if (sourceState != AudioSourceState.Off) QuietPill("Turn off", onStopAudio) },
	) {
		Column(
			verticalArrangement = Arrangement.spacedBy(6.dp),
			modifier = Modifier
				.clip(RowShape)
				.verticalScroll(rememberScrollState()),
		) {
			if (sourceState != AudioSourceState.Off) {
				NowPlaying(
					sourceState = sourceState,
					levels = levels,
					beatFlash = beatFlash,
					trackTimeSec = trackTimeSec,
					onTogglePlayPause = onTogglePlayPause,
					onRestartTrack = onRestartTrack,
					onSeekTrack = onSeekTrack,
					onLoopRangeChange = onLoopRangeChange,
					onTapTempo = onTapTempo,
					onScaleBpm = onScaleBpm,
					onStartMicBpmScan = onStartMicBpmScan,
					onCancelMicBpmScan = onCancelMicBpmScan,
				)
			}
			if (sourceState !is AudioSourceState.Mic) {
				ActionRow(
					icon = MoshIcons.Mic,
					name = "Microphone",
					note = "Recorded into your videos too",
					enabled = !loading,
					onClick = onToggleMic,
				)
			}
			ActionRow(
				icon = MoshIcons.VideoClip,
				name = if (loadingKind == LoadingAudioKind.VIDEO) "Extracting audio…" else "Sound from a video",
				on = track?.fromVideo == true,
				busy = loadingKind == LoadingAudioKind.VIDEO,
				enabled = !loading,
				onClick = onPickVideoAudio,
			)
			ActionRow(
				icon = MoshIcons.Music,
				name = if (loadingKind == LoadingAudioKind.FILE) "Loading audio…" else "Audio file",
				on = track?.fromVideo == false,
				busy = loadingKind == LoadingAudioKind.FILE,
				enabled = !loading,
				onClick = onPickAudioFile,
			)
			Spacer(Modifier.height(10.dp))
			ReactTo(reactiveMode, hasBpm = sourceState.bpmOrNull != null, onReactiveModeChange)
			if (reactiveMode != AudioReactiveMode.OFF) {
				LevelRow("Strength", null, reactiveIntensity, 0.1f..1f, onReactiveIntensityChange)
				LevelRow("Punch", "loudness to kicks", audioPunch, 0f..1f, onAudioPunchChange)
				LevelRow("Smoothing", "quick to gliding", audioSmoothing, 0f..1f, onAudioSmoothingChange)
			}
			ActionRow(
				icon = if (hasAudioBarsInChain) MoshIcons.Check else MoshIcons.AudioBars,
				name = if (hasAudioBarsInChain) "Audio Bars are on" else "Add Audio Bars",
				on = hasAudioBarsInChain,
				enabled = !hasAudioBarsInChain,
				onClick = onAddAudioBars,
			)
		}
	}
}

private val AudioSourceState.bpmOrNull: Double?
	get() = when (this) {
		is AudioSourceState.Track -> bpm
		is AudioSourceState.Mic -> bpm
		AudioSourceState.Off -> null
	}

@Composable
private fun ReactTo(mode: AudioReactiveMode, hasBpm: Boolean, onMode: (AudioReactiveMode) -> Unit) {
	Column(
		Modifier
			.fillMaxWidth()
			.background(OpenMoshColors.Control, RowShape)
			.padding(start = 6.dp, end = 6.dp, top = 12.dp, bottom = 4.dp),
	) {
		Row(
			verticalAlignment = Alignment.CenterVertically,
			modifier = Modifier.padding(horizontal = 12.dp),
		) {
			Text("Effects react to", style = OpenMoshType.Label, color = OpenMoshColors.TextPrimary, modifier = Modifier.weight(1f))
			Text(
				text = when (mode) {
					AudioReactiveMode.AUTO -> "Bass, mids and highs apart"
					AudioReactiveMode.BASS -> "Kicks and low end"
					AudioReactiveMode.BEAT -> if (hasBpm) "Pulses on the BPM" else "Needs a BPM first"
					AudioReactiveMode.FULL -> "Overall volume"
					AudioReactiveMode.OFF -> "Nothing"
				},
				style = OpenMoshType.Caption,
				color = OpenMoshColors.TextSecondary,
			)
		}
		Row(horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
			for ((option, label) in ReactOptions) OptionChip(label, option == mode) { onMode(option) }
		}
	}
}

private val ReactOptions = listOf(
	AudioReactiveMode.AUTO to "Auto",
	AudioReactiveMode.BASS to "Bass",
	AudioReactiveMode.BEAT to "Beat",
	AudioReactiveMode.FULL to "Full",
	AudioReactiveMode.OFF to "Off",
)

/** A share from 0 to 100 as one of the tweak view's sliding rows. */
@Composable
private fun LevelRow(
	name: String,
	note: String?,
	value: Float,
	range: ClosedFloatingPointRange<Float>,
	onChange: (Float) -> Unit,
) {
	val haptics = LocalHapticFeedback.current
	val latestValue by rememberUpdatedState(value)
	val latestChange by rememberUpdatedState(onChange)
	var held by remember { mutableStateOf<Float?>(null) }
	var from by remember { mutableFloatStateOf(0f) }
	fun text(at: Float) = "${(at * 100f).roundToInt()}"
	SliderRow(
		name = name,
		nameStyle = OpenMoshType.Label,
		note = note,
		range = range.start.toDouble()..range.endInclusive.toDouble(),
		value = value.toDouble(),
		valueText = text(value),
		height = 50.dp,
		live = held != null,
		level = { (held ?: value).toDouble() },
		liveText = { text(held ?: value) },
		split = { 2f },
		actions = SliderActions(
			tapLabel = null,
			onTap = {},
			onSlideStart = {
				from = latestValue
				held = from
				true
			},
			onSlide = { share, _ ->
				val next = (from + share * (range.endInclusive - range.start)).coerceIn(range.start, range.endInclusive)
				if (text(next) != text(held ?: from)) {
					haptics.performHapticFeedback(HapticFeedbackType.SegmentFrequentTick)
					latestChange(next)
				}
				held = next
			},
			onEnd = { held = null },
			onSet = { latestChange(it.toFloat()) },
		),
	)
}

@Composable
private fun NowPlaying(
	sourceState: AudioSourceState,
	levels: AudioLevels,
	beatFlash: Boolean,
	trackTimeSec: Double,
	onTogglePlayPause: () -> Unit,
	onRestartTrack: () -> Unit,
	onSeekTrack: (Double) -> Unit,
	onLoopRangeChange: (startSec: Double, endSec: Double, seekToStart: Boolean) -> Unit,
	onTapTempo: () -> Unit,
	onScaleBpm: (Double) -> Unit,
	onStartMicBpmScan: () -> Unit,
	onCancelMicBpmScan: () -> Unit,
) {
	val track = sourceState as? AudioSourceState.Track
	val mic = sourceState as? AudioSourceState.Mic
	val bpm = sourceState.bpmOrNull
	val scanning = mic?.scanningBpm == true
	val measuring = scanning || track?.detectingBpm == true
	Column(
		verticalArrangement = Arrangement.spacedBy(12.dp),
		modifier = Modifier
			.fillMaxWidth()
			.background(OpenMoshColors.Control, RowShape)
			.padding(start = 18.dp, end = 12.dp, top = 8.dp, bottom = 12.dp),
	) {
		Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.heightIn(min = 48.dp)) {
			Text(
				text = track?.title ?: "Microphone",
				style = OpenMoshType.EffectName,
				color = OpenMoshColors.Live,
				maxLines = 1,
				overflow = TextOverflow.Ellipsis,
				modifier = Modifier.weight(1f),
			)
			if (track != null) {
				BareIconButton(MoshIcons.Replay, "Restart track", onRestartTrack)
				BareIconButton(
					icon = if (track.playing) MoshIcons.Pause else MoshIcons.Play,
					description = if (track.playing) "Pause" else "Play",
					onClick = onTogglePlayPause,
				)
			}
		}

		if (track != null && track.durationSec > 0.0) {
			TrackWaveformScrubber(
				durationSec = track.durationSec,
				currentTimeSec = trackTimeSec,
				loopStartSec = track.loopStartSec,
				loopEndSec = track.loopEndSec,
				waveform = track.waveform,
				onSeek = onSeekTrack,
				onLoopRangeChange = onLoopRangeChange,
			)
		}

		Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
			BandMeter("Bass", levels.bass, Modifier.weight(1f))
			BandMeter("Mid", levels.mid, Modifier.weight(1f))
			BandMeter("High", levels.high, Modifier.weight(1f))
		}

		Row(
			verticalAlignment = Alignment.CenterVertically,
			horizontalArrangement = Arrangement.spacedBy(6.dp),
			modifier = Modifier.heightIn(min = 44.dp),
		) {
			if (bpm != null && !measuring) {
				Text(
					text = formatBpm(bpm),
					style = OpenMoshType.Value.copy(fontSize = 22.sp),
					color = if (beatFlash) OpenMoshColors.Live else OpenMoshColors.TextPrimary,
				)
				Text("BPM", style = OpenMoshType.Caption, color = OpenMoshColors.TextSecondary)
			} else {
				Text(
					text = when {
						scanning -> "Listening for the beat…"
						measuring -> "Measuring BPM…"
						mic?.scanFailed == true -> "No steady beat found"
						else -> "No BPM yet"
					},
					style = OpenMoshType.Tab,
					color = OpenMoshColors.TextSecondary,
					maxLines = 1,
				)
			}
			Spacer(Modifier.weight(1f))
			if (bpm != null && !measuring) {
				TempoChip("÷2") { onScaleBpm(0.5) }
				TempoChip("×2") { onScaleBpm(2.0) }
			}
			if (scanning) {
				TempoChip("Cancel", onClick = onCancelMicBpmScan)
			} else {
				if (mic != null) TempoChip("Detect", light = bpm == null, onClick = onStartMicBpmScan)
				TempoChip("Tap", light = track != null && bpm == null && !measuring, onClick = onTapTempo)
			}
		}
		if (scanning) {
			LinearProgressIndicator(
				progress = { mic.scanProgress },
				color = OpenMoshColors.Live,
				trackColor = OpenMoshColors.Sunken,
				modifier = Modifier
					.fillMaxWidth()
					.height(3.dp)
					.clip(CircleShape),
			)
		} else if (mic?.scanFailed == true && bpm != null) {
			Text("No steady beat found, kept the last BPM", style = OpenMoshType.Caption, color = OpenMoshColors.TextSecondary)
		}
	}
}

private enum class ScrubTarget {
	START,
	END,
	PLAYHEAD,
}

@Composable
private fun TrackWaveformScrubber(
	durationSec: Double,
	currentTimeSec: Double,
	loopStartSec: Double,
	loopEndSec: Double,
	waveform: List<Float>,
	onSeek: (Double) -> Unit,
	onLoopRangeChange: (startSec: Double, endSec: Double, seekToStart: Boolean) -> Unit,
) {
	var activeTarget by remember { mutableStateOf<ScrubTarget?>(null) }
	var draftStart by remember { mutableDoubleStateOf(loopStartSec) }
	var draftEnd by remember { mutableDoubleStateOf(loopEndSec) }
	var draftPlayhead by remember { mutableDoubleStateOf(currentTimeSec) }

	val latestDuration by rememberUpdatedState(durationSec)
	val latestStart by rememberUpdatedState(loopStartSec)
	val latestEnd by rememberUpdatedState(loopEndSec)
	val latestOnSeek by rememberUpdatedState(onSeek)
	val latestOnLoopChange by rememberUpdatedState(onLoopRangeChange)

	val shownStart = if (activeTarget != null) draftStart else loopStartSec
	val shownEnd = if (activeTarget != null) draftEnd else loopEndSec
	val shownPlayhead = when (activeTarget) {
		ScrubTarget.PLAYHEAD -> draftPlayhead
		ScrubTarget.START -> draftStart
		ScrubTarget.END -> currentTimeSec.coerceIn(shownStart, shownEnd)
		null -> currentTimeSec.coerceIn(0.0, durationSec)
	}
	val trimmed = TrackLoop(shownStart, shownEnd).isTrimmed(durationSec)

	Column(modifier = Modifier.fillMaxWidth()) {
		Box(
			modifier = Modifier
				.fillMaxWidth()
				.height(54.dp)
				.clip(RoundedCornerShape(10.dp))
				.background(OpenMoshColors.Sunken)
				.pointerInput(Unit) {
					val handleWidthPx = 10.dp.toPx()
					val handleTouchSlopPx = 28.dp.toPx()

					fun xToSec(x: Float, width: Float, dur: Double): Double {
						val trackW = (width - handleWidthPx * 2f).coerceAtLeast(1f)
						val frac = ((x - handleWidthPx) / trackW).coerceIn(0f, 1f)
						return frac * dur
					}

					awaitEachGesture {
						val down = awaitFirstDown(requireUnconsumed = false)
						val dur = latestDuration
						if (dur <= 0.0) return@awaitEachGesture
						val width = size.width.toFloat()
						val trackW = (width - handleWidthPx * 2f).coerceAtLeast(1f)
						var dragStart = latestStart
						var dragEnd = latestEnd
						val startX = handleWidthPx + (dragStart / dur).toFloat().coerceIn(0f, 1f) * trackW
						val endX = handleWidthPx + (dragEnd / dur).toFloat().coerceIn(0f, 1f) * trackW
						val dStart = abs(down.position.x - (startX - handleWidthPx * 0.5f))
						val dEnd = abs(down.position.x - (endX + handleWidthPx * 0.5f))

						val target = when {
							dStart <= handleTouchSlopPx && dStart <= dEnd -> ScrubTarget.START
							dEnd <= handleTouchSlopPx -> ScrubTarget.END
							else -> ScrubTarget.PLAYHEAD
						}
						var dragPlayhead = TrackLoop.clampSeek(
							xToSec(down.position.x, width, dur),
							TrackLoop(dragStart, dragEnd),
							dur,
						)
						down.consume()
						activeTarget = target
						draftStart = dragStart
						draftEnd = dragEnd
						draftPlayhead = dragPlayhead

						try {
							while (true) {
								val event = awaitPointerEvent()
								val change = event.changes.firstOrNull { it.id == down.id } ?: break
								if (!change.pressed) {
									change.consume()
									when (target) {
										ScrubTarget.START -> latestOnLoopChange(dragStart, dragEnd, true)
										ScrubTarget.END -> latestOnLoopChange(dragStart, dragEnd, false)
										ScrubTarget.PLAYHEAD -> latestOnSeek(dragPlayhead)
									}
									break
								}
								change.consume()
								val sec = xToSec(change.position.x, width, dur)
								when (target) {
									ScrubTarget.START -> {
										val next = TrackLoop.moveStart(sec, dragEnd, dur)
										dragStart = next.startSec
										draftStart = dragStart
										draftPlayhead = dragStart
									}
									ScrubTarget.END -> {
										val next = TrackLoop.moveEnd(dragStart, sec, dur)
										dragEnd = next.endSec
										draftEnd = dragEnd
									}
									ScrubTarget.PLAYHEAD -> {
										dragPlayhead = TrackLoop.clampSeek(sec, TrackLoop(dragStart, dragEnd), dur)
										draftPlayhead = dragPlayhead
									}
								}
							}
						} finally {
							activeTarget = null
						}
					}
				},
		) {
			Canvas(modifier = Modifier.matchParentSize()) {
				val handleW = 10.dp.toPx()
				val trackLeft = handleW
				val trackRight = (size.width - handleW).coerceAtLeast(trackLeft + 1f)
				val trackW = trackRight - trackLeft
				val startFrac = (shownStart / durationSec).toFloat().coerceIn(0f, 1f)
				val endFrac = (shownEnd / durationSec).toFloat().coerceIn(startFrac, 1f)
				val playFrac = (shownPlayhead / durationSec).toFloat().coerceIn(0f, 1f)

				val startX = trackLeft + startFrac * trackW
				val endX = trackLeft + endFrac * trackW
				val playX = trackLeft + playFrac * trackW

				// Waveform bars
				val bars = if (waveform.isNotEmpty()) waveform else PLACEHOLDER_WAVEFORM
				val barCount = bars.size
				val slotW = trackW / barCount
				val barW = (slotW * 0.56f).coerceIn(1.5.dp.toPx(), 4.dp.toPx())
				val minBarH = 4.dp.toPx()
				val maxBarH = (size.height - 14.dp.toPx()).coerceAtLeast(minBarH)
				val centerY = size.height * 0.5f

				for (i in 0 until barCount) {
					val cx = trackLeft + (i + 0.5f) * slotW
					val amp = bars[i].coerceIn(0f, 1f)
					val h = minBarH + (maxBarH - minBarH) * amp
					val color = when {
						cx < startX || cx > endX -> OpenMoshColors.TextMuted.copy(alpha = 0.22f)
						cx <= playX -> OpenMoshColors.Live
						else -> OpenMoshColors.TextSecondary.copy(alpha = 0.55f)
					}
					drawLine(
						color = color,
						start = Offset(cx, centerY - h * 0.5f),
						end = Offset(cx, centerY + h * 0.5f),
						strokeWidth = barW,
						cap = StrokeCap.Round,
					)
				}

				// Dim trimmed regions outside the loop bracket
				val dimColor = OpenMoshColors.Ink.copy(alpha = 0.48f)
				if (startX > trackLeft) {
					drawRect(color = dimColor, topLeft = Offset.Zero, size = Size(startX, size.height))
				}
				if (endX < trackRight) {
					drawRect(
						color = dimColor,
						topLeft = Offset(endX, 0f),
						size = Size(size.width - endX, size.height),
					)
				}

				// Top and bottom rails connecting the start and end loop handles
				val railH = 1.5.dp.toPx()
				val railColor = OpenMoshColors.Live.copy(alpha = if (trimmed || activeTarget == ScrubTarget.START || activeTarget == ScrubTarget.END) 0.9f else 0.35f)
				drawRect(color = railColor, topLeft = Offset(startX, 0f), size = Size((endX - startX).coerceAtLeast(0f), railH))
				drawRect(
					color = railColor,
					topLeft = Offset(startX, size.height - railH),
					size = Size((endX - startX).coerceAtLeast(0f), railH),
				)

				// Playhead line
				val playPad = 5.dp.toPx()
				drawLine(
					color = OpenMoshColors.TextPrimary,
					start = Offset(playX, playPad),
					end = Offset(playX, size.height - playPad),
					strokeWidth = 2.dp.toPx(),
					cap = StrokeCap.Round,
				)

				// Start and end loop handles
				val gripH = 14.dp.toPx()
				val gripW = 1.6.dp.toPx()
				val handleRadius = CornerRadius(4.dp.toPx(), 4.dp.toPx())
				val startColor = if (activeTarget == ScrubTarget.START) OpenMoshColors.TextPrimary else OpenMoshColors.Live
				val endColor = if (activeTarget == ScrubTarget.END) OpenMoshColors.TextPrimary else OpenMoshColors.Live

				drawRoundRect(
					color = startColor,
					topLeft = Offset(startX - handleW, 0f),
					size = Size(handleW, size.height),
					cornerRadius = handleRadius,
				)
				drawLine(
					color = OpenMoshColors.Ink,
					start = Offset(startX - handleW * 0.5f, centerY - gripH * 0.5f),
					end = Offset(startX - handleW * 0.5f, centerY + gripH * 0.5f),
					strokeWidth = gripW,
					cap = StrokeCap.Round,
				)

				drawRoundRect(
					color = endColor,
					topLeft = Offset(endX, 0f),
					size = Size(handleW, size.height),
					cornerRadius = handleRadius,
				)
				drawLine(
					color = OpenMoshColors.Ink,
					start = Offset(endX + handleW * 0.5f, centerY - gripH * 0.5f),
					end = Offset(endX + handleW * 0.5f, centerY + gripH * 0.5f),
					strokeWidth = gripW,
					cap = StrokeCap.Round,
				)
			}
		}

		Spacer(Modifier.height(6.dp))

		Row(
			verticalAlignment = Alignment.CenterVertically,
			horizontalArrangement = Arrangement.SpaceBetween,
			modifier = Modifier.fillMaxWidth(),
		) {
			Text(
				text = formatTrackTime(shownPlayhead),
				color = if (activeTarget == ScrubTarget.PLAYHEAD) OpenMoshColors.Live else OpenMoshColors.TextSecondary,
				style = OpenMoshType.Caption,
			)
			if (trimmed) {
				Row(
					verticalAlignment = Alignment.CenterVertically,
					horizontalArrangement = Arrangement.spacedBy(8.dp),
				) {
					Text(
						text = "${formatTrackTime(shownStart)} - ${formatTrackTime(shownEnd)}",
						color = OpenMoshColors.Live,
						style = OpenMoshType.Caption,
					)
					Text(
						text = "Full song",
						color = OpenMoshColors.TextPrimary,
						style = OpenMoshType.Caption,
						modifier = Modifier
							.clip(CircleShape)
							.background(OpenMoshColors.ControlFill)
							.clickable { onLoopRangeChange(0.0, durationSec, false) }
							.padding(horizontal = 10.dp, vertical = 5.dp),
					)
				}
			} else {
				Text(
					text = "Drag edges to loop",
					color = OpenMoshColors.TextMuted,
					style = OpenMoshType.Caption,
				)
			}
			Text(
				text = formatTrackTime(durationSec),
				color = OpenMoshColors.TextMuted,
				style = OpenMoshType.Caption,
			)
		}
	}
}

private val PLACEHOLDER_WAVEFORM = List(48) { i ->
	0.22f + 0.14f * ((i * 7) % 5) / 4f
}

private fun formatTrackTime(seconds: Double): String {
	val total = seconds.roundToInt().coerceAtLeast(0)
	val mins = total / 60
	val secs = total % 60
	return String.format(Locale.US, "%d:%02d", mins, secs)
}

@Composable
private fun TempoChip(label: String, light: Boolean = false, onClick: () -> Unit) {
	Box(
		contentAlignment = Alignment.Center,
		modifier = Modifier
			.height(40.dp)
			.clip(CircleShape)
			.background(if (light) OpenMoshColors.TextPrimary else OpenMoshColors.ControlFill)
			.clickable(role = Role.Button, onClick = onClick)
			.padding(horizontal = 14.dp),
	) {
		Text(
			text = label,
			style = OpenMoshType.Tab,
			color = if (light) OpenMoshColors.Ink else OpenMoshColors.TextPrimary,
			maxLines = 1,
		)
	}
}

private fun formatBpm(bpm: Double): String {
	val rounded = (bpm * 10.0).roundToInt() / 10.0
	return if (abs(rounded - rounded.roundToInt()) < 0.05) {
		rounded.roundToInt().toString()
	} else {
		String.format(Locale.US, "%.1f", rounded)
	}
}

@Composable
private fun BandMeter(label: String, level: Float, modifier: Modifier = Modifier) {
	Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(4.dp)) {
		Text(
			text = label,
			color = OpenMoshColors.TextMuted,
			style = OpenMoshType.Caption,
		)
		Box(
			modifier = Modifier
				.fillMaxWidth()
				.height(5.dp)
				.clip(CircleShape)
				.background(OpenMoshColors.Sunken),
		) {
			Box(
				modifier = Modifier
					.fillMaxWidth(level.coerceIn(0.02f, 1f))
					.height(5.dp)
					.clip(CircleShape)
					.background(OpenMoshColors.Live),
			)
		}
	}
}
