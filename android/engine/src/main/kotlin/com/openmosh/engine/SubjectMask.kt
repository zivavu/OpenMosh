package com.openmosh.engine

import java.nio.ByteBuffer
import java.nio.FloatBuffer
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** How a detected subject mask splits the source and the moshed chain output. */
enum class SubjectMaskMode {
	OFF,
	/** Keep the subject clean and apply effects to the background. */
	BACKGROUND,
	/** Apply effects to the subject and keep the background clean. */
	SUBJECT,
}

/** Which segmentation model to use on static photos (live camera always uses PERSON). */
enum class SubjectMaskDetector {
	/** ML Kit Selfie Segmentation: fast, offline, tuned for people and portraits. */
	PERSON,
	/** ML Kit Subject Segmentation: cuts out any foreground object, pet, or person. */
	ANY,
}

/** Single-channel row-0-is-top subject alpha mask (0 = background, 255 = subject). */
class SubjectMaskData(
	val width: Int,
	val height: Int,
	val alpha: ByteArray,
) {
	init {
		require(width > 0 && height > 0) { "mask dimensions must be positive" }
		require(alpha.size == width * height) { "alpha length (${alpha.size}) must equal $width*$height" }
	}
}

/** One individual detected subject cropped to its bounding box inside a [PhotoSegmentation]. */
class DetectedSubject(
	val id: Int,
	val startX: Int,
	val startY: Int,
	val width: Int,
	val height: Int,
	/** Row-major shaped 0..255 confidence mask of size [width] * [height]. */
	val alpha: ByteArray,
) {
	init {
		require(width > 0 && height > 0) { "subject dimensions must be positive" }
		require(alpha.size == width * height) { "subject alpha length (${alpha.size}) must equal $width*$height" }
	}

	/** Alpha value (0..255) at full-mask coordinates ([x], [y]), or 0 if outside this subject's box. */
	fun alphaAt(x: Int, y: Int): Int {
		val lx = x - startX
		val ly = y - startY
		if (lx < 0 || ly < 0 || lx >= width || ly >= height) return 0
		return alpha[ly * width + lx].toInt() and 0xff
	}

	/** Full-mask x, y of the solid pixel nearest the box's middle, so a marker sits on the subject. */
	val anchor: Pair<Int, Int> by lazy {
		var best = Int.MAX_VALUE
		var at = width / 2 to height / 2
		for (y in 0 until height) {
			for (x in 0 until width) {
				if ((alpha[y * width + x].toInt() and 0xff) < 128) continue
				val dx = x - width / 2
				val dy = y - height / 2
				val d2 = dx * dx + dy * dy
				if (d2 < best) {
					best = d2
					at = x to y
				}
			}
		}
		startX + at.first to startY + at.second
	}
}

/** Static-photo segmentation output: the combined foreground mask plus optional individual subjects. */
class PhotoSegmentation(
	val maskWidth: Int,
	val maskHeight: Int,
	val combinedMask: SubjectMaskData,
	val subjects: List<DetectedSubject> = emptyList(),
) {
	companion object {
		fun empty(width: Int, height: Int) =
			PhotoSegmentation(width, height, SubjectMaskData(width, height, ByteArray(width * height)))
	}
}

/** A photo's subjects and which of them the mask covers. */
class SubjectSelection(val segmentation: PhotoSegmentation, val selectedIds: Set<Int>) {
	/** With everything picked this is the mask as found, specks too small to be subjects included. */
	fun mask(): SubjectMaskData =
		if (selectedIds.size == segmentation.subjects.size) segmentation.combinedMask
		else SubjectMaskProcessor.composeSubjects(segmentation, selectedIds)

	/** [mask] with a fade around the picked subjects, and none around the specks. */
	fun softEdge(): SoftEdge {
		val picked = if (segmentation.subjects.isEmpty()) {
			PhotoSegmentation.empty(segmentation.maskWidth, segmentation.maskHeight).combinedMask
		} else {
			SubjectMaskProcessor.composeSubjects(segmentation, selectedIds)
		}
		return SoftEdge(mask(), picked)
	}
}

/**
 * Pure-Kotlin helpers for turning ML Kit foreground confidence buffers into clean,
 * orientation-matched [SubjectMaskData] masks with smooth edges and optional temporal blending.
 */
