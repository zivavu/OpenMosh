package com.openmosh.app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.ClipOp
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toAndroidRectF
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.toSize
import com.openmosh.engine.PhotoFraming
import com.openmosh.engine.PhotoRatio

/** Shapes, turns and mirrors the photo itself. It moves under a frame that stays put. */
@Composable
fun CropView(photo: MoshPhoto, onCancel: () -> Unit, onDone: (PhotoFraming) -> Unit) {
	val full = photo.full
	var framing by remember { mutableStateOf(photo.framing) }
	var touching by remember { mutableStateOf(false) }

	BackHandler { onDone(framing) }
	Column(
		Modifier
			.fillMaxSize()
			.background(OpenMoshColors.Ink),
	) {
		Row(
			verticalAlignment = Alignment.CenterVertically,
			modifier = Modifier
				.fillMaxWidth()
				.windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal))
				.padding(start = 6.dp, end = 12.dp, top = 6.dp),
		) {
			BareIconButton(MoshIcons.Close, "Cancel", onCancel)
			Text("Crop", Modifier.weight(1f), style = OpenMoshType.Heading, color = OpenMoshColors.TextPrimary)
			CommitPill("Done", { onDone(framing) })
		}
		Canvas(
			Modifier
				.weight(1f)
				.fillMaxWidth()
				.padding(vertical = 16.dp)
				.pointerInput(Unit) {
					awaitEachGesture {
						awaitFirstDown(requireUnconsumed = false)
						touching = true
						try {
							while (awaitPointerEvent().changes.any { it.pressed }) Unit
						} finally {
							touching = false
						}
					}
				}
				.pointerInput(full) {
					detectTransformGestures { _, pan, zoom, _ ->
						val zoomed = framing.zoomedBy(zoom)
						val scale = zoomed.frameIn(size.toSize(), full.width, full.height).width /
							zoomed.cut(full.width, full.height).width
						framing = zoomed.moved(-pan.x / scale, -pan.y / scale, full.width, full.height)
					}
				},
		) {
			val frame = framing.frameIn(size, full.width, full.height)
			clipRect {
				drawIntoCanvas {
					it.nativeCanvas.drawBitmap(
						full,
						framing.matrixInto(frame.toAndroidRectF(), full.width, full.height),
						FramingPaint,
					)
				}
				clipRect(frame.left, frame.top, frame.right, frame.bottom, ClipOp.Difference) {
					drawRect(OpenMoshColors.Ink.copy(alpha = 0.78f))
				}
			}
			if (touching) drawThirds(frame)
		}
		Column(
			verticalArrangement = Arrangement.spacedBy(6.dp),
			modifier = Modifier
				.fillMaxWidth()
				.background(OpenMoshColors.Surface, PanelShape)
				.windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal))
				.padding(12.dp),
		) {
			RatioRow(PhotoRatio.entries, framing.ratio) { framing = framing.copy(ratio = it) }
			Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
				val half = Modifier.weight(1f)
				QuietPill("Turn", { framing = framing.turned() }, half, MoshIcons.Turn)
				QuietPill("Mirror", { framing = framing.flipped() }, half, MoshIcons.Mirror)
			}
		}
	}
}

@Composable
private fun RatioRow(ratios: List<PhotoRatio>, chosen: PhotoRatio, onChoose: (PhotoRatio) -> Unit) {
	Row(
		verticalAlignment = Alignment.CenterVertically,
		modifier = Modifier
			.fillMaxWidth()
			.height(50.dp)
			.clip(RowShape)
			.background(OpenMoshColors.Control)
			.horizontalScroll(rememberScrollState())
			.padding(horizontal = 6.dp),
	) {
		for (ratio in ratios) OptionChip(ratio.label, ratio == chosen) { onChoose(ratio) }
	}
}

/** Where the kept part sits in a view of [size]. */
private fun PhotoFraming.frameIn(size: Size, width: Int, height: Int): Rect {
	val cut = cut(width, height)
	val scale = minOf(size.width / cut.width, size.height / cut.height)
	val frame = Size(cut.width * scale, cut.height * scale)
	return Rect(Offset((size.width - frame.width) / 2, (size.height - frame.height) / 2), frame)
}

private fun DrawScope.drawThirds(frame: Rect) {
	val color = Color.White.copy(alpha = 0.5f)
	for (third in 1..2) {
		val x = frame.left + frame.width * third / 3
		val y = frame.top + frame.height * third / 3
		drawLine(color, Offset(x, frame.top), Offset(x, frame.bottom), 1.dp.toPx())
		drawLine(color, Offset(frame.left, y), Offset(frame.right, y), 1.dp.toPx())
	}
}
