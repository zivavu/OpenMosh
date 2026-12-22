package com.openmosh.engine

import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

/** One finger stroke: x, y pairs in 0..1 of the photo, [radius] as a fraction of the photo's width. */
class SubjectStroke(val points: FloatArray, val radius: Float) {
	init {
		require(points.isNotEmpty() && points.size % 2 == 0) { "a stroke needs x, y pairs" }
	}

	/** True when the two strokes' paint overlaps on a photo [aspect] times as tall as it is wide. */
	fun touches(other: SubjectStroke, aspect: Float) = reaches(other, aspect) || other.reaches(this, aspect)

	private fun reaches(other: SubjectStroke, aspect: Float): Boolean {
		val reach = radius + other.radius
		for (i in points.indices step 2) {
			val x = points[i]
			val y = points[i + 1] * aspect
			for (j in 0 until max(1, other.points.size / 2 - 1)) {
				if (other.distanceToSegment(j, x, y, 1f, aspect) <= reach) return true
			}
		}
		return false
	}

	/** With its ends joined when they nearly meet, the way a circle around something is drawn. */
	internal fun closedUp(aspect: Float): SubjectStroke {
		fun gap(a: Int, b: Int) = hypot(points[b] - points[a], (points[b + 1] - points[a + 1]) * aspect)
		var length = 0f
		for (i in 2 until points.size step 2) length += gap(i - 2, i)
		if (gap(0, points.size - 2) > length * CLOSING_GAP) return this
		return SubjectStroke(points + points[0] + points[1], radius)
	}

	private companion object {
		const val CLOSING_GAP = 0.2f
	}

	/** Distance from ([px], [py]) to segment [index], with the stroke scaled by [scaleX], [scaleY]. */
	internal fun distanceToSegment(index: Int, px: Float, py: Float, scaleX: Float, scaleY: Float): Float {
		val a = index * 2
		val b = min(a + 2, points.size - 2)
		val ax = points[a] * scaleX
		val ay = points[a + 1] * scaleY
		val dx = points[b] * scaleX - ax
		val dy = points[b + 1] * scaleY - ay
		val len2 = dx * dx + dy * dy
		val t = if (len2 == 0f) 0f else (((px - ax) * dx + (py - ay) * dy) / len2).coerceIn(0f, 1f)
		return hypot(px - ax - t * dx, py - ay - t * dy)
	}
}

/** Part of a photo in 0..1. */
data class PhotoCrop(val left: Float, val top: Float, val right: Float, val bottom: Float) {
	companion object {
		val FULL = PhotoCrop(0f, 0f, 1f, 1f)
	}
}

/** Finds the object under a hint: both are [SIZE] squares stretched over the crop, row 0 on top. */
fun interface HintedSegmenter {
	/** [hint] marks the wanted object with 1; returns how sure the model is of each pixel, 0..1. */
	fun segment(crop: PhotoCrop, hint: FloatArray): FloatArray

	companion object {
		const val SIZE = 512
	}
}

/**
 * Turns rough strokes into a subject. A line stands for the whole object under it. An area painted
 * over or circled can also be a part of an object, which then keeps the painted shape. Where the
 * model sees no object, the paint itself is the subject.
 */
