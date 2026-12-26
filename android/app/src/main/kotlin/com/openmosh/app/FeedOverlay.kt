package com.openmosh.app

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import java.util.Locale

/** The camera's side of the feed: what the shutter does, and how a recording is going. */
class CaptureControls(
	val mode: CaptureMode,
	val recording: Boolean,
	val seconds: Float,
	val maxSeconds: Float,
	val enabled: Boolean,
	/** Over a still photo there is nothing left to shoot: the button saves the picture instead. */
	val savesPhoto: Boolean,
	val onMode: (CaptureMode) -> Unit,
	val onShutter: () -> Unit,
)

/** A tool that belongs to the whole picture rather than to the look on it. */
class RailTool(
	val icon: ImageVector,
	val label: String,
	val description: String,
	val tint: Color = OpenMoshColors.TextPrimary,
	val onClick: () -> Unit,
)

/**
 * Everything over the feed. The look's own actions sit by the shutter under the thumb, the
 * picture's tools on the rail, and where to go at the top. [split] follows the swipe.
 */
@Composable
fun FeedOverlay(
	tab: FeedTab,
	item: FeedItem?,
	/** Nothing comes after [item]. */
	last: Boolean,
	saved: Boolean,
	visible: Boolean,
	peeking: Boolean,
	capture: CaptureControls,
	rail: List<RailTool>,
	sourceIcon: ImageVector,
	split: () -> Float,
	toast: String?,
	onTab: (FeedTab) -> Unit,
	onLibrary: () -> Unit,
	onSource: () -> Unit,
	onSave: () -> Unit,
	onTweak: (effect: Int?) -> Unit,
	/** Opens what can be done about [item]; null where it isn't someone else's. */
	onAuthor: (() -> Unit)?,
) {
	Box(Modifier.fillMaxSize()) {
		Fading(visible && !peeking && !capture.recording, Modifier.fillMaxSize()) {
			Box(Modifier.fillMaxSize()) {
				Scrim(Alignment.TopCenter, 160, 0.75f)
				Scrim(Alignment.BottomCenter, 420, 0.88f)
				Row(
					verticalAlignment = Alignment.CenterVertically,
					modifier = Modifier
						.align(Alignment.TopCenter)
						.fillMaxWidth()
						.safeDrawingPadding()
						.padding(horizontal = 6.dp, vertical = 6.dp),
				) {
					BareIconButton(sourceIcon, "Change the picture", onSource)
					Row(Modifier.weight(1f), Arrangement.Center) {
						TabWord("Random", tab == FeedTab.RANDOM, OpenMoshColors.Mosh) { onTab(FeedTab.RANDOM) }
						TabWord("Presets", tab == FeedTab.PRESETS, OpenMoshColors.Live) { onTab(FeedTab.PRESETS) }
					}
					BareIconButton(MoshIcons.Layers, "Saved presets", onLibrary)
				}
				Row(
					verticalAlignment = Alignment.Bottom,
					modifier = Modifier
						.align(Alignment.BottomCenter)
						.fillMaxWidth()
						.safeDrawingPadding()
						.padding(start = 16.dp, end = 10.dp, bottom = 136.dp),
				) {
					Box(Modifier.weight(1f)) {
						if (item != null) LookWords(item, last, split, onTweak, onAuthor)
					}
					Spacer(Modifier.width(12.dp))
					Rail(rail)
				}
			}
		}

		Fading(
			(visible || capture.recording) && !peeking,
			Modifier
				.align(Alignment.BottomCenter)
				.safeDrawingPadding()
				.padding(bottom = 10.dp),
		) {
			BottomBar(item != null, saved, capture, onSave, onTweak = { onTweak(null) })
		}

		Fading(
			capture.recording && !peeking,
			Modifier
				.align(Alignment.TopCenter)
				.safeDrawingPadding()
				.padding(top = 10.dp),
		) {
			RecordingTime(capture.seconds)
		}

		Fading(
			peeking,
			Modifier
				.align(Alignment.TopCenter)
				.safeDrawingPadding()
				.padding(top = 10.dp),
		) {
			StatusPill("Original") {
				Icon(MoshIcons.Eye, contentDescription = null, tint = OpenMoshColors.TextPrimary, modifier = Modifier.size(18.dp))
			}
		}

		Toast(
			toast,
			Modifier
				.align(Alignment.TopCenter)
				.safeDrawingPadding()
				.padding(top = 64.dp),
		)
	}
}

