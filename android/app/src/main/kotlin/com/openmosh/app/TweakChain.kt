package com.openmosh.app

import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import com.openmosh.engine.EffectParams
import kotlin.math.roundToInt

private val RowHeight = 56.dp
private val RowPitch = 62.dp
val TweakListHeight = 344.dp

/** Every effect on the picture. A row slides the effect's amount, opens it, or moves it. */
@Composable
fun TweakChain(state: TweakState, drag: TweakDrag, previews: TweakPreviews, tools: List<TweakTool>) {
	Column(Modifier.fillMaxWidth()) {
		if (state.entries.isEmpty()) {
			Text(
				text = "No effects on this picture",
				style = OpenMoshType.Label,
				color = OpenMoshColors.TextSecondary,
				modifier = Modifier
					.align(Alignment.CenterHorizontally)
					.padding(top = 14.dp, bottom = 14.dp),
			)
		} else {
			EffectRows(state, drag, previews)
		}
		Row(
			verticalAlignment = Alignment.CenterVertically,
			modifier = Modifier
				.fillMaxWidth()
				.padding(top = 6.dp)
				.clearsFor(drag),
		) {
			ToolButton(MoshIcons.Plus, "Add effect", "Add effect", OpenMoshColors.TextPrimary) {
				state.screen = TweakScreen.Add
			}
			Spacer(Modifier.weight(1f))
			for (tool in tools) ToolButton(tool.icon, tool.description, tool.label, tool.tint, tool.onClick)
		}
	}
}

@Composable
private fun EffectRows(state: TweakState, drag: TweakDrag, previews: TweakPreviews) {
	val haptics = LocalHapticFeedback.current
	val density = LocalDensity.current
	val scroll = rememberScrollState()
	var lifted by remember { mutableStateOf<Int?>(null) }
	var liftedY by remember { mutableFloatStateOf(0f) }
	val pitch = with(density) { RowPitch.toPx() }

	fun lift(id: Int): Boolean {
		if (!state.beginGesture()) return false
		lifted = id
		liftedY = state.entries.indexOfFirst { it.id == id } * pitch
		haptics.performHapticFeedback(HapticFeedbackType.LongPress)
		return true
	}

	fun carry(id: Int, dy: Float) {
		liftedY += dy
		liftedY += scroll.follow(liftedY, pitch)
		val at = state.entries.indexOfFirst { it.id == id }
		val to = (liftedY / pitch).roundToInt().coerceIn(state.entries.indices)
		if (to == at) return
		state.move(id, to - at)
		haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
	}

	fun moveBy(id: Int, by: Int): Boolean {
		if (!state.beginGesture()) return false
		state.move(id, by)
		state.endGesture()
		return true
	}

	Box(
		Modifier
			.fillMaxWidth()
			.heightIn(max = TweakListHeight)
			.verticalScroll(scroll),
	) {
		Spacer(Modifier.height(RowPitch * state.entries.size - (RowPitch - RowHeight)))
		state.entries.forEachIndexed { index, entry ->
			val effect = entry.link.effect
			val param = EffectParams.main(effect) ?: return@forEachIndexed
			key(entry.id) {
				val up = lifted == entry.id
				val y by animateDpAsState(
					targetValue = if (up) with(density) { liftedY.toDp() } else RowPitch * index,
					animationSpec = if (up) snap() else spring(stiffness = 700f),
					label = "row",
				)
				val live = drag.isOn(entry.id, param)
				val value = EffectParams.read(param, entry.link.values)
				SliderRow(
					name = effect.name,
					nameStyle = OpenMoshType.EffectName,
					note = param.label.takeUnless { it == "Amount" || EffectParams.mainIsAmount(effect) },
					range = param.min..param.max,
					value = value,
					valueText = if (entry.link.hidden) "Hidden" else EffectParams.text(param, value),
					height = RowHeight,
					live = live,
					level = {
						if (live) EffectParams.read(param, state.live(entry).link.values) else value
					},
					liveText = { drag.target?.let(drag::text).orEmpty() },
					split = { drag.split },
					strip = previews.strip(state, entry),
					muted = entry.link.hidden,
					opens = true,
					actions = SliderActions(
						tapLabel = "Open settings",
						onTap = { state.screen = TweakScreen.Settings(entry.id) },
						onSlideStart = { drag.begin(entry.id, param) },
						onSlide = drag::slide,
						onEnd = {
							lifted = null
							drag.end()
						},
						onSet = { drag.set(entry.id, param, it) },
						onLift = { lift(entry.id) },
						onDrag = { carry(entry.id, it) },
						accessible = buildList {
							if (index > 0) add(CustomAccessibilityAction("Move up") { moveBy(entry.id, -1) })
							if (index < state.entries.lastIndex) {
								add(CustomAccessibilityAction("Move down") { moveBy(entry.id, 1) })
							}
						},
					),
					modifier = Modifier
						.zIndex(if (up) 1f else 0f)
						.offset { IntOffset(0, y.roundToPx()) }
						.scale(if (up) 1.02f else 1f)
						.shadow(if (up) 16.dp else 0.dp, RowShape)
						.clearsFor(drag, stays = live),
				)
			}
		}
	}
}

/** Scrolls so a lifted row at [y] stays in view, and says how far. */
private fun ScrollState.follow(y: Float, height: Float): Float {
	val over = y + height - (value + viewportSize)
	val under = y - value
	return when {
		under < 0 -> dispatchRawDelta(under)
		over > 0 -> dispatchRawDelta(over)
		else -> 0f
	}
}

@Composable
private fun ToolButton(
	icon: ImageVector,
	description: String,
	label: String?,
	tint: Color,
	onClick: () -> Unit,
) {
	Row(
		verticalAlignment = Alignment.CenterVertically,
		horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
		modifier = Modifier
			.height(48.dp)
			.widthIn(min = 48.dp)
			.clip(RowShape)
			.clickable(role = Role.Button, onClick = onClick)
			.padding(horizontal = 13.dp),
	) {
		Icon(icon, contentDescription = description.takeIf { it != label }, tint = tint, modifier = Modifier.size(22.dp))
		if (label != null) Text(label, style = OpenMoshType.Label, color = tint, maxLines = 1)
	}
}
