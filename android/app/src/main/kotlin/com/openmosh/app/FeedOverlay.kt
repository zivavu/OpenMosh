package com.openmosh.app

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.util.Locale

/** Full-screen TikTok-style overlay over the active feed page. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun FeedOverlay(
	activeTab: FeedTab,
	item: FeedItem?,
	chromeVisible: Boolean,
	peekingOriginal: Boolean,
	captureMode: CaptureMode,
	isRecording: Boolean,
	recordingSeconds: Float,
	maxRecordingSeconds: Float,
	captureBusy: Boolean,
	toast: String?,
	onSelectTab: (FeedTab) -> Unit,
	onSelectCaptureMode: (CaptureMode) -> Unit,
	onShutterClick: () -> Unit,
	onEffectChipClick: ((Int) -> Unit)? = null,
	topLeftAction: (@Composable () -> Unit)? = null,
	topRightAction: (@Composable () -> Unit)? = null,
	railContent: (@Composable () -> Unit)? = null,
) {
	Box(Modifier.fillMaxSize()) {
		AnimatedVisibility(
			visible = chromeVisible && !peekingOriginal && !isRecording,
			enter = fadeIn(),
			exit = fadeOut(),
			modifier = Modifier.fillMaxSize(),
		) {
			Box(Modifier.fillMaxSize()) {
				// Top readability scrim
				Box(
					Modifier
						.fillMaxWidth()
						.height(128.dp)
						.align(Alignment.TopCenter)
						.background(
							Brush.verticalGradient(
								listOf(Color(0xA6000000), Color.Transparent),
							),
						),
				)
				// Bottom readability scrim
				Box(
					Modifier
						.fillMaxWidth()
						.height(250.dp)
						.align(Alignment.BottomCenter)
						.background(
							Brush.verticalGradient(
								listOf(Color.Transparent, Color(0xCC000000)),
							),
						),
				)

				// Top bar: balanced 3-slot row so side icons never overlap the centered tabs
				Row(
					verticalAlignment = Alignment.CenterVertically,
					modifier = Modifier
						.fillMaxWidth()
						.align(Alignment.TopCenter)
						.safeDrawingPadding()
						.padding(horizontal = 14.dp, vertical = 10.dp),
				) {
					Box(
						contentAlignment = Alignment.CenterStart,
						modifier = Modifier.weight(1f),
					) {
						if (topLeftAction != null) topLeftAction()
					}
					FeedTabSwitcher(
						activeTab = activeTab,
						onSelectTab = onSelectTab,
					)
					Box(
						contentAlignment = Alignment.CenterEnd,
						modifier = Modifier.weight(1f),
					) {
						if (topRightAction != null) topRightAction()
					}
				}

				// Bottom-left metadata (sits above the shutter bar with clearance from the right rail)
				if (item != null) {
					Column(
						verticalArrangement = Arrangement.spacedBy(8.dp),
						modifier = Modifier
							.align(Alignment.BottomStart)
							.safeDrawingPadding()
							.padding(start = 16.dp, end = 84.dp, bottom = 112.dp),
					) {
						if (item.author != null) {
							Text(
								text = item.author,
								color = OpenMoshColors.TextSecondary,
								fontSize = 13.sp,
								fontWeight = FontWeight.Medium,
								maxLines = 1,
								overflow = TextOverflow.Ellipsis,
							)
						}
						if (item.title != null) {
							Text(
								text = item.title,
								color = OpenMoshColors.TextPrimary,
								fontSize = 19.sp,
								fontWeight = FontWeight.SemiBold,
								maxLines = 1,
								overflow = TextOverflow.Ellipsis,
							)
						}
						FlowRow(
							horizontalArrangement = Arrangement.spacedBy(6.dp),
							verticalArrangement = Arrangement.spacedBy(6.dp),
						) {
							item.links.forEachIndexed { idx, link ->
								if (link.hidden) return@forEachIndexed
								val clickable = onEffectChipClick != null
								Text(
									text = link.effect.name,
									color = OpenMoshColors.TextPrimary,
									fontSize = 12.sp,
									fontWeight = FontWeight.Medium,
									maxLines = 1,
									modifier = Modifier
										.clip(RoundedCornerShape(999.dp))
										.background(OpenMoshColors.PillGlass)
										.border(1.dp, OpenMoshColors.LineStrong, RoundedCornerShape(999.dp))
										.then(
											if (clickable) {
												Modifier.clickable { onEffectChipClick.invoke(idx) }
											} else {
												Modifier
											},
										)
										.padding(horizontal = 10.dp, vertical = 5.dp),
								)
							}
						}
					}
				}

				// Right-side thumb rail
				if (railContent != null) {
					Column(
						horizontalAlignment = Alignment.CenterHorizontally,
						verticalArrangement = Arrangement.spacedBy(12.dp),
						modifier = Modifier
							.align(Alignment.BottomEnd)
							.safeDrawingPadding()
							.padding(end = 14.dp, bottom = 104.dp)
							.animateEnterExit(
								enter = slideInHorizontally { it * 2 },
								exit = slideOutHorizontally { it * 2 },
							),
					) {
						railContent()
					}
				}
			}
		}

		// Bottom-center shutter + Photo/Video switcher (stays visible while recording so user can stop)
		AnimatedVisibility(
			visible = (chromeVisible || isRecording) && !peekingOriginal,
			enter = fadeIn(),
			exit = fadeOut(),
			modifier = Modifier
				.align(Alignment.BottomCenter)
				.safeDrawingPadding()
				.padding(bottom = 12.dp),
		) {
			CaptureShutterBar(
				mode = captureMode,
				isRecording = isRecording,
				progress = (recordingSeconds / maxRecordingSeconds).coerceIn(0f, 1f),
				enabled = item != null && !captureBusy,
				onSelectMode = onSelectCaptureMode,
				onShutterClick = onShutterClick,
			)
		}

		// Live recording timer pill at top-center while recording
		AnimatedVisibility(
			visible = isRecording && !peekingOriginal,
			enter = fadeIn(),
			exit = fadeOut(),
			modifier = Modifier
				.align(Alignment.TopCenter)
				.safeDrawingPadding()
				.padding(top = 14.dp),
		) {
			val secs = recordingSeconds.toInt()
			val label = String.format(Locale.US, "%d:%02d", secs / 60, secs % 60)
			Row(
				verticalAlignment = Alignment.CenterVertically,
				horizontalArrangement = Arrangement.spacedBy(8.dp),
				modifier = Modifier
					.clip(RoundedCornerShape(999.dp))
					.background(OpenMoshColors.Ink.copy(alpha = 0.82f))
					.border(1.dp, OpenMoshColors.Rec.copy(alpha = 0.7f), RoundedCornerShape(999.dp))
					.padding(horizontal = 14.dp, vertical = 7.dp),
			) {
				Box(
					Modifier
						.size(8.dp)
						.clip(CircleShape)
						.background(OpenMoshColors.Rec),
				)
				Text(
					text = label,
					color = OpenMoshColors.TextPrimary,
					fontSize = 14.sp,
					fontWeight = FontWeight.SemiBold,
				)
			}
		}

		// Hold-to-compare original indicator
		AnimatedVisibility(
			visible = peekingOriginal,
			enter = fadeIn(),
			exit = fadeOut(),
			modifier = Modifier
				.align(Alignment.TopCenter)
				.safeDrawingPadding()
				.padding(top = 16.dp),
		) {
			Row(
				verticalAlignment = Alignment.CenterVertically,
				horizontalArrangement = Arrangement.spacedBy(6.dp),
				modifier = Modifier
					.clip(RoundedCornerShape(999.dp))
					.background(OpenMoshColors.ScrimGlass)
					.border(1.dp, OpenMoshColors.LineStrong, RoundedCornerShape(999.dp))
					.padding(horizontal = 12.dp, vertical = 6.dp),
			) {
				Icon(
					imageVector = MoshIcons.Eye,
					contentDescription = null,
					tint = OpenMoshColors.TextPrimary,
					modifier = Modifier.size(16.dp),
				)
				Text(
					text = "Original",
					color = OpenMoshColors.TextPrimary,
					fontSize = 13.sp,
					fontWeight = FontWeight.Medium,
				)
			}
		}

		// Transient status toast pill
		AnimatedVisibility(
			visible = toast != null,
			enter = fadeIn(),
			exit = fadeOut(),
			modifier = Modifier
				.align(Alignment.TopCenter)
				.safeDrawingPadding()
				.padding(top = 64.dp),
		) {
			if (toast != null) {
				Text(
					text = toast,
					color = OpenMoshColors.TextPrimary,
					fontSize = 13.sp,
					fontWeight = FontWeight.Medium,
					modifier = Modifier
						.clip(RoundedCornerShape(999.dp))
						.background(OpenMoshColors.Raised.copy(alpha = 0.94f))
						.border(1.dp, OpenMoshColors.LineStrong, RoundedCornerShape(999.dp))
						.padding(horizontal = 14.dp, vertical = 8.dp),
				)
			}
		}
	}
}

@Composable
private fun CaptureShutterBar(
	mode: CaptureMode,
	isRecording: Boolean,
	progress: Float,
	enabled: Boolean,
	onSelectMode: (CaptureMode) -> Unit,
	onShutterClick: () -> Unit,
) {
	val innerSize by animateDpAsState(
		targetValue = when {
			isRecording -> 24.dp
			mode == CaptureMode.VIDEO -> 46.dp
			else -> 50.dp
		},
		label = "shutterInnerSize",
	)
	val innerCorner by animateDpAsState(
		targetValue = if (isRecording) 6.dp else 25.dp,
		label = "shutterInnerCorner",
	)

	Column(
		horizontalAlignment = Alignment.CenterHorizontally,
		verticalArrangement = Arrangement.spacedBy(8.dp),
	) {
		Box(
			contentAlignment = Alignment.Center,
			modifier = Modifier
				.size(64.dp)
				.clip(CircleShape)
				.clickable(
					enabled = enabled || isRecording,
					interactionSource = remember { MutableInteractionSource() },
					indication = null,
					onClick = onShutterClick,
				),
		) {
			Canvas(Modifier.fillMaxSize()) {
				val stroke = 3.dp.toPx()
				drawCircle(
					color = Color.White.copy(alpha = if (isRecording) 0.35f else 0.88f),
					style = Stroke(width = stroke),
				)
				if (isRecording && progress > 0f) {
					drawArc(
						color = OpenMoshColors.Rec,
						startAngle = -90f,
						sweepAngle = 360f * progress,
						useCenter = false,
						style = Stroke(width = stroke, cap = StrokeCap.Round),
					)
				}
			}
			Box(
				Modifier
					.size(innerSize)
					.clip(RoundedCornerShape(innerCorner))
					.background(
						when {
							isRecording || mode == CaptureMode.VIDEO -> OpenMoshColors.Rec
							else -> Color.White
						},
					),
			)
		}

		if (!isRecording) {
			Row(
				horizontalArrangement = Arrangement.spacedBy(16.dp),
				verticalAlignment = Alignment.CenterVertically,
			) {
				CaptureModeLabel(
					label = "Photo",
					selected = mode == CaptureMode.PHOTO,
					onClick = { onSelectMode(CaptureMode.PHOTO) },
				)
				CaptureModeLabel(
					label = "Video",
					selected = mode == CaptureMode.VIDEO,
					onClick = { onSelectMode(CaptureMode.VIDEO) },
				)
			}
		} else {
			Spacer(Modifier.height(18.dp))
		}
	}
}

@Composable
private fun CaptureModeLabel(
	label: String,
	selected: Boolean,
	onClick: () -> Unit,
) {
	Text(
		text = label,
		color = if (selected) Color.White else Color.White.copy(alpha = 0.55f),
		fontSize = 12.sp,
		fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
		modifier = Modifier
			.clickable(
				interactionSource = remember { MutableInteractionSource() },
				indication = null,
				onClick = onClick,
			)
			.padding(horizontal = 4.dp, vertical = 2.dp),
	)
}

@Composable
private fun FeedTabSwitcher(
	activeTab: FeedTab,
	onSelectTab: (FeedTab) -> Unit,
	modifier: Modifier = Modifier,
) {
	Row(
		horizontalArrangement = Arrangement.spacedBy(18.dp),
		verticalAlignment = Alignment.CenterVertically,
		modifier = modifier,
	) {
		FeedTabButton(
			label = "Random",
			selected = activeTab == FeedTab.RANDOM,
			accent = OpenMoshColors.Mosh,
			onClick = { onSelectTab(FeedTab.RANDOM) },
		)
		FeedTabButton(
			label = "Presets",
			selected = activeTab == FeedTab.PRESETS,
			accent = OpenMoshColors.Live,
			onClick = { onSelectTab(FeedTab.PRESETS) },
		)
	}
}

@Composable
private fun FeedTabButton(
	label: String,
	selected: Boolean,
	accent: Color,
	onClick: () -> Unit,
) {
	Column(
		horizontalAlignment = Alignment.CenterHorizontally,
		modifier = Modifier
			.clickable(
				interactionSource = remember { MutableInteractionSource() },
				indication = null,
				onClick = onClick,
			)
			.padding(horizontal = 4.dp, vertical = 4.dp),
	) {
		Text(
			text = label,
			color = if (selected) Color.White else Color.White.copy(alpha = 0.62f),
			fontSize = 16.sp,
			fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
		)
		Spacer(Modifier.height(4.dp))
		Box(
			Modifier
				.width(22.dp)
				.height(2.5.dp)
				.clip(RoundedCornerShape(999.dp))
				.background(if (selected) accent else Color.Transparent),
		)
	}
}

/** Circular translucent button used on the right-hand feed rail. */
@Composable
fun RailAction(
	icon: ImageVector,
	label: String,
	onClick: () -> Unit,
	tint: Color = OpenMoshColors.TextPrimary,
	activeBorder: Color = OpenMoshColors.LineStrong,
	enabled: Boolean = true,
) {
	Column(
		horizontalAlignment = Alignment.CenterHorizontally,
		verticalArrangement = Arrangement.spacedBy(4.dp),
	) {
		Box(
			contentAlignment = Alignment.Center,
			modifier = Modifier
				.size(46.dp)
				.clip(CircleShape)
				.background(OpenMoshColors.ScrimGlass)
				.border(1.dp, activeBorder, CircleShape)
				.clickable(enabled = enabled, onClick = onClick),
		) {
			Icon(
				imageVector = icon,
				contentDescription = label,
				tint = if (enabled) tint else tint.copy(alpha = 0.4f),
				modifier = Modifier.size(21.dp),
			)
		}
		Text(
			text = label,
			color = OpenMoshColors.TextPrimary.copy(alpha = if (enabled) 0.9f else 0.45f),
			fontSize = 11.sp,
			fontWeight = FontWeight.Medium,
		)
	}
}

