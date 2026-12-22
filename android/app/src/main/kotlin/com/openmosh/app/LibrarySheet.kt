package com.openmosh.app

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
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
	onDeleteSaved: (Preset) -> Unit,
	onUnlikeStarter: (Preset) -> Unit,
	onDismiss: () -> Unit,
) {
	MoshSheet("Saved", onDismiss) {
		if (savedPresets.isEmpty() && likedStarters.isEmpty()) {
			Text(
				text = "Nothing here yet. Save a look, or double-tap the picture, to keep it.",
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
					PresetRow(pack, preset, null, { onOpenPreset(preset) }) { onDeleteSaved(preset) }
				}
			}
			if (likedStarters.isNotEmpty()) {
				item { SectionName("Bookmarked") }
				items(likedStarters, key = { it.id }) { preset ->
					PresetRow(pack, preset, preset.author, { onOpenPreset(preset) }) { onUnlikeStarter(preset) }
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
	onRemove: () -> Unit,
) {
	Row(
		verticalAlignment = Alignment.CenterVertically,
		modifier = Modifier
			.fillMaxWidth()
			.clip(RowShape)
			.background(OpenMoshColors.Control)
			.clickable(role = Role.Button, onClick = onOpen)
			.padding(start = 18.dp, end = 4.dp, top = 12.dp, bottom = 12.dp),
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
		BareIconButton(MoshIcons.Trash, "Remove ${preset.name}", onRemove, tint = OpenMoshColors.TextSecondary)
	}
}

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