object SubjectMaskProcessor {
	private const val EDGE_LO = 0.15f
	private const val EDGE_HI = 0.65f
	private const val DEFAULT_BLEND_ALPHA = 0.65f
	private const val SUBJECT_PIXEL_THRESHOLD = 128
	private const val TAP_ALPHA_THRESHOLD = 96
	private const val COMPONENT_CORE_THRESHOLD = 96
	private const val MIN_SUBJECT_FRACTION = 0.005f
	private const val MIN_COMPONENT_FRACTION = 0.004f
	private const val MAX_EXTRACTED_SUBJECTS = 16
	private const val SAME_SUBJECT_OVERLAP = 0.85f
	private const val SWALLOWED_SHARE = 0.85f
	private const val CARVED_SHARE = 0.7f

	/** Smoothstep shaping that drops faint background haze and solidifies the subject interior. */
	fun shapeConfidence(confidence: Float): Float {
		val t = ((confidence - EDGE_LO) / (EDGE_HI - EDGE_LO)).coerceIn(0f, 1f)
		return t * t * (3f - 2f * t)
	}

	/**
	 * Converts a row-major float confidence [buffer] (width * height floats in 0..1) into
	 * an 8-bit [SubjectMaskData], optionally mirroring horizontally for front-camera selfie previews.
	 */
	fun fromConfidenceBuffer(
		buffer: ByteBuffer,
		width: Int,
		height: Int,
		mirrorX: Boolean = false,
	): SubjectMaskData {
		val dup = buffer.duplicate().order(buffer.order())
		dup.rewind()
		return fromConfidenceFloats(dup.asFloatBuffer(), width, height, mirrorX)
	}

	/**
	 * Converts a row-major [FloatBuffer] of foreground confidences (width * height floats in 0..1)
	 * into an 8-bit [SubjectMaskData], optionally mirroring horizontally.
	 */
	fun fromConfidenceFloats(
		floats: FloatBuffer,
		width: Int,
		height: Int,
		mirrorX: Boolean = false,
	): SubjectMaskData {
		val dup = floats.duplicate()
		dup.rewind()
		val out = ByteArray(width * height)
		for (y in 0 until height) {
			val rowBase = y * width
			for (x in 0 until width) {
				val shaped = shapeConfidence(dup.get(rowBase + x))
				val dstX = if (mirrorX) width - 1 - x else x
				out[rowBase + dstX] = (shaped * 255f).roundToInt().coerceIn(0, 255).toByte()
			}
		}
		return SubjectMaskData(width, height, out)
	}

	/**
	 * Temporally smooths [current] against [previous] to suppress frame-to-frame edge jitter on live camera.
	 * Returns [current] unchanged if [previous] is null or has different dimensions.
	 */
	fun blend(
		previous: SubjectMaskData?,
		current: SubjectMaskData,
		alpha: Float = DEFAULT_BLEND_ALPHA,
	): SubjectMaskData {
		if (previous == null || previous.width != current.width || previous.height != current.height) {
			return current
		}
		val k = alpha.coerceIn(0f, 1f)
		val inv = 1f - k
		val prev = previous.alpha
		val cur = current.alpha
		val out = ByteArray(cur.size)
		for (i in cur.indices) {
			val p = prev[i].toInt() and 0xff
			val c = cur[i].toInt() and 0xff
			out[i] = (p * inv + c * k).roundToInt().coerceIn(0, 255).toByte()
		}
		return SubjectMaskData(current.width, current.height, out)
	}

	/** True when at least a small fraction of pixels belong to a detected subject. */
	fun hasSubject(mask: SubjectMaskData): Boolean {
		var foreground = 0
		val bytes = mask.alpha
		for (i in bytes.indices) {
			if ((bytes[i].toInt() and 0xff) >= SUBJECT_PIXEL_THRESHOLD) foreground++
		}
		return foreground.toFloat() / bytes.size >= MIN_SUBJECT_FRACTION
	}

