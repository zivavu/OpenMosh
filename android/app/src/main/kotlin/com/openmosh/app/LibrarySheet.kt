package com.openmosh.app

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.input.InputTransformation
import androidx.compose.foundation.text.input.TextFieldLineLimits
import androidx.compose.foundation.text.input.maxLength
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.openmosh.engine.EffectPack
import com.openmosh.engine.Preset

/** The user's own presets, and the starters they bookmarked. */
@Composable
fun LibrarySheet(
	pack: EffectPack,
	savedPresets: List<Preset>,
	likedStarters: List<Preset>,
	onOpenPreset: (Preset) -> Unit,
	onRename: (Preset, String) -> Unit,
	onDeleteSaved: (Preset) -> Unit,
	onUnlikeStarter: (Preset) -> Unit,
	/** The preset whose visibility is being changed. */
	changingVisibility: String?,
	onPublic: (Preset, Boolean) -> Unit,
	onAccount: () -> Unit,
	onDismiss: () -> Unit,
) {
	var renaming by remember { mutableStateOf<String?>(null) }
	MoshSheet(
		"Saved presets",
		onDismiss,
		action = { BareIconButton(MoshIcons.Person, "Account", onAccount) },
	) {
		if (savedPresets.isEmpty() && likedStarters.isEmpty()) {
			Text(
				text = "Nothing here yet. Save a preset, or double-tap the picture, to keep its effects.",
				style = OpenMoshType.Label,
				color = OpenMoshColors.TextSecondary,
				modifier = Modifier.padding(start = 12.dp, end = 12.dp, top = 4.dp, bottom = 28.dp),
			)
			return@MoshSheet
		}
		LazyColumn(
			verticalArrangement = Arrangement.spacedBy(6.dp),
			modifier = Modifier
				.fillMaxWidth()
				.fillMaxHeight(0.65f)
				.clip(RowShape),
		) {
			if (savedPresets.isNotEmpty()) {
				item { SectionName("Your presets") }
				items(savedPresets, key = { it.id }) { preset ->
					if (renaming == preset.id) {
						RenameRow(pack, preset, onDone = { renaming = null }) { onRename(preset, it) }
					} else {
						PresetRow(
							pack = pack,
							preset = preset,
							author = preset.author,
							onOpen = { onOpenPreset(preset) },
							onRename = { renaming = preset.id },
							onRemove = { onDeleteSaved(preset) },
							visibility = {
								// Someone else's look stays theirs to share.
								if (preset.author == null) {
									VisibilityButton(preset, preset.id == changingVisibility) { onPublic(preset, !preset.isPublic) }
								}
							},
						)
					}
				}
			}
			if (likedStarters.isNotEmpty()) {
				item { SectionName("Bookmarked") }
				items(likedStarters, key = { it.id }) { preset ->
					PresetRow(
						pack = pack,
						preset = preset,
						author = preset.author,
						onOpen = { onOpenPreset(preset) },
						onRename = null,
						onRemove = { onUnlikeStarter(preset) },
					)
				}
			}
		}
	}
}

@Composable
private fun SectionName(text: String) = Text(
	text = text,
	style = OpenMoshType.Caption,
	color = OpenMoshColors.TextSecondary,
	modifier = Modifier
		.padding(start = 12.dp, top = 6.dp)
		.semantics { heading() },
)

@Composable
private fun PresetRow(
	pack: EffectPack,
	preset: Preset,
	author: String?,
	onOpen: () -> Unit,
	onRename: (() -> Unit)?,
	onRemove: () -> Unit,
	visibility: @Composable () -> Unit = {},
) {
	Row(
		verticalAlignment = Alignment.CenterVertically,
		modifier = Modifier
			.clip(RowShape)
			.clickable(role = Role.Button, onClick = onOpen)
			.presetRow(),
	) {
		Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.weight(1f)) {
			Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
				Text(
					text = preset.name,
					style = OpenMoshType.EffectName,
					color = OpenMoshColors.TextPrimary,
					maxLines = 1,
					overflow = TextOverflow.Ellipsis,
					modifier = Modifier.weight(1f, fill = false),
				)
				if (author != null) Text(author, style = OpenMoshType.Caption, color = OpenMoshColors.TextSecondary, maxLines = 1)
			}
			EffectNames(pack, preset)
		}
		visibility()
		if (onRename != null) {
			BareIconButton(MoshIcons.Pencil, "Rename ${preset.name}", onRename, tint = OpenMoshColors.TextSecondary)
		}
		BareIconButton(MoshIcons.Trash, "Remove ${preset.name}", onRemove, tint = OpenMoshColors.TextSecondary)
	}
}

@Composable
private fun VisibilityButton(preset: Preset, busy: Boolean, onToggle: () -> Unit) {
	if (busy) {
		Box(contentAlignment = Alignment.Center, modifier = Modifier.size(48.dp)) { Spinner(20) }
	} else if (preset.isPublic) {
		BareIconButton(MoshIcons.Globe, "Make ${preset.name} private", onToggle, tint = OpenMoshColors.Live)
	} else {
		BareIconButton(MoshIcons.Lock, "Make ${preset.name} public", onToggle, tint = OpenMoshColors.TextSecondary)
	}
}

/** A row while its name is being typed. The name is kept however the typing ends. */
@Composable
private fun RenameRow(pack: EffectPack, preset: Preset, onDone: () -> Unit, onRename: (String) -> Unit) {
	val name = rememberTextFieldState(preset.name, TextRange(0, preset.name.length))
	val focus = remember { FocusRequester() }
	val latestRename by rememberUpdatedState(onRename)
	LaunchedEffect(Unit) { focus.requestFocus() }
	DisposableEffect(Unit) { onDispose { latestRename(name.text.toString()) } }
	Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.presetRow()) {
		Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.weight(1f)) {
			BasicTextField(
				state = name,
				inputTransformation = InputTransformation.maxLength(Preset.NAME_LENGTH),
				lineLimits = TextFieldLineLimits.SingleLine,
				textStyle = OpenMoshType.EffectName.copy(color = Color.White),
				cursorBrush = SolidColor(OpenMoshColors.Live),
				keyboardOptions = KeyboardOptions(
					capitalization = KeyboardCapitalization.Words,
					imeAction = ImeAction.Done,
				),
				onKeyboardAction = { onDone() },
				modifier = Modifier
					.fillMaxWidth()
					.focusRequester(focus)
					.semantics { contentDescription = "Preset name" },
			)
			EffectNames(pack, preset)
		}
		BareIconButton(MoshIcons.Check, "Keep the name", onDone, tint = OpenMoshColors.Live)
	}
}

private fun Modifier.presetRow() =
	fillMaxWidth()
		.background(OpenMoshColors.Control, RowShape)
		.padding(start = 18.dp, end = 4.dp, top = 12.dp, bottom = 12.dp)

@Composable
private fun EffectNames(pack: EffectPack, preset: Preset) = FlowRow(
	horizontalArrangement = Arrangement.spacedBy(5.dp),
	verticalArrangement = Arrangement.spacedBy(5.dp),
) {
	for (entry in preset.effects) {
		Text(
			text = pack.effect(entry.defId)?.name ?: entry.defId,
			style = OpenMoshType.Caption,
			color = OpenMoshColors.TextPrimary.copy(alpha = 0.8f),
			modifier = Modifier
				.background(OpenMoshColors.ControlFill, CircleShape)
				.padding(horizontal = 9.dp, vertical = 4.dp),
		)
	}
}
