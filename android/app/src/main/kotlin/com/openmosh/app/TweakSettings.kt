package com.openmosh.app

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.core.graphics.toColorInt
import com.openmosh.engine.CuratedMosh
import com.openmosh.engine.EffectParams
import com.openmosh.engine.Param
import kotlin.random.Random
import kotlinx.coroutines.delay

private val RowHeight = 50.dp

/** One effect's settings, stacked, the main one first. */
@Composable
fun TweakSettings(state: TweakState, id: Int, drag: TweakDrag, previews: TweakPreviews) {
	val entry = state.find(id) ?: return
	val link = entry.link
	val haptics = LocalHapticFeedback.current
	var scrambling by remember { mutableIntStateOf(0) }
	LaunchedEffect(scrambling > 0) {
		while (scrambling > 0) {
			delay(45)
			scrambling--
		}
	}

	Column(Modifier.fillMaxWidth()) {
		Row(
			verticalAlignment = Alignment.CenterVertically,
			modifier = Modifier
				.fillMaxWidth()
				.padding(bottom = 6.dp)
				.clearsFor(drag),
		) {
			Row(
				verticalAlignment = Alignment.CenterVertically,
				horizontalArrangement = Arrangement.spacedBy(6.dp),
				modifier = Modifier
					.weight(1f)
					.height(48.dp)
					.clip(TweakRowShape)
					.clickable(onClickLabel = "Back to all effects", role = Role.Button) {
						state.screen = TweakScreen.Chain
					}
					.padding(start = 6.dp, end = 12.dp),
			) {
				Icon(MoshIcons.ChevronLeft, contentDescription = null, tint = OpenMoshColors.TextPrimary, modifier = Modifier.size(24.dp))
				Text(
					text = link.effect.name,
					style = OpenMoshType.Heading,
					color = OpenMoshColors.TextPrimary,
					maxLines = 1,
					overflow = TextOverflow.Ellipsis,
				)
			}
			TweakIconButton(
				icon = if (link.hidden) MoshIcons.EyeOff else MoshIcons.Eye,
				description = if (link.hidden) "Show effect" else "Hide effect",
				tint = if (link.hidden) OpenMoshColors.TextSecondary else OpenMoshColors.TextPrimary,
				onClick = { state.toggleHidden(id) },
			)
			TweakIconButton(
				icon = MoshIcons.Dice,
				description = "Roll new settings",
				tint = OpenMoshColors.Mosh,
				onClick = {
					haptics.performHapticFeedback(HapticFeedbackType.Confirm)
					state.replace(id, link.copy(values = link.values + CuratedMosh.values(link.effect, Random.Default)))
					scrambling = SCRAMBLES
				},
			)
			TweakIconButton(MoshIcons.Trash, "Remove effect", onClick = { state.remove(id) })
		}

		Column(
			verticalArrangement = Arrangement.spacedBy(6.dp),
			modifier = Modifier
				.fillMaxWidth()
				.heightIn(max = TweakListHeight)
				.verticalScroll(rememberScrollState())
				.animateContentSize(),
		) {
			val main = remember(link.effect) { EffectParams.main(link.effect) }
			for (param in EffectParams.shown(link.effect, link.values)) key(param.key) {
				val current = link.values[param.key] ?: param.defaultValue
				fun set(value: Any) {
					haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
					state.replace(id, link.copy(values = link.values + (param.key to value)))
				}
				when (param) {
					is Param.Range -> RangeRow(state, entry, param, param == main, drag, previews, scrambling)
					is Param.Select -> SelectRow(param, current.toString(), Modifier.clearsFor(drag), ::set)
					is Param.Checkbox -> SwitchRow(
						label = param.label,
						on = ((current as? Number)?.toDouble() ?: 0.0) >= 0.5,
						modifier = Modifier.clearsFor(drag),
						onChange = { set(if (it) 1.0 else 0.0) },
					)
					is Param.Color -> ColorRow(param, current.toString(), Modifier.clearsFor(drag), ::set)
				}
			}
		}
	}
}