	/**
	 * Splits disconnected foreground regions in [mask] into individual [DetectedSubject]s
	 * via 4-connected BFS, assigning soft anti-aliased edge pixels to their nearest region.
	 */
	fun extractSubjects(mask: SubjectMaskData): List<DetectedSubject> {
		val w = mask.width
		val h = mask.height
		val total = w * h
		val bytes = mask.alpha
		val labels = IntArray(total)
		val queue = IntArray(total)
		val areas = ArrayList<Int>()
		var nextLabel = 0

		for (start in 0 until total) {
			if (labels[start] != 0 || (bytes[start].toInt() and 0xff) < COMPONENT_CORE_THRESHOLD) continue
			nextLabel++
			labels[start] = nextLabel
			var head = 0
			var tail = 0
			queue[tail++] = start
			while (head < tail) {
				val idx = queue[head++]
				val x = idx % w
				val y = idx / w
				if (x > 0) {
					val n = idx - 1
					if (labels[n] == 0 && (bytes[n].toInt() and 0xff) >= COMPONENT_CORE_THRESHOLD) {
						labels[n] = nextLabel
						queue[tail++] = n
					}
				}
				if (x + 1 < w) {
					val n = idx + 1
					if (labels[n] == 0 && (bytes[n].toInt() and 0xff) >= COMPONENT_CORE_THRESHOLD) {
						labels[n] = nextLabel
						queue[tail++] = n
					}
				}
				if (y > 0) {
					val n = idx - w
					if (labels[n] == 0 && (bytes[n].toInt() and 0xff) >= COMPONENT_CORE_THRESHOLD) {
						labels[n] = nextLabel
						queue[tail++] = n
					}
				}
				if (y + 1 < h) {
					val n = idx + w
					if (labels[n] == 0 && (bytes[n].toInt() and 0xff) >= COMPONENT_CORE_THRESHOLD) {
						labels[n] = nextLabel
						queue[tail++] = n
					}
				}
			}
			areas.add(tail)
		}

		if (nextLabel == 0) return emptyList()
		val minArea = max(16, (total * MIN_COMPONENT_FRACTION).roundToInt())
		val keptRawLabels = (1..nextLabel)
			.filter { areas[it - 1] >= minArea }
			.sortedByDescending { areas[it - 1] }
			.take(MAX_EXTRACTED_SUBJECTS)
		if (keptRawLabels.isEmpty()) return emptyList()

		val remap = IntArray(nextLabel + 1)
		for (i in keptRawLabels.indices) remap[keptRawLabels[i]] = i + 1

		// Seed multi-source BFS with kept core pixels to claim soft edge halos cleanly.
		var head = 0
		var tail = 0
		for (i in 0 until total) {
			val mapped = remap[labels[i]]
			labels[i] = mapped
			if (mapped != 0) queue[tail++] = i
		}
		while (head < tail) {
			val idx = queue[head++]
			val label = labels[idx]
			val x = idx % w
			val y = idx / w
			if (x > 0) {
				val n = idx - 1
				if (labels[n] == 0 && (bytes[n].toInt() and 0xff) > 0) {
					labels[n] = label
					queue[tail++] = n
				}
			}
			if (x + 1 < w) {
				val n = idx + 1
				if (labels[n] == 0 && (bytes[n].toInt() and 0xff) > 0) {
					labels[n] = label
					queue[tail++] = n
				}
			}
			if (y > 0) {
				val n = idx - w
				if (labels[n] == 0 && (bytes[n].toInt() and 0xff) > 0) {
					labels[n] = label
					queue[tail++] = n
				}
			}
			if (y + 1 < h) {
				val n = idx + w
				if (labels[n] == 0 && (bytes[n].toInt() and 0xff) > 0) {
					labels[n] = label
					queue[tail++] = n
				}
			}
		}

		val count = keptRawLabels.size
		val minX = IntArray(count) { w }
		val minY = IntArray(count) { h }
		val maxX = IntArray(count) { -1 }
		val maxY = IntArray(count) { -1 }
		for (y in 0 until h) {
			val row = y * w
			for (x in 0 until w) {
				val l = labels[row + x]
				if (l == 0) continue
				val k = l - 1
				if (x < minX[k]) minX[k] = x
				if (y < minY[k]) minY[k] = y
				if (x > maxX[k]) maxX[k] = x
				if (y > maxY[k]) maxY[k] = y
			}
		}

		val out = ArrayList<DetectedSubject>(count)
		for (k in 0 until count) {
			val sx = minX[k]
			val sy = minY[k]
			val sw = maxX[k] - sx + 1
			val sh = maxY[k] - sy + 1
			if (sw <= 0 || sh <= 0) continue
			val subAlpha = ByteArray(sw * sh)
			val targetLabel = k + 1
			for (y in 0 until sh) {
				val srcRow = (sy + y) * w + sx
				val dstRow = y * sw
				for (x in 0 until sw) {
					if (labels[srcRow + x] == targetLabel) {
						subAlpha[dstRow + x] = bytes[srcRow + x]
					}
				}
			}
			out.add(DetectedSubject(id = k, startX = sx, startY = sy, width = sw, height = sh, alpha = subAlpha))
		}
		return out
	}

