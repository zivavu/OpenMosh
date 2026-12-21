package com.openmosh.app

import androidx.compose.animation.core.animate
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.hapticfeedback.HapticFeedback
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import com.openmosh.engine.EffectParams
import com.openmosh.engine.Param
import kotlin.math.abs
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** The one slider under the finger, and how far its colors split: further the faster it moves. */
@Stable
class TweakDrag(
	private val state: TweakState,
	private val haptics: HapticFeedback,
	private val scope: CoroutineScope,
	private val density: Float,
) {
	data class Target(val id: Int, val param: Param.Range)

	var target by mutableStateOf<Target?>(null)
		private set

	/** In dp. */
	var split by mutableFloatStateOf(REST)
		private set

	private var from = 0.0
	private var calming: Job? = null

	/** The held slider's value as shown, read while drawing. */
	fun text(target: Target): String {
		val link = state.find(target.id)?.let(state::live)?.link ?: return ""
		return EffectParams.text(target.param, EffectParams.read(target.param, link.values))
	}

	fun isOn(id: Int, param: Param): Boolean = target?.let { it.id == id && it.param.key == param.key } == true

	fun begin(id: Int, param: Param.Range): Boolean {
		val link = state.find(id)?.link ?: return false
		if (link.hidden || !state.beginGesture()) return false
		from = EffectParams.read(param, link.values)
		target = Target(id, param)
		return true
	}

	fun slide(share: Float, stepPx: Float) {
		val (id, param) = target ?: return
		val link = state.find(id)?.let(state::live)?.link ?: return
		val old = EffectParams.read(param, link.values)
		val new = EffectParams.snap(param, from + share * (param.max - param.min))
		if (new != old) {
			state.setValue(id, param.key, new)
			if (new == param.min || new == param.max || crosses(param.default, old, new)) {
				haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
			}
		}
		shake(abs(stepPx) / density)
	}

	fun end() {
		target = null
		state.endGesture()
	}

	fun set(id: Int, param: Param.Range, value: Double) {
		if (!state.beginGesture()) return
		state.setValue(id, param.key, EffectParams.snap(param, value))
		state.endGesture()
	}

	private fun shake(speed: Float) {
		split = (split * 0.6f + speed * 1.1f).coerceIn(REST, MOST)
		calming?.cancel()
		calming = scope.launch {
			delay(90)
			animate(split, REST) { value, _ -> split = value }
		}
	}

	private fun crosses(mark: Double, old: Double, new: Double) = (old < mark) != (new < mark) || new == mark

	private companion object {
		const val REST = 3f
		const val MOST = 14f
	}
}
