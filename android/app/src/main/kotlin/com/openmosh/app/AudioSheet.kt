package com.openmosh.app

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.font.FontWeight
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

/** Bottom sheet for choosing live mic or track audio and tuning audio reactivity. */
@OptIn(ExperimentalMaterial3Api::class)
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
	val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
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

	ModalBottomSheet(
		onDismissRequest = onDismiss,
		sheetState = sheetState,
		containerColor = OpenMoshColors.Surface,
	) {
		Column(
			modifier = Modifier
				.fillMaxWidth()
				.verticalScroll(rememberScrollState())
				.padding(horizontal = 16.dp)
				.padding(bottom = 28.dp),
		) {
			Row(
				verticalAlignment = Alignment.CenterVertically,
				horizontalArrangement = Arrangement.SpaceBetween,
				modifier = Modifier.fillMaxWidth(),
			) {
				Text(
					text = "Audio",
					color = OpenMoshColors.TextPrimary,
					fontSize = 18.sp,
					fontWeight = FontWeight.SemiBold,
				)
				if (sourceState != AudioSourceState.Off) {
					Text(
						text = "Turn off",
						color = OpenMoshColors.TextSecondary,
						fontSize = 13.sp,
						fontWeight = FontWeight.Medium,
						modifier = Modifier
							.clip(RoundedCornerShape(999.dp))
							.background(OpenMoshColors.Raised)
							.border(1.dp, OpenMoshColors.LineStrong, RoundedCornerShape(999.dp))
							.clickable(onClick = onStopAudio)
							.padding(horizontal = 12.dp, vertical = 6.dp),
					)
				}
			}

			Spacer(Modifier.height(12.dp))

			if (loadingKind != null) {
				LinearProgressIndicator(
					color = OpenMoshColors.Live,
					trackColor = OpenMoshColors.Sunken,
					modifier = Modifier
						.fillMaxWidth()
						.height(3.dp)
						.clip(RoundedCornerShape(999.dp)),
				)
				Spacer(Modifier.height(12.dp))
			}

			if (sourceState != AudioSourceState.Off) {
				ActiveAudioCard(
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
				Spacer(Modifier.height(12.dp))
			}

			val loading = loadingKind != null
			Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
				AudioSourceRow(
					icon = MoshIcons.Mic,
					title = if (sourceState is AudioSourceState.Mic) "Microphone is live" else "Live microphone",
					subtitle = "React to room sound and record it into videos",
					active = sourceState is AudioSourceState.Mic,
					enabled = !loading,
					onClick = onToggleMic,
				)
				AudioSourceRow(
					icon = MoshIcons.VideoClip,
					title = if (loadingKind == LoadingAudioKind.VIDEO) "Extracting audio..." else "Sound from a video",
					subtitle = "Pull the audio track from any video in your gallery",
					active = sourceState is AudioSourceState.Track && sourceState.fromVideo,
					loading = loadingKind == LoadingAudioKind.VIDEO,
					enabled = !loading,
					onClick = onPickVideoAudio,
				)
				AudioSourceRow(
					icon = MoshIcons.Music,
					title = if (loadingKind == LoadingAudioKind.FILE) "Loading audio..." else "Audio file",
					subtitle = "Pick an MP3, WAV, or M4A from your phone",
					active = sourceState is AudioSourceState.Track && !sourceState.fromVideo,
					loading = loadingKind == LoadingAudioKind.FILE,
					enabled = !loading,
					onClick = onPickAudioFile,
				)
			}

			Spacer(Modifier.height(16.dp))
			HorizontalDivider(color = OpenMoshColors.Line)
			Spacer(Modifier.height(14.dp))

			val activeBpm = when (sourceState) {
				is AudioSourceState.Track -> sourceState.bpm
				is AudioSourceState.Mic -> sourceState.bpm
				AudioSourceState.Off -> null
			}
			Row(
				verticalAlignment = Alignment.CenterVertically,
				horizontalArrangement = Arrangement.SpaceBetween,
				modifier = Modifier.fillMaxWidth(),
			) {
				Text(
					text = "React to audio",
					color = OpenMoshColors.TextPrimary,
					fontSize = 14.sp,
					fontWeight = FontWeight.SemiBold,
				)
				Text(
					text = when (reactiveMode) {
						AudioReactiveMode.AUTO -> "Split by frequency"
						AudioReactiveMode.BASS -> "Kicks and low end"
						AudioReactiveMode.BEAT -> if (activeBpm != null) "Pulses on the BPM" else "Pulses on BPM (set BPM)"
						AudioReactiveMode.FULL -> "Overall volume"
						AudioReactiveMode.OFF -> "Effects stay steady"
					},
					color = OpenMoshColors.TextSecondary,
					fontSize = 12.sp,
				)
			}

			Spacer(Modifier.height(10.dp))

			Row(
				horizontalArrangement = Arrangement.spacedBy(6.dp),
				modifier = Modifier.fillMaxWidth(),
			) {
				val options = listOf(
					AudioReactiveMode.AUTO to "Auto",
					AudioReactiveMode.BASS to "Bass",
					AudioReactiveMode.BEAT to "Beat",
					AudioReactiveMode.FULL to "Full",
					AudioReactiveMode.OFF to "Off",
				)
				for ((mode, label) in options) {
					val selected = reactiveMode == mode
					Box(
						contentAlignment = Alignment.Center,
						modifier = Modifier
							.weight(1f)
							.height(36.dp)
							.clip(RoundedCornerShape(999.dp))
							.background(if (selected) OpenMoshColors.Live else OpenMoshColors.Raised)
							.border(
								width = 1.dp,
								color = if (selected) OpenMoshColors.Live else OpenMoshColors.Line,
								shape = RoundedCornerShape(999.dp),
							)
							.clickable { onReactiveModeChange(mode) },
					) {
						Text(
							text = label,
							color = if (selected) OpenMoshColors.Ink else OpenMoshColors.TextPrimary,
							fontSize = 12.sp,
							fontWeight = FontWeight.SemiBold,
							maxLines = 1,
						)
					}
				}
			}

			if (reactiveMode != AudioReactiveMode.OFF) {
				Spacer(Modifier.height(12.dp))
				ReactiveSliderRow(
					label = "Strength",
					value = reactiveIntensity,
					valueRange = 0.1f..1f,
					onValueChange = onReactiveIntensityChange,
				)
				Spacer(Modifier.height(6.dp))
				ReactiveSliderRow(
					label = "Punch",
					hint = "Low follows loudness, high isolates kicks and hits",
					value = audioPunch,
					valueRange = 0f..1f,
					onValueChange = onAudioPunchChange,
				)
				Spacer(Modifier.height(6.dp))
				ReactiveSliderRow(
					label = "Smoothing",
					hint = "Low reacts fast, high glides smoothly",
					value = audioSmoothing,
					valueRange = 0f..1f,
					onValueChange = onAudioSmoothingChange,
				)
			}

			Spacer(Modifier.height(8.dp))

			Row(
				verticalAlignment = Alignment.CenterVertically,
				horizontalArrangement = Arrangement.Center,
				modifier = Modifier
					.fillMaxWidth()
					.height(44.dp)
					.clip(RoundedCornerShape(12.dp))
					.background(if (hasAudioBarsInChain) OpenMoshColors.LiveDim.copy(alpha = 0.4f) else OpenMoshColors.Raised)
					.border(
						width = 1.dp,
						color = if (hasAudioBarsInChain) OpenMoshColors.Live else OpenMoshColors.LineStrong,
						shape = RoundedCornerShape(12.dp),
					)
					.clickable(enabled = !hasAudioBarsInChain, onClick = onAddAudioBars),
			) {
				Icon(
					imageVector = if (hasAudioBarsInChain) MoshIcons.Check else MoshIcons.AudioBars,
					contentDescription = null,
					tint = if (hasAudioBarsInChain) OpenMoshColors.Live else OpenMoshColors.TextPrimary,
					modifier = Modifier.size(18.dp),
				)
				Spacer(Modifier.width(8.dp))
				Text(
					text = if (hasAudioBarsInChain) "Audio Bars in this look" else "Add Audio Bars to this look",
					color = if (hasAudioBarsInChain) OpenMoshColors.Live else OpenMoshColors.TextPrimary,
					fontSize = 14.sp,
					fontWeight = FontWeight.Medium,
				)
			}
		}
	}
}

