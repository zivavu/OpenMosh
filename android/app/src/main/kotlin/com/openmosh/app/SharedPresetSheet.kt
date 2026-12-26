package com.openmosh.app

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue

/** What can be done about a preset someone else made. */
@Composable
fun SharedPresetSheet(
	shared: SharedPreset,
	busy: Boolean,
	trouble: String?,
	onReport: (ReportReason) -> Unit,
	onBlock: () -> Unit,
	onDismiss: () -> Unit,
) {
	var reporting by remember { mutableStateOf(false) }
	MoshSheet(if (reporting) "What's wrong with it?" else "\"${shared.preset.name}\" by ${shared.nickname}", onDismiss) {
		Trouble(trouble)
		if (reporting) {
			for (reason in ReportReason.entries) {
				ActionRow(MoshIcons.Flag, reason.label, { onReport(reason) }, enabled = !busy)
			}
		} else {
			ActionRow(MoshIcons.Flag, "Report", { reporting = true }, note = "The preset or the person")
			ActionRow(MoshIcons.EyeOff, "Block ${shared.nickname}", onBlock, note = "Hides everything they share")
		}
	}
}
