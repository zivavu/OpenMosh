package com.openmosh.app

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.abs

/** How many effects a roll uses: from the least to the most. */
@Composable
fun CountSheet(count: IntRange, onChange: (IntRange) -> Unit, onDismiss: () -> Unit) {
	val haptics = LocalHapticFeedback.current
	val latestChange by rememberUpdatedState(onChange)
	var range by remember { mutableStateOf(count) }

	fun change(next: IntRange) {
		if (next == range) return
		range = next
		haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
	}

	MoshSheet("Effects per mosh", onDismiss) {
		Text(
			text = range.label(),
			style = OpenMoshType.BigValue.copy(fontSize = 84.sp, lineHeight = 88.sp),
			color = OpenMoshColors.Mosh,
			modifier = Modifier
				.align(Alignment.CenterHorizontally)
				.padding(bottom = 12.dp)
				.clearAndSetSemantics {},
		)
		Row(
			Modifier
				.fillMaxWidth()
				.height(60.dp)
				.clip(RowShape)
				.background(OpenMoshColors.Control)
				.pointerInput(Unit) {
					awaitEachGesture {
						fun cell(x: Float) =
							(COUNT_LIMITS.first + (x / size.width * COUNT_LIMITS.count()).toInt()).coerceIn(COUNT_LIMITS)
						val down = awaitFirstDown()
						val pullsMost = range.pullsMost(cell(down.position.x))
						change(range.pulled(pullsMost, cell(down.position.x)))
						while (true) {
							val finger = awaitPointerEvent().changes.find { it.id == down.id } ?: break
							finger.consume()
							if (!finger.pressed) break
							change(range.pulled(pullsMost, cell(finger.position.x)))
						}
						latestChange(range)
					}
				}
				.clearAndSetSemantics {
					contentDescription = "Effects per mosh"
					stateDescription = "${range.first} to ${range.last}"
					fun step(label: String, most: Boolean, by: Int) = CustomAccessibilityAction(label) {
						val to = (if (most) range.last else range.first) + by
						change(range.pulled(most, to.coerceIn(COUNT_LIMITS)))
						latestChange(range)
						true
					}
					customActions = listOf(
						step("Raise the most", true, 1),
						step("Lower the most", true, -1),
						step("Raise the least", false, 1),
						step("Lower the least", false, -1),
					)
				},
		) {
			for (n in COUNT_LIMITS) {
				val on = n in range
				Box(
					contentAlignment = Alignment.Center,
					modifier = Modifier
						.weight(1f)
						.fillMaxHeight()
						.background(if (on) OpenMoshColors.Mosh else OpenMoshColors.Control),
				) {
					Text("$n", style = OpenMoshType.Value, color = if (on) OpenMoshColors.Ink else OpenMoshColors.TextSecondary)
				}
			}
		}
	}
}

fun IntRange.label() = if (first == last) "$first" else "$first–$last"

/** Whether a finger landing on [at] takes hold of the upper end. */
internal fun IntRange.pullsMost(at: Int): Boolean =
	if (abs(at - last) == abs(at - first)) at >= last else abs(at - last) < abs(at - first)

/** One end moved to [to], stopping at the other. */
internal fun IntRange.pulled(most: Boolean, to: Int): IntRange =
	if (most) first..maxOf(first, to) else minOf(last, to)..last

private val COUNT_LIMITS = 1..8
