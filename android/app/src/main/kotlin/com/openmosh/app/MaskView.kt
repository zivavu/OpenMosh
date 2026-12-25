package com.openmosh.app

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.unit.dp
import com.openmosh.engine.SubjectMaskDetector
import com.openmosh.engine.SubjectMaskMode
import com.openmosh.engine.SubjectStroke

/** What the mask found in a photo. [picks] is null until there is something to pick from. */
class PhotoSubjects(
	val picks: SubjectPicks?,
	val finding: Boolean,
	val detector: SubjectMaskDetector,
	/** Without people in the photo there's only one thing to find, so nothing to choose. */
	val hasPeople: Boolean,
	val onDetector: (SubjectMaskDetector) -> Unit,
	val onDraw: (SubjectStroke) -> Unit,
)

/** Which part of the picture gets moshed. The live camera has no [subjects] to choose among. */
@Composable
fun MaskView(
	mode: SubjectMaskMode,
	softEdge: Float,
	subjects: PhotoSubjects?,
	toast: String?,
	onMode: (SubjectMaskMode) -> Unit,
	onSoftEdge: (Float) -> Unit,
	onDone: () -> Unit,
) {
	val shown = subjects.takeIf { mode != SubjectMaskMode.OFF }
	var panelHeight by remember { mutableIntStateOf(0) }
	Box(Modifier.fillMaxSize()) {
		Scrim(Alignment.TopCenter, 160, 0.75f)
		shown?.picks?.let { picks ->
			SubjectCanvas(
				picks = picks,
				accent = mode.accent,
				panelHeight = panelHeight,
				onDraw = shown.onDraw.takeIf { shown.detector == SubjectMaskDetector.ANY },
			)
		}

		Row(
			verticalAlignment = Alignment.CenterVertically,
			modifier = Modifier
				.align(Alignment.TopCenter)
				.fillMaxWidth()
				.safeDrawingPadding()
				.padding(start = 20.dp, end = 12.dp, top = 6.dp),
		) {
			Text(
				text = shown?.hint ?: "Mask",
				style = OpenMoshType.Heading,
				color = OpenMoshColors.TextPrimary,
				maxLines = 1,
				modifier = Modifier.weight(1f),
			)
			CommitPill("Done", onDone)
		}

		Toast(
			toast,
			Modifier
				.align(Alignment.TopCenter)
				.safeDrawingPadding()
				.padding(top = 64.dp),
		)

		Column(
			verticalArrangement = Arrangement.spacedBy(6.dp),
			modifier = Modifier
				.align(Alignment.BottomCenter)
				.fillMaxWidth()
				.onSizeChanged { panelHeight = it.height }
				.background(OpenMoshColors.Surface, PanelShape)
				.pointerInput(Unit) { detectTapGestures {} }
				.windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal))
				.padding(12.dp),
		) {
			if (shown != null) {
				PanelRow(shown.status) {
					val picks = shown.picks ?: return@PanelRow
					if (picks.canUndo) OptionChip("Undo", on = false, onClick = picks::undo)
					if (picks.selectedIds.size < picks.segmentation.subjects.size && !picks.busy) {
						OptionChip("Pick all", on = false, onClick = picks::pickAll)
					}
				}
				if (shown.hasPeople) {
					PanelRow("Find") {
						for ((detector, label) in DETECTORS) {
							OptionChip(label, detector == shown.detector) { shown.onDetector(detector) }
						}
					}
				}
			}
			if (mode != SubjectMaskMode.OFF) {
				if (subjects == null) {
					PanelRow("Find") {
						Text(
							text = "Only people on live camera",
							style = OpenMoshType.Label,
							color = OpenMoshColors.TextSecondary,
							maxLines = 1,
							modifier = Modifier.padding(end = 12.dp),
						)
					}
				}
				LevelRow("Soft edge", "inwards to outwards", softEdge, -1f..1f, onSoftEdge)
			}
			PanelRow("Mosh") {
				for ((option, label) in MODES) OptionChip(label, option == mode) { onMode(option) }
			}
		}
	}
}

private val PhotoSubjects.hint: String
	get() = when {
		detector == SubjectMaskDetector.PERSON -> "Tap people to pick them"
		picks?.segmentation?.subjects.isNullOrEmpty() -> "Draw over a subject"
		else -> "Tap or draw to pick subjects"
	}

private val PhotoSubjects.status: String
	get() {
		val total = picks?.segmentation?.subjects.orEmpty().size
		return when {
			finding || picks?.busy == true -> "Finding the subject…"
			total > 0 -> "${picks?.selectedIds.orEmpty().size} of $total picked"
			else -> "Nothing picked yet"
		}
	}

private val DETECTORS = listOf(SubjectMaskDetector.ANY to "Anything", SubjectMaskDetector.PERSON to "People")

private val MODES = listOf(
	SubjectMaskMode.OFF to "All",
	SubjectMaskMode.BACKGROUND to "Background",
	SubjectMaskMode.SUBJECT to "Subject",
)

@Composable
private fun PanelRow(label: String, options: @Composable RowScope.() -> Unit) {
	Row(
		verticalAlignment = Alignment.CenterVertically,
		modifier = Modifier
			.fillMaxWidth()
			.height(50.dp)
			.background(OpenMoshColors.Control, RowShape)
			.padding(start = 18.dp, end = 6.dp),
	) {
		Text(label, style = OpenMoshType.Label, color = OpenMoshColors.TextPrimary, maxLines = 1)
		Spacer(Modifier.weight(1f))
		options()
	}
}

/** The color each side of the mask goes by. */
val SubjectMaskMode.accent: Color
	get() = if (this == SubjectMaskMode.SUBJECT) OpenMoshColors.Mosh else OpenMoshColors.Live