@Composable
private fun RangeRow(
	state: TweakState,
	entry: TweakEntry,
	param: Param.Range,
	isMain: Boolean,
	drag: TweakDrag,
	previews: TweakPreviews,
	scrambling: Int,
) {
	val live = drag.isOn(entry.id, param)
	val value = EffectParams.read(param, entry.link.values)
	val text = EffectParams.text(param, value)
	val shown = remember(text, scrambling) { if (scrambling > 0) text.scrambled() else text }
	var tappedAt by remember { mutableLongStateOf(0L) }
	fun reset() = drag.set(entry.id, param, param.default)
	SliderRow(
		name = param.label,
		nameStyle = OpenMoshType.Label,
		param = param,
		value = value,
		valueText = shown,
		height = RowHeight,
		live = live,
		level = { if (live) EffectParams.read(param, state.live(entry).link.values) else value },
		liveText = { drag.target?.let(drag::text).orEmpty() },
		split = { drag.split },
		strip = if (isMain) previews.strip(state, entry) else NoStrip,
		muted = entry.link.hidden,
		actions = SliderActions(
			tapLabel = null,
			onTap = {
				val now = System.currentTimeMillis()
				if (now - tappedAt < DOUBLE_TAP_MILLIS) reset()
				tappedAt = now
			},
			onSlideStart = { drag.begin(entry.id, param) },
			onSlide = drag::slide,
			onEnd = drag::end,
			onSet = { drag.set(entry.id, param, it) },
			accessible = listOf(CustomAccessibilityAction("Reset to default") { reset(); true }),
		),
		modifier = Modifier.clearsFor(drag, stays = live),
	)
}

/** Options side by side where they fit, otherwise folded behind the one in use. */
@Composable
private fun SelectRow(param: Param.Select, value: String, modifier: Modifier, onPick: (String) -> Unit) {
	val measurer = rememberTextMeasurer()
	val density = LocalDensity.current
	BoxWithConstraints(modifier.fillMaxWidth()) {
		val room = maxWidth
		val needed = remember(param, density) {
			fun width(text: String): Dp = with(density) { measurer.measure(text, OpenMoshType.Label).size.width.toDp() }
			width(param.label) + param.options.fold(36.dp) { sum, option -> sum + width(option.label) + ChipPadding * 2 }
		}
		if (needed <= room) {
			Row(
				verticalAlignment = Alignment.CenterVertically,
				modifier = Modifier
					.controlRow()
					.height(RowHeight)
					.padding(start = 18.dp, end = 6.dp),
			) {
				RowLabel(param.label)
				Spacer(Modifier.weight(1f))
				for (option in param.options) OptionChip(option.label, option.value == value) { onPick(option.value) }
			}
		} else {
			FoldingRow(
				label = param.label,
				current = {
					Text(
						text = param.options.find { it.value == value }?.label.orEmpty(),
						style = OpenMoshType.Label,
						color = OpenMoshColors.TextPrimary.copy(alpha = 0.85f),
						maxLines = 1,
					)
				},
			) {
				for (option in param.options) OptionChip(option.label, option.value == value) { onPick(option.value) }
			}
		}
	}
}

