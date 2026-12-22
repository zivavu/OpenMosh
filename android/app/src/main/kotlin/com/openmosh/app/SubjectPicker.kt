package com.openmosh.app

import android.view.Surface
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import com.openmosh.engine.PhotoSegmentation
import com.openmosh.engine.RenderSizing
import com.openmosh.engine.SubjectMaskDetector
import com.openmosh.engine.SubjectMaskMode
import com.openmosh.engine.SubjectMaskProcessor
import kotlin.math.roundToInt

/** Picks which of the subjects found in a photo the mask covers. */
@Composable
fun SubjectPicker(
	segmentation: PhotoSegmentation,
	selectedIds: Set<Int>,
	maskMode: SubjectMaskMode,
	onToggleSubject: (Int) -> Unit,
	onSelectAll: () -> Unit,
	onMaskMode: (SubjectMaskMode) -> Unit,
	onDone: () -> Unit,
) {
	val accent = maskMode.accent
	val total = segmentation.subjects.size
	Box(Modifier.fillMaxSize()) {
		Canvas(
			modifier = Modifier
				.fillMaxSize()
				.pointerInput(segmentation) {
					detectTapGestures { offset ->
						val (fitW, fitH) = RenderSizing.fitSize(
							segmentation.maskWidth,
							segmentation.maskHeight,
							size.width,
							size.height,
						)
						if (fitW <= 0 || fitH <= 0) return@detectTapGestures
						val left = (size.width - fitW) / 2f
						val top = (size.height - fitH) / 2f
						val normX = (offset.x - left) / fitW
						val normY = (offset.y - top) / fitH
						SubjectMaskProcessor.hitTestSubject(segmentation, normX, normY)?.let(onToggleSubject)
					}
				},
		) {
			val (fitW, fitH) = RenderSizing.fitSize(
				segmentation.maskWidth,
				segmentation.maskHeight,
				size.width.roundToInt(),
				size.height.roundToInt(),
			)
			if (fitW <= 0 || fitH <= 0) return@Canvas
			val imgLeft = (size.width - fitW) / 2f
			val imgTop = (size.height - fitH) / 2f
			val cornerR = CornerRadius(10.dp.toPx(), 10.dp.toPx())
			val badgeR = 14.dp.toPx()
			val glyphHalf = 5.dp.toPx()
			val glyphStroke = 2.2.dp.toPx()

			for (subject in segmentation.subjects) {
				val included = subject.id in selectedIds
				val x = imgLeft + (subject.startX.toFloat() / segmentation.maskWidth) * fitW
				val y = imgTop + (subject.startY.toFloat() / segmentation.maskHeight) * fitH
				val w = (subject.width.toFloat() / segmentation.maskWidth) * fitW
				val h = (subject.height.toFloat() / segmentation.maskHeight) * fitH

				drawRoundRect(
					color = if (included) accent.copy(alpha = 0.88f) else Color.White.copy(alpha = 0.4f),
					topLeft = Offset(x, y),
					size = Size(w, h),
					cornerRadius = cornerR,
					style = Stroke(width = if (included) 2.dp.toPx() else 1.4.dp.toPx()),
				)

				val cx = x + w * 0.5f
				val cy = y + h * 0.5f
				drawCircle(
					color = if (included) accent else OpenMoshColors.Ink.copy(alpha = 0.78f),
					radius = badgeR,
					center = Offset(cx, cy),
				)
				if (!included) {
					drawCircle(
						color = Color.White.copy(alpha = 0.85f),
						radius = badgeR,
						center = Offset(cx, cy),
						style = Stroke(width = 1.5.dp.toPx()),
					)
				}
				val glyphColor = if (included) OpenMoshColors.Ink else Color.White
				// Horizontal bar (minus when included, plus when excluded)
				drawLine(
					color = glyphColor,
					start = Offset(cx - glyphHalf, cy),
					end = Offset(cx + glyphHalf, cy),
					strokeWidth = glyphStroke,
					cap = StrokeCap.Round,
				)
				if (!included) {
					drawLine(
						color = glyphColor,
						start = Offset(cx, cy - glyphHalf),
						end = Offset(cx, cy + glyphHalf),
						strokeWidth = glyphStroke,
						cap = StrokeCap.Round,
					)
				}
			}
		}

		Scrim(Alignment.TopCenter, 160, 0.75f)
		Row(
			verticalAlignment = Alignment.CenterVertically,
			modifier = Modifier
				.align(Alignment.TopCenter)
				.fillMaxWidth()
				.safeDrawingPadding()
				.padding(start = 20.dp, end = 12.dp, top = 6.dp),
		) {
			Text(
				text = "Tap to pick subjects",
				style = OpenMoshType.Heading,
				color = OpenMoshColors.TextPrimary,
				maxLines = 1,
				modifier = Modifier.weight(1f),
			)
			CommitPill("Done", onDone)
		}

		Column(
			verticalArrangement = Arrangement.spacedBy(6.dp),
			modifier = Modifier
				.align(Alignment.BottomCenter)
				.fillMaxWidth()
				.background(OpenMoshColors.Surface, PanelShape)
				.windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal))
				.padding(12.dp),
		) {
			PickerRow("${selectedIds.size} of $total picked") {
				if (selectedIds.size < total) OptionChip("Pick all", on = false, onClick = onSelectAll)
			}
			PickerRow("Mosh") {
				OptionChip("Background", maskMode == SubjectMaskMode.BACKGROUND) { onMaskMode(SubjectMaskMode.BACKGROUND) }
				OptionChip("Subject", maskMode == SubjectMaskMode.SUBJECT) { onMaskMode(SubjectMaskMode.SUBJECT) }
			}
		}
	}
}

@Composable
private fun PickerRow(label: String, options: @Composable RowScope.() -> Unit) {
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

/** What the mask looks for in a photo, and the way to choose among what it found. */
@Composable
fun SubjectFinder(
	detector: SubjectMaskDetector,
	accent: Color,
	picked: Int,
	found: Int,
	onDetector: (SubjectMaskDetector) -> Unit,
	onPick: () -> Unit,
) {
	Row(
		Modifier
			.clip(CircleShape)
			.background(OpenMoshColors.Surface.copy(alpha = 0.92f))
			.padding(horizontal = 6.dp),
	) {
		FinderWord("Anything", detector == SubjectMaskDetector.ANY, accent) { onDetector(SubjectMaskDetector.ANY) }
		FinderWord("People", detector == SubjectMaskDetector.PERSON, accent) { onDetector(SubjectMaskDetector.PERSON) }
		if (found > 0) {
			FinderWord(if (picked < found) "Pick $picked/$found" else "Pick", on = false, accent, onPick)
		}
	}
}

@Composable
private fun FinderWord(label: String, on: Boolean, accent: Color, onClick: () -> Unit) {
	Box(
		contentAlignment = Alignment.Center,
		modifier = Modifier
			.height(44.dp)
			.clickable(role = Role.Button, onClick = onClick)
			.padding(horizontal = 12.dp),
	) {
		Text(label, style = OpenMoshType.Tab, color = if (on) accent else OpenMoshColors.TextPrimary, maxLines = 1)
	}
}

/** The color each side of the mask goes by. */
val SubjectMaskMode.accent: Color
	get() = if (this == SubjectMaskMode.SUBJECT) OpenMoshColors.Mosh else OpenMoshColors.Live