	/** Combines only the subjects in [selectedIds] into a full-size [SubjectMaskData]. */
	fun composeSubjects(segmentation: PhotoSegmentation, selectedIds: Set<Int>): SubjectMaskData {
		if (segmentation.subjects.isEmpty()) return segmentation.combinedMask
		val w = segmentation.maskWidth
		val h = segmentation.maskHeight
		val out = ByteArray(w * h)
		for (subject in segmentation.subjects) {
			if (subject.id !in selectedIds) continue
			val x0 = max(0, subject.startX)
			val y0 = max(0, subject.startY)
			val x1 = min(w, subject.startX + subject.width)
			val y1 = min(h, subject.startY + subject.height)
			for (y in y0 until y1) {
				val dstRow = y * w
				val srcRow = (y - subject.startY) * subject.width
				for (x in x0 until x1) {
					// Subjects cut from one another share soft edges, which add back up to a solid seam.
					val src = subject.alpha[srcRow + (x - subject.startX)].toInt() and 0xff
					val dst = out[dstRow + x].toInt() and 0xff
					out[dstRow + x] = min(255, src + dst).toByte()
				}
			}
		}
		return SubjectMaskData(w, h, out)
	}

	/**
	 * Adds a [drawn] subject and picks it. Drawing over a subject already there only picks it, and
	 * one mostly under the drawing joins it. A part drawn out of a bigger subject is cut from it and
	 * replaces it in the selection.
	 */
	fun addDrawn(current: SubjectSelection, drawn: SubjectMaskData): SubjectSelection {
		val seg = current.segmentation
		val w = seg.maskWidth
		require(drawn.width == w && drawn.height == seg.maskHeight) { "the drawing must match the mask's size" }
		val alpha = drawn.alpha.copyOf()
		val drawnArea = solidArea(alpha)
		if (drawnArea == 0) return current

		val kept = ArrayList<DetectedSubject>()
		var selected = current.selectedIds
		for (subject in seg.subjects) {
			val area = solidArea(subject.alpha)
			var shared = 0
			forEachPixel(subject, w) { own, at ->
				if (isSolid(subject.alpha[own]) && isSolid(drawn.alpha[at])) shared++
			}
			if (shared >= (area + drawnArea - shared) * SAME_SUBJECT_OVERLAP) {
				return SubjectSelection(seg, current.selectedIds + subject.id)
			}
			if (shared >= area * SWALLOWED_SHARE) {
				forEachPixel(subject, w) { own, at ->
					if ((subject.alpha[own].toInt() and 0xff) > (alpha[at].toInt() and 0xff)) alpha[at] = subject.alpha[own]
				}
				selected = selected - subject.id
				continue
			}
			if (shared == 0) {
				kept.add(subject)
				continue
			}
			val rest = subject.alpha.copyOf()
			forEachPixel(subject, w) { own, at ->
				val left = 255 - (drawn.alpha[at].toInt() and 0xff)
				rest[own] = ((subject.alpha[own].toInt() and 0xff) * left / 255).toByte()
			}
			kept.add(DetectedSubject(subject.id, subject.startX, subject.startY, subject.width, subject.height, rest))
			if (shared >= drawnArea * CARVED_SHARE) selected = selected - subject.id
		}

		val id = (seg.subjects.maxOfOrNull { it.id } ?: -1) + 1
		val subjects = kept + cropToSubject(id, alpha, w, seg.maskHeight)
		val all = PhotoSegmentation(w, seg.maskHeight, seg.combinedMask, subjects)
		val combined = composeSubjects(all, subjects.mapTo(HashSet()) { it.id })
		return SubjectSelection(PhotoSegmentation(w, seg.maskHeight, combined, subjects), selected + id)
	}

