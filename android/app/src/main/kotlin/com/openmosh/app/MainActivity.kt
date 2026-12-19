package com.openmosh.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.pager.VerticalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.RangeSlider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.openmosh.engine.CuratedMosh
import com.openmosh.engine.EffectPack
import com.openmosh.engine.StarterPresets
import com.openmosh.engine.gl.ChainLink
import kotlin.math.roundToInt
import kotlin.random.Random
import kotlinx.coroutines.delay

class MainActivity : ComponentActivity() {
	private lateinit var view: MoshView

	override fun onCreate(savedInstanceState: Bundle?) {
		super.onCreate(savedInstanceState)
		enableEdgeToEdge(
			statusBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
			navigationBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
		)
		val pack = EffectPack.parse(assets.open("effects.json").bufferedReader().use { it.readText() })
		view = MoshView(this, pack)
		val settings = FeedSettings(this)
		setContent {
			val pick = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
				if (uri != null) TestCard.load(contentResolver, uri)?.let { view.setSource(it) }
			}
			var activeTab by remember { mutableStateOf(FeedTab.RANDOM) }
			var count by remember { mutableStateOf(settings.count) }
			var choosingCount by remember { mutableStateOf(false) }
			var chromeVisible by remember { mutableStateOf(true) }
			var peekingOriginal by remember { mutableStateOf(false) }
			var toast by remember { mutableStateOf<String?>(null) }

			LaunchedEffect(toast) {
				if (toast != null) {
					delay(2000)
					toast = null
				}
			}

			val random = remember { Random(System.nanoTime()) }
			val randomItems = remember { mutableStateListOf<FeedItem>() }
			var rollSeq by remember { mutableIntStateOf(0) }
			val randomPager = rememberPagerState { Int.MAX_VALUE }
			var rolledAt by remember { mutableStateOf(count) }

			val presetItems = remember(pack) {
				StarterPresets.ALL.mapNotNull { preset ->
					val chain = preset.toChain(pack)
					if (chain.isEmpty()) null
					else FeedItem(
						id = preset.id,
						links = chain,
						title = preset.name,
						author = preset.author,
						presetId = preset.id,
					)
				}
			}
			val presetsPager = rememberPagerState(pageCount = { presetItems.size.coerceAtLeast(1) })

			LaunchedEffect(randomPager.currentPage, count) {
				if (count != rolledAt) {
					val keep = randomPager.currentPage + 1
					if (randomItems.size > keep) randomItems.removeRange(keep, randomItems.size)
					rolledAt = count
				}
				while (randomItems.size < randomPager.currentPage + ROLLED_AHEAD + 1) {
					val links = rollAlive(pack, random, view, count)
					randomItems += FeedItem(id = "roll-${rollSeq++}", links = links)
				}
			}

			LaunchedEffect(view, activeTab, presetItems) {
				snapshotFlow {
					when (activeTab) {
						FeedTab.RANDOM -> randomItems.map { it.links }
						FeedTab.PRESETS -> presetItems.map { it.links }
					}
				}.collect { view.pages = it }
			}

			LaunchedEffect(view, activeTab) {
				val pager = if (activeTab == FeedTab.RANDOM) randomPager else presetsPager
				snapshotFlow { pager.currentPage + pager.currentPageOffsetFraction }
					.collect { view.position = it }
			}

			LaunchedEffect(peekingOriginal) {
				view.showOriginal = peekingOriginal
			}

			val activeItem = when (activeTab) {
				FeedTab.RANDOM -> randomItems.getOrNull(randomPager.currentPage)
				FeedTab.PRESETS -> presetItems.getOrNull(presetsPager.currentPage)
			}

			OpenMoshTheme {
				Box(
					Modifier
						.fillMaxSize()
						.background(Color.Black),
				) {
					AndroidView(modifier = Modifier.fillMaxSize(), factory = { view })

					key(activeTab) {
						val pager = if (activeTab == FeedTab.RANDOM) randomPager else presetsPager
						VerticalPager(
							state = pager,
							modifier = Modifier.fillMaxSize(),
						) {
							Box(
								Modifier
									.fillMaxSize()
									.pointerInput(Unit) {
										detectTapGestures(
											onTap = { chromeVisible = !chromeVisible },
											onLongPress = { peekingOriginal = true },
											onPress = {
												try {
													tryAwaitRelease()
												} finally {
													peekingOriginal = false
												}
											},
										)
									},
							)
						}
					}

					FeedOverlay(
						activeTab = activeTab,
						item = activeItem,
						chromeVisible = chromeVisible,
						peekingOriginal = peekingOriginal,
						toast = toast,
						onSelectTab = { activeTab = it },
						topRightAction = {
							TopIconButton(
								icon = MoshIcons.Photo,
								contentDescription = "Pick a photo",
								onClick = {
									pick.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
								},
							)
						},
						railContent = {
							if (activeTab == FeedTab.RANDOM) {
								RailAction(
									icon = MoshIcons.Dice,
									label = count.label(),
									onClick = { choosingCount = true },
								)
							}
						},
					)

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
	ModalBottomSheet(
		onDismissRequest = onDismiss,
		containerColor = OpenMoshColors.Surface,
	) {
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
