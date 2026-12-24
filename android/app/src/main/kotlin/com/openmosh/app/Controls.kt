package com.openmosh.app

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import kotlin.math.abs

val RowShape = RoundedCornerShape(14.dp)
val PanelShape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp)
val ChipPadding = 12.dp

@Composable
fun BareIconButton(
	icon: ImageVector,
	description: String,
	onClick: () -> Unit,
	tint: Color = OpenMoshColors.TextPrimary,
	enabled: Boolean = true,
) {
	Box(
		contentAlignment = Alignment.Center,
		modifier = Modifier
			.size(48.dp)
			.clip(CircleShape)
			.clickable(enabled = enabled, role = Role.Button, onClick = onClick)
			.alpha(if (enabled) 1f else 0.38f),
	) {
		Icon(icon, contentDescription = description, tint = tint, modifier = Modifier.size(22.dp))
	}
}

/** The light pill that keeps the work: Done, Add, Save. */
@Composable
fun CommitPill(
	label: String,
	onClick: () -> Unit,
	modifier: Modifier = Modifier,
	enabled: Boolean = true,
	icon: ImageVector? = null,
) =
	Pill(
		label = label,
		onClick = onClick,
		fill = if (enabled) OpenMoshColors.TextPrimary else OpenMoshColors.ControlFill,
		color = if (enabled) OpenMoshColors.Ink else OpenMoshColors.TextSecondary,
		enabled = enabled,
		modifier = modifier,
		icon = icon,
	)

@Composable
fun QuietPill(label: String, onClick: () -> Unit, modifier: Modifier = Modifier, icon: ImageVector? = null) =
	Pill(label, onClick, OpenMoshColors.Control, OpenMoshColors.TextPrimary, modifier, icon = icon)

@Composable
private fun Pill(
	label: String,
	onClick: () -> Unit,
	fill: Color,
	color: Color,
	modifier: Modifier,
	enabled: Boolean = true,
	icon: ImageVector? = null,
) {
	Row(
		verticalAlignment = Alignment.CenterVertically,
		horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
		modifier = modifier
			.height(44.dp)
			.clip(CircleShape)
			.background(fill)
			.clickable(enabled = enabled, role = Role.Button, onClick = onClick)
			.padding(horizontal = 20.dp),
	) {
		if (icon != null) Icon(icon, contentDescription = null, tint = color, modifier = Modifier.size(18.dp))
		Text(label, style = OpenMoshType.Label, color = color, maxLines = 1)
	}
}

/** One of a few options side by side; the one in use is light. */
@Composable
fun OptionChip(label: String, on: Boolean, modifier: Modifier = Modifier, onClick: () -> Unit) {
	Box(
		contentAlignment = Alignment.Center,
		modifier = modifier
			.height(44.dp)
			.selectable(on, interactionSource = null, indication = null, role = Role.RadioButton, onClick = onClick),
	) {
		Box(
			contentAlignment = Alignment.Center,
			modifier = Modifier
				.height(36.dp)
				.background(if (on) OpenMoshColors.TextPrimary else Color.Transparent, RoundedCornerShape(10.dp))
				.padding(horizontal = ChipPadding),
		) {
			Text(
				text = label,
				style = OpenMoshType.Label,
				color = if (on) OpenMoshColors.Ink else OpenMoshColors.TextPrimary.copy(alpha = 0.8f),
				maxLines = 1,
			)
		}
	}
}

/** A row that does one thing. [on] marks the choice in use; [busy] stands in for its icon. */
@Composable
fun ActionRow(
	icon: ImageVector,
	name: String,
	onClick: () -> Unit,
	modifier: Modifier = Modifier,
	note: String? = null,
	on: Boolean = false,
	enabled: Boolean = true,
	busy: Boolean = false,
	trailing: @Composable (RowScope.() -> Unit)? = null,
) {
	Row(
		verticalAlignment = Alignment.CenterVertically,
		horizontalArrangement = Arrangement.spacedBy(14.dp),
		modifier = modifier
			.fillMaxWidth()
			.clip(RowShape)
			.background(OpenMoshColors.Control)
			.clickable(enabled = enabled, role = Role.Button, onClick = onClick)
			.heightIn(min = 60.dp)
			.padding(start = 18.dp, end = 12.dp, top = 10.dp, bottom = 10.dp),
	) {
		val tint = if (on) OpenMoshColors.Live else OpenMoshColors.TextPrimary
		if (busy) {
			Spinner(22)
		} else {
			Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(22.dp))
		}
		Column(Modifier.weight(1f)) {
			Text(name, style = OpenMoshType.EffectName, color = tint, maxLines = 1, overflow = TextOverflow.Ellipsis)
			if (note != null) Text(note, style = OpenMoshType.Caption, color = OpenMoshColors.TextSecondary)
		}
		trailing?.invoke(this)
	}
}

@Composable
fun Spinner(size: Int) =
	CircularProgressIndicator(color = OpenMoshColors.Live, strokeWidth = 2.dp, modifier = Modifier.size(size.dp))

