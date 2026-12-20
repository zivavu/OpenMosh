package com.openmosh.app

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.openmosh.engine.AudioLevels
import com.openmosh.engine.AudioReactiveMode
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
	hasAudioBarsInChain: Boolean,
	readLevels: () -> AudioLevels,
	readBeatPhase: () -> Double?,
	onToggleMic: () -> Unit,
	onPickVideoAudio: () -> Unit,
	onPickAudioFile: () -> Unit,
	onTogglePlayPause: () -> Unit,
	onRestartTrack: () -> Unit,
	onTapTempo: () -> Unit,
	onScaleBpm: (Double) -> Unit,
	onStopAudio: () -> Unit,
	onReactiveModeChange: (AudioReactiveMode) -> Unit,
	onReactiveIntensityChange: (Float) -> Unit,
	onAudioSmoothingChange: (Float) -> Unit,
	onAddAudioBars: () -> Unit,
	onDismiss: () -> Unit,
) {
	val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
	var levels by remember { mutableStateOf(AudioLevels.SILENT) }
	var beatFlash by remember { mutableStateOf(false) }

	LaunchedEffect(sourceState) {
		while (sourceState != AudioSourceState.Off) {
			levels = readLevels()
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
					onTogglePlayPause = onTogglePlayPause,
					onRestartTrack = onRestartTrack,
					onTapTempo = onTapTempo,
					onScaleBpm = onScaleBpm,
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
						AudioReactiveMode.AUTO -> "Split by effect"
						AudioReactiveMode.BASS -> "Kick and bass"
						AudioReactiveMode.FULL -> "Overall loudness"
						AudioReactiveMode.OFF -> "Effects stay steady"
					},
					color = OpenMoshColors.TextSecondary,
					fontSize = 12.sp,
				)
			}

			Spacer(Modifier.height(10.dp))

			Row(
				horizontalArrangement = Arrangement.spacedBy(8.dp),
				modifier = Modifier.fillMaxWidth(),
			) {
				val options = listOf(
					AudioReactiveMode.AUTO to "Auto",
					AudioReactiveMode.BASS to "Bass",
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
							fontSize = 13.sp,
							fontWeight = FontWeight.SemiBold,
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
					label = "Smoothing",
					hint = "Low snaps on hits, high eases in and out",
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
	onTogglePlayPause: () -> Unit,
	onRestartTrack: () -> Unit,
	onTapTempo: () -> Unit,
	onScaleBpm: (Double) -> Unit,
) {
	val bpm = when (sourceState) {
		is AudioSourceState.Track -> sourceState.bpm
		is AudioSourceState.Mic -> sourceState.bpm
		AudioSourceState.Off -> null
	}
	val detectingBpm = sourceState is AudioSourceState.Track && sourceState.detectingBpm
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
					detectingBpm -> "Measuring BPM..."
					bpm != null -> "${formatBpm(bpm)} BPM"
					else -> "Tap to set BPM"
				},
				color = if (bpm != null) OpenMoshColors.TextPrimary else OpenMoshColors.TextSecondary,
				fontSize = 13.sp,
				fontWeight = FontWeight.Medium,
				modifier = Modifier.weight(1f),
			)
			if (bpm != null) {
				TempoChip("÷2", onClick = { onScaleBpm(0.5) })
				TempoChip("×2", onClick = { onScaleBpm(2.0) })
			}
			TempoChip("Tap", highlighted = bpm == null && !detectingBpm, onClick = onTapTempo)
		}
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
