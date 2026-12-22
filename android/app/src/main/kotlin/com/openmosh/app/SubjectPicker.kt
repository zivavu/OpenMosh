package com.openmosh.app

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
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
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.toSize
import com.openmosh.engine.PhotoSegmentation
import com.openmosh.engine.RenderSizing
import com.openmosh.engine.SubjectMaskDetector
import com.openmosh.engine.SubjectMaskMode
import com.openmosh.engine.SubjectMaskProcessor
import com.openmosh.engine.SubjectStroke
import kotlin.math.roundToInt

/** Picks which of a photo's subjects the mask covers, and adds any the user draws over. */
@Composable
fun SubjectPicker(
	picks: SubjectPicks,
	maskMode: SubjectMaskMode,
	onDraw: (SubjectStroke) -> Unit,
	onMaskMode: (SubjectMaskMode) -> Unit,
	onDone: () -> Unit,
) {
	val accent = maskMode.accent
	val total = picks.segmentation.subjects.size
	val currentPicks by rememberUpdatedState(picks)
	val currentOnDraw by rememberUpdatedState(onDraw)
	val finger = remember { mutableStateListOf<Offset>() }
	val density = LocalDensity.current
	val headerBottom = with(density) { WindowInsets.safeDrawing.getTop(this) + HeaderHeight.toPx() }
	var panelHeight by remember { mutableIntStateOf(0) }
	fun marksOn(size: Size) = with(density) {
		val edge = DeleteRadius.toPx() + 4.dp.toPx()
		val area = Rect(edge, headerBottom + edge, size.width - edge, size.height - panelHeight - edge)
		picks.segmentation.marksIn(picks.segmentation.fitIn(size), area, MarkSpacing.toPx())
	}
	val currentMarksOn by rememberUpdatedState(::marksOn)
	Box(Modifier.fillMaxSize()) {
		Scrim(Alignment.TopCenter, 160, 0.75f)
		Canvas(
			modifier = Modifier
				.fillMaxSize()
				.pointerInput(Unit) {
					awaitEachGesture {
						val down = awaitFirstDown()
						var drawing = false
						try {
							while (true) {
								val change = awaitPointerEvent().changes.firstOrNull { it.id == down.id } ?: break
								if (!drawing && (change.position - down.position).getDistance() > viewConfiguration.touchSlop) {
									drawing = true
									finger.add(down.position)
								}
								if (drawing && (change.position - finger.last()).getDistance() >= 3.dp.toPx()) {
									finger.add(change.position)
								}
								change.consume()
								if (change.pressed) continue
								val photo = currentPicks.segmentation.fitIn(size.toSize())
								if (drawing) {
									currentOnDraw(photo.toStroke(finger, BrushRadius.toPx()))
								} else {
									val doomed = currentMarksOn(size.toSize()).deleteAt(down.position, DeleteReach.toPx())
									if (doomed != null) {
										currentPicks.delete(doomed)
									} else {
										val at = photo.toPhoto(down.position)
										SubjectMaskProcessor.hitTestSubject(currentPicks.segmentation, at.x, at.y)
											?.let(currentPicks::toggle)
									}
								}
								break
							}
						} finally {
							finger.clear()
						}
					}
				},
		) {
			val segmentation = picks.segmentation
			val selectedIds = picks.selectedIds
			val photo = segmentation.fitIn(size)
			val cornerR = CornerRadius(10.dp.toPx(), 10.dp.toPx())
			val badgeR = 14.dp.toPx()
			val glyphHalf = 5.dp.toPx()
			val glyphStroke = 2.2.dp.toPx()

			clipRect(photo.left, photo.top, photo.right, photo.bottom) {
				for (stroke in picks.pending) {
					val points = List(stroke.points.size / 2) {
						photo.toScreen(stroke.points[it * 2], stroke.points[it * 2 + 1])
					}
					drawPaint(points, stroke.radius * photo.width, accent.copy(alpha = 0.3f))
				}
				drawPaint(finger, BrushRadius.toPx(), accent.copy(alpha = 0.5f))
			}
			if (finger.isNotEmpty()) return@Canvas

			val marks = marksOn(size)
			for (mark in marks) {
				val included = mark.id in selectedIds

				drawRoundRect(
					color = if (included) accent.copy(alpha = 0.88f) else Color.White.copy(alpha = 0.4f),
					topLeft = mark.box.topLeft,
					size = mark.box.size,
					cornerRadius = cornerR,
					style = Stroke(width = if (included) 2.dp.toPx() else 1.4.dp.toPx()),
				)

				val (cx, cy) = mark.badge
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
			for (mark in marks) drawDelete(mark.delete)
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
				text = if (total == 0) "Draw over a subject" else "Tap or draw to pick subjects",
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
				.onSizeChanged { panelHeight = it.height }
				.background(OpenMoshColors.Surface, PanelShape)
				.windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal))
				.padding(12.dp),
		) {
			val picked = picks.selectedIds.size
			val status = when {
				picks.busy -> "Finding the subject…"
				total == 0 -> "Nothing picked yet"
				else -> "$picked of $total picked"
			}
			PickerRow(status) {
				if (picks.canUndo) OptionChip("Undo", on = false, onClick = picks::undo)
				if (picked < total && !picks.busy) OptionChip("Pick all", on = false, onClick = picks::pickAll)
			}
			PickerRow("Mosh") {
				OptionChip("Background", maskMode == SubjectMaskMode.BACKGROUND) { onMaskMode(SubjectMaskMode.BACKGROUND) }
				OptionChip("Subject", maskMode == SubjectMaskMode.SUBJECT) { onMaskMode(SubjectMaskMode.SUBJECT) }
			}
		}
	}
}

