package com.openmosh.app

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect

/** Where a subject's box and its pick badge are on the screen, and the × that deletes it. */
class SubjectMark(val id: Int, val box: Rect, val badge: Offset, val delete: Offset)

/**
 * Gives every subject a × on a corner of its box, inside [area] and at least [spacing] from the
 * badges and the other ×s where there's room. Boxes too small for that get theirs just outside.
 */
fun placeMarks(subjects: List<Triple<Int, Rect, Offset>>, area: Rect, spacing: Float): List<SubjectMark> {
	val taken = subjects.mapTo(ArrayList()) { it.third }
	return subjects.map { (id, box, badge) ->
		val around = box.inflate(spacing)
		val spots = sequenceOf(box, around).flatMap { sequenceOf(it.topRight, it.topLeft, it.bottomRight, it.bottomLeft) } +
			generateSequence(box.topRight) { it + Offset(0f, spacing) }.takeWhile { it.y <= area.bottom }
		val inside = spots.map { Offset(it.x.within(area.left, area.right), it.y.within(area.top, area.bottom)) }
		val delete = inside.firstOrNull { spot -> taken.all { (it - spot).getDistance() >= spacing } } ?: inside.first()
		taken += delete
		SubjectMark(id, box, badge, delete)
	}
}

/** The subject whose × is under [at], unless a pick badge is closer. */
fun List<SubjectMark>.deleteAt(at: Offset, reach: Float): Int? {
	val nearest = minByOrNull { (it.delete - at).getDistance() } ?: return null
	val distance = (nearest.delete - at).getDistance()
	return nearest.id.takeIf { distance <= reach && none { (it.badge - at).getDistance() < distance } }
}

private fun Float.within(low: Float, high: Float) = minOf(maxOf(this, low), maxOf(low, high))