class DrawnSubjectFinder(
	private val width: Int,
	private val height: Int,
	private val model: HintedSegmenter,
) {
	private val total = width * height

	fun find(strokes: List<SubjectStroke>): SubjectMaskData {
		require(strokes.isNotEmpty()) { "nothing was drawn" }
		val brush = strokes.maxOf { it.radius } * width
		val brushed = rasterize(strokes, width, height, PhotoCrop.FULL) { it.radius * width }
		val paint = paintedArea(strokes, brush)
		val depth = distanceTo(paint, target = false)
		val deepest = depth.max()
		val isArea = deepest > brush * AREA_DEPTH
		val core = if (isArea) {
			val from = max(brush * AREA_DEPTH, deepest * CORE_DEPTH)
			BooleanArray(total) { depth[it] >= min(from, deepest) }
		} else {
			rasterize(strokes, width, height, PhotoCrop.FULL) { LINE_RADIUS * width / HintedSegmenter.SIZE }
		}
		val isScribble = isArea && core.indices.count { core[it] && brushed[it] } * 2 >= core.count { it }
		val drawing = Drawing(strokes, paint, core, isArea, isScribble)

		val near = objectUnder(drawing, cropAround(paint, CLOSE_UP_MARGIN))
		if (near.hit && near.complete) return near.toMask()
		val whole = objectUnder(drawing, PhotoCrop.FULL)
		if (!whole.hit) return if (near.hit) near.toMask() else paintMask(paint, depth)
		if (isArea && whole.paintedShare < PART_SHARE) return partMask(whole, paint, brush)
		return refine(whole, drawing).toMask()
	}

	private class Drawing(
		val strokes: List<SubjectStroke>,
		val paint: BooleanArray,
		val core: BooleanArray,
		val isArea: Boolean,
		/** The area was painted over, not circled. */
		val isScribble: Boolean,
	)

	private inner class Found(
		val alpha: FloatArray,
		/** The model found something under the core of the drawing. */
		val hit: Boolean,
		/** How much of the object is painted over. */
		val paintedShare: Float,
		/** All of it fits in the crop it was looked for in. */
		val complete: Boolean,
	) {
		fun toMask() = maskOf { alpha[it] }
	}

	private fun objectUnder(drawing: Drawing, crop: PhotoCrop): Found {
		val hint = if (drawing.isArea) {
			sampleCore(drawing.core, crop)
		} else {
			val size = HintedSegmenter.SIZE
			val line = rasterize(drawing.strokes, size, size, crop) { LINE_RADIUS }
			FloatArray(line.size) { if (line[it]) 1f else 0f }
		}
		val sure = spread(model.segment(crop, hint), crop)
		val kept = piecesTouching(sure, drawing.core)
		var area = 0
		var painted = 0
		var paint = 0
		var core = 0
		var coreFound = 0
		val alpha = FloatArray(total)
		for (i in 0 until total) {
			if (drawing.paint[i]) paint++
			if (drawing.core[i]) core++
			if (!kept[i]) continue
			alpha[i] = smoothstep(SURE_LO, SURE_HI, sure[i])
			if (sure[i] < 0.5f) continue
			area++
			if (drawing.paint[i]) painted++
			if (drawing.core[i]) coreFound++
		}
		return Found(
			alpha = alpha,
			hit = area > 0 && coreFound >= core * HIT_SHARE && (!drawing.isScribble || painted >= paint * SHARD_SHARE),
			paintedShare = if (area == 0) 0f else painted.toFloat() / area,
			complete = !runsOff(alpha, crop),
		)
	}

	/** True when the object is cut off by an edge of [crop] that isn't the photo's own. */
	private fun runsOff(alpha: FloatArray, crop: PhotoCrop): Boolean {
		val left = ceil(crop.left * width).toInt()
		val top = ceil(crop.top * height).toInt()
		val right = floor(crop.right * width).toInt() - 1
		val bottom = floor(crop.bottom * height).toInt() - 1
		var cut = 0
		for (y in top..bottom) {
			if (left > 0 && alpha[y * width + left] >= 0.5f) cut++
			if (right < width - 1 && alpha[y * width + right] >= 0.5f) cut++
		}
		for (x in left..right) {
			if (top > 0 && alpha[top * width + x] >= 0.5f) cut++
			if (bottom < height - 1 && alpha[bottom * width + x] >= 0.5f) cut++
		}
		return cut > (right - left + bottom - top) * RUNS_OFF
	}

	/** Looks again from up close at an object that fills little of the photo, for cleaner edges. */
	private fun refine(found: Found, drawing: Drawing): Found {
		val solid = BooleanArray(total) { found.alpha[it] >= 0.5f }
		val crop = cropAround(BooleanArray(total) { solid[it] || drawing.paint[it] }, REFINE_MARGIN)
		if (max(crop.right - crop.left, crop.bottom - crop.top) > REFINE_BELOW) return found
		val near = objectUnder(drawing, crop)
		var both = 0
		var either = 0
		for (i in 0 until total) {
			val again = near.alpha[i] >= 0.5f
			if (solid[i] && again) both++
			if (solid[i] || again) either++
		}
		return if (near.hit && both >= either * REFINE_AGREES) near else found
	}

	private fun partMask(whole: Found, paint: BooleanArray, brush: Float): SubjectMaskData {
		val away = distanceTo(paint, target = true)
		val margin = brush * PART_MARGIN
		return maskOf { whole.alpha[it] * (1f - smoothstep(margin, margin + FEATHER, away[it])) }
	}

	private fun paintMask(paint: BooleanArray, depth: FloatArray) =
		maskOf { if (paint[it]) smoothstep(0f, FEATHER, depth[it]) else 0f }

	private inline fun maskOf(alpha: (Int) -> Float) =
		SubjectMaskData(width, height, ByteArray(total) { (alpha(it) * 255f + 0.5f).toInt().coerceIn(0, 255).toByte() })

	private inline fun rasterize(
		strokes: List<SubjectStroke>,
		w: Int,
		h: Int,
		crop: PhotoCrop,
		radiusOf: (SubjectStroke) -> Float,
	): BooleanArray {
		val out = BooleanArray(w * h)
		val scaleX = w / (crop.right - crop.left)
		val scaleY = h / (crop.bottom - crop.top)
		for (stroke in strokes) {
			val radius = max(1f, radiusOf(stroke))
			val pts = stroke.points
			for (segment in 0 until max(1, pts.size / 2 - 1)) {
				val a = segment * 2
				val b = min(a + 2, pts.size - 2)
				val left = (min(pts[a], pts[b]) - crop.left) * scaleX - radius
				val right = (max(pts[a], pts[b]) - crop.left) * scaleX + radius
				val top = (min(pts[a + 1], pts[b + 1]) - crop.top) * scaleY - radius
				val bottom = (max(pts[a + 1], pts[b + 1]) - crop.top) * scaleY + radius
				for (y in max(0, floor(top).toInt())..min(h - 1, ceil(bottom).toInt())) {
					for (x in max(0, floor(left).toInt())..min(w - 1, ceil(right).toInt())) {
						if (out[y * w + x]) continue
						val px = x + 0.5f + crop.left * scaleX
						val py = y + 0.5f + crop.top * scaleY
						if (stroke.distanceToSegment(segment, px, py, scaleX, scaleY) <= radius) out[y * w + x] = true
					}
				}
			}
		}
		return out
	}

	/** The paint with loops filled and the gaps in a loose scribble bridged. */
	private fun paintedArea(strokes: List<SubjectStroke>, brush: Float): BooleanArray {
		val aspect = height.toFloat() / width
		val paint = rasterize(strokes.map { it.closedUp(aspect) }, width, height, PhotoCrop.FULL) { it.radius * width }
		val away = distanceTo(paint, target = true)
		val grown = fillHoles(BooleanArray(total) { away[it] <= brush * BRIDGE })
		val inside = distanceTo(grown, target = false)
		return BooleanArray(total) { paint[it] || inside[it] > brush * BRIDGE }
	}

	/** Fills what the paint closes off from the photo's edge, so circling something selects it. */
	private fun fillHoles(paint: BooleanArray): BooleanArray {
		val outside = BooleanArray(total)
		val queue = IntArray(total)
		var tail = 0
		fun reach(i: Int) {
			if (!paint[i] && !outside[i]) {
				outside[i] = true
				queue[tail++] = i
			}
		}
		for (x in 0 until width) {
			reach(x)
			reach(total - width + x)
		}
		for (y in 0 until height) {
			reach(y * width)
			reach(y * width + width - 1)
		}
		var head = 0
		while (head < tail) forEachNeighbor(queue[head++]) { reach(it) }
		return BooleanArray(total) { !outside[it] }
	}

	/** The connected pieces of what the model saw that lie under [seed]. */
	private fun piecesTouching(sure: FloatArray, seed: BooleanArray): BooleanArray {
		val kept = BooleanArray(total)
		val queue = IntArray(total)
		var tail = 0
		for (i in 0 until total) {
			if (seed[i] && sure[i] >= 0.5f) {
				kept[i] = true
				queue[tail++] = i
			}
		}
		var head = 0
		while (head < tail) {
			forEachNeighbor(queue[head++]) {
				if (!kept[it] && sure[it] > SURE_LO) {
					kept[it] = true
					queue[tail++] = it
				}
			}
		}
		return kept
	}

	private inline fun forEachNeighbor(i: Int, visit: (Int) -> Unit) {
		val x = i % width
		if (x > 0) visit(i - 1)
		if (x + 1 < width) visit(i + 1)
		if (i >= width) visit(i - width)
		if (i + width < total) visit(i + width)
	}

	/** Each pixel's distance to the nearest one where [area] is [target] (two-pass chamfer). */
	private fun distanceTo(area: BooleanArray, target: Boolean): FloatArray {
		val far = (width + height).toFloat()
		val d = FloatArray(total) { if (area[it] == target) 0f else far }
		for (y in 0 until height) {
			for (x in 0 until width) {
				val i = y * width + x
				var best = d[i]
				if (x > 0) best = min(best, d[i - 1] + 1f)
				if (y > 0) {
					best = min(best, d[i - width] + 1f)
					if (x > 0) best = min(best, d[i - width - 1] + DIAGONAL)
					if (x + 1 < width) best = min(best, d[i - width + 1] + DIAGONAL)
				}
				d[i] = best
			}
		}
		for (y in height - 1 downTo 0) {
			for (x in width - 1 downTo 0) {
				val i = y * width + x
				var best = d[i]
				if (x + 1 < width) best = min(best, d[i + 1] + 1f)
				if (y + 1 < height) {
					best = min(best, d[i + width] + 1f)
					if (x > 0) best = min(best, d[i + width - 1] + DIAGONAL)
					if (x + 1 < width) best = min(best, d[i + width + 1] + DIAGONAL)
				}
				d[i] = best
			}
		}
		return d
	}

	private fun cropAround(area: BooleanArray, margin: Float): PhotoCrop {
		var left = width
		var top = height
		var right = -1
		var bottom = -1
		for (y in 0 until height) {
			for (x in 0 until width) {
				if (!area[y * width + x]) continue
				left = min(left, x)
				right = max(right, x)
				top = min(top, y)
				bottom = max(bottom, y)
			}
		}
		if (right < 0) return PhotoCrop.FULL
		val pad = max(right - left + 1, bottom - top + 1) * margin
		return PhotoCrop(
			left = max(0f, (left - pad) / width),
			top = max(0f, (top - pad) / height),
			right = min(1f, (right + 1 + pad) / width),
			bottom = min(1f, (bottom + 1 + pad) / height),
		)
	}

	private fun sampleCore(core: BooleanArray, crop: PhotoCrop): FloatArray {
		val size = HintedSegmenter.SIZE
		return FloatArray(size * size) { i ->
			val u = crop.left + (i % size + 0.5f) / size * (crop.right - crop.left)
			val v = crop.top + (i / size + 0.5f) / size * (crop.bottom - crop.top)
			val x = (u * width).toInt().coerceIn(0, width - 1)
			val y = (v * height).toInt().coerceIn(0, height - 1)
			if (core[y * width + x]) 1f else 0f
		}
	}

	/** Lays the model's square back over the photo; nothing is sure outside the crop. */
	private fun spread(square: FloatArray, crop: PhotoCrop): FloatArray {
		val size = HintedSegmenter.SIZE
		val out = FloatArray(total)
		for (y in 0 until height) {
			val v = ((y + 0.5f) / height - crop.top) / (crop.bottom - crop.top)
			if (v !in 0f..1f) continue
			val sy = (v * size - 0.5f).coerceIn(0f, size - 1f)
			val y0 = sy.toInt()
			val y1 = min(size - 1, y0 + 1)
			for (x in 0 until width) {
				val u = ((x + 0.5f) / width - crop.left) / (crop.right - crop.left)
				if (u !in 0f..1f) continue
				val sx = (u * size - 0.5f).coerceIn(0f, size - 1f)
				val x0 = sx.toInt()
				val x1 = min(size - 1, x0 + 1)
				val upper = mix(square[y0 * size + x0], square[y0 * size + x1], sx - x0)
				val lower = mix(square[y1 * size + x0], square[y1 * size + x1], sx - x0)
				out[y * width + x] = mix(upper, lower, sy - y0)
			}
		}
		return out
	}

	private fun mix(a: Float, b: Float, t: Float) = a + (b - a) * t

	private fun smoothstep(lo: Float, hi: Float, value: Float): Float {
		val t = ((value - lo) / (hi - lo)).coerceIn(0f, 1f)
		return t * t * (3f - 2f * t)
	}

	private companion object {
		/** The model was made for thin hints; a wide one bleeds into what's behind the object. */
		const val LINE_RADIUS = 2.5f
		/** Paint deeper than this many brush radii is an area, not a line. */
		const val AREA_DEPTH = 1.5f
		/** Gaps up to twice this many brush radii between strokes count as painted. */
		const val BRIDGE = 1.25f
		/** Only the inner half of an area is a hint, since its rim often spills over the object. */
		const val CORE_DEPTH = 0.5f
		const val HIT_SHARE = 0.3f
		/** Finding less than this of a scribbled area is a stray shard, not the object. */
		const val SHARD_SHARE = 0.35f
		const val PART_SHARE = 0.35f
		const val RUNS_OFF = 0.02f
		const val PART_MARGIN = 0.3f
		const val CLOSE_UP_MARGIN = 0.4f
		const val REFINE_MARGIN = 0.25f
		const val REFINE_BELOW = 0.6f
		const val REFINE_AGREES = 0.6f
		const val SURE_LO = 0.3f
		const val SURE_HI = 0.7f
		const val FEATHER = 4f
		const val DIAGONAL = 1.4142135f
	}
}
