package com.openmosh.app

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.SurfaceTexture
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.Surface
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.pager.VerticalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import com.openmosh.engine.CameraTransform
import com.openmosh.engine.CuratedMosh
import com.openmosh.engine.EffectPack
import com.openmosh.engine.PhotoFraming
import com.openmosh.engine.Preset
import com.openmosh.engine.SoftEdge
import com.openmosh.engine.StarterPresets
import com.openmosh.engine.SubjectMaskDetector
import com.openmosh.engine.SubjectMaskMode
import com.openmosh.engine.SubjectMaskProcessor
import com.openmosh.engine.SubjectStroke
import com.openmosh.engine.gl.ChainLink
import java.util.Locale
import java.util.UUID
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlin.random.Random
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class MainActivity : ComponentActivity() {
	private lateinit var view: MoshView
	private lateinit var cameraFeed: CameraFeed
	private lateinit var audioController: AudioSourceController
	private lateinit var subjectSegmenter: SubjectSegmenter
	private lateinit var feedSettings: FeedSettings

	private var cameraEnabled by mutableStateOf(false)
	private var cameraReady by mutableStateOf(false)
	private var takingPhoto by mutableStateOf(false)
	private var cameraWasLiveBeforeTakePhoto = false
	private var pendingTakePhotoAfterPermission = false
	private var photo by mutableStateOf<MoshPhoto?>(null)
	private val hasPhoto get() = photo != null
	private var stack by mutableStateOf<List<StackedLook>>(emptyList())
	private var subjectPicks by mutableStateOf<SubjectPicks?>(null)
	private var cameraFrontFacing by mutableStateOf(false)
	/** The camera picture as it stands on screen. */
	private var cameraSize by mutableStateOf<Pair<Int, Int>?>(null)
	private var subjectMaskMode by mutableStateOf(SubjectMaskMode.OFF)
	private var subjectMaskDetector by mutableStateOf(SubjectMaskDetector.ANY)
	/** What to find in the photo: the chosen one, unless that is people and it has none. */
	private val photoDetector
		get() = if (photo?.picks?.get(SubjectMaskDetector.PERSON)?.foundAny == false) SubjectMaskDetector.ANY else subjectMaskDetector
	private var maskSoftEdge by mutableFloatStateOf(0f)
	private var isRecording by mutableStateOf(false)
	private var audioState by mutableStateOf<AudioSourceState>(AudioSourceState.Off)
	private var toastMessage by mutableStateOf<String?>(null)
	private var resumed = false
	private var previewSuppressesAudio = false
	private var homeSuppressesAudio = true

	override fun onCreate(savedInstanceState: Bundle?) {
		super.onCreate(savedInstanceState)
		enableEdgeToEdge(
			statusBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
			navigationBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
		)
		val pack = EffectPack.parse(assets.open("effects.json").bufferedReader().use { it.readText() })
		view = MoshView(this, pack)
		cameraFeed = CameraFeed(this)
		audioController = AudioSourceController(this)
		subjectSegmenter = SubjectSegmenter(assets)
		audioController.onStateChanged = { next -> runOnUiThread { audioState = next } }
		view.audioController = audioController
		view.onCameraSurfaceReady = { st ->
			if (cameraEnabled && resumed) startCameraOn(st)
		}
		view.onCameraReadyChanged = { ready ->
			cameraReady = ready && cameraEnabled
		}
		val settings = FeedSettings(this).also { feedSettings = it }
		subjectMaskMode = settings.subjectMaskMode
		subjectMaskDetector = settings.subjectMaskDetector
		maskSoftEdge = settings.maskSoftEdge
		view.subjectMaskMode = subjectMaskMode
		val store = PresetStore(this)
		val accountClient = AccountClient(this, PresetDatabase)
		val presetCloud = PresetCloud(PresetDatabase)
		val hiddenPresets = HiddenPresets(this)
		val hasBackCamera = cameraFeed.hasCamera(frontFacing = false)
		val hasFrontCamera = cameraFeed.hasCamera(frontFacing = true)
		val hasAnyCamera = hasBackCamera || hasFrontCamera
		val canFlipCamera = hasBackCamera && hasFrontCamera
		cameraFrontFacing = settings.cameraFrontFacing
		if (settings.cameraEnabled) {
			if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
				enableCamera()
			} else {
				settings.cameraEnabled = false
			}
		}

		setContent {
			val scope = rememberCoroutineScope()
			var loadingAudioKind by remember { mutableStateOf<LoadingAudioKind?>(null) }
			var audioLoad by remember { mutableStateOf<Job?>(null) }

			fun loadAudioTrack(uri: Uri, fromVideo: Boolean) {
				if (loadingAudioKind != null) return
				loadingAudioKind = if (fromVideo) LoadingAudioKind.VIDEO else LoadingAudioKind.FILE
				audioLoad = scope.launch {
					val result = try {
						audioController.loadTrack(uri, fromVideo)
					} finally {
						loadingAudioKind = null
					}
					result.onSuccess { track ->
						toastMessage = "Loaded \"${track.title}\""
					}.onFailure { err ->
						toastMessage = err.message ?: "Could not load audio"
					}
				}
			}

			val pick = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
				if (uri != null) {
					PhotoLoader.load(contentResolver, uri)?.let { bmp ->
						disableCamera()
						showPhoto(MoshPhoto(bmp))
					} ?: run {
						toastMessage = "Could not load that photo"
					}
				}
			}
			val pickVideoAudio = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
				if (uri != null) loadAudioTrack(uri, fromVideo = true)
			}
			val pickAudioFile = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
				if (uri != null) loadAudioTrack(uri, fromVideo = false)
			}
			val requestCameraPermission = rememberLauncherForActivityResult(
				ActivityResultContracts.RequestPermission(),
			) { granted ->
				val forTakePhoto = pendingTakePhotoAfterPermission
				pendingTakePhotoAfterPermission = false
				if (granted) {
					if (forTakePhoto) {
						beginTakingPhoto()
					} else {
						enableCamera()
					}
				} else {
					toastMessage = "Camera permission is needed"
				}
			}
			val requestMicPermission = rememberLauncherForActivityResult(
				ActivityResultContracts.RequestPermission(),
			) { granted ->
				if (granted) {
					if (!audioController.startMic()) {
						toastMessage = "Could not start microphone"
					}
				} else {
					toastMessage = "Microphone permission is needed for live audio"
				}
			}

			var activeTab by remember { mutableStateOf(FeedTab.RANDOM) }
			var captureMode by remember { mutableStateOf(CaptureMode.PHOTO) }
			var count by remember { mutableStateOf(settings.count) }
			var choosingCount by remember { mutableStateOf(false) }
			var tweak by remember { mutableStateOf<TweakState?>(null) }
			val showingTweak = tweak != null
			// The tweaked item's id and chain. Only the renderer reads it, so a slider's ticks
			// don't recompose the screen.
			val liveChain = remember { mutableStateOf<Pair<String, List<ChainLink>>?>(null) }
			var showingLibrary by remember { mutableStateOf(false) }
			var showingAudio by remember { mutableStateOf(false) }
			var showingSources by remember { mutableStateOf(false) }
			var masking by remember { mutableStateOf(false) }
			var cropping by remember { mutableStateOf(false) }
			var confirmingHome by remember { mutableStateOf(false) }
			var audioReactiveMode by remember { mutableStateOf(settings.audioReactiveMode) }
			var audioReactiveIntensity by remember { mutableFloatStateOf(settings.audioReactiveIntensity) }
			var audioSmoothing by remember { mutableFloatStateOf(settings.audioSmoothing) }
			var audioPunch by remember { mutableFloatStateOf(settings.audioPunch) }
			var photoMaskBusy by remember { mutableStateOf(false) }
			var maskRetrySeq by remember { mutableIntStateOf(0) }
			var chromeVisible by remember { mutableStateOf(true) }
			var peekingOriginal by remember { mutableStateOf(false) }
			var saveBurst by remember { mutableStateOf<SaveBurst?>(null) }
			var shutterFlash by remember { mutableStateOf(false) }
			var photoRatio by remember { mutableStateOf(settings.photoRatio) }
			var photoTimer by remember { mutableIntStateOf(settings.photoTimer) }
			var captureBusy by remember { mutableStateOf(false) }
			var recordingSeconds by remember { mutableFloatStateOf(0f) }
			var capturedMedia by remember { mutableStateOf<CapturedMedia?>(null) }
			var previewSaving by remember { mutableStateOf(false) }
			var previewSavedUri by remember { mutableStateOf<Uri?>(null) }

			LaunchedEffect(toastMessage) {
				if (toastMessage != null) {
					delay(2000)
					toastMessage = null
				}
			}

			LaunchedEffect(saveBurst) {
				if (saveBurst != null) {
					delay(550)
					saveBurst = null
				}
			}

			LaunchedEffect(shutterFlash) {
				if (shutterFlash) {
					delay(130)
					shutterFlash = false
				}
			}

			val random = remember { Random(System.nanoTime()) }
			val randomItems = remember { mutableStateListOf<FeedItem>() }
			var rollSeq by remember { mutableIntStateOf(0) }
			val randomPager = rememberPagerState { Int.MAX_VALUE }
			var rolledAt by remember { mutableStateOf(count) }

			val savedPresets = remember {
				mutableStateListOf<Preset>().apply { addAll(store.loadSaved()) }
			}
			var likedStarterIds by remember { mutableStateOf(store.loadLikedIds()) }
			// The saved copy of a roll or a tweaked starter, by the item's id.
			val savedCopyIds = remember { mutableStateMapOf<String, String>() }
			val tweakedPresetChains = remember { mutableStateMapOf<String, List<ChainLink>>() }

			val presetChains by remember(pack) {
				derivedStateOf { (savedPresets + StarterPresets.ALL).associateWith { it.toChain(pack) } }
			}
			val sharedPresets = remember {
				SharedPresets(
					cloud = presetCloud,
					pack = pack,
					hidden = hiddenPresets,
					myUid = { accountClient.uid },
					hasSaved = { id -> savedPresets.any { it.id == id } },
				)
			}
			val sharedChains = remember { HashMap<String, List<ChainLink>>() }
			val sharedItems by remember(pack) {
				derivedStateOf {
					sharedPresets.shown.map { shared ->
						FeedItem(
							id = shared.id,
							links = tweakedPresetChains[shared.id] ?: sharedChains.getOrPut(shared.id) { shared.preset.toChain(pack) },
							title = shared.preset.name,
							author = shared.nickname,
							presetId = shared.id,
							shared = shared,
						)
					}
				}
			}
			val presetItems by remember(pack) {
				derivedStateOf {
					presetChains.mapNotNull { (preset, stored) ->
						val tweaked = tweakedPresetChains[preset.id]
						// One tweaked down to nothing stays, or the feed would move on under the tweak view.
						if (tweaked == null && stored.isEmpty()) null
						else FeedItem(
							id = preset.id,
							links = tweaked ?: stored,
							title = preset.name,
							author = preset.author ?: "You",
							presetId = preset.id,
						)
					} + sharedItems
				}
			}
			val presetsPager = rememberPagerState(pageCount = { presetItems.size.coerceAtLeast(1) })

			val atPresetsEnd = remember {
				object : NestedScrollConnection {
					override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset {
						val pulledPast = available.y < 0f && !presetsPager.canScrollForward
						if (pulledPast && source == NestedScrollSource.UserInput && toastMessage == null) {
							toastMessage = when {
								sharedPresets.ended -> "That's the last preset"
								sharedPresets.loading -> "Loading more presets…"
								else -> "Could not load more presets. Check your connection"
							}
						}
						return Offset.Zero
					}
				}
			}

			/** Changes the saved presets, with the Presets feed staying on its item as others shift. */
			fun holdingThePage(change: MutableList<Preset>.() -> Unit) {
				val shown = presetItems.getOrNull(presetsPager.currentPage)?.id
				savedPresets.change()
				store.saveAll(savedPresets.toList())
				val at = presetItems.indexOfFirst { it.id == shown }
				if (at >= 0 && at != presetsPager.currentPage) presetsPager.requestScrollToPage(at)
			}

			val accounts = remember {
				AccountState(
					scope = scope,
					client = accountClient,
					cloud = presetCloud,
					store = store,
					saved = object : SavedPresets {
						override fun all() = savedPresets.toList()
						override fun replace(presets: List<Preset>) = holdingThePage {
							clear()
							addAll(presets)
						}
					},
					say = { toastMessage = it },
				)
			}
			var accountErrand by remember { mutableStateOf<AccountErrand?>(null) }
			var aboutShared by remember { mutableStateOf<SharedPreset?>(null) }

			LaunchedEffect(Unit) { accounts.refresh() }

			fun openAccount(errand: AccountErrand) {
				accounts.clearTrouble()
				accountErrand = errand
			}

			/** Shows or hides [preset] from everyone, asking first for whatever the account still lacks. */
			fun setPublic(preset: Preset, public: Boolean) {
				if (accounts.account?.nickname == null) openAccount(AccountErrand.Publish(preset, public)) else accounts.setPublic(preset, public)
			}

			LaunchedEffect(accounts.account, accountErrand) {
				if (accountErrand == AccountErrand.Report && accounts.account != null) accountErrand = null
				val waiting = accountErrand as? AccountErrand.Publish ?: return@LaunchedEffect
				if (accounts.account?.nickname == null) return@LaunchedEffect
				accountErrand = null
				accounts.setPublic(waiting.preset, waiting.public)
			}

			/** The user's own change to the saved presets: stored here, and in the account where there is one. */
			fun changeSaved(change: MutableList<Preset>.() -> Unit) {
				holdingThePage(change)
				accounts.presetsChanged()
			}

			val hasInput = cameraEnabled || hasPhoto
			val atHome = !hasInput && !takingPhoto
			var homeLook by remember { mutableStateOf(emptyList<ChainLink>()) }
			var homeRolls by remember { mutableIntStateOf(0) }

			LaunchedEffect(atHome) {
				if (!atHome) return@LaunchedEffect
				audioLoad?.cancel()
				audioController.stop()
				homeLook = emptyList()
				homeRolls = 0
				while (view.width == 0) delay(16)
				view.setSource(homePicture(this@MainActivity, view.width, view.height))
			}

			LaunchedEffect(atHome, homeRolls) {
				if (!atHome) return@LaunchedEffect
				if (homeRolls == 0) delay(HOME_CLEAN_MILLIS)
				while (true) {
					homeLook = rollAlive(pack, random, view, HOME_EFFECTS)
					delay(HOME_LOOK_MILLIS)
				}
			}

			LaunchedEffect(hasInput) {
				if (!hasInput) {
					peekingOriginal = false
					chromeVisible = true
					masking = false
				}
			}

			LaunchedEffect(hasInput, randomPager.currentPage, count) {
				if (!hasInput) return@LaunchedEffect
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

			LaunchedEffect(activeTab, presetsPager.currentPage, hasInput) {
				val nearTheEnd = presetsPager.currentPage >= presetItems.size - LOAD_SHARED_BEFORE_END
				// Not in here: the next swipe would cancel it.
				if (hasInput && activeTab == FeedTab.PRESETS && nearTheEnd) scope.launch { sharedPresets.loadMore() }
			}

			LaunchedEffect(view, activeTab, atHome) {
				snapshotFlow {
					if (atHome) return@snapshotFlow listOf(homeLook)
					val live = liveChain.value
					val items = if (activeTab == FeedTab.RANDOM) randomItems else presetItems
					items.map { if (it.id == live?.first) live.second else it.links }
				}.collect { view.pages = it }
			}

			LaunchedEffect(view, activeTab, atHome) {
				if (atHome) {
					view.position = 0f
					return@LaunchedEffect
				}
				val pager = if (activeTab == FeedTab.RANDOM) randomPager else presetsPager
				snapshotFlow { pager.currentPage + pager.currentPageOffsetFraction }
					.collect { view.position = it }
			}

			LaunchedEffect(peekingOriginal, takingPhoto) {
				view.showOriginal = peekingOriginal || takingPhoto
			}

			LaunchedEffect(audioReactiveMode) {
				view.audioReactiveMode = audioReactiveMode
			}

			LaunchedEffect(audioReactiveIntensity) {
				view.audioReactiveIntensity = audioReactiveIntensity
			}

			LaunchedEffect(audioSmoothing) {
				view.audioSmoothing = audioSmoothing
			}

			LaunchedEffect(audioPunch) {
				view.audioPunch = audioPunch
			}

			LaunchedEffect(cameraEnabled, takingPhoto, photo, subjectMaskMode, photoDetector, maskRetrySeq) {
				view.subjectMaskMode = subjectMaskMode
				cameraFeed.analysisEnabled = cameraEnabled && !takingPhoto && subjectMaskMode != SubjectMaskMode.OFF
				if (subjectMaskMode == SubjectMaskMode.OFF) {
					subjectSegmenter.resetStream()
					photoMaskBusy = false
					return@LaunchedEffect
				}
				if (cameraEnabled || takingPhoto) {
					photoMaskBusy = false
					return@LaunchedEffect
				}
				val shot = photo ?: return@LaunchedEffect
				val detector = photoDetector
				shot.picks[detector]?.takeIf { it.detected || it.edited }?.let {
					subjectPicks = it
					photoMaskBusy = false
					return@LaunchedEffect
				}
				photoMaskBusy = true
				var retryDownload = false
				fun stillCurrent() = photo === shot && !cameraEnabled && photoDetector == detector
				fun letDraw() {
					if (detector != SubjectMaskDetector.ANY || !stillCurrent()) return
					subjectPicks = shot.picks.getOrPut(detector) {
						SubjectPicks(subjectSegmenter.emptySegmentation(shot.clean), detected = false)
					}
				}
				try {
					when (val result = subjectSegmenter.segmentPhoto(shot.clean, detector)) {
						is PhotoMaskResult.Ready -> {
							if (stillCurrent() && shot.picks[detector]?.edited != true) {
								val seg = result.segmentation
								val picks = SubjectPicks(seg)
								shot.picks[detector] = picks
								// With no people in it, photoDetector moves on and this runs again for anything.
								if (detector == SubjectMaskDetector.PERSON && !picks.foundAny) return@LaunchedEffect
								subjectPicks = picks
								if (!masking && !SubjectMaskProcessor.hasSubject(seg.combinedMask)) {
									toastMessage = "No subject found. Tap Mask to draw over one"
								}
							}
						}
						PhotoMaskResult.ModelDownloading -> {
							letDraw()
							toastMessage = "Downloading subject model..."
							retryDownload = true
						}
						PhotoMaskResult.Failed -> {
							if (detector == SubjectMaskDetector.PERSON) {
								shot.picks[detector] = SubjectPicks(subjectSegmenter.emptySegmentation(shot.clean))
								return@LaunchedEffect
							}
							letDraw()
							toastMessage = "Could not detect subject"
						}
					}
				} finally {
					photoMaskBusy = false
				}
				if (retryDownload) {
					delay(3500)
					if (stillCurrent()) {
						maskRetrySeq++
					}
				}
			}

			// Looks for people on the side, to know whether they're worth offering.
			LaunchedEffect(cameraEnabled, takingPhoto, photo, subjectMaskMode == SubjectMaskMode.OFF) {
				val shot = photo ?: return@LaunchedEffect
				if (cameraEnabled || takingPhoto || subjectMaskMode == SubjectMaskMode.OFF) return@LaunchedEffect
				snapshotFlow { photoMaskBusy }.first { !it }
				if (shot.picks[SubjectMaskDetector.PERSON] != null) return@LaunchedEffect
				val result = subjectSegmenter.segmentPhoto(shot.clean, SubjectMaskDetector.PERSON)
				if (result is PhotoMaskResult.Ready) {
					shot.picks.getOrPut(SubjectMaskDetector.PERSON) { SubjectPicks(result.segmentation) }
				}
			}

			val picks = subjectPicks
			LaunchedEffect(picks, picks?.selection) {
				if (picks == null) return@LaunchedEffect
				if (picks.detected || picks.edited) {
					val picked = picks.selection
					val edge = withContext(Dispatchers.Default) { picked.softEdge() }
					snapshotFlow { maskSoftEdge }.collect { amount ->
						view.setSubjectMask(withContext(Dispatchers.Default) { edge.at(amount) })
					}
				} else {
					view.clearSubjectMask()
				}
			}

			LaunchedEffect(capturedMedia != null, hasInput, takingPhoto) {
				previewSuppressesAudio = capturedMedia != null
				homeSuppressesAudio = !hasInput || takingPhoto
				syncAudioSuppression()
			}

			fun stopAndPreviewVideo() {
				if (!isRecording || captureBusy) return
				captureBusy = true
				isRecording = false
				scope.launch {
					val file = view.stopRecording()
					captureBusy = false
					recordingSeconds = 0f
					if (file != null) {
						previewSavedUri = null
						previewSaving = false
						capturedMedia = CapturedMedia.Video(file)
					} else {
						toastMessage = "Clip was too short to save"
					}
				}
			}

			LaunchedEffect(isRecording) {
				if (!isRecording) {
					recordingSeconds = 0f
					return@LaunchedEffect
				}
				val startedAt = System.nanoTime()
				while (isRecording) {
					val elapsed = (System.nanoTime() - startedAt) / 1e9f
					recordingSeconds = elapsed
					if (elapsed >= MAX_RECORDING_SECONDS) {
						stopAndPreviewVideo()
						break
					}
					delay(50)
				}
			}

			// State, since Compose keeps the first `::reference` to a local function (they all compare
			// equal), and a plain value it captured would stay the old look.
			val savesPhoto by remember { derivedStateOf { !cameraEnabled && captureMode == CaptureMode.PHOTO } }
			val activePageIndex by remember {
				derivedStateOf { if (activeTab == FeedTab.RANDOM) randomPager.currentPage else presetsPager.currentPage }
			}
			val activeItem by remember(pack) {
				derivedStateOf { (if (activeTab == FeedTab.RANDOM) randomItems else presetItems).getOrNull(activePageIndex) }
			}

			fun savedCopyOf(item: FeedItem): Preset? =
				(item.shared?.copyId ?: savedCopyIds[item.id])?.let { id -> savedPresets.find { it.id == id } }

			fun isUntouchedStarter(item: FeedItem): Boolean =
				presetChains.any { (preset, stored) -> preset.id == item.presetId && stored == item.links }

			fun isSaved(item: FeedItem?): Boolean {
				if (item == null) return false
				return savedPresets.any { it.id == item.presetId } ||
					savedCopyOf(item) != null ||
					item.presetId in likedStarterIds && isUntouchedStarter(item)
			}

			fun saveCustomPreset(name: String, links: List<ChainLink>, sourceItemId: String? = null) {
				if (links.isEmpty()) return
				val id = "user-${UUID.randomUUID().toString().take(8)}"
				val preset = Preset.fromChain(id = id, name = name, links = links, author = null)
				changeSaved { add(0, preset) }
				if (sourceItemId != null) savedCopyIds[sourceItemId] = id
				toastMessage = "Saved preset \"$name\""
			}

			fun toggleSave(item: FeedItem?) {
				if (item == null || item.links.isEmpty()) return
				val pid = item.presetId
				val stored = savedPresets.find { it.id == pid } ?: savedCopyOf(item)
				if (stored != null) {
					changeSaved { remove(stored) }
					savedCopyIds.remove(item.id)
					toastMessage = "Removed from saved presets"
					return
				}
				if (pid != null && isUntouchedStarter(item)) {
					val liked = pid in likedStarterIds
					likedStarterIds = if (liked) likedStarterIds - pid else likedStarterIds + pid
					store.saveLikedIds(likedStarterIds)
					toastMessage = if (liked) "Removed from saved presets" else "Preset saved"
					return
				}
				if (item.shared != null) {
					val copy = Preset.fromChain(item.shared.copyId, item.shared.preset.name, item.links, item.shared.nickname)
					changeSaved { add(0, copy) }
					toastMessage = "Preset saved"
					return
				}
				saveCustomPreset(defaultNameFor(item), item.links, sourceItemId = item.id)
			}

			/** Puts [updated] on the active page, and in storage where that is a saved preset. */
			fun updateActiveChain(updated: List<ChainLink>) {
				fun store(presetId: String?): Boolean {
					if (updated.isEmpty()) return false
					val index = savedPresets.indexOfFirst { it.id == presetId }
					if (index < 0) return false
					val old = savedPresets[index]
					savedPresets[index] = Preset.fromChain(old.id, old.name, updated, old.author).copy(isPublic = old.isPublic)
					store.saveAll(savedPresets.toList())
					accounts.presetsChanged()
					return true
				}
				when (activeTab) {
					FeedTab.RANDOM -> {
						val idx = randomPager.currentPage
						val current = randomItems.getOrNull(idx) ?: return
						randomItems[idx] = current.copy(links = updated)
						store(savedCopyIds[current.id])
					}
					FeedTab.PRESETS -> {
						val current = presetItems.getOrNull(presetsPager.currentPage) ?: return
						val pid = current.presetId ?: return
						if (store(pid)) {
							tweakedPresetChains.remove(pid)
						} else {
							tweakedPresetChains[pid] = updated
							store(savedCopyOf(current)?.id)
						}
					}
				}
			}

			fun startTweaking(at: Int?) {
				val item = activeItem ?: return
				tweak = TweakState(item.links, at) { links, settled ->
					liveChain.value = item.id to links
					if (settled) updateActiveChain(links)
				}
			}

			fun saveCapturedMedia() {
				val media = capturedMedia ?: return
				if (previewSaving || previewSavedUri != null) return
				previewSaving = true
				scope.launch {
					val uri = when (media) {
						is CapturedMedia.Photo -> ImageExporter.saveToGallery(this@MainActivity, media.bitmap)
						is CapturedMedia.Video -> ImageExporter.saveVideoToGallery(this@MainActivity, media.file)
					}
					val stillOpen = capturedMedia === media
					if (stillOpen) previewSaving = false
					when {
						uri == null -> toastMessage = "Could not save to gallery"
						stillOpen -> previewSavedUri = uri
						else -> toastMessage = "Saved to gallery"
					}
				}
			}

			fun handleShutterClick() {
				if (isRecording) {
					stopAndPreviewVideo()
					return
				}
				if (captureBusy) return
				when (captureMode) {
					CaptureMode.PHOTO -> {
						captureBusy = true
						shutterFlash = !savesPhoto
						val pageIdx = activePageIndex
						scope.launch {
							val bmp = view.capturePage(pageIdx)
							captureBusy = false
							if (bmp != null) {
								previewSavedUri = null
								previewSaving = false
								capturedMedia = CapturedMedia.Photo(bmp)
								if (savesPhoto) saveCapturedMedia()
							} else {
								toastMessage = "Nothing ready to capture yet"
							}
						}
					}

					CaptureMode.VIDEO -> {
						captureBusy = true
						val outFile = ImageExporter.newRecordingFile(this@MainActivity)
						val audioConfig = audioController.activeRecordConfig()
						scope.launch {
							val started = view.startRecording(outFile, audioConfig)
							captureBusy = false
							if (started) {
								isRecording = true
							} else {
								toastMessage = "Could not start recording"
							}
						}
					}
				}
			}

			fun dismissPreview() {
				val media = capturedMedia
				capturedMedia = null
				if (media is CapturedMedia.Photo && !previewSaving) media.bitmap.recycle()
			}

			fun openSavedMedia() {
				val uri = previewSavedUri ?: return
				val isVideo = capturedMedia is CapturedMedia.Video
				val intent = ImageExporter.createViewIntent(uri, isVideo)
				runCatching { startActivity(intent) }.onFailure {
					toastMessage = "No gallery app found"
				}
			}

			fun shareCapturedMedia() {
				val media = capturedMedia ?: return
				scope.launch {
					val intent = when (media) {
						is CapturedMedia.Photo -> ImageExporter.createShareIntent(this@MainActivity, media.bitmap)
						is CapturedMedia.Video -> ImageExporter.createVideoShareIntent(this@MainActivity, media.file)
					}
					if (intent != null) {
						startActivity(Intent.createChooser(intent, "Share mosh"))
					} else {
						toastMessage = "Could not prepare file to share"
					}
				}
			}

			fun pickPhoto() =
				pick.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))

			fun requestTakePhoto() {
				if (!hasAnyCamera) return
				if (
					ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.CAMERA) ==
					PackageManager.PERMISSION_GRANTED
				) {
					beginTakingPhoto()
				} else {
					pendingTakePhotoAfterPermission = true
					requestCameraPermission.launch(Manifest.permission.CAMERA)
				}
			}

			fun snapPhotoFromViewfinder() {
				if (captureBusy || !cameraReady) return
				captureBusy = true
				shutterFlash = true
				scope.launch {
					val bmp = view.captureSource()
					captureBusy = false
					if (bmp != null) {
						takingPhoto = false
						cameraWasLiveBeforeTakePhoto = false
						disableCamera(persist = true)
						showPhoto(MoshPhoto(bmp, PhotoFraming(photoRatio)))
					} else {
						toastMessage = "Camera is still starting"
					}
				}
			}

			fun toggleCamera() {
				if (cameraEnabled) {
					disableCamera()
				} else if (
					ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.CAMERA) ==
					PackageManager.PERMISSION_GRANTED
				) {
					enableCamera()
				} else {
					pendingTakePhotoAfterPermission = false
					requestCameraPermission.launch(Manifest.permission.CAMERA)
				}
			}

			fun toggleMic() {
				if (audioState is AudioSourceState.Mic) {
					audioController.stop()
				} else if (
					ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.RECORD_AUDIO) ==
					PackageManager.PERMISSION_GRANTED
				) {
					if (!audioController.startMic()) {
						toastMessage = "Could not start microphone"
					}
				} else {
					requestMicPermission.launch(Manifest.permission.RECORD_AUDIO)
				}
			}

			fun addAudioBarsToActive() {
				val current = activeItem ?: return
				if (current.links.any { it.effect.isAudioBars }) return
				val effect = pack.effect("audio-bars") ?: return
				val link = ChainLink(effect, effect.defaults())
				tweak?.append(link) ?: updateActiveChain(current.links + link)
				showingAudio = false
				toastMessage = "Added Audio Bars"
			}

			fun changeMaskMode(mode: SubjectMaskMode) {
				subjectMaskMode = mode
				settings.subjectMaskMode = mode
			}

			fun openMask() {
				if (subjectMaskMode == SubjectMaskMode.OFF) changeMaskMode(SubjectMaskMode.BACKGROUND)
				masking = true
			}

			fun stackLook() {
				val base = photo ?: return
				val item = activeItem ?: return
				val page = activePageIndex
				if (captureBusy) return
				captureBusy = true
				scope.launch {
					val moshed = view.capturePage(page)
					captureBusy = false
					if (moshed == null || photo !== base) return@launch
					stack = (stack + StackedLook(base, activeTab, item.id)).takeLast(MAX_STACK)
					changePhoto(base.stacked(moshed))
					when (activeTab) {
						FeedTab.RANDOM -> randomPager.scrollToPage(page + 1)
						FeedTab.PRESETS -> presetsPager.scrollToPage((page + 1) % presetItems.size)
					}
					toastMessage = "Stacked. The next look goes on top"
				}
			}

			fun unstackLook() {
				val last = stack.lastOrNull() ?: return
				if (captureBusy) return
				stack = stack.dropLast(1)
				changePhoto(last.under)
				activeTab = last.tab
				val items = if (last.tab == FeedTab.RANDOM) randomItems else presetItems
				val page = items.indexOfFirst { it.id == last.itemId }
				if (page < 0) return
				scope.launch { (if (last.tab == FeedTab.RANDOM) randomPager else presetsPager).scrollToPage(page) }
			}

			fun drawSubject(stroke: SubjectStroke) {
				val clean = photo?.clean ?: return
				val drawnOn = subjectPicks ?: return
				scope.launch {
					val found = drawnOn.draw(stroke) { strokes, w, h ->
						subjectSegmenter.segmentDrawn(clean, strokes, w, h)
					}
					if (!found) toastMessage = "Could not find a subject there"
				}
			}

			val activeSaved = isSaved(activeItem)
			val previewOpen = capturedMedia != null
			val maskButton = when (subjectMaskMode) {
				SubjectMaskMode.OFF -> ToggleLook(MoshIcons.PersonMask, "Mask", "Mask: off")
				SubjectMaskMode.BACKGROUND ->
					ToggleLook(MoshIcons.PersonMask, "BG", "Mask: background only", OpenMoshColors.Live)
				SubjectMaskMode.SUBJECT ->
					ToggleLook(MoshIcons.PersonMask, "Subject", "Mask: subject only", OpenMoshColors.Mosh)
			}
			val audioButton = when (audioState) {
				is AudioSourceState.Mic -> ToggleLook(MoshIcons.Mic, "Mic", "Audio: microphone", OpenMoshColors.Live)
				is AudioSourceState.Track -> ToggleLook(MoshIcons.Music, "Sound", "Audio: sound file", OpenMoshColors.Live)
				AudioSourceState.Off -> ToggleLook(MoshIcons.AudioBars, "Audio", "Audio: off")
			}

			fun goHome() {
				confirmingHome = false
				disableCamera(persist = true)
				photo = null
				stack = emptyList()
				clearSubjects()
				subjectSegmenter.resetStream()
				view.clearSource()
			}

			BackHandler(enabled = takingPhoto) {
				cancelTakingPhoto()
			}

			BackHandler(enabled = masking) {
				masking = false
			}

			BackHandler(
				enabled = hasInput && !takingPhoto && !masking && !showingTweak && !previewOpen && !showingLibrary && !showingAudio && !showingSources && !choosingCount && accountErrand == null && aboutShared == null && !isRecording,
			) {
				if (hasPhoto) confirmingHome = true else goHome()
			}

			OpenMoshTheme {
				Box(
					Modifier
						.fillMaxSize()
						.background(Color.Black),
				) {
					AndroidView(modifier = Modifier.fillMaxSize(), factory = { view })

					if (takingPhoto) {
						PhotoCapture(
							cameraReady = cameraReady,
							busy = captureBusy,
							flash = shutterFlash,
							cameraSize = cameraSize,
							ratio = photoRatio,
							onRatio = {
								photoRatio = it
								settings.photoRatio = it
							},
							timer = photoTimer,
							onTimer = {
								photoTimer = it
								settings.photoTimer = it
							},
							onFlip = (::flipCamera).takeIf { canFlipCamera },
							onShutter = ::snapPhotoFromViewfinder,
							onCancel = ::cancelTakingPhoto,
						)
					} else if (!hasInput) {
						HomeScreen(
							sources = PictureSources(
								onCamera = (::toggleCamera).takeIf { hasAnyCamera },
								onTakePhoto = (::requestTakePhoto).takeIf { hasAnyCamera },
								onGallery = ::pickPhoto,
							),
							toast = toastMessage,
							onAccount = { openAccount(AccountErrand.Visit) },
							onRoll = { homeRolls++ },
						)
					} else {
						key(activeTab) {
							val pager = if (activeTab == FeedTab.RANDOM) randomPager else presetsPager
							VerticalPager(
								state = pager,
								userScrollEnabled = !showingTweak && !previewOpen && !masking,
								modifier = Modifier
									.fillMaxSize()
									.then(if (activeTab == FeedTab.PRESETS) Modifier.nestedScroll(atPresetsEnd) else Modifier),
							) {
								Box(
									Modifier
										.fillMaxSize()
										.then(
											if (!showingTweak && !previewOpen && !masking) {
												Modifier.pointerInput(activeTab) {
													detectTapGestures(
														onTap = { if (!isRecording) chromeVisible = !chromeVisible },
														onDoubleTap = {
															if (!isRecording) {
																val item = when (activeTab) {
																	FeedTab.RANDOM -> randomItems.getOrNull(randomPager.currentPage)
																	FeedTab.PRESETS -> presetItems.getOrNull(presetsPager.currentPage)
																}
																// Unsaving one of the user's own presets here deletes it: too much for a slip.
																val isOwn = savedPresets.any { it.id == item?.presetId }
																if (!isOwn) toggleSave(item)
																if (item != null) saveBurst = SaveBurst(isSaved(item))
															}
														},
														onLongPress = { peekingOriginal = true },
														onPress = {
															try {
																tryAwaitRelease()
															} finally {
																peekingOriginal = false
															}
														},
													)
												}
											} else {
												Modifier
											},
										),
								)
							}
						}

						ShutterFlash(shutterFlash)

						SaveBurst(saveBurst, Modifier.align(Alignment.Center))

						CameraStarting(cameraEnabled && !cameraReady && !previewOpen, Modifier.align(Alignment.Center))

						if (!masking) {
							val pager = if (activeTab == FeedTab.RANDOM) randomPager else presetsPager
							FeedOverlay(
								tab = activeTab,
								item = activeItem,
								last = activeTab == FeedTab.PRESETS && activePageIndex == presetItems.lastIndex && sharedPresets.ended,
								saved = activeSaved,
								visible = chromeVisible && !showingTweak && !previewOpen,
								peeking = peekingOriginal,
								capture = CaptureControls(
									mode = captureMode,
									recording = isRecording && !previewOpen,
									seconds = recordingSeconds,
									maxSeconds = MAX_RECORDING_SECONDS,
									enabled = !captureBusy && (!cameraEnabled || cameraReady),
									savesPhoto = savesPhoto,
									onMode = { captureMode = it },
									onShutter = ::handleShutterClick,
								),
								rail = buildList {
									if (cameraEnabled && canFlipCamera) {
										add(RailTool(MoshIcons.FlipCamera, "Flip", "Flip camera") { flipCamera() })
									}
									if (!cameraEnabled) {
										// On top, so the tools under a finger don't move when it appears.
										if (stack.isNotEmpty()) {
											add(RailTool(MoshIcons.Undo, "Unstack", "Go back to the look underneath", onClick = ::unstackLook))
										}
										add(RailTool(MoshIcons.Crop, "Crop", "Crop the photo") { cropping = true })
										add(RailTool(MoshIcons.Stack, "Stack", "Mosh on top of this look", onClick = ::stackLook))
									}
									add(RailTool(maskButton.icon, maskButton.label, maskButton.description, maskButton.tint, ::openMask))
									add(RailTool(audioButton.icon, audioButton.label, audioButton.description, audioButton.tint) { showingAudio = true })
									if (activeTab == FeedTab.RANDOM) {
										add(
											RailTool(MoshIcons.Dice, count.label(), "Effects per mosh", OpenMoshColors.Mosh) {
												choosingCount = true
											},
										)
									}
								},
								sourceIcon = if (cameraEnabled) MoshIcons.Camera else MoshIcons.Photo,
								split = { pager.currentPageOffsetFraction * SWIPE_SPLIT },
								toast = toastMessage,
								onTab = { activeTab = it },
								onLibrary = { showingLibrary = true },
								onSource = { showingSources = true },
								onSave = { toggleSave(activeItem) },
								onTweak = ::startTweaking,
								onAuthor = activeItem?.shared?.let { shared ->
									{
										accounts.clearTrouble()
										aboutShared = shared
									}
								},
							)
						}

						if (masking && !previewOpen) {
							MaskView(
								mode = subjectMaskMode,
								softEdge = maskSoftEdge,
								subjects = if (cameraEnabled) null else PhotoSubjects(
									picks = picks,
									finding = photoMaskBusy,
									detector = photoDetector,
									hasPeople = photo?.picks?.get(SubjectMaskDetector.PERSON)?.foundAny == true,
									onDetector = {
										subjectMaskDetector = it
										settings.subjectMaskDetector = it
									},
									onDraw = ::drawSubject,
								),
								toast = toastMessage,
								onMode = ::changeMaskMode,
								onSoftEdge = {
									val rounded = (it * 100f).roundToInt() / 100f
									maskSoftEdge = rounded
									settings.maskSoftEdge = rounded
								},
								onDone = { masking = false },
							)
						}

						if (showingSources) {
							fun chosen(action: () -> Unit): () -> Unit = {
								showingSources = false
								action()
							}
							SourceSheet(
								PictureSources(
									onCamera = chosen { if (!cameraEnabled) toggleCamera() }.takeIf { hasAnyCamera },
									onTakePhoto = chosen(::requestTakePhoto).takeIf { hasAnyCamera },
									onGallery = chosen(::pickPhoto),
									onLastPhoto = chosen { disableCamera() }.takeIf { cameraEnabled && hasPhoto },
									cameraOn = cameraEnabled,
								),
								onDismiss = { showingSources = false },
							)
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

						val tweaking = tweak
						if (tweaking != null && activeItem != null && !previewOpen && !masking) {
							val savesItself = savedPresets.any { it.id == activeItem?.presetId }
							TweakView(
								pack = pack,
								state = tweaking,
								renderPreview = view::previewEffect,
								save = if (savesItself) null else SaveAction(activeSaved) { toggleSave(activeItem) },
								tools = listOf(
									TweakTool(
										icon = maskButton.icon,
										description = maskButton.description,
										label = maskButton.label.takeIf { maskButton.on },
										tint = maskButton.tint,
										onClick = ::openMask,
									),
									TweakTool(
										icon = audioButton.icon,
										description = audioButton.description,
										label = audioButton.label.takeIf { audioButton.on },
										tint = audioButton.tint,
										onClick = { showingAudio = true },
									),
								),
								peeking = peekingOriginal,
								onPeek = { peekingOriginal = it },
								onDone = {
									peekingOriginal = false
									tweak = null
									liveChain.value = null
								},
							)
						}

						if (showingLibrary) {
							LibrarySheet(
								pack = pack,
								savedPresets = savedPresets.toList(),
								likedStarters = StarterPresets.ALL.filter { it.id in likedStarterIds },
								onOpenPreset = { preset ->
									showingLibrary = false
									activeTab = FeedTab.PRESETS
									val idx = presetItems.indexOfFirst { it.presetId == preset.id }
									if (idx >= 0) {
										scope.launch { presetsPager.scrollToPage(idx) }
									}
								},
								onRename = { preset, name ->
									val at = savedPresets.indexOfFirst { it.id == preset.id }
									val renamed = savedPresets.getOrNull(at)?.renamed(name)
									if (renamed != null && renamed != savedPresets[at]) changeSaved { this[at] = renamed }
								},
								onDeleteSaved = { preset ->
									changeSaved { removeAll { it.id == preset.id } }
									toastMessage = "Removed \"${preset.name}\""
								},
								onUnlikeStarter = { preset ->
									likedStarterIds = likedStarterIds - preset.id
									store.saveLikedIds(likedStarterIds)
									toastMessage = "Removed from saved presets"
								},
								changingVisibility = accounts.changingVisibility,
								onPublic = ::setPublic,
								onAccount = { openAccount(AccountErrand.Visit) },
								onDismiss = { showingLibrary = false },
							)
						}

						val scanningMicBpm = (audioState as? AudioSourceState.Mic)?.scanningBpm == true
						val statusPillVisible = (loadingAudioKind != null || scanningMicBpm || photoMaskBusy && !masking) && !showingAudio && !previewOpen

						AnimatedVisibility(
							visible = statusPillVisible,
							enter = fadeIn(),
							exit = fadeOut(),
							modifier = Modifier
								.align(Alignment.TopCenter)
								.safeDrawingPadding()
								.padding(top = 64.dp),
						) {
							StatusPill(
								when {
									loadingAudioKind == LoadingAudioKind.VIDEO -> "Extracting audio…"
									loadingAudioKind == LoadingAudioKind.FILE -> "Loading audio…"
									scanningMicBpm -> "Listening for the beat…"
									else -> "Finding the subject…"
								},
							) { Spinner(16) }
						}

						if (showingAudio) {
							AudioSheet(
								sourceState = audioState,
								loadingKind = loadingAudioKind,
								reactiveMode = audioReactiveMode,
								reactiveIntensity = audioReactiveIntensity,
								audioSmoothing = audioSmoothing,
								audioPunch = audioPunch,
								hasAudioBarsInChain = activeItem?.links?.any { it.effect.isAudioBars } == true,
								readLevels = { view.latestAudioLevels },
								readBeatPhase = { audioController.currentBeatState()?.beatPhase },
								readTrackTimeSec = { audioController.currentTrackTimeSec() },
								onToggleMic = ::toggleMic,
								onPickVideoAudio = {
									pickVideoAudio.launch(
										PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.VideoOnly),
									)
								},
								onPickAudioFile = {
									pickAudioFile.launch(arrayOf("audio/*"))
								},
								onTogglePlayPause = { audioController.togglePlayPause() },
								onRestartTrack = { audioController.restartTrack() },
								onSeekTrack = { audioController.seekTo(it) },
								onLoopRangeChange = { start, end, seekToStart ->
									audioController.setLoopRange(start, end, seekToStart)
								},
								onTapTempo = { audioController.tapTempo() },
								onScaleBpm = { audioController.scaleBpm(it) },
								onStartMicBpmScan = {
									audioController.startMicBpmScan { detected ->
										runOnUiThread {
											toastMessage = if (detected != null) {
												"Detected ${formatBpmToast(detected)} BPM"
											} else {
												"No steady beat found"
											}
										}
									}
								},
								onCancelMicBpmScan = { audioController.cancelMicBpmScan() },
								onStopAudio = { audioController.stop() },
								onReactiveModeChange = {
									audioReactiveMode = it
									settings.audioReactiveMode = it
								},
								onReactiveIntensityChange = {
									val rounded = (it * 100f).roundToInt() / 100f
									audioReactiveIntensity = rounded
									settings.audioReactiveIntensity = rounded
								},
								onAudioSmoothingChange = {
									val rounded = (it * 100f).roundToInt() / 100f
									audioSmoothing = rounded
									settings.audioSmoothing = rounded
								},
								onAudioPunchChange = {
									val rounded = (it * 100f).roundToInt() / 100f
									audioPunch = rounded
									settings.audioPunch = rounded
								},
								onAddAudioBars = ::addAudioBarsToActive,
								onDismiss = { showingAudio = false },
							)
						}

						val cropped = photo
						if (cropping && cropped != null) {
							CropView(
								photo = cropped,
								onCancel = { cropping = false },
								onDone = {
									cropping = false
									if (it != cropped.framing) changePhoto(cropped.framed(it))
								},
							)
						}

						if (confirmingHome) {
							DiscardDialog(
								title = "Discard this photo?",
								message = "Going home closes it and drops its crop, mask and stacked looks. " +
									"Anything you saved stays.",
								keep = "Keep editing",
								discard = "Discard",
								onKeep = { confirmingHome = false },
								onDiscard = ::goHome,
							)
						}

						val media = capturedMedia
						if (media != null) {
							CapturePreview(
								media = media,
								saving = previewSaving,
								savedUri = previewSavedUri,
								toast = toastMessage,
								onSave = ::saveCapturedMedia,
								onOpenInGallery = ::openSavedMedia,
								onShare = ::shareCapturedMedia,
								onClose = ::dismissPreview,
							)
						}
					}

					val about = aboutShared
					if (about != null) {
						SharedPresetSheet(
							shared = about,
							busy = accounts.busy,
							trouble = accounts.trouble,
							onReport = { reason ->
								if (accounts.account == null) {
									openAccount(AccountErrand.Report)
								} else {
									accounts.report(about, reason) {
										hiddenPresets.markReported(about)
										aboutShared = null
										toastMessage = "Reported. You won't see it again"
									}
								}
							},
							onBlock = {
								hiddenPresets.block(about.owner, about.nickname)
								aboutShared = null
								toastMessage = "Blocked ${about.nickname}"
							},
							onDismiss = { aboutShared = null },
						)
					}

					val errand = accountErrand
					if (errand != null) {
						AccountSheet(
							errand = errand,
							account = accounts.account,
							busy = accounts.busy,
							trouble = accounts.trouble,
							backedUp = accounts.backedUp,
							blocked = hiddenPresets.blocked,
							actions = AccountActions(
								onSignIn = { accounts.signIn(this@MainActivity) },
								onNickname = accounts::claimNickname,
								onSignOut = accounts::signOut,
								onUnblock = hiddenPresets::unblock,
								onDelete = {
									accounts.deleteAccount(this@MainActivity) {
										accountErrand = null
										toastMessage = "Account deleted"
									}
								},
							),
							onDismiss = { accountErrand = null },
						)
					}
				}
			}
		}
	}

	private fun beginTakingPhoto() {
		cameraWasLiveBeforeTakePhoto = cameraEnabled && !takingPhoto
		takingPhoto = true
		if (!cameraEnabled) {
			enableCamera(persist = false)
		} else {
			cameraFeed.analysisEnabled = false
		}
		syncAudioSuppression()
	}

	private fun cancelTakingPhoto() {
		if (!takingPhoto) return
		val restoreLive = cameraWasLiveBeforeTakePhoto
		takingPhoto = false
		cameraWasLiveBeforeTakePhoto = false
		if (!restoreLive) {
			disableCamera(persist = false)
		} else {
			cameraFeed.analysisEnabled = subjectMaskMode != SubjectMaskMode.OFF
		}
		syncAudioSuppression()
	}

	private fun showPhoto(next: MoshPhoto) {
		stack = emptyList()
		changePhoto(next)
	}

	/** Swaps the photo for another take on it. */
	private fun changePhoto(next: MoshPhoto) {
		if (next.picks !== photo?.picks) clearSubjects()
		photo = next
		view.setSource(next.shown)
	}

	private fun clearSubjects() {
		subjectPicks = null
		view.clearSubjectMask()
	}

	private fun enableCamera(persist: Boolean = true) {
		cameraReady = false
		cameraEnabled = true
		if (persist) feedSettings.cameraEnabled = true
		clearSubjects()
		subjectSegmenter.resetStream()
		cameraFeed.analysisEnabled = !takingPhoto && subjectMaskMode != SubjectMaskMode.OFF
		view.setCameraActive(true)
		val st = view.cameraSurfaceTexture
		if (st != null && resumed) startCameraOn(st)
	}

	private fun disableCamera(persist: Boolean = true) {
		val wasCamera = cameraEnabled
		cameraEnabled = false
		cameraReady = false
		if (persist) feedSettings.cameraEnabled = false
		cameraFeed.analysisEnabled = false
		cameraFeed.stop()
		if (wasCamera) {
			clearSubjects()
			subjectSegmenter.resetStream()
		}
		view.setCameraActive(false)
	}

	private fun flipCamera() {
		cameraFrontFacing = !cameraFrontFacing
		feedSettings.cameraFrontFacing = cameraFrontFacing
		subjectSegmenter.resetStream()
		view.clearSubjectMask()
		val st = view.cameraSurfaceTexture
		if (cameraEnabled && st != null && resumed) startCameraOn(st)
	}

	private fun startCameraOn(surfaceTexture: SurfaceTexture) {
		cameraFeed.analysisEnabled = !takingPhoto && subjectMaskMode != SubjectMaskMode.OFF
		cameraFeed.start(
			surfaceTexture = surfaceTexture,
			frontFacing = cameraFrontFacing,
			displayRotationDegrees = displayRotationDegrees(),
			onConfigured = { w, h, sensorOrientation, displayRotation, front ->
				cameraSize = CameraTransform.uprightSize(w, h, sensorOrientation, displayRotation)
				view.setCameraConfig(w, h, sensorOrientation, displayRotation, front)
			},
			onError = { msg ->
				runOnUiThread {
					disableCamera(persist = false)
					toastMessage = msg
				}
			},
			onAnalysisImage = { image, rotation, front ->
				subjectSegmenter.processCameraImage(image, rotation, front) { mask ->
					view.setSubjectMask(SoftEdge(mask).at(maskSoftEdge))
				}
			},
		)
	}

	private fun displayRotationDegrees(): Int {
		val rot = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
			display?.rotation
		} else {
			@Suppress("DEPRECATION")
			windowManager.defaultDisplay?.rotation
		}
		return when (rot) {
			Surface.ROTATION_90 -> 90
			Surface.ROTATION_180 -> 180
			Surface.ROTATION_270 -> 270
			else -> 0
		}
	}

	private fun syncAudioSuppression() {
		audioController.setSuppressed(!resumed || previewSuppressesAudio || homeSuppressesAudio)
	}

	override fun onResume() {
		super.onResume()
		resumed = true
		syncAudioSuppression()
		view.onResume()
		val st = view.cameraSurfaceTexture
		if (cameraEnabled && st != null) startCameraOn(st)
	}

	override fun onPause() {
		resumed = false
		syncAudioSuppression()
		if (isRecording) {
			isRecording = false
			view.queueEvent { view.stopRecordingNow() }
		}
		cameraFeed.stop()
		if (cameraEnabled) {
			cameraReady = false
			view.resetCameraFrame()
		}
		view.onPause()
		super.onPause()
	}

	override fun onDestroy() {
		audioController.release()
		subjectSegmenter.close()
		super.onDestroy()
	}
}

