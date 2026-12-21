package com.openmosh.app

import android.graphics.Bitmap
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import com.openmosh.engine.Effect
import com.openmosh.engine.gl.ChainLink
import kotlinx.coroutines.delay

/** The user's picture through single effects: strips behind the rows, tiles in the picker. */
@Stable
class TweakPreviews(private val render: suspend (link: ChainLink, width: Int, height: Int) -> Bitmap?) {
	private val strips = mutableStateMapOf<Int, ImageBitmap>()
	private val stripLinks = mutableMapOf<Int, ChainLink>()
	private val tiles = mutableStateMapOf<String, ImageBitmap>()

	/** The strip of [entry], redrawn as its settings change. Read it while drawing. */
	@Composable
	fun strip(state: TweakState, entry: TweakEntry): () -> ImageBitmap? {
		val latest by rememberUpdatedState(entry)
		LaunchedEffect(entry.id) {
			snapshotFlow { state.live(latest).link }.collect { wanted ->
				if (wanted.hidden || stripLinks[entry.id] == wanted) return@collect
				val bitmap = render(wanted, STRIP_W, STRIP_H) ?: return@collect
				stripLinks[entry.id] = wanted
				strips[entry.id] = bitmap.asImageBitmap()
				delay(STRIP_MILLIS)
			}
		}
		return remember(entry.id) { { strips[entry.id] } }
	}

	@Composable
	fun tile(effect: Effect): ImageBitmap? {
		LaunchedEffect(effect.id) {
			if (effect.id in tiles) return@LaunchedEffect
			render(ChainLink(effect, effect.defaults()), TILE_SIDE, TILE_SIDE)
				?.let { tiles[effect.id] = it.asImageBitmap() }
		}
		return tiles[effect.id]
	}

	private companion object {
		const val STRIP_W = 540
		const val STRIP_H = 84
		const val TILE_SIDE = 216

		/** Between two strips, so a slide leaves the GPU to the picture. */
		const val STRIP_MILLIS = 50L
	}
}
