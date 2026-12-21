package com.openmosh.app

import android.graphics.Bitmap
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import com.openmosh.engine.EffectPack
import com.openmosh.engine.gl.ChainLink
import kotlinx.coroutines.delay

/** Bookmark in the top bar; the caller leaves it out for presets that save themselves. */
class SaveAction(val saved: Boolean, val onClick: () -> Unit)

/** A tool beside "Add effect" that belongs to the whole picture; [label] shows while it is on. */
class TweakTool(
	val icon: ImageVector,
	val description: String,
	val label: String?,
	val tint: Color,
	val onClick: () -> Unit,
)

/**
 * Edits the picture's effects under it. The picture works as in the feed: a tap hides the
 * controls and a hold shows the original. Only Done and Back leave.
 */
@Composable
fun TweakView(
	pack: EffectPack,
	state: TweakState,
	renderPreview: suspend (link: ChainLink, width: Int, height: Int) -> Bitmap?,
	save: SaveAction?,
	tools: List<TweakTool>,
	peeking: Boolean,
	onPeek: (Boolean) -> Unit,
	onDone: () -> Unit,
) {
	val scope = rememberCoroutineScope()
	val haptics = LocalHapticFeedback.current
	val density = LocalDensity.current.density
	val previews = remember(state) { TweakPreviews(renderPreview) }
	val drag = remember(state) { TweakDrag(state, haptics, scope, density) }
	var chrome by remember { mutableStateOf(false) }
	var leaving by remember { mutableStateOf(false) }
	val latestDone by rememberUpdatedState(onDone)
	val latestPeek by rememberUpdatedState(onPeek)

	LaunchedEffect(Unit) { chrome = true }
	LaunchedEffect(leaving) {
		if (!leaving) return@LaunchedEffect
		delay(PANEL_MILLIS.toLong())
		latestDone()
	}

	val dragging = drag.target != null
	val shown = chrome && !peeking && !leaving

	BackHandler {
		when {
			!chrome -> chrome = true
			state.screen == TweakScreen.Add -> state.cancelAdding()
			state.screen is TweakScreen.Settings -> state.screen = TweakScreen.Chain
			else -> leaving = true
		}
	}

	Box(Modifier.fillMaxSize()) {
		Box(
			Modifier
				.fillMaxSize()
				.pointerInput(Unit) {
					detectTapGestures(
						onTap = { if (drag.target == null && !leaving) chrome = !chrome },
						onLongPress = { if (drag.target == null && !leaving) latestPeek(true) },
						onPress = {
							try {
								tryAwaitRelease()
							} finally {
								latestPeek(false)
							}
						},
					)
				},
		)

		AnimatedVisibility(
			visible = shown && !dragging && state.screen != TweakScreen.Add,
			enter = fadeIn(tween(FADE_MILLIS)),
			exit = fadeOut(tween(FADE_MILLIS)),
			modifier = Modifier.align(Alignment.TopCenter),
		) {
			TopBar(state, save, onDone = { leaving = true })
		}

		TweakPanel(shown, dragging, drag, Modifier.align(Alignment.BottomCenter)) {
			AnimatedContent(
				targetState = state.screen,
				transitionSpec = {
					fadeIn(tween(FADE_MILLIS)) togetherWith fadeOut(tween(FADE_MILLIS / 2)) using
						SizeTransform(clip = false)
				},
				contentAlignment = Alignment.BottomCenter,
				label = "tweakScreen",
			) { screen ->
				when (screen) {
					TweakScreen.Chain -> TweakChain(state, drag, previews, tools)
					is TweakScreen.Settings -> TweakSettings(state, screen.id, drag, previews)
					TweakScreen.Add -> TweakAdd(pack, state, previews)
				}
			}
		}
	}
}