private val BrushRadius = 14.dp
private val DeleteRadius = 11.dp
private val DeleteReach = 22.dp
private val MarkSpacing = 30.dp
private val HeaderHeight = 56.dp

private fun PhotoSegmentation.marksIn(photo: Rect, area: Rect, spacing: Float) = placeMarks(
	subjects.map { subject ->
		val (anchorX, anchorY) = subject.anchor
		val box = Rect(
			photo.toScreen(subject.startX.toFloat() / maskWidth, subject.startY.toFloat() / maskHeight),
			photo.toScreen(
				(subject.startX + subject.width).toFloat() / maskWidth,
				(subject.startY + subject.height).toFloat() / maskHeight,
			),
		)
		Triple(subject.id, box, photo.toScreen((anchorX + 0.5f) / maskWidth, (anchorY + 0.5f) / maskHeight))
	},
	area,
	spacing,
)

private fun DrawScope.drawDelete(at: Offset) {
	val arm = 3.8.dp.toPx()
	drawCircle(OpenMoshColors.TextPrimary, DeleteRadius.toPx(), at)
	for (tilt in listOf(Offset(arm, arm), Offset(arm, -arm))) {
		drawLine(OpenMoshColors.Ink, at - tilt, at + tilt, strokeWidth = 2.dp.toPx(), cap = StrokeCap.Round)
	}
}

/** Where the photo sits on a screen of [size]. */
private fun PhotoSegmentation.fitIn(size: Size): Rect {
	val (w, h) = RenderSizing.fitSize(maskWidth, maskHeight, size.width.roundToInt(), size.height.roundToInt())
	return Rect(Offset((size.width - w) / 2f, (size.height - h) / 2f), Size(w.toFloat(), h.toFloat()))
}

private fun Rect.toPhoto(at: Offset) = Offset((at.x - left) / width, (at.y - top) / height)

private fun Rect.toScreen(x: Float, y: Float) = Offset(left + x * width, top + y * height)

private fun Rect.toStroke(points: List<Offset>, radius: Float) = SubjectStroke(
	points = FloatArray(points.size * 2) { i -> toPhoto(points[i / 2]).let { if (i % 2 == 0) it.x else it.y } },
	radius = radius / width,
)

private fun DrawScope.drawPaint(points: List<Offset>, radius: Float, color: Color) {
	if (points.isEmpty()) return
	val path = Path().apply {
		moveTo(points[0].x, points[0].y)
		for (point in points) lineTo(point.x, point.y)
	}
	drawPath(path, color, style = Stroke(radius * 2, cap = StrokeCap.Round, join = StrokeJoin.Round))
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
	canDraw: Boolean,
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
		if (canDraw) {
			val label = when {
				found == 0 -> "Draw"
				picked < found -> "Pick $picked/$found"
				else -> "Pick"
			}
			FinderWord(label, on = false, accent, onPick)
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
