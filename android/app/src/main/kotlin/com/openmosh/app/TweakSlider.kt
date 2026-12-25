package com.openmosh.app

import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.systemGestureExclusion
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ColorMatrix
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.AwaitPointerEventScope
import androidx.compose.ui.input.pointer.PointerId
import androidx.compose.ui.input.pointer.changedToUpIgnoreConsumed
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChange
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import kotlin.math.abs
import kotlin.math.roundToInt

/** What a finger on a [SliderRow] does. [onLift] is null where rows can't be reordered. */
class SliderActions(
	/** Null when a tap alone does nothing. */
	val tapLabel: String?,
	val onTap: () -> Unit,
	val onSlideStart: () -> Boolean,
	/** How far the finger went since it began to slide, as a share of the row, and the last step in px. */
	val onSlide: (share: Float, stepPx: Float) -> Unit,
	val onEnd: () -> Unit,
	val onSet: (Double) -> Unit,
	val onLift: (() -> Boolean)? = null,
	val onDrag: (Float) -> Unit = {},
	val accessible: List<CustomAccessibilityAction> = emptyList(),
)

/**
 * A setting whose whole row is its slider. With a [strip] the part that is on shows the picture.
 * What changes on every tick ([level], [strip], [split]) is only read while drawing; [value] and
 * [valueText] are the settled ones, and [liveText] stands in for the text while it is held.
 */
@Composable
fun SliderRow(
	name: String,
	nameStyle: TextStyle,
	range: ClosedFloatingPointRange<Double>,
	value: Double,
	valueText: String,
	height: Dp,
	live: Boolean,
	level: () -> Double,
	liveText: () -> String,
	split: () -> Float,
	actions: SliderActions,
	modifier: Modifier = Modifier,
	note: String? = null,
	strip: () -> ImageBitmap? = { null },
	muted: Boolean = false,
	opens: Boolean = false,
) {
	val span = (range.endInclusive - range.start).coerceAtLeast(1e-9)
	val zero = ((0.0 - range.start) / span).toFloat().takeIf { range.start < 0 }?.coerceIn(0f, 1f) ?: 0f
	Box(
		modifier
			.fillMaxWidth()
			.height(height)
			.clip(RowShape)
			.drawBehind {
				drawRect(OpenMoshColors.Control.copy(alpha = if (live) 0.9f else 1f))
				if (muted) return@drawBehind
				val at = ((level() - range.start) / span).toFloat().coerceIn(0f, 1f)
				drawLevel(strip(), minOf(at, zero), maxOf(at, zero), at, live, if (live) split() else 0f)
			}
			.systemGestureExclusion()
			.sliderGestures(actions)
			.clearAndSetSemantics {
				contentDescription = name
				stateDescription = valueText
				progressBarRangeInfo =
					ProgressBarRangeInfo(value.toFloat(), range.start.toFloat()..range.endInclusive.toFloat())
				setProgress { actions.onSet(it.toDouble()); true }
				actions.tapLabel?.let { label -> onClick(label) { actions.onTap(); true } }
				customActions = actions.accessible
			},
	) {
		Row(
			verticalAlignment = Alignment.CenterVertically,
			horizontalArrangement = Arrangement.spacedBy(8.dp),
			modifier = Modifier
				.fillMaxWidth()
				.height(height)
				.padding(start = 18.dp, end = if (opens) 12.dp else 18.dp),
		) {
			Row(
				verticalAlignment = Alignment.CenterVertically,
				horizontalArrangement = Arrangement.spacedBy(8.dp),
				modifier = Modifier.weight(1f),
			) {
				Text(
					text = name,
					style = nameStyle,
					color = if (muted) OpenMoshColors.TextSecondary else Color.White,
					maxLines = 1,
					overflow = TextOverflow.Ellipsis,
					modifier = Modifier.weight(1f, fill = false),
				)
				if (note != null) {
					Text(note, style = OpenMoshType.Caption, color = OpenMoshColors.TextPrimary.copy(alpha = 0.8f), maxLines = 1)
				}
			}
			if (live) {
				LiveText(liveText)
			} else {
				ValueText(valueText, if (muted) OpenMoshColors.TextSecondary else OpenMoshColors.TextPrimary)
			}
			if (opens) {
				Icon(
					imageVector = MoshIcons.ChevronRight,
					contentDescription = null,
					tint = OpenMoshColors.TextPrimary,
					modifier = Modifier
						.size(18.dp)
						.alpha(if (live) 0f else 0.85f),
				)
			}
		}
	}
}