@Composable
private fun TopBar(state: TweakState, save: SaveAction?, onDone: () -> Unit) {
	Box(
		Modifier
			.fillMaxWidth()
			.background(Brush.verticalGradient(listOf(Color(0x99000000), Color.Transparent))),
	) {
		Row(
			verticalAlignment = Alignment.CenterVertically,
			modifier = Modifier
				.fillMaxWidth()
				.windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal))
				.padding(start = 6.dp, end = 12.dp, top = 6.dp, bottom = 28.dp),
		) {
			TweakIconButton(MoshIcons.Undo, "Undo", enabled = state.history.canUndo, onClick = state::undo)
			TweakIconButton(MoshIcons.Redo, "Redo", enabled = state.history.canRedo, onClick = state::redo)
			Spacer(Modifier.weight(1f))
			if (save != null) {
				TweakIconButton(
					icon = if (save.saved) MoshIcons.BookmarkFilled else MoshIcons.Bookmark,
					description = if (save.saved) "Saved" else "Save to presets",
					tint = if (save.saved) OpenMoshColors.Live else OpenMoshColors.TextPrimary,
					enabled = save.saved || state.entries.isNotEmpty(),
					onClick = save.onClick,
				)
				Spacer(Modifier.size(6.dp))
			}
			CommitPill("Done", onClick = onDone)
		}
	}
}

/** The sheet under the picture. It clears out of the way while a slider moves. */
@Composable
private fun TweakPanel(
	shown: Boolean,
	dragging: Boolean,
	drag: TweakDrag,
	modifier: Modifier,
	content: @Composable () -> Unit,
) {
	val away by animateFloatAsState(if (shown) 0f else 1f, tween(PANEL_MILLIS, easing = PanelEasing), label = "panel")
	val surface by animateColorAsState(
		if (dragging) OpenMoshColors.Surface.copy(alpha = 0f) else OpenMoshColors.Surface,
		tween(FADE_MILLIS),
		label = "panelSurface",
	)
	Column(
		modifier
			.fillMaxWidth()
			.graphicsLayer { translationY = size.height * away }
			.pointerInput(Unit) { detectTapGestures {} },
	) {
		drag.target?.let { BigValue(it, drag) }
		Box(
			Modifier
				.fillMaxWidth()
				.background(surface, RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp))
				.windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal))
				.padding(12.dp),
		) {
			content()
		}
	}
}

/** The held value over the picture, its colors splitting with the speed of the finger. */
@Composable
private fun BigValue(target: TweakDrag.Target, drag: TweakDrag) {
	val measurer = rememberTextMeasurer()
	val size = with(LocalDensity.current) { 104.dp.toSp() }
	val style = remember(size) {
		OpenMoshType.BigValue.copy(fontSize = size, lineHeight = size, letterSpacing = size * -0.03f)
	}
	Spacer(
		Modifier
			.fillMaxWidth()
			.height(BigValueSize)
			.drawWithCache {
				val text = measurer.measure(drag.text(target), style, softWrap = false)
				val at = Offset((this.size.width - text.size.width) / 2, (this.size.height - text.size.height) / 2)
				onDrawBehind {
					val split = Offset(drag.split.dp.toPx(), 0f)
					drawText(text, OpenMoshColors.Rec.copy(alpha = 0.85f), at - split)
					drawText(text, OpenMoshColors.Live.copy(alpha = 0.85f), at + split)
					drawText(text, Color.White, at, shadow = BigValueShadow)
				}
			},
	)
}

@Composable
fun TweakIconButton(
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

/** The light pill that keeps the work: Done, Add. */
@Composable
fun CommitPill(label: String, onClick: () -> Unit, enabled: Boolean = true) {
	Box(
		contentAlignment = Alignment.Center,
		modifier = Modifier
			.height(44.dp)
			.clip(CircleShape)
			.background(if (enabled) OpenMoshColors.TextPrimary else OpenMoshColors.ControlFill)
			.clickable(enabled = enabled, role = Role.Button, onClick = onClick)
			.padding(horizontal = 20.dp),
	) {
		Text(
			text = label,
			style = OpenMoshType.Label,
			color = if (enabled) OpenMoshColors.Ink else OpenMoshColors.TextSecondary,
			maxLines = 1,
		)
	}
}

/** Fades what isn't under the finger while a slider moves. */
@Composable
fun Modifier.clearsFor(drag: TweakDrag, stays: Boolean = false): Modifier {
	val alpha by animateFloatAsState(
		if (drag.target == null || stays) 1f else 0f,
		tween(FADE_MILLIS),
		label = "clears",
	)
	return graphicsLayer { this.alpha = alpha }
}

private val BigValueSize = 112.dp
private val BigValueShadow = Shadow(Color(0x59000000), blurRadius = 48f)
private val PanelEasing = CubicBezierEasing(0.2f, 0.8f, 0.2f, 1f)
private const val PANEL_MILLIS = 220
private const val FADE_MILLIS = 140