	/** Drops the subject [id] from the photo for good; what it covered goes back to the background. */
	fun remove(current: SubjectSelection, id: Int): SubjectSelection {
		val seg = current.segmentation
		val left = seg.subjects.filter { it.id != id }
		if (left.size == seg.subjects.size) return current
		val none = PhotoSegmentation.empty(seg.maskWidth, seg.maskHeight).combinedMask
		val rest = PhotoSegmentation(seg.maskWidth, seg.maskHeight, none, left)
		val combined = composeSubjects(rest, left.mapTo(HashSet()) { it.id })
		return SubjectSelection(
			PhotoSegmentation(seg.maskWidth, seg.maskHeight, combined, left),
			current.selectedIds - id,
		)
	}

	internal fun isSolid(alpha: Byte) = (alpha.toInt() and 0xff) >= SUBJECT_PIXEL_THRESHOLD

	private fun solidArea(alpha: ByteArray) = alpha.count(::isSolid)

	private inline fun forEachPixel(subject: DetectedSubject, maskWidth: Int, visit: (own: Int, at: Int) -> Unit) {
		for (y in 0 until subject.height) {
			for (x in 0 until subject.width) {
				visit(y * subject.width + x, (subject.startY + y) * maskWidth + subject.startX + x)
			}
		}
	}

	private fun cropToSubject(id: Int, alpha: ByteArray, w: Int, h: Int): DetectedSubject {
		var left = w
		var top = h
		var right = 0
		var bottom = 0
		for (y in 0 until h) {
			for (x in 0 until w) {
				if (alpha[y * w + x] == 0.toByte()) continue
				left = min(left, x)
				right = max(right, x)
				top = min(top, y)
				bottom = max(bottom, y)
			}
		}
		val cw = right - left + 1
		val ch = bottom - top + 1
		val cropped = ByteArray(cw * ch) { alpha[(top + it / cw) * w + left + it % cw] }
		return DetectedSubject(id, left, top, cw, ch, cropped)
	}

	/**
	 * Finds the detected subject at normalized photo coordinates ([normX], [normY]) in 0..1.
	 * Uses a small neighborhood fallback so narrow objects are forgiving to tap on a phone screen.
	 */
	fun hitTestSubject(segmentation: PhotoSegmentation, normX: Float, normY: Float): Int? {
		if (segmentation.subjects.isEmpty() || normX !in 0f..1f || normY !in 0f..1f) return null
		val px = (normX * (segmentation.maskWidth - 1)).roundToInt().coerceIn(0, segmentation.maskWidth - 1)
		val py = (normY * (segmentation.maskHeight - 1)).roundToInt().coerceIn(0, segmentation.maskHeight - 1)

		// Direct hit first: prefer higher confidence, then smaller bounding area for nested objects.
		var directId: Int? = null
		var directAlpha = TAP_ALPHA_THRESHOLD - 1
		var directArea = Int.MAX_VALUE
		for (s in segmentation.subjects) {
			val a = s.alphaAt(px, py)
			val area = s.width * s.height
			if (a >= TAP_ALPHA_THRESHOLD && (a > directAlpha || (a == directAlpha && area < directArea))) {
				directAlpha = a
				directArea = area
				directId = s.id
			}
		}
		if (directId != null) return directId

		// Neighborhood fallback (~3% of short side) for thin edges.
		val radius = max(2, (min(segmentation.maskWidth, segmentation.maskHeight) * 0.03f).roundToInt())
		val step = max(1, radius / 4)
		var bestId: Int? = null
		var bestDistSq = Int.MAX_VALUE
		for (s in segmentation.subjects) {
			if (px < s.startX - radius || px > s.startX + s.width + radius) continue
			if (py < s.startY - radius || py > s.startY + s.height + radius) continue
			var dy = -radius
			while (dy <= radius) {
				var dx = -radius
				while (dx <= radius) {
					val d2 = dx * dx + dy * dy
					if (d2 < bestDistSq && s.alphaAt(px + dx, py + dy) >= SUBJECT_PIXEL_THRESHOLD) {
						bestDistSq = d2
						bestId = s.id
					}
					dx += step
				}
				dy += step
			}
		}
		return bestId
	}
}