@Composable
private fun ColorRow(param: Param.Color, value: String, modifier: Modifier, onPick: (String) -> Unit) {
	val swatches = remember(param) { (listOf(value, param.default) + Swatches).distinctBy { it.lowercase() } }
	Box(modifier.fillMaxWidth()) {
		FoldingRow(
			label = param.label,
			current = {
				Box(
					Modifier
						.size(width = 56.dp, height = 26.dp)
						.background(value.toColor(), RoundedCornerShape(9.dp))
						.border(1.dp, SwatchLine, RoundedCornerShape(9.dp)),
				)
			},
		) {
			for (swatch in swatches) {
				val on = swatch.equals(value, ignoreCase = true)
				Box(
					contentAlignment = Alignment.Center,
					modifier = Modifier
						.size(46.dp)
						.clip(TweakRowShape)
						.selectable(on, role = Role.RadioButton) { onPick(swatch) }
						.semantics { contentDescription = "${param.label} $swatch" },
				) {
					if (on) Box(Modifier.size(38.dp).border(2.dp, OpenMoshColors.Live, RoundedCornerShape(14.dp)))
					Box(
						Modifier
							.size(28.dp)
							.background(swatch.toColor(), RoundedCornerShape(10.dp))
							.border(1.dp, SwatchLine, RoundedCornerShape(10.dp)),
					)
				}
			}
		}
	}
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FoldingRow(label: String, current: @Composable () -> Unit, options: @Composable () -> Unit) {
	var open by remember { mutableStateOf(false) }
	Column(Modifier.controlRow()) {
		Row(
			verticalAlignment = Alignment.CenterVertically,
			horizontalArrangement = Arrangement.spacedBy(10.dp),
			modifier = Modifier
				.fillMaxWidth()
				.height(RowHeight)
				.clickable(onClickLabel = if (open) "Fold" else "Show options") { open = !open }
				.padding(start = 18.dp, end = 14.dp),
		) {
			RowLabel(label)
			Spacer(Modifier.weight(1f))
			current()
			Icon(
				imageVector = if (open) MoshIcons.ChevronUp else MoshIcons.ChevronDown,
				contentDescription = null,
				tint = OpenMoshColors.TextSecondary,
				modifier = Modifier.size(18.dp),
			)
		}
		if (open) FlowRow(Modifier.padding(start = 8.dp, end = 8.dp, bottom = 8.dp)) { options() }
	}
}

@Composable
private fun OptionChip(label: String, on: Boolean, onClick: () -> Unit) {
	Box(
		contentAlignment = Alignment.Center,
		modifier = Modifier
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

@Composable
private fun SwitchRow(label: String, on: Boolean, modifier: Modifier, onChange: (Boolean) -> Unit) {
	val track by animateColorAsState(if (on) OpenMoshColors.Live else OpenMoshColors.ControlFill, label = "track")
	val knob by animateDpAsState(if (on) 21.dp else 3.dp, label = "knob")
	Row(
		verticalAlignment = Alignment.CenterVertically,
		modifier = modifier
			.controlRow()
			.height(RowHeight)
			.toggleable(on, role = Role.Switch, onValueChange = onChange)
			.padding(start = 18.dp, end = 14.dp),
	) {
		RowLabel(label)
		Spacer(Modifier.weight(1f))
		Box(
			contentAlignment = Alignment.CenterStart,
			modifier = Modifier
				.size(width = 44.dp, height = 26.dp)
				.background(track, CircleShape),
		) {
			Box(
				Modifier
					.offset { IntOffset(knob.roundToPx(), 0) }
					.size(20.dp)
					.background(if (on) OpenMoshColors.Ink else OpenMoshColors.TextPrimary, CircleShape),
			)
		}
	}
}

@Composable
private fun RowLabel(text: String) =
	Text(text, style = OpenMoshType.Label, color = OpenMoshColors.TextPrimary, maxLines = 1)

private fun Modifier.controlRow(): Modifier =
	fillMaxWidth()
		.clip(TweakRowShape)
		.background(OpenMoshColors.Control)

private fun String.scrambled(): String = map { if (it.isDigit()) Random.nextInt(10).digitToChar() else it }.joinToString("")

private fun String.toColor(): Color = runCatching { Color(toColorInt()) }.getOrDefault(Color.Black)

private val NoStrip: () -> ImageBitmap? = { null }
private val ChipPadding = 12.dp
private val SwatchLine = Color.White.copy(alpha = 0.28f)
private const val SCRAMBLES = 7
private const val DOUBLE_TAP_MILLIS = 320L

private val Swatches = listOf(
	"#000000",
	"#ffffff",
	"#6ee7c0",
	"#c6a2ea",
	"#ff5f56",
	"#f2d15c",
	"#00ffea",
	"#ff2a85",
	"#002aff",
	"#ffaa00",
	"#120428",
	"#00194d",
)