/** What the look is made of. A word opens its effect. */
@Composable
private fun LookWords(item: FeedItem, last: Boolean, split: () -> Float, onTweak: (Int) -> Unit, onAuthor: (() -> Unit)?) {
	Column {
		if (item.title != null) {
			val above = listOfNotNull(item.author, "Last preset".takeIf { last }).joinToString(" · ")
			if (above.isNotEmpty()) {
				Row(
					verticalAlignment = Alignment.CenterVertically,
					horizontalArrangement = Arrangement.spacedBy(4.dp),
					modifier = if (onAuthor == null) {
						Modifier
					} else {
						Modifier
							.clip(RowShape)
							.clickable(onClickLabel = "Report or block", role = Role.Button, onClick = onAuthor)
							.heightIn(min = 40.dp)
					},
				) {
					val color = OpenMoshColors.TextPrimary.copy(alpha = 0.85f)
					Text(above, style = OpenMoshType.Tab.overPicture(), color = color, maxLines = 1)
					if (onAuthor != null) Icon(MoshIcons.ChevronRight, contentDescription = null, tint = color, modifier = Modifier.size(16.dp))
				}
			}
			SplitText(item.title, OpenMoshType.Title.overPicture(), split)
		}
		FlowRow(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
			item.links.forEachIndexed { index, link ->
				if (link.hidden) return@forEachIndexed
				val word = Modifier
					.clickable(
						interactionSource = null,
						indication = null,
						onClickLabel = "Tweak",
						role = Role.Button,
					) { onTweak(index) }
				if (item.title == null) {
					SplitText(link.effect.name, WordStyle, split, word.padding(vertical = 6.dp))
				} else {
					Text(
						text = link.effect.name,
						style = OpenMoshType.Label.overPicture(),
						color = OpenMoshColors.TextPrimary,
						maxLines = 1,
						modifier = word.padding(vertical = 8.dp),
					)
				}
			}
		}
	}
}

@Composable
private fun Rail(tools: List<RailTool>) {
	Column(
		Modifier
			.clip(RailShape)
			.background(OpenMoshColors.Surface.copy(alpha = 0.82f))
			.padding(vertical = 4.dp),
	) {
		for (tool in tools) {
			Column(
				horizontalAlignment = Alignment.CenterHorizontally,
				verticalArrangement = Arrangement.spacedBy(3.dp, Alignment.CenterVertically),
				modifier = Modifier
					.width(60.dp)
					.heightIn(min = 58.dp)
					.clickable(onClickLabel = tool.description, role = Role.Button, onClick = tool.onClick),
			) {
				Icon(tool.icon, contentDescription = null, tint = tool.tint, modifier = Modifier.size(22.dp))
				Text(tool.label, style = OpenMoshType.Caption, color = tool.tint, maxLines = 1)
			}
		}
	}
}

@Composable
private fun BottomBar(
	hasLook: Boolean,
	saved: Boolean,
	capture: CaptureControls,
	onSave: () -> Unit,
	onTweak: () -> Unit,
) {
	Column(horizontalAlignment = Alignment.CenterHorizontally) {
		Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
			Box(contentAlignment = Alignment.Center, modifier = Modifier.weight(1f)) {
				if (!capture.recording) {
					LookAction(
						icon = if (saved) MoshIcons.BookmarkFilled else MoshIcons.Bookmark,
						label = if (saved) "Preset saved" else "Save preset",
						tint = if (saved) OpenMoshColors.Live else Color.White,
						enabled = hasLook,
						onClick = onSave,
					)
				}
			}
			Box(contentAlignment = Alignment.Center, modifier = Modifier.height(ShutterSize)) {
				if (capture.savesPhoto) {
					CommitPill(
						"Save photo",
						capture.onShutter,
						Modifier.height(52.dp),
						enabled = hasLook && capture.enabled,
						icon = MoshIcons.Download,
					)
				} else {
					Shutter(
						mode = capture.mode,
						enabled = hasLook && capture.enabled,
						onClick = capture.onShutter,
						recording = capture.recording,
						progress = { (capture.seconds / capture.maxSeconds).coerceIn(0f, 1f) },
					)
				}
			}
			Box(contentAlignment = Alignment.Center, modifier = Modifier.weight(1f)) {
				if (!capture.recording) {
					LookAction(MoshIcons.Sliders, "Tweak", Color.White, hasLook, onTweak)
				}
			}
		}
		Row(Modifier.height(44.dp)) {
			if (!capture.recording) {
				ModeWord("Photo", capture.mode == CaptureMode.PHOTO) { capture.onMode(CaptureMode.PHOTO) }
				ModeWord("Video", capture.mode == CaptureMode.VIDEO) { capture.onMode(CaptureMode.VIDEO) }
			}
		}
	}
}