@Composable
private fun ReactiveSliderRow(
	label: String,
	value: Float,
	valueRange: ClosedFloatingPointRange<Float>,
	onValueChange: (Float) -> Unit,
	hint: String? = null,
) {
	Row(
		verticalAlignment = Alignment.CenterVertically,
		horizontalArrangement = Arrangement.SpaceBetween,
		modifier = Modifier.fillMaxWidth(),
	) {
		Text(
			text = label,
			color = OpenMoshColors.TextSecondary,
			fontSize = 13.sp,
		)
		Text(
			text = "${(value * 100f).roundToInt()}%",
			color = OpenMoshColors.TextPrimary,
			fontSize = 13.sp,
			fontWeight = FontWeight.Medium,
		)
	}
	if (hint != null) {
		Text(
			text = hint,
			color = OpenMoshColors.TextMuted,
			fontSize = 11.sp,
		)
	}
	Slider(
		value = value,
		onValueChange = onValueChange,
		valueRange = valueRange,
		colors = SliderDefaults.colors(
			thumbColor = OpenMoshColors.Live,
			activeTrackColor = OpenMoshColors.Live,
			inactiveTrackColor = OpenMoshColors.LineStrong,
		),
	)
}

@Composable
private fun ActiveAudioCard(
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
	val bpm = when (sourceState) {
		is AudioSourceState.Track -> sourceState.bpm
		is AudioSourceState.Mic -> sourceState.bpm
		AudioSourceState.Off -> null
	}
	val detectingBpm = when (sourceState) {
		is AudioSourceState.Track -> sourceState.detectingBpm
		is AudioSourceState.Mic -> sourceState.scanningBpm
		AudioSourceState.Off -> false
	}
	Column(
		modifier = Modifier
			.fillMaxWidth()
			.clip(RoundedCornerShape(14.dp))
			.background(OpenMoshColors.Raised)
			.border(1.dp, OpenMoshColors.Live.copy(alpha = 0.55f), RoundedCornerShape(14.dp))
			.padding(14.dp),
	) {
		Row(
			verticalAlignment = Alignment.CenterVertically,
			modifier = Modifier.fillMaxWidth(),
		) {
			Box(
				modifier = Modifier
					.size(9.dp)
					.clip(CircleShape)
					.background(
						if (sourceState is AudioSourceState.Track && !sourceState.playing) {
							OpenMoshColors.TextMuted
						} else {
							OpenMoshColors.Live
						},
					),
			)
			Spacer(Modifier.width(10.dp))
			Column(Modifier.weight(1f)) {
				Text(
					text = when (sourceState) {
						is AudioSourceState.Mic -> "Microphone"
						is AudioSourceState.Track -> sourceState.title
						AudioSourceState.Off -> ""
					},
					color = OpenMoshColors.TextPrimary,
					fontSize = 15.sp,
					fontWeight = FontWeight.SemiBold,
					maxLines = 1,
					overflow = TextOverflow.Ellipsis,
				)
				Text(
					text = when (sourceState) {
						is AudioSourceState.Mic -> "Live input"
						is AudioSourceState.Track -> if (sourceState.fromVideo) "From video · Looping" else "Audio file · Looping"
						AudioSourceState.Off -> ""
					},
					color = OpenMoshColors.TextSecondary,
					fontSize = 12.sp,
				)
			}
			if (sourceState is AudioSourceState.Track) {
				SmallRoundIconButton(
					icon = MoshIcons.Replay,
					contentDescription = "Restart track",
					onClick = onRestartTrack,
				)
				Spacer(Modifier.width(8.dp))
				SmallRoundIconButton(
					icon = if (sourceState.playing) MoshIcons.Pause else MoshIcons.Play,
					contentDescription = if (sourceState.playing) "Pause" else "Play",
					highlighted = sourceState.playing,
					onClick = onTogglePlayPause,
				)
			}
		}

		if (sourceState is AudioSourceState.Track && sourceState.durationSec > 0.0) {
			Spacer(Modifier.height(12.dp))
			TrackWaveformScrubber(
				durationSec = sourceState.durationSec,
				currentTimeSec = trackTimeSec,
				loopStartSec = sourceState.loopStartSec,
				loopEndSec = sourceState.loopEndSec,
				waveform = sourceState.waveform,
				onSeek = onSeekTrack,
				onLoopRangeChange = onLoopRangeChange,
			)
		}

		Spacer(Modifier.height(12.dp))

		Row(
			horizontalArrangement = Arrangement.spacedBy(8.dp),
			modifier = Modifier.fillMaxWidth(),
		) {
			BandMeter("Bass", levels.bass, Modifier.weight(1f))
			BandMeter("Mid", levels.mid, Modifier.weight(1f))
			BandMeter("High", levels.high, Modifier.weight(1f))
		}

		Spacer(Modifier.height(12.dp))
		HorizontalDivider(color = OpenMoshColors.Line)
		Spacer(Modifier.height(10.dp))

		Row(
			verticalAlignment = Alignment.CenterVertically,
			horizontalArrangement = Arrangement.spacedBy(8.dp),
			modifier = Modifier.fillMaxWidth(),
		) {
			Box(
				modifier = Modifier
					.size(8.dp)
					.clip(CircleShape)
					.background(
						when {
							beatFlash -> OpenMoshColors.Live
							bpm != null -> OpenMoshColors.LiveDim
							else -> OpenMoshColors.TextMuted.copy(alpha = 0.4f)
						},
					),
			)
			Text(
				text = when {
					sourceState is AudioSourceState.Mic && sourceState.scanningBpm -> "Listening for beat..."
					detectingBpm -> "Measuring BPM..."
					bpm != null -> "${formatBpm(bpm)} BPM"
					sourceState is AudioSourceState.Mic && sourceState.scanFailed -> "No steady beat found"
					sourceState is AudioSourceState.Mic -> "No BPM set"
					else -> "Tap to set BPM"
				},
				color = if (bpm != null || detectingBpm) OpenMoshColors.TextPrimary else OpenMoshColors.TextSecondary,
				fontSize = 13.sp,
				fontWeight = FontWeight.Medium,
				modifier = Modifier.weight(1f),
			)
			if (bpm != null && !detectingBpm) {
				TempoChip("÷2", onClick = { onScaleBpm(0.5) })
				TempoChip("×2", onClick = { onScaleBpm(2.0) })
			}
			if (sourceState is AudioSourceState.Track) {
				TempoChip("Tap", highlighted = bpm == null && !detectingBpm, onClick = onTapTempo)
			}
		}

		if (sourceState is AudioSourceState.Mic) {
			if (sourceState.scanningBpm) {
				Spacer(Modifier.height(8.dp))
				LinearProgressIndicator(
					progress = { sourceState.scanProgress },
					color = OpenMoshColors.Live,
					trackColor = OpenMoshColors.Sunken,
					modifier = Modifier
						.fillMaxWidth()
						.height(3.dp)
						.clip(RoundedCornerShape(999.dp)),
				)
			} else if (sourceState.scanFailed && bpm != null) {
				Spacer(Modifier.height(4.dp))
				Text(
					text = "No steady beat found, kept previous BPM",
					color = OpenMoshColors.TextMuted,
					fontSize = 11.sp,
				)
			}
			Spacer(Modifier.height(10.dp))
			Row(
				horizontalArrangement = Arrangement.spacedBy(8.dp),
				modifier = Modifier.fillMaxWidth(),
			) {
				TempoActionButton(
					label = if (sourceState.scanningBpm) "Cancel" else "Detect BPM",
					highlighted = !sourceState.scanningBpm && bpm == null,
					onClick = if (sourceState.scanningBpm) onCancelMicBpmScan else onStartMicBpmScan,
					modifier = Modifier.weight(1f),
				)
				TempoActionButton(
					label = "Tap tempo",
					highlighted = false,
					onClick = onTapTempo,
					modifier = Modifier.weight(1f),
				)
			}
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
				.border(1.dp, OpenMoshColors.Line, RoundedCornerShape(10.dp))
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
				fontSize = 11.sp,
				fontWeight = FontWeight.Medium,
			)
			if (trimmed) {
				Row(
					verticalAlignment = Alignment.CenterVertically,
					horizontalArrangement = Arrangement.spacedBy(8.dp),
				) {
					Text(
						text = "${formatTrackTime(shownStart)} - ${formatTrackTime(shownEnd)}",
						color = OpenMoshColors.Live,
						fontSize = 11.sp,
						fontWeight = FontWeight.Medium,
					)
					Text(
						text = "Full song",
						color = OpenMoshColors.TextPrimary,
						fontSize = 11.sp,
						fontWeight = FontWeight.SemiBold,
						modifier = Modifier
							.clip(RoundedCornerShape(999.dp))
							.background(OpenMoshColors.Surface)
							.border(1.dp, OpenMoshColors.LineStrong, RoundedCornerShape(999.dp))
							.clickable { onLoopRangeChange(0.0, durationSec, false) }
							.padding(horizontal = 8.dp, vertical = 2.dp),
					)
				}
			} else {
				Text(
					text = "Drag edges to loop",
					color = OpenMoshColors.TextMuted,
					fontSize = 11.sp,
				)
			}
			Text(
				text = formatTrackTime(durationSec),
				color = OpenMoshColors.TextMuted,
				fontSize = 11.sp,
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
private fun TempoActionButton(
	label: String,
	highlighted: Boolean,
	onClick: () -> Unit,
	modifier: Modifier = Modifier,
) {
	Box(
		contentAlignment = Alignment.Center,
		modifier = modifier
			.height(34.dp)
			.clip(RoundedCornerShape(999.dp))
			.background(if (highlighted) OpenMoshColors.Live else OpenMoshColors.Surface)
			.border(
				1.dp,
				if (highlighted) OpenMoshColors.Live else OpenMoshColors.LineStrong,
				RoundedCornerShape(999.dp),
			)
			.clickable(onClick = onClick),
	) {
		Text(
			text = label,
			color = if (highlighted) OpenMoshColors.Ink else OpenMoshColors.TextPrimary,
			fontSize = 12.sp,
			fontWeight = FontWeight.SemiBold,
			maxLines = 1,
		)
	}
}

@Composable
private fun TempoChip(label: String, highlighted: Boolean = false, onClick: () -> Unit) {
	Text(
		text = label,
		color = if (highlighted) OpenMoshColors.Ink else OpenMoshColors.TextPrimary,
		fontSize = 12.sp,
		fontWeight = FontWeight.SemiBold,
		modifier = Modifier
			.clip(RoundedCornerShape(999.dp))
			.background(if (highlighted) OpenMoshColors.Live else OpenMoshColors.Surface)
			.border(1.dp, if (highlighted) OpenMoshColors.Live else OpenMoshColors.LineStrong, RoundedCornerShape(999.dp))
			.clickable(onClick = onClick)
			.padding(horizontal = 11.dp, vertical = 5.dp),
	)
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
			fontSize = 11.sp,
		)
		Box(
			modifier = Modifier
				.fillMaxWidth()
				.height(5.dp)
				.clip(RoundedCornerShape(999.dp))
				.background(OpenMoshColors.Sunken),
		) {
			Box(
				modifier = Modifier
					.fillMaxWidth(level.coerceIn(0.02f, 1f))
					.height(5.dp)
					.clip(RoundedCornerShape(999.dp))
					.background(OpenMoshColors.Live),
			)
		}
	}
}

@Composable
private fun SmallRoundIconButton(
	icon: ImageVector,
	contentDescription: String,
	highlighted: Boolean = false,
	onClick: () -> Unit,
) {
	Box(
		contentAlignment = Alignment.Center,
		modifier = Modifier
			.size(36.dp)
			.clip(CircleShape)
			.background(if (highlighted) OpenMoshColors.Live else OpenMoshColors.Surface)
			.border(1.dp, if (highlighted) OpenMoshColors.Live else OpenMoshColors.LineStrong, CircleShape)
			.clickable(onClick = onClick),
	) {
		Icon(
			imageVector = icon,
			contentDescription = contentDescription,
			tint = if (highlighted) OpenMoshColors.Ink else OpenMoshColors.TextPrimary,
			modifier = Modifier.size(18.dp),
		)
	}
}

@Composable
private fun AudioSourceRow(
	icon: ImageVector,
	title: String,
	subtitle: String,
	active: Boolean,
	loading: Boolean = false,
	enabled: Boolean,
	onClick: () -> Unit,
) {
	Row(
		verticalAlignment = Alignment.CenterVertically,
		modifier = Modifier
			.fillMaxWidth()
			.clip(RoundedCornerShape(14.dp))
			.background(if (active || loading) OpenMoshColors.LiveDim.copy(alpha = 0.35f) else OpenMoshColors.Raised)
			.border(
				width = 1.dp,
				color = if (active || loading) OpenMoshColors.Live else OpenMoshColors.Line,
				shape = RoundedCornerShape(14.dp),
			)
			.clickable(enabled = enabled, onClick = onClick)
			.padding(horizontal = 14.dp, vertical = 12.dp),
	) {
		Box(
			contentAlignment = Alignment.Center,
			modifier = Modifier
				.size(38.dp)
				.clip(CircleShape)
				.background(if (active && !loading) OpenMoshColors.Live else OpenMoshColors.Surface),
		) {
			if (loading) {
				CircularProgressIndicator(
					color = OpenMoshColors.Live,
					strokeWidth = 2.2.dp,
					modifier = Modifier.size(19.dp),
				)
			} else {
				Icon(
					imageVector = icon,
					contentDescription = null,
					tint = if (active) OpenMoshColors.Ink else OpenMoshColors.TextPrimary,
					modifier = Modifier.size(19.dp),
				)
			}
		}
		Spacer(Modifier.width(12.dp))
		Column(Modifier.weight(1f)) {
			Text(
				text = title,
				color = OpenMoshColors.TextPrimary,
				fontSize = 15.sp,
				fontWeight = FontWeight.Medium,
			)
			Text(
				text = subtitle,
				color = OpenMoshColors.TextSecondary,
				fontSize = 12.sp,
			)
		}
	}
}
