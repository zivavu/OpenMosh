package com.openmosh.app

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.input.TextFieldLineLimits
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.foundation.text.input.clearText
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.openmosh.engine.CuratedMosh
import com.openmosh.engine.Effect
import com.openmosh.engine.EffectCategory
import com.openmosh.engine.EffectPack
import com.openmosh.engine.gl.ChainLink
import kotlin.random.Random

/** Picks an effect by how it looks on the picture. A tile tries it on; only Add keeps it. */
@Composable
fun TweakAdd(pack: EffectPack, state: TweakState, previews: TweakPreviews) {
	val haptics = LocalHapticFeedback.current
	val effects = remember(pack) { pack.effects.filter { it.isSupported }.sortedBy { it.name } }
	val pool = remember(pack) { CuratedMosh.pool(pack) }
	var category by remember { mutableStateOf<EffectCategory?>(null) }
	var searching by remember { mutableStateOf(false) }
	val query = rememberTextFieldState()
	val grid = rememberLazyGridState()
	val wanted = query.text.trim().toString()
	val shown = remember(effects, category, wanted, searching) {
		when {
			searching && wanted.isNotEmpty() -> effects.filter { it.name.contains(wanted, ignoreCase = true) }
			else -> effects.filter { category == null || EffectCategory.of(it) == category }
		}
	}
	val keyboardUp = WindowInsets.ime.getBottom(LocalDensity.current) > 0

	fun tryRandom() {
		val taken = state.links.map { it.effect.id }.toSet()
		val picked = pool.filter { it.id !in taken }.ifEmpty { pool }.randomOrNull() ?: return
		haptics.performHapticFeedback(HapticFeedbackType.Confirm)
		state.attempt(ChainLink(picked, CuratedMosh.values(picked, Random.Default)))
	}

	Column(Modifier.fillMaxWidth()) {
		Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
			TweakIconButton(MoshIcons.Close, if (searching) "Close search" else "Close without adding", onClick = {
				if (searching) {
					searching = false
					query.clearText()
				} else {
					state.cancelAdding()
				}
			})
			if (searching) {
				SearchField(query, Modifier.weight(1f))
			} else {
				Text(
					text = "Add effect",
					style = OpenMoshType.Heading,
					color = OpenMoshColors.TextPrimary,
					maxLines = 1,
					modifier = Modifier.weight(1f),
				)
				TweakIconButton(MoshIcons.Dice, "Try a random effect", ::tryRandom, tint = OpenMoshColors.Mosh)
				TweakIconButton(MoshIcons.Search, "Search effects", onClick = { searching = true })
			}
			Spacer(Modifier.size(6.dp))
			CommitPill("Add", onClick = state::addAttempt, enabled = state.trying != null)
		}

		Categories(category) {
			category = it
			searching = false
			query.clearText()
		}
		LaunchedEffect(category, wanted) { grid.scrollToItem(0) }

		Box(
			Modifier
				.fillMaxWidth()
				.height(if (keyboardUp) 176.dp else 296.dp),
		) {
			LazyVerticalGrid(
				columns = GridCells.Fixed(4),
				state = grid,
				horizontalArrangement = Arrangement.spacedBy(2.dp),
				verticalArrangement = Arrangement.spacedBy(8.dp),
			) {
				items(shown, key = { it.id }) { effect ->
					val on = state.trying?.effect?.id == effect.id
					Tile(effect, previews.tile(effect), on) {
						haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
						state.attempt(if (on) null else ChainLink(effect, effect.defaults()))
					}
				}
			}
			if (shown.isEmpty()) {
				Text(
					text = "No effect by that name",
					style = OpenMoshType.Label,
					color = OpenMoshColors.TextSecondary,
					modifier = Modifier
						.align(Alignment.TopCenter)
						.padding(top = 40.dp),
				)
			}
		}
	}
}