/** A share as a [SliderRow], shown in hundredths: 0 to 100, or -100 to 100 when [range] goes below zero. */
@Composable
fun LevelRow(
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

/** On its own, so a tick recomposes this and nothing around it. */
@Composable
private fun LiveText(text: () -> String) = ValueText(text(), OpenMoshColors.Live)

@Composable
private fun ValueText(text: String, color: Color) = Text(text, style = OpenMoshType.Value, color = color, maxLines = 1)

private fun DrawScope.drawLevel(
	strip: ImageBitmap?,
	from: Float,
	to: Float,
	at: Float,
	live: Boolean,
	split: Float,
) {
	if (strip != null) drawStrip(strip, alpha = 0.12f, colorFilter = Faded)
	clipRect(left = size.width * from, right = size.width * to) {
		if (strip != null) {
			drawStrip(strip)
			drawRect(StripShade)
		} else {
			drawRect(if (live) OpenMoshColors.LiveDim else OpenMoshColors.ControlFill)
		}
	}
	val edge = 3.dp.toPx()
	val x = (size.width - edge) * at
	fun line(color: Color, dx: Float) = drawRect(color, Offset(x + dx, 0f), Size(edge, size.height))
	if (live) {
		line(OpenMoshColors.Rec.copy(alpha = 0.8f), -split.dp.toPx())
		line(OpenMoshColors.Mosh.copy(alpha = 0.8f), split.dp.toPx())
		line(OpenMoshColors.Live, 0f)
	} else {
		line(Color.White.copy(alpha = 0.4f), 0f)
	}
}

private fun DrawScope.drawStrip(strip: ImageBitmap, alpha: Float = 1f, colorFilter: ColorFilter? = null) {
	val cutH = (strip.width * size.height / size.width).roundToInt().coerceIn(1, strip.height)
	drawImage(
		image = strip,
		srcOffset = IntOffset(0, (strip.height - cutH) / 2),
		srcSize = IntSize(strip.width, cutH),
		dstSize = IntSize(size.width.roundToInt(), size.height.roundToInt()),
		alpha = alpha,
		colorFilter = colorFilter,
	)
}

private val Faded = ColorFilter.colorMatrix(ColorMatrix().apply { setToSaturation(0.6f) })

/** Darkens a strip under the name and the value, and leaves it alone in between. */
private val StripShade = Brush.horizontalGradient(
	0f to OpenMoshColors.Ink.copy(alpha = 0.66f),
	0.36f to OpenMoshColors.Ink.copy(alpha = 0.46f),
	0.58f to OpenMoshColors.Ink.copy(alpha = 0.12f),
	0.7f to OpenMoshColors.Ink.copy(alpha = 0.12f),
	1f to OpenMoshColors.Ink.copy(alpha = 0.72f),
)

private enum class Press { TAP, SLIDE, HOLD, NONE }

@Composable
private fun Modifier.sliderGestures(actions: SliderActions): Modifier {
	val latest by rememberUpdatedState(actions)
	return pointerInput(Unit) {
		awaitEachGesture {
			val down = awaitFirstDown()
			val canLift = latest.onLift != null
			val press = if (canLift) {
				withTimeoutOrNull(viewConfiguration.longPressTimeoutMillis) { awaitPress(down.id) } ?: Press.HOLD
			} else {
				awaitPress(down.id)
			}
			when (press) {
				Press.TAP -> latest.onTap()
				Press.SLIDE -> if (latest.onSlideStart()) {
					var moved = 0f
					try {
						follow(down.id) { step ->
							moved += step.x
							latest.onSlide(moved / size.width, step.x)
						}
					} finally {
						latest.onEnd()
					}
				}
				Press.HOLD -> if (latest.onLift?.invoke() == true) {
					try {
						follow(down.id) { step -> latest.onDrag(step.y) }
					} finally {
						latest.onEnd()
					}
				}
				Press.NONE -> Unit
			}
		}
	}
}

/** Waits until the finger lifts, slides sideways, or turns out to scroll the list. */
private suspend fun AwaitPointerEventScope.awaitPress(id: PointerId): Press {
	var total = Offset.Zero
	while (true) {
		val change = awaitPointerEvent().changes.find { it.id == id } ?: return Press.NONE
		if (change.isConsumed) return Press.NONE
		if (change.changedToUpIgnoreConsumed()) {
			change.consume()
			return Press.TAP
		}
		total += change.positionChange()
		val slop = viewConfiguration.touchSlop
		if (abs(total.x) > slop && abs(total.x) > abs(total.y)) {
			change.consume()
			return Press.SLIDE
		}
		if (abs(total.y) > slop) return Press.NONE
	}
}

/** Reports every move of the finger until it lifts. */
private suspend fun AwaitPointerEventScope.follow(id: PointerId, onStep: (Offset) -> Unit) {
	while (true) {
		val change = awaitPointerEvent().changes.find { it.id == id } ?: return
		val step = change.positionChange()
		change.consume()
		if (change.changedToUpIgnoreConsumed()) return
		if (step != Offset.Zero) onStep(step)
	}
}
