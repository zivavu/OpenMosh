package com.openmosh.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.pager.VerticalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.RangeSlider
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.openmosh.engine.CuratedMosh
import com.openmosh.engine.EffectPack
import com.openmosh.engine.gl.ChainLink
import kotlin.math.roundToInt
import kotlin.random.Random

class MainActivity : ComponentActivity() {
	private lateinit var view: MoshView

	override fun onCreate(savedInstanceState: Bundle?) {
		super.onCreate(savedInstanceState)
		enableEdgeToEdge()
		val pack = EffectPack.parse(assets.open("effects.json").bufferedReader().use { it.readText() })
		view = MoshView(this, pack)
		val settings = FeedSettings(this)
		setContent {
			val pick = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
				if (uri != null) TestCard.load(contentResolver, uri)?.let { view.setSource(it) }
			}
			var count by remember { mutableStateOf(settings.count) }
			var choosingCount by remember { mutableStateOf(false) }
			MaterialTheme(colorScheme = darkColorScheme()) {
				Box(
					Modifier
						.fillMaxSize()
						.background(Color.Black),
				) {
					AndroidView(modifier = Modifier.fillMaxSize(), factory = { view })
					Feed(pack, view, count)
					Row(
						horizontalArrangement = Arrangement.spacedBy(12.dp),
						modifier = Modifier
							.align(Alignment.BottomCenter)
							.safeDrawingPadding()
							.padding(24.dp),
					) {
						Button(
							onClick = {
								pick.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
							},
						) { Text("Pick a photo") }
						FilledTonalButton(onClick = { choosingCount = true }) {
							Text("${count.label()} ${if (count.last == 1) "effect" else "effects"}")
						}
					}
					if (choosingCount) {
						CountSheet(
							count,
							onChange = {
								count = it
								settings.count = it
							},
							onDismiss = { choosingCount = false },
						)
					}
				}
			}
		}
	}

	override fun onResume() {
		super.onResume()
		view.onResume()
	}

	override fun onPause() {
		view.onPause()
		super.onPause()
	}
}

/** Endless pages, a rolled mosh on each. The pager only scrolls; [view] draws them. */
@Composable
private fun Feed(pack: EffectPack, view: MoshView, count: IntRange) {
	val random = remember { Random(System.nanoTime()) }
	val pages = remember { mutableStateListOf<List<ChainLink>>() }
	val pager = rememberPagerState { Int.MAX_VALUE }
	var rolledAt by remember { mutableStateOf(count) }

	LaunchedEffect(pager.currentPage, count) {
		if (count != rolledAt) {
			// What's rolled ahead was rolled at the old count.
			val keep = pager.currentPage + 1
			if (pages.size > keep) pages.removeRange(keep, pages.size)
			rolledAt = count
		}
		while (pages.size < pager.currentPage + ROLLED_AHEAD + 1) pages += rollAlive(pack, random, view, count)
	}
	LaunchedEffect(view) {
		snapshotFlow { pages.toList() }.collect { view.pages = it }
	}
	LaunchedEffect(view) {
		snapshotFlow { pager.currentPage + pager.currentPageOffsetFraction }.collect { view.position = it }
	}

	VerticalPager(state = pager, modifier = Modifier.fillMaxSize()) { page ->
		val links = pages.getOrNull(page)
		val label = remember(links) { links.orEmpty().joinToString("  ·  ") { it.effect.name } }
		Box(Modifier.fillMaxSize()) {
			Text(
				label,
				color = Color.White,
				modifier = Modifier
					.align(Alignment.TopCenter)
					.safeDrawingPadding()
					.padding(16.dp),
			)
		}
	}
}

/** A roll, rolled again while it comes out dead. The last try stands either way. */
private suspend fun rollAlive(pack: EffectPack, random: Random, view: MoshView, count: IntRange): List<ChainLink> {
	var links = CuratedMosh.roll(pack, random, count)
	repeat(DEAD_ROLL_RETRIES) {
		if (!view.looksDead(links)) return links
		links = CuratedMosh.roll(pack, random, count)
	}
	return links
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CountSheet(count: IntRange, onChange: (IntRange) -> Unit, onDismiss: () -> Unit) {
	var range by remember { mutableStateOf(count.first.toFloat()..count.last.toFloat()) }
	val chosen = range.start.roundToInt()..range.endInclusive.roundToInt()
	ModalBottomSheet(onDismissRequest = onDismiss) {
		Column(
			Modifier
				.padding(horizontal = 24.dp)
				.padding(bottom = 32.dp),
		) {
			Text("Effects per mosh: ${chosen.label()}", style = MaterialTheme.typography.titleMedium)
			RangeSlider(
				value = range,
				onValueChange = { range = it },
				valueRange = COUNT_LIMITS.first.toFloat()..COUNT_LIMITS.last.toFloat(),
				steps = COUNT_LIMITS.last - COUNT_LIMITS.first - 1,
				onValueChangeFinished = { onChange(chosen) },
			)
		}
	}
}

private fun IntRange.label() = if (first == last) "$first" else "$first–$last"

private val COUNT_LIMITS = 1..8

private const val ROLLED_AHEAD = 8
private const val DEAD_ROLL_RETRIES = 4