/** A word from the app over the picture. */
@Composable
fun StatusPill(text: String, modifier: Modifier = Modifier, leading: @Composable (() -> Unit)? = null) {
	Row(
		verticalAlignment = Alignment.CenterVertically,
		horizontalArrangement = Arrangement.spacedBy(10.dp),
		modifier = modifier
			.background(OpenMoshColors.Surface.copy(alpha = 0.92f), CircleShape)
			.heightIn(min = 40.dp)
			.padding(horizontal = 16.dp, vertical = 8.dp),
	) {
		leading?.invoke()
		Text(text, style = OpenMoshType.Tab, color = OpenMoshColors.TextPrimary)
	}
}

/** Shows [message] while there is one, and keeps its words while it fades. */
@Composable
fun Toast(message: String?, modifier: Modifier = Modifier) {
	val last = remember { arrayOf("") }
	if (message != null) last[0] = message
	AnimatedVisibility(message != null, enter = fadeIn(), exit = fadeOut(), modifier = modifier) {
		StatusPill(message ?: last[0])
	}
}

/** Words whose colors come apart by [split] dp. It is only read while drawing. */
@Composable
fun SplitText(
	text: String,
	style: TextStyle,
	split: () -> Float,
	modifier: Modifier = Modifier,
	color: Color = Color.White,
) {
	var layout by remember { mutableStateOf<TextLayoutResult?>(null) }
	Text(
		text = text,
		style = style,
		color = color,
		maxLines = 1,
		overflow = TextOverflow.Ellipsis,
		onTextLayout = { layout = it },
		modifier = modifier.drawBehind {
			val shift = Offset(split().dp.toPx(), 0f)
			val shown = layout ?: return@drawBehind
			if (abs(shift.x) < 0.5f) return@drawBehind
			drawText(shown, OpenMoshColors.Rec.copy(alpha = 0.85f), -shift)
			drawText(shown, OpenMoshColors.Live.copy(alpha = 0.85f), shift)
		},
	)
}

/** Shades the picture at its top or bottom, under what is written there. */
@Composable
fun BoxScope.Scrim(at: Alignment, height: Int, strength: Float) {
	val stops = ScrimStops.map { (stop, share) -> stop to Color.Black.copy(alpha = strength * share) }
	Box(
		Modifier
			.align(at)
			.fillMaxWidth()
			.height(height.dp)
			.background(
				if (at == Alignment.TopCenter) {
					Brush.verticalGradient(*stops.map { (stop, color) -> 1f - stop to color }.reversed().toTypedArray())
				} else {
					Brush.verticalGradient(*stops.toTypedArray())
				},
			),
	)
}

/** Dark where the words are, then gone without a visible edge. */
private val ScrimStops = listOf(0f to 0f, 0.25f to 0.22f, 0.5f to 0.62f, 0.75f to 0.9f, 1f to 1f)

/** Asks before work is thrown away. Back or a tap outside keeps it, like the light pill. */
@Composable
fun DiscardDialog(
	title: String,
	message: String,
	keep: String,
	discard: String,
	onKeep: () -> Unit,
	onDiscard: () -> Unit,
) {
	Dialog(onDismissRequest = onKeep) {
		Column(
			verticalArrangement = Arrangement.spacedBy(10.dp),
			modifier = Modifier
				.fillMaxWidth()
				.background(OpenMoshColors.Surface, RoundedCornerShape(24.dp))
				.padding(20.dp),
		) {
			Text(title, style = OpenMoshType.Heading, color = OpenMoshColors.TextPrimary)
			Text(message, style = OpenMoshType.Label, color = OpenMoshColors.TextSecondary)
			Row(
				horizontalArrangement = Arrangement.spacedBy(6.dp),
				modifier = Modifier
					.fillMaxWidth()
					.padding(top = 10.dp),
			) {
				QuietPill(discard, onDiscard, Modifier.weight(1f))
				CommitPill(keep, onKeep, Modifier.weight(1f))
			}
		}
	}
}

/** A sheet that looks like the tweak view's panel. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MoshSheet(
	title: String,
	onDismiss: () -> Unit,
	action: @Composable (() -> Unit)? = null,
	content: @Composable ColumnScope.() -> Unit,
) {
	ModalBottomSheet(
		onDismissRequest = onDismiss,
		sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
		shape = PanelShape,
		containerColor = OpenMoshColors.Surface,
		dragHandle = {
			Box(
				Modifier
					.padding(top = 10.dp, bottom = 2.dp)
					.size(width = 36.dp, height = 4.dp)
					.background(OpenMoshColors.ControlFill, CircleShape),
			)
		},
	) {
		Row(
			verticalAlignment = Alignment.CenterVertically,
			modifier = Modifier
				.fillMaxWidth()
				.heightIn(min = 52.dp)
				.padding(start = 24.dp, end = 12.dp),
		) {
			Text(title, style = OpenMoshType.Heading, color = OpenMoshColors.TextPrimary, maxLines = 1)
			Spacer(Modifier.weight(1f))
			action?.invoke()
		}
		Column(
			verticalArrangement = Arrangement.spacedBy(6.dp),
			modifier = Modifier
				.fillMaxWidth()
				.padding(horizontal = 12.dp)
				.padding(bottom = 12.dp),
			content = content,
		)
	}
}