/** Compact circular icon button used in the top bar. */
@Composable
fun TopIconButton(
	icon: ImageVector,
	contentDescription: String,
	onClick: () -> Unit,
	tint: Color = OpenMoshColors.TextPrimary,
	active: Boolean = false,
	badge: Int = 0,
) {
	Box {
		Box(
			contentAlignment = Alignment.Center,
			modifier = Modifier
				.size(38.dp)
				.clip(CircleShape)
				.background(OpenMoshColors.ScrimGlass)
				.border(
					width = 1.dp,
					color = if (active) OpenMoshColors.Live else OpenMoshColors.LineStrong,
					shape = CircleShape,
				)
				.clickable(onClick = onClick),
		) {
			Icon(
				imageVector = icon,
				contentDescription = contentDescription,
				tint = tint,
				modifier = Modifier.size(19.dp),
			)
		}
		if (badge > 0) {
			Text(
				text = if (badge > 99) "99" else badge.toString(),
				color = OpenMoshColors.Ink,
				fontSize = 10.sp,
				fontWeight = FontWeight.Bold,
				modifier = Modifier
					.align(Alignment.TopEnd)
					.clip(CircleShape)
					.background(OpenMoshColors.Live)
					.padding(horizontal = 4.dp, vertical = 1.dp),
			)
		}
	}
}
