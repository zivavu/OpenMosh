package com.openmosh.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.pager.VerticalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.openmosh.engine.CuratedMosh
import com.openmosh.engine.EffectPack
import com.openmosh.engine.gl.ChainLink
import kotlin.random.Random

class MainActivity : ComponentActivity() {
	private lateinit var view: MoshView

	override fun onCreate(savedInstanceState: Bundle?) {
		super.onCreate(savedInstanceState)
		enableEdgeToEdge()
		val pack = EffectPack.parse(assets.open("effects.json").bufferedReader().use { it.readText() })
		view = MoshView(this, pack)
		setContent {
			val pick = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
				if (uri != null) TestCard.load(contentResolver, uri)?.let { view.setSource(it) }
			}
			Box(
				Modifier
					.fillMaxSize()
					.background(Color.Black),
			) {
				AndroidView(modifier = Modifier.fillMaxSize(), factory = { view })
				Feed(pack, view)
				Button(
					onClick = {
						pick.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
					},
					modifier = Modifier
						.align(Alignment.BottomCenter)
						.safeDrawingPadding()
						.padding(24.dp),
				) { Text("Pick a photo") }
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
private fun Feed(pack: EffectPack, view: MoshView) {
	val random = remember { Random(System.nanoTime()) }
	val pages = remember { mutableStateListOf<List<ChainLink>>() }
	val pager = rememberPagerState { Int.MAX_VALUE }

	LaunchedEffect(pager.currentPage) {
		while (pages.size < pager.currentPage + ROLLED_AHEAD + 1) pages += rollAlive(pack, random, view)
	}
	LaunchedEffect(view) {
		snapshotFlow { pages.toList() }.collect { view.pages = it }
	}
	LaunchedEffect(view) {
		snapshotFlow { pager.currentPage + pager.currentPageOffsetFraction }.collect { view.position = it }
	}

	VerticalPager(state = pager, modifier = Modifier.fillMaxSize()) { page ->
		Box(Modifier.fillMaxSize()) {
			Text(
				pages.getOrNull(page).orEmpty().joinToString("  ·  ") { it.effect.name },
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
private suspend fun rollAlive(pack: EffectPack, random: Random, view: MoshView): List<ChainLink> {
	var links = CuratedMosh.roll(pack, random)
	repeat(DEAD_ROLL_RETRIES) {
		if (!view.looksDead(links)) return links
		links = CuratedMosh.roll(pack, random)
	}
	return links
}

private const val ROLLED_AHEAD = 2
private const val DEAD_ROLL_RETRIES = 4
