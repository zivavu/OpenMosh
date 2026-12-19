package com.openmosh.app

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.openmosh.engine.EffectPack
import com.openmosh.engine.Preset

/** Saved custom presets and bookmarked looks from either feed. */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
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
	val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
	val total = savedPresets.size + likedStarters.size

	ModalBottomSheet(
		onDismissRequest = onDismiss,
		sheetState = sheetState,
		containerColor = OpenMoshColors.Surface,
	) {
		Column(
			Modifier
				.fillMaxWidth()
				.fillMaxHeight(0.65f)
				.padding(horizontal = 16.dp),
		) {
			Text(
				text = if (total == 0) "Saved" else "Saved ($total)",
				color = OpenMoshColors.TextPrimary,
				fontSize = 18.sp,
				fontWeight = FontWeight.SemiBold,
			)
			Spacer(Modifier.height(10.dp))
			HorizontalDivider(color = OpenMoshColors.Line)

			if (total == 0) {
				Box(
					contentAlignment = Alignment.Center,
					modifier = Modifier
						.fillMaxWidth()
						.weight(1f)
						.padding(24.dp),
				) {
					Text(
						text = "Nothing saved yet. Tap Save or double-tap any look to keep it here.",
						color = OpenMoshColors.TextSecondary,
						fontSize = 14.sp,
					)
				}
			} else {
				LazyColumn(
					verticalArrangement = Arrangement.spacedBy(8.dp),
					modifier = Modifier
						.fillMaxWidth()
						.weight(1f)
						.padding(top = 12.dp, bottom = 20.dp),
				) {
					if (savedPresets.isNotEmpty()) {
						item {
							Text(
								text = "Your presets",
								color = OpenMoshColors.TextMuted,
								fontSize = 12.sp,
								fontWeight = FontWeight.Medium,
								modifier = Modifier.padding(bottom = 2.dp),
							)
						}
						items(savedPresets, key = { it.id }) { preset ->
							PresetRow(
								pack = pack,
								preset = preset,
								subtitle = preset.author ?: "You",
								onClick = { onOpenPreset(preset) },
								onRemove = { onDeleteSaved(preset) },
							)
						}
					}

					if (likedStarters.isNotEmpty()) {
						item {
							Text(
								text = "Bookmarked",
								color = OpenMoshColors.TextMuted,
								fontSize = 12.sp,
								fontWeight = FontWeight.Medium,
								modifier = Modifier.padding(top = if (savedPresets.isNotEmpty()) 8.dp else 0.dp, bottom = 2.dp),
							)
						}
						items(likedStarters, key = { it.id }) { preset ->
							PresetRow(
								pack = pack,
								preset = preset,
								subtitle = preset.author.orEmpty(),
								onClick = { onOpenPreset(preset) },
								onRemove = { onUnlikeStarter(preset) },
							)
						}
					}
				}
			}
		}
	}
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PresetRow(
	pack: EffectPack,
	preset: Preset,
	subtitle: String,
	onClick: () -> Unit,
	onRemove: () -> Unit,
) {
	Row(
		verticalAlignment = Alignment.CenterVertically,
		modifier = Modifier
			.fillMaxWidth()
			.clip(RoundedCornerShape(12.dp))
			.background(OpenMoshColors.Raised)
			.border(1.dp, OpenMoshColors.Line, RoundedCornerShape(12.dp))
			.clickable(onClick = onClick)
			.padding(start = 14.dp, end = 6.dp, top = 10.dp, bottom = 10.dp),
	) {
		Column(
			verticalArrangement = Arrangement.spacedBy(6.dp),
			modifier = Modifier.weight(1f),
		) {
			Row(
				verticalAlignment = Alignment.CenterVertically,
				horizontalArrangement = Arrangement.spacedBy(8.dp),
			) {
				Text(
					text = preset.name,
					color = OpenMoshColors.TextPrimary,
					fontSize = 15.sp,
					fontWeight = FontWeight.Medium,
					maxLines = 1,
					overflow = TextOverflow.Ellipsis,
				)
				if (subtitle.isNotBlank()) {
					Text(
						text = subtitle,
						color = OpenMoshColors.TextSecondary,
						fontSize = 12.sp,
						maxLines = 1,
					)
				}
			}
			FlowRow(
				horizontalArrangement = Arrangement.spacedBy(5.dp),
				verticalArrangement = Arrangement.spacedBy(5.dp),
			) {
				for (entry in preset.effects) {
					val label = pack.effect(entry.defId)?.name ?: entry.defId
					Text(
						text = label,
						color = OpenMoshColors.TextSecondary,
						fontSize = 11.sp,
						modifier = Modifier
							.clip(RoundedCornerShape(999.dp))
							.background(OpenMoshColors.Surface)
							.border(1.dp, OpenMoshColors.Line, RoundedCornerShape(999.dp))
							.padding(horizontal = 8.dp, vertical = 3.dp),
					)
				}
			}
		}
		IconButton(onClick = onRemove) {
			Icon(
				imageVector = MoshIcons.Trash,
				contentDescription = "Remove ${preset.name}",
				tint = OpenMoshColors.TextSecondary,
				modifier = Modifier.size(18.dp),
			)
		}
	}
}