private fun defaultNameFor(item: FeedItem): String =
	item.title ?: item.links.firstOrNull()?.let { "${it.effect.name} Mix" } ?: "Untitled Mix"

private fun formatBpmToast(bpm: Double): String {
	val rounded = (bpm * 10.0).roundToInt() / 10.0
	return if (abs(rounded - rounded.roundToInt()) < 0.05) {
		rounded.roundToInt().toString()
	} else {
		String.format(Locale.US, "%.1f", rounded)
	}
}

/** How a mask or audio button looks in its current mode; [accent] is null while it is off. */
private class ToggleLook(
	val icon: ImageVector,
	val label: String,
	val description: String,
	private val accent: Color? = null,
) {
	val on: Boolean get() = accent != null
	val tint: Color get() = accent ?: OpenMoshColors.TextPrimary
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

private const val LOAD_SHARED_BEFORE_END = 5
private const val ROLLED_AHEAD = 8
private const val DEAD_ROLL_RETRIES = 4

private val HOME_EFFECTS = 2..3
private const val HOME_CLEAN_MILLIS = 900L
private const val HOME_LOOK_MILLIS = 2600L

private const val MAX_STACK = 10

private const val MAX_RECORDING_SECONDS = 30f

/** How far a word's colors come apart in the middle of a swipe, in dp. */
private const val SWIPE_SPLIT = 26f