@Composable
private fun LookAction(icon: ImageVector, label: String, tint: Color, enabled: Boolean, onClick: () -> Unit) {
	Column(
		horizontalAlignment = Alignment.CenterHorizontally,
		verticalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterVertically),
		modifier = Modifier
			.size(width = 104.dp, height = 68.dp)
			.clip(RowShape)
			.clickable(enabled = enabled, role = Role.Button, onClick = onClick)
			.alpha(if (enabled) 1f else 0.38f),
	) {
		Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(26.dp))
		Text(label, style = OpenMoshType.Tab, color = tint, maxLines = 1)
	}
}

@Composable
fun ModeWord(label: String, on: Boolean, onClick: () -> Unit) {
	Box(
		contentAlignment = Alignment.Center,
		modifier = Modifier
			.height(44.dp)
			.widthIn(min = 64.dp)
			.selectable(on, interactionSource = null, indication = null, role = Role.Tab, onClick = onClick),
	) {
		Text(label, style = OpenMoshType.Tab, color = Color.White.copy(alpha = if (on) 1f else 0.55f), maxLines = 1)
	}
}

@Composable
private fun TabWord(label: String, on: Boolean, accent: Color, onClick: () -> Unit) {
	Box(
		contentAlignment = Alignment.Center,
		modifier = Modifier
			.height(48.dp)
			.selectable(on, interactionSource = null, indication = null, role = Role.Tab, onClick = onClick)
			.padding(horizontal = 8.dp),
	) {
		Text(label, style = WordStyle, color = Color.White.copy(alpha = if (on) 1f else 0.6f), maxLines = 1)
		if (on) {
			Box(
				Modifier
					.align(Alignment.BottomCenter)
					.padding(bottom = 5.dp)
					.size(width = 20.dp, height = 3.dp)
					.background(accent, RoundedCornerShape(2.dp)),
			)
		}
	}
}

@Composable
private fun RecordingTime(seconds: Float) {
	Row(
		verticalAlignment = Alignment.CenterVertically,
		horizontalArrangement = Arrangement.spacedBy(9.dp),
		modifier = Modifier
			.background(OpenMoshColors.Surface.copy(alpha = 0.92f), CircleShape)
			.height(40.dp)
			.padding(horizontal = 16.dp),
	) {
		Box(Modifier.size(9.dp).background(OpenMoshColors.Rec, CircleShape))
		val whole = seconds.toInt()
		Text(
			text = String.format(Locale.US, "%d:%02d", whole / 60, whole % 60),
			style = OpenMoshType.Value,
			color = OpenMoshColors.TextPrimary,
		)
	}
}

/** What a double tap just did to the look: [saved] it, or let it go. */
class SaveBurst(val saved: Boolean)

/** The bookmark a double tap leaves on the picture for a moment, hollow when it unsaves. */
@Composable
fun SaveBurst(burst: SaveBurst?, modifier: Modifier) {
	val last = remember { arrayOf(burst) }
	if (burst != null) last[0] = burst
	AnimatedVisibility(
		visible = burst != null,
		enter = scaleIn(initialScale = 0.6f) + fadeIn(),
		exit = scaleOut(targetScale = 1.2f) + fadeOut(),
		modifier = modifier,
	) {
		val saved = last[0]?.saved == true
		Box(contentAlignment = Alignment.Center) {
			val front = if (saved) OpenMoshColors.Live else OpenMoshColors.TextPrimary
			for ((color, shift) in listOf(OpenMoshColors.Rec to -6, OpenMoshColors.Mosh to 6, front to 0)) {
				Icon(
					imageVector = if (saved) MoshIcons.BookmarkFilled else MoshIcons.Bookmark,
					contentDescription = null,
					tint = color,
					modifier = Modifier
						.offset(x = shift.dp)
						.size(84.dp),
				)
			}
		}
	}
}

@Composable
private fun Fading(visible: Boolean, modifier: Modifier, content: @Composable () -> Unit) =
	AnimatedVisibility(visible, enter = fadeIn(), exit = fadeOut(), modifier = modifier) { content() }

private fun TextStyle.overPicture() = copy(shadow = PictureShadow)

private val PictureShadow = Shadow(Color(0x99000000), blurRadius = 14f)
private val WordStyle = OpenMoshType.EffectName.copy(shadow = PictureShadow).let { it.copy(fontSize = it.fontSize * 1.12f) }
private val RailShape = RoundedCornerShape(22.dp)