@Composable
private fun SearchField(query: TextFieldState, modifier: Modifier) {
	val focus = remember { FocusRequester() }
	LaunchedEffect(Unit) { focus.requestFocus() }
	BasicTextField(
		state = query,
		lineLimits = TextFieldLineLimits.SingleLine,
		textStyle = OpenMoshType.Label.copy(color = OpenMoshColors.TextPrimary),
		cursorBrush = SolidColor(OpenMoshColors.Live),
		modifier = modifier
			.height(44.dp)
			.background(OpenMoshColors.Control, RoundedCornerShape(12.dp))
			.padding(horizontal = 14.dp)
			.focusRequester(focus),
		decorator = { field ->
			Box(contentAlignment = Alignment.CenterStart) {
				if (query.text.isEmpty()) {
					Text("Search effects", style = OpenMoshType.Label, color = OpenMoshColors.TextSecondary, maxLines = 1)
				}
				field()
			}
		},
	)
}

/** One line of categories, spread across the panel; it scrolls only where large text needs it. */
@Composable
private fun Categories(picked: EffectCategory?, onPick: (EffectCategory?) -> Unit) {
	BoxWithConstraints(
		Modifier
			.fillMaxWidth()
			.padding(top = 4.dp, bottom = 8.dp),
	) {
		Row(
			horizontalArrangement = Arrangement.SpaceBetween,
			modifier = Modifier
				.horizontalScroll(rememberScrollState())
				.widthIn(min = maxWidth),
		) {
			for (category in listOf(null) + EffectCategory.entries) {
				val on = category == picked
				Box(
					contentAlignment = Alignment.Center,
					modifier = Modifier
						.height(44.dp)
						.widthIn(min = 38.dp)
						.selectable(on, interactionSource = null, indication = null, role = Role.Tab) { onPick(category) }
						.padding(horizontal = 4.dp),
				) {
					Text(
						text = category?.label ?: "All",
						style = OpenMoshType.Tab,
						color = if (on) OpenMoshColors.TextPrimary else OpenMoshColors.TextSecondary,
						maxLines = 1,
					)
					if (on) {
						Box(
							Modifier
								.align(Alignment.BottomCenter)
								.padding(bottom = 5.dp)
								.size(width = 20.dp, height = 3.dp)
								.background(OpenMoshColors.Live, RoundedCornerShape(2.dp)),
						)
					}
				}
			}
		}
	}
}

@Composable
private fun Tile(effect: Effect, image: ImageBitmap?, on: Boolean, onClick: () -> Unit) {
	Column(
		horizontalAlignment = Alignment.CenterHorizontally,
		modifier = Modifier
			.clip(TweakRowShape)
			.selectable(on, role = Role.RadioButton, onClick = onClick)
			.padding(4.dp),
	) {
		Box(
			Modifier
				.fillMaxWidth()
				.aspectRatio(1f),
		) {
			if (on) {
				Ring(OpenMoshColors.Rec, -2)
				Ring(OpenMoshColors.Mosh, 2)
			}
			Box(
				Modifier
					.padding(2.dp)
					.clip(TileShape)
					.background(OpenMoshColors.Control),
			) {
				if (image != null) {
					Image(image, contentDescription = null, modifier = Modifier.fillMaxWidth().aspectRatio(1f))
				} else {
					Spacer(Modifier.fillMaxWidth().aspectRatio(1f))
				}
			}
			if (on) Ring(OpenMoshColors.Live, 0)
		}
		Text(
			text = effect.name,
			style = OpenMoshType.Caption,
			color = if (on) OpenMoshColors.TextPrimary else OpenMoshColors.TextPrimary.copy(alpha = 0.75f),
			textAlign = TextAlign.Center,
			maxLines = 2,
			overflow = TextOverflow.Ellipsis,
			modifier = Modifier.padding(top = 5.dp),
		)
	}
}

@Composable
private fun Ring(color: Color, shift: Int) = Box(
	Modifier
		.offset(x = shift.dp)
		.fillMaxWidth()
		.aspectRatio(1f)
		.border(2.5.dp, color, TweakRowShape),
)

private val TileShape = RoundedCornerShape(12.dp)
