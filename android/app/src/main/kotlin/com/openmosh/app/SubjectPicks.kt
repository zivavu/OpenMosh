package com.openmosh.app

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.openmosh.engine.PhotoSegmentation
import com.openmosh.engine.SubjectMaskData
import com.openmosh.engine.SubjectMaskProcessor
import com.openmosh.engine.SubjectSelection
import com.openmosh.engine.SubjectStroke
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** A photo's subjects, found and drawn, and which of them are picked. Used from the main thread. */
class SubjectPicks(
	found: PhotoSegmentation,
	/** False while the photo's own subjects are still unknown, so there's only what's drawn. */
	val detected: Boolean = true,
) {
	/** Strokes that built one subject, on top of what was there before it. */
	private class Drawing(val strokes: List<SubjectStroke>, val before: SubjectSelection)
	private class Step(val selection: SubjectSelection, val drawing: Drawing?)

	/** Whether the photo itself had any, whatever was drawn or deleted since. */
	val foundAny = found.subjects.isNotEmpty()

	var selection by mutableStateOf(SubjectSelection(found, found.subjects.mapTo(HashSet()) { it.id }))
		private set
	/** Strokes still being turned into a subject. */
	var pending by mutableStateOf<List<SubjectStroke>>(emptyList())
		private set
	private var history by mutableStateOf<List<Step>>(emptyList())
	private var lastDrawing: Drawing? = null
	private val turn = Mutex()

	val segmentation get() = selection.segmentation
	val selectedIds get() = selection.selectedIds
	val busy get() = pending.isNotEmpty()
	val canUndo get() = history.isNotEmpty() && !busy
	val edited get() = history.isNotEmpty() || busy

	fun toggle(id: Int) {
		if (busy) return
		change(SubjectSelection(segmentation, if (id in selectedIds) selectedIds - id else selectedIds + id))
	}

	fun delete(id: Int) {
		if (busy) return
		change(SubjectMaskProcessor.remove(selection, id))
	}

	fun pickAll() {
		if (busy) return
		change(SubjectSelection(segmentation, segmentation.subjects.mapTo(HashSet()) { it.id }))
	}

	fun undo() {
		if (!canUndo) return
		val step = history.last()
		history = history.dropLast(1)
		selection = step.selection
		lastDrawing = step.drawing
	}

	/**
	 * Turns [stroke] into a subject through [find]. A stroke touching the last drawing's paint adds to
	 * that subject. Returns false when [find] came back with nothing.
	 */
	suspend fun draw(
		stroke: SubjectStroke,
		find: suspend (strokes: List<SubjectStroke>, width: Int, height: Int) -> SubjectMaskData?,
	): Boolean {
		pending = pending + stroke
		try {
			return turn.withLock {
				val width = segmentation.maskWidth
				val height = segmentation.maskHeight
				val aspect = height.toFloat() / width
				val extended = lastDrawing?.takeIf { last -> last.strokes.any { it.touches(stroke, aspect) } }
				val drawing = Drawing(extended?.strokes.orEmpty() + stroke, extended?.before ?: selection)
				val mask = find(drawing.strokes, width, height) ?: return@withLock false
				val next = withContext(Dispatchers.Default) { SubjectMaskProcessor.addDrawn(drawing.before, mask) }
				change(next, drawing)
				true
			}
		} finally {
			pending = pending - stroke
		}
	}

	private fun change(next: SubjectSelection, drawing: Drawing? = null) {
		if (next.segmentation !== segmentation || next.selectedIds != selectedIds) {
			history = (history + Step(selection, lastDrawing)).takeLast(MAX_STEPS)
			selection = next
		}
		lastDrawing = drawing
	}

	private companion object {
		const val MAX_STEPS = 20
	}
}
