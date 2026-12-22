package com.openmosh.app

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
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
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.pager.VerticalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.RangeSlider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import com.openmosh.engine.AudioReactiveMode
import com.openmosh.engine.CuratedMosh
import com.openmosh.engine.EffectPack
import com.openmosh.engine.PhotoSegmentation
import com.openmosh.engine.Preset
import com.openmosh.engine.RenderSizing
import com.openmosh.engine.StarterPresets
import com.openmosh.engine.SubjectMaskDetector
import com.openmosh.engine.SubjectMaskMode
import com.openmosh.engine.SubjectMaskProcessor
import com.openmosh.engine.gl.ChainLink
import java.util.Locale
import java.util.UUID
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlin.random.Random
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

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
	private var hasPhoto by mutableStateOf(false)
	private var currentPhotoBitmap: Bitmap? = null
	private var segmentedPhotoBitmap: Bitmap? = null
	private var segmentedPhotoDetector: SubjectMaskDetector? = null
	private var photoSegmentation by mutableStateOf<PhotoSegmentation?>(null)
	private var selectedSubjectIds by mutableStateOf<Set<Int>>(emptySet())
	private var photoRevision by mutableIntStateOf(0)
	private var cameraFrontFacing by mutableStateOf(false)
	private var subjectMaskMode by mutableStateOf(SubjectMaskMode.OFF)
	private var subjectMaskDetector by mutableStateOf(SubjectMaskDetector.ANY)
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
		subjectSegmenter = SubjectSegmenter()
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
		view.subjectMaskMode = subjectMaskMode
		val store = PresetStore(this)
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

			fun loadAudioTrack(uri: Uri, fromVideo: Boolean) {
				if (loadingAudioKind != null) return
				loadingAudioKind = if (fromVideo) LoadingAudioKind.VIDEO else LoadingAudioKind.FILE
				scope.launch {
					val result = audioController.loadTrack(uri, fromVideo)
					loadingAudioKind = null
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
						currentPhotoBitmap = bmp
						segmentedPhotoBitmap = null
						segmentedPhotoDetector = null
						photoSegmentation = null
						selectedSubjectIds = emptySet()
						view.clearSubjectMask()
						disableCamera()
						view.setSource(bmp)
						hasPhoto = true
						photoRevision++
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
			var showingPhotoSource by remember { mutableStateOf(false) }
			var pickingSubjects by remember { mutableStateOf(false) }
			var audioReactiveMode by remember { mutableStateOf(settings.audioReactiveMode) }
			var audioReactiveIntensity by remember { mutableFloatStateOf(settings.audioReactiveIntensity) }
			var audioSmoothing by remember { mutableFloatStateOf(settings.audioSmoothing) }
			var audioPunch by remember { mutableFloatStateOf(settings.audioPunch) }
			var photoMaskBusy by remember { mutableStateOf(false) }
			var maskRetrySeq by remember { mutableIntStateOf(0) }
			var chromeVisible by remember { mutableStateOf(true) }
			var peekingOriginal by remember { mutableStateOf(false) }
			var bookmarkBurst by remember { mutableStateOf(false) }
			var shutterFlash by remember { mutableStateOf(false) }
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

			LaunchedEffect(bookmarkBurst) {
				if (bookmarkBurst) {
					delay(550)
					bookmarkBurst = false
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
					}
				}
			}
			val presetsPager = rememberPagerState(pageCount = { presetItems.size.coerceAtLeast(1) })

			/** Changes and stores the saved presets, with the Presets feed staying on its item as others shift. */
			fun changeSaved(change: MutableList<Preset>.() -> Unit) {
				val shown = presetItems.getOrNull(presetsPager.currentPage)?.id
				savedPresets.change()
				store.saveAll(savedPresets.toList())
				val at = presetItems.indexOfFirst { it.id == shown }
				if (at >= 0 && at != presetsPager.currentPage) presetsPager.requestScrollToPage(at)
			}

			val hasInput = cameraEnabled || hasPhoto
			val atHome = !hasInput && !takingPhoto
			var homeLook by remember { mutableStateOf(emptyList<ChainLink>()) }
			var homeRolls by remember { mutableIntStateOf(0) }

			LaunchedEffect(atHome) {
				if (!atHome) return@LaunchedEffect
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

			LaunchedEffect(cameraEnabled, takingPhoto, hasPhoto, photoRevision, subjectMaskMode, subjectMaskDetector, maskRetrySeq) {
				view.subjectMaskMode = subjectMaskMode
				cameraFeed.analysisEnabled = cameraEnabled && !takingPhoto && subjectMaskMode != SubjectMaskMode.OFF
				if (subjectMaskMode == SubjectMaskMode.OFF) {
					subjectSegmenter.resetStream()
					photoMaskBusy = false
					pickingSubjects = false
					return@LaunchedEffect
				}
				if (cameraEnabled || takingPhoto) {
					photoMaskBusy = false
					pickingSubjects = false
					return@LaunchedEffect
				}
				val bmp = currentPhotoBitmap ?: return@LaunchedEffect
				val detector = subjectMaskDetector
				if (!hasPhoto || (segmentedPhotoBitmap === bmp && segmentedPhotoDetector == detector)) {
					return@LaunchedEffect
				}
				photoMaskBusy = true
				var retryDownload = false
				try {
					when (val result = subjectSegmenter.segmentPhoto(bmp, detector)) {
						is PhotoMaskResult.Ready -> {
							if (currentPhotoBitmap === bmp && !cameraEnabled && subjectMaskDetector == detector) {
								val seg = result.segmentation
								val allIds = seg.subjects.map { it.id }.toSet()
								segmentedPhotoBitmap = bmp
								segmentedPhotoDetector = detector
								photoSegmentation = seg
								selectedSubjectIds = allIds
								view.setSubjectMask(seg.combinedMask)
								if (!SubjectMaskProcessor.hasSubject(seg.combinedMask)) {
									toastMessage = if (detector == SubjectMaskDetector.PERSON) {
										"No person found in this photo"
									} else {
										"No subject found in this photo"
									}
								}
							}
						}
						PhotoMaskResult.ModelDownloading -> {
							toastMessage = "Downloading subject model..."
							retryDownload = true
						}
						PhotoMaskResult.Failed -> {
							toastMessage = "Could not detect subject"
						}
					}
				} finally {
					photoMaskBusy = false
				}
				if (retryDownload) {
					delay(3500)
					if (currentPhotoBitmap === bmp && !cameraEnabled && subjectMaskDetector == detector) {
						maskRetrySeq++
					}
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

			val activePageIndex = if (activeTab == FeedTab.RANDOM) randomPager.currentPage else presetsPager.currentPage
			val activeItem = when (activeTab) {
				FeedTab.RANDOM -> randomItems.getOrNull(randomPager.currentPage)
				FeedTab.PRESETS -> presetItems.getOrNull(presetsPager.currentPage)
			}

			fun savedCopyOf(item: FeedItem): Preset? =
				savedCopyIds[item.id]?.let { id -> savedPresets.find { it.id == id } }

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
				toastMessage = "Saved \"$name\""
			}

			fun toggleSave(item: FeedItem?, onlyAdd: Boolean = false) {
				if (item == null || item.links.isEmpty()) return
				val pid = item.presetId
				val stored = savedPresets.find { it.id == pid } ?: savedCopyOf(item)
				if (stored != null) {
					if (!onlyAdd) {
						changeSaved { remove(stored) }
						savedCopyIds.remove(item.id)
						toastMessage = "Removed from saved"
					}
					return
				}
				if (pid != null && isUntouchedStarter(item)) {
					val liked = pid in likedStarterIds
					if (liked && onlyAdd) return
					likedStarterIds = if (liked) likedStarterIds - pid else likedStarterIds + pid
					store.saveLikedIds(likedStarterIds)
					toastMessage = if (liked) "Removed from saved" else "Saved to library"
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
					savedPresets[index] = Preset.fromChain(old.id, old.name, updated, old.author)
					store.saveAll(savedPresets.toList())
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
							store(savedCopyIds[pid])
						}
					}
				}
			}

			fun startTweaking(at: Int? = null) {
				val item = activeItem ?: return
				tweak = TweakState(item.links, at) { links, settled ->
					liveChain.value = item.id to links
					if (settled) updateActiveChain(links)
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
						shutterFlash = true
						val pageIdx = activePageIndex
						scope.launch {
							val bmp = view.capturePage(pageIdx)
							captureBusy = false
							if (bmp != null) {
								previewSavedUri = null
								previewSaving = false
								capturedMedia = CapturedMedia.Photo(bmp)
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
				if (media is CapturedMedia.Photo) media.bitmap.recycle()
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
					previewSaving = false
					if (uri != null) {
						previewSavedUri = uri
					} else {
						toastMessage = "Could not save to gallery"
					}
				}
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
						currentPhotoBitmap = bmp
						segmentedPhotoBitmap = null
						segmentedPhotoDetector = null
						photoSegmentation = null
						selectedSubjectIds = emptySet()
						view.clearSubjectMask()
						disableCamera(persist = true)
						view.setSource(bmp)
						hasPhoto = true
						photoRevision++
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

			fun cycleSubjectMask() {
				val next = subjectMaskMode.next()
				subjectMaskMode = next
				settings.subjectMaskMode = next
				if (next == SubjectMaskMode.OFF) pickingSubjects = false
				toastMessage = when (next) {
					SubjectMaskMode.BACKGROUND -> "Moshing background"
					SubjectMaskMode.SUBJECT -> "Moshing subject"
					SubjectMaskMode.OFF -> "Subject mask off"
				}
			}

			fun toggleSubjectId(subjectId: Int) {
				val seg = photoSegmentation ?: return
				val next = if (subjectId in selectedSubjectIds) {
					selectedSubjectIds - subjectId
				} else {
					selectedSubjectIds + subjectId
				}
				selectedSubjectIds = next
				val mask = if (next.size == seg.subjects.size) {
					seg.combinedMask
				} else {
					SubjectMaskProcessor.composeSubjects(seg, next)
				}
				view.setSubjectMask(mask)
			}

			fun selectAllSubjects() {
				val seg = photoSegmentation ?: return
				selectedSubjectIds = seg.subjects.map { it.id }.toSet()
				view.setSubjectMask(seg.combinedMask)
			}

			val savedBadgeCount = savedPresets.size + StarterPresets.ALL.count { it.id in likedStarterIds }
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

			BackHandler(enabled = takingPhoto) {
				cancelTakingPhoto()
			}

			BackHandler(enabled = pickingSubjects) {
				pickingSubjects = false
			}

			BackHandler(
				enabled = hasInput && !takingPhoto && !pickingSubjects && !showingTweak && !previewOpen && !showingLibrary && !showingAudio && !showingPhotoSource && !choosingCount && !isRecording,
			) {
				disableCamera(persist = true)
				hasPhoto = false
				currentPhotoBitmap = null
				segmentedPhotoBitmap = null
				segmentedPhotoDetector = null
				photoSegmentation = null
				selectedSubjectIds = emptySet()
				subjectSegmenter.resetStream()
				view.clearSubjectMask()
				view.clearSource()
			}

			OpenMoshTheme {
				Box(
					Modifier
						.fillMaxSize()
						.background(Color.Black),
				) {
					AndroidView(modifier = Modifier.fillMaxSize(), factory = { view })

					if (takingPhoto) {
						PhotoCaptureOverlay(
							cameraReady = cameraReady,
							canFlipCamera = canFlipCamera,
							busy = captureBusy,
							shutterFlash = shutterFlash,
							onFlipCamera = ::flipCamera,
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
							onRoll = { homeRolls++ },
						)
					} else {
						key(activeTab) {
							val pager = if (activeTab == FeedTab.RANDOM) randomPager else presetsPager
							VerticalPager(
								state = pager,
								userScrollEnabled = !showingTweak && !previewOpen && !pickingSubjects,
								modifier = Modifier.fillMaxSize(),
							) {
								Box(
									Modifier
										.fillMaxSize()
										.then(
											if (!showingTweak && !previewOpen && !pickingSubjects) {
												Modifier.pointerInput(activeTab) {
													detectTapGestures(
														onTap = { if (!isRecording) chromeVisible = !chromeVisible },
														onDoubleTap = {
															if (!isRecording) {
																val item = when (activeTab) {
																	FeedTab.RANDOM -> randomItems.getOrNull(randomPager.currentPage)
																	FeedTab.PRESETS -> presetItems.getOrNull(presetsPager.currentPage)
																}
																toggleSave(item, onlyAdd = true)
																bookmarkBurst = true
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

						// Quick camera-shutter flash feedback
						AnimatedVisibility(
							visible = shutterFlash,
							enter = fadeIn(),
							exit = fadeOut(),
							modifier = Modifier.fillMaxSize(),
						) {
							Box(
								Modifier
									.fillMaxSize()
									.background(Color.White.copy(alpha = 0.65f)),
							)
						}

						AnimatedVisibility(
							visible = bookmarkBurst,
							enter = scaleIn(initialScale = 0.6f) + fadeIn(),
							exit = scaleOut(targetScale = 1.2f) + fadeOut(),
							modifier = Modifier.align(Alignment.Center),
						) {
							Icon(
								imageVector = MoshIcons.BookmarkFilled,
								contentDescription = null,
								tint = OpenMoshColors.Live.copy(alpha = 0.92f),
								modifier = Modifier.size(72.dp),
							)
						}

						AnimatedVisibility(
							visible = cameraEnabled && !cameraReady && !previewOpen,
							enter = fadeIn(),
							exit = fadeOut(),
							modifier = Modifier.align(Alignment.Center),
						) {
							Row(
								verticalAlignment = Alignment.CenterVertically,
								horizontalArrangement = Arrangement.spacedBy(10.dp),
								modifier = Modifier
									.clip(RoundedCornerShape(999.dp))
									.background(OpenMoshColors.ScrimGlass)
									.border(1.dp, OpenMoshColors.LineStrong, RoundedCornerShape(999.dp))
									.padding(horizontal = 16.dp, vertical = 10.dp),
							) {
								CircularProgressIndicator(
									color = OpenMoshColors.Live,
									strokeWidth = 2.dp,
									modifier = Modifier.size(16.dp),
								)
								Text(
									text = "Starting camera...",
									color = OpenMoshColors.TextPrimary,
									fontSize = 13.sp,
									fontWeight = FontWeight.Medium,
								)
							}
						}

						if (!pickingSubjects) {
							FeedOverlay(
								activeTab = activeTab,
								item = activeItem,
								chromeVisible = chromeVisible && !showingTweak && !previewOpen,
							peekingOriginal = peekingOriginal,
							captureMode = captureMode,
							isRecording = isRecording && !previewOpen,
							recordingSeconds = recordingSeconds,
							maxRecordingSeconds = MAX_RECORDING_SECONDS,
							captureBusy = captureBusy || (cameraEnabled && !cameraReady),
							toast = toastMessage,
							onSelectTab = { activeTab = it },
							onSelectCaptureMode = { captureMode = it },
							onShutterClick = ::handleShutterClick,
							onEffectChipClick = { idx ->
								startTweaking(at = idx)
							},
							topLeftAction = {
								TopIconButton(
									icon = MoshIcons.Layers,
									contentDescription = "Saved presets",
									onClick = { showingLibrary = true },
									badge = savedBadgeCount,
								)
							},
							topRightAction = {
								Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
									TopIconButton(
										icon = MoshIcons.Camera,
										contentDescription = if (cameraEnabled) "Stop camera" else "Use camera",
										tint = if (cameraEnabled) OpenMoshColors.Live else OpenMoshColors.TextPrimary,
										active = cameraEnabled,
										onClick = { toggleCamera() },
									)
									TopIconButton(
										icon = MoshIcons.Photo,
										contentDescription = "Photo source",
										onClick = {
											if (hasAnyCamera) {
												showingPhotoSource = true
											} else {
												pick.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
											}
										},
									)
								}
							},
							railContent = {
								if (cameraEnabled && canFlipCamera) {
									RailAction(
										icon = MoshIcons.FlipCamera,
										label = "Flip",
										onClick = { flipCamera() },
									)
								}
								RailAction(
									icon = maskButton.icon,
									label = maskButton.label,
									tint = maskButton.tint,
									activeBorder = maskButton.border,
									onClick = ::cycleSubjectMask,
								)
								RailAction(
									icon = audioButton.icon,
									label = audioButton.label,
									tint = audioButton.tint,
									activeBorder = audioButton.border,
									onClick = { showingAudio = true },
								)
								RailAction(
									icon = if (activeSaved) MoshIcons.BookmarkFilled else MoshIcons.Bookmark,
									label = if (activeSaved) "Saved" else "Save",
									tint = if (activeSaved) OpenMoshColors.Live else OpenMoshColors.TextPrimary,
									activeBorder = if (activeSaved) OpenMoshColors.Live else OpenMoshColors.LineStrong,
									onClick = { toggleSave(activeItem) },
									enabled = activeItem != null,
								)
								RailAction(
									icon = MoshIcons.Sliders,
									label = "Tweak",
									onClick = { startTweaking() },
									enabled = activeItem != null,
								)
								if (activeTab == FeedTab.RANDOM) {
									RailAction(
										icon = MoshIcons.Dice,
										label = count.label(),
										onClick = { choosingCount = true },
									)
								}
							},
							)
						}

						val activeSeg = photoSegmentation
						if (pickingSubjects && activeSeg != null && activeSeg.subjects.isNotEmpty() && !previewOpen) {
							SubjectPickerOverlay(
								segmentation = activeSeg,
								selectedIds = selectedSubjectIds,
								maskMode = subjectMaskMode,
								onToggleSubject = ::toggleSubjectId,
								onSelectAll = ::selectAllSubjects,
								onToggleMaskSide = {
									val next = if (subjectMaskMode == SubjectMaskMode.BACKGROUND) {
										SubjectMaskMode.SUBJECT
									} else {
										SubjectMaskMode.BACKGROUND
									}
									subjectMaskMode = next
									settings.subjectMaskMode = next
								},
								onDone = { pickingSubjects = false },
							)
						}

						if (showingPhotoSource) {
							PhotoSourceSheet(
								onTakePhoto = {
									showingPhotoSource = false
									requestTakePhoto()
								},
								onPickGallery = {
									showingPhotoSource = false
									pick.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
								},
								onDismiss = { showingPhotoSource = false },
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
						if (tweaking != null && activeItem != null && !previewOpen) {
							val savesItself = savedPresets.any { it.id == activeItem.presetId }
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
										onClick = ::cycleSubjectMask,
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
								onDeleteSaved = { preset ->
									changeSaved { removeAll { it.id == preset.id } }
									toastMessage = "Removed \"${preset.name}\""
								},
								onUnlikeStarter = { preset ->
									likedStarterIds = likedStarterIds - preset.id
									store.saveLikedIds(likedStarterIds)
									toastMessage = "Removed from saved"
								},
								onDismiss = { showingLibrary = false },
							)
						}

						val scanningMicBpm = (audioState as? AudioSourceState.Mic)?.scanningBpm == true
						val statusPillVisible = (loadingAudioKind != null || scanningMicBpm || photoMaskBusy) && !showingAudio && !previewOpen

						AnimatedVisibility(
							visible = !cameraEnabled &&
								hasPhoto &&
								subjectMaskMode != SubjectMaskMode.OFF &&
								chromeVisible &&
								!pickingSubjects &&
								!showingTweak &&
								!previewOpen &&
								!isRecording &&
								!peekingOriginal &&
								toastMessage == null &&
								!statusPillVisible,
							enter = fadeIn(),
							exit = fadeOut(),
							modifier = Modifier
								.align(Alignment.TopCenter)
								.safeDrawingPadding()
								.padding(top = 62.dp),
						) {
							val subjects = photoSegmentation?.subjects.orEmpty()
							val showPick = subjectMaskDetector == SubjectMaskDetector.ANY && subjects.isNotEmpty()
							val maskAccent = if (subjectMaskMode == SubjectMaskMode.BACKGROUND) {
								OpenMoshColors.Live
							} else {
								OpenMoshColors.Mosh
							}
							Row(
								horizontalArrangement = Arrangement.spacedBy(8.dp),
								verticalAlignment = Alignment.CenterVertically,
							) {
								SubjectDetectorPill(
									selected = subjectMaskDetector,
									accent = maskAccent,
									onSelect = { next ->
										if (next != subjectMaskDetector) {
											subjectMaskDetector = next
											settings.subjectMaskDetector = next
											if (next == SubjectMaskDetector.PERSON) pickingSubjects = false
										}
									},
								)
								if (showPick) {
									val subsetActive = selectedSubjectIds.size < subjects.size
									val label = when {
										subsetActive -> "Pick (${selectedSubjectIds.size}/${subjects.size})"
										subjects.size > 1 -> "Pick (${subjects.size})"
										else -> "Pick"
									}
									Text(
										text = label,
										color = if (subsetActive) OpenMoshColors.Ink else OpenMoshColors.TextPrimary,
										fontSize = 12.sp,
										fontWeight = FontWeight.SemiBold,
										modifier = Modifier
											.clip(RoundedCornerShape(999.dp))
											.background(if (subsetActive) maskAccent else OpenMoshColors.ScrimGlass)
											.border(
												1.dp,
												if (subsetActive) maskAccent else OpenMoshColors.LineStrong,
												RoundedCornerShape(999.dp),
											)
											.clickable { pickingSubjects = true }
											.padding(horizontal = 12.dp, vertical = 8.dp),
									)
								}
							}
						}

						AnimatedVisibility(
							visible = statusPillVisible,
							enter = fadeIn(),
							exit = fadeOut(),
							modifier = Modifier
								.align(Alignment.TopCenter)
								.safeDrawingPadding()
								.padding(top = 64.dp),
						) {
							Row(
								verticalAlignment = Alignment.CenterVertically,
								horizontalArrangement = Arrangement.spacedBy(8.dp),
								modifier = Modifier
									.clip(RoundedCornerShape(999.dp))
									.background(OpenMoshColors.ScrimGlass)
									.border(1.dp, OpenMoshColors.Live.copy(alpha = 0.6f), RoundedCornerShape(999.dp))
									.padding(horizontal = 14.dp, vertical = 7.dp),
							) {
								CircularProgressIndicator(
									color = OpenMoshColors.Live,
									strokeWidth = 2.dp,
									modifier = Modifier.size(14.dp),
								)
								Text(
									text = when {
										loadingAudioKind == LoadingAudioKind.VIDEO -> "Extracting audio..."
										loadingAudioKind == LoadingAudioKind.FILE -> "Loading audio..."
										scanningMicBpm -> "Listening for beat..."
										else -> "Detecting subject..."
									},
									color = OpenMoshColors.TextPrimary,
									fontSize = 13.sp,
									fontWeight = FontWeight.Medium,
								)
							}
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

	private fun enableCamera(persist: Boolean = true) {
		cameraReady = false
		cameraEnabled = true
		if (persist) feedSettings.cameraEnabled = true
		segmentedPhotoBitmap = null
		segmentedPhotoDetector = null
		photoSegmentation = null
		selectedSubjectIds = emptySet()
		subjectSegmenter.resetStream()
		view.clearSubjectMask()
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
			segmentedPhotoBitmap = null
			segmentedPhotoDetector = null
			photoSegmentation = null
			selectedSubjectIds = emptySet()
			subjectSegmenter.resetStream()
			view.clearSubjectMask()
			if (hasPhoto) photoRevision++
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
					view.setSubjectMask(mask)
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

/** A roll, rolled again while it comes out dead. The last try stands either way. */
/** How a mask or audio button looks in its current mode; [accent] is null while it is off. */
private class ToggleLook(
	val icon: ImageVector,
	val label: String,
	val description: String,
	private val accent: Color? = null,
) {
	val on: Boolean get() = accent != null
	val tint: Color get() = accent ?: OpenMoshColors.TextPrimary
	val border: Color get() = accent ?: OpenMoshColors.LineStrong
}

private suspend fun rollAlive(pack: EffectPack, random: Random, view: MoshView, count: IntRange): List<ChainLink> {
	var links = CuratedMosh.roll(pack, random, count)
	repeat(DEAD_ROLL_RETRIES) {
		if (!view.looksDead(links)) return links
		links = CuratedMosh.roll(pack, random, count)
	}
	return links
}

@Composable
private fun SubjectPickerOverlay(
	segmentation: PhotoSegmentation,
	selectedIds: Set<Int>,
	maskMode: SubjectMaskMode,
	onToggleSubject: (Int) -> Unit,
	onSelectAll: () -> Unit,
	onToggleMaskSide: () -> Unit,
	onDone: () -> Unit,
) {
	val accent = if (maskMode == SubjectMaskMode.BACKGROUND) OpenMoshColors.Live else OpenMoshColors.Mosh
	Box(Modifier.fillMaxSize()) {
		Canvas(
			modifier = Modifier
				.fillMaxSize()
				.pointerInput(segmentation) {
					detectTapGestures { offset ->
						val (fitW, fitH) = RenderSizing.fitSize(
							segmentation.maskWidth,
							segmentation.maskHeight,
							size.width,
							size.height,
						)
						if (fitW <= 0 || fitH <= 0) return@detectTapGestures
						val left = (size.width - fitW) / 2f
						val top = (size.height - fitH) / 2f
						val normX = (offset.x - left) / fitW
						val normY = (offset.y - top) / fitH
						SubjectMaskProcessor.hitTestSubject(segmentation, normX, normY)?.let(onToggleSubject)
					}
				},
		) {
			val (fitW, fitH) = RenderSizing.fitSize(
				segmentation.maskWidth,
				segmentation.maskHeight,
				size.width.roundToInt(),
				size.height.roundToInt(),
			)
			if (fitW <= 0 || fitH <= 0) return@Canvas
			val imgLeft = (size.width - fitW) / 2f
			val imgTop = (size.height - fitH) / 2f
			val cornerR = CornerRadius(10.dp.toPx(), 10.dp.toPx())
			val badgeR = 14.dp.toPx()
			val glyphHalf = 5.dp.toPx()
			val glyphStroke = 2.2.dp.toPx()

			for (subject in segmentation.subjects) {
				val included = subject.id in selectedIds
				val x = imgLeft + (subject.startX.toFloat() / segmentation.maskWidth) * fitW
				val y = imgTop + (subject.startY.toFloat() / segmentation.maskHeight) * fitH
				val w = (subject.width.toFloat() / segmentation.maskWidth) * fitW
				val h = (subject.height.toFloat() / segmentation.maskHeight) * fitH

				drawRoundRect(
					color = if (included) accent.copy(alpha = 0.88f) else Color.White.copy(alpha = 0.4f),
					topLeft = Offset(x, y),
					size = Size(w, h),
					cornerRadius = cornerR,
					style = Stroke(width = if (included) 2.dp.toPx() else 1.4.dp.toPx()),
				)

				val cx = x + w * 0.5f
				val cy = y + h * 0.5f
				drawCircle(
					color = if (included) accent else OpenMoshColors.Ink.copy(alpha = 0.78f),
					radius = badgeR,
					center = Offset(cx, cy),
				)
				if (!included) {
					drawCircle(
						color = Color.White.copy(alpha = 0.85f),
						radius = badgeR,
						center = Offset(cx, cy),
						style = Stroke(width = 1.5.dp.toPx()),
					)
				}
				val glyphColor = if (included) OpenMoshColors.Ink else Color.White
				// Horizontal bar (minus when included, plus when excluded)
				drawLine(
					color = glyphColor,
					start = Offset(cx - glyphHalf, cy),
					end = Offset(cx + glyphHalf, cy),
					strokeWidth = glyphStroke,
					cap = StrokeCap.Round,
				)
				if (!included) {
					drawLine(
						color = glyphColor,
						start = Offset(cx, cy - glyphHalf),
						end = Offset(cx, cy + glyphHalf),
						strokeWidth = glyphStroke,
						cap = StrokeCap.Round,
					)
				}
			}
		}

		// Top bar
		Box(
			Modifier
				.fillMaxWidth()
				.height(112.dp)
				.align(Alignment.TopCenter)
				.background(Brush.verticalGradient(listOf(Color(0xB8000000), Color.Transparent))),
		)
		Row(
			verticalAlignment = Alignment.CenterVertically,
			modifier = Modifier
				.fillMaxWidth()
				.align(Alignment.TopCenter)
				.safeDrawingPadding()
				.padding(horizontal = 14.dp, vertical = 10.dp),
		) {
			Box(contentAlignment = Alignment.CenterStart, modifier = Modifier.weight(1f)) {
				if (selectedIds.size < segmentation.subjects.size) {
					Text(
						text = "All",
						color = OpenMoshColors.TextPrimary,
						fontSize = 13.sp,
						fontWeight = FontWeight.SemiBold,
						modifier = Modifier
							.clip(RoundedCornerShape(999.dp))
							.background(OpenMoshColors.ScrimGlass)
							.border(1.dp, OpenMoshColors.LineStrong, RoundedCornerShape(999.dp))
							.clickable(onClick = onSelectAll)
							.padding(horizontal = 14.dp, vertical = 8.dp),
					)
				}
			}
			Text(
				text = "Tap subjects to toggle",
				color = OpenMoshColors.TextPrimary,
				fontSize = 14.sp,
				fontWeight = FontWeight.SemiBold,
			)
			Box(contentAlignment = Alignment.CenterEnd, modifier = Modifier.weight(1f)) {
				TopIconButton(
					icon = MoshIcons.Check,
					contentDescription = "Done",
					tint = accent,
					active = true,
					onClick = onDone,
				)
			}
		}

		// Bottom status + mask side toggle
		Box(
			Modifier
				.fillMaxWidth()
				.height(120.dp)
				.align(Alignment.BottomCenter)
				.background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xC0000000)))),
		)
		Row(
			verticalAlignment = Alignment.CenterVertically,
			horizontalArrangement = Arrangement.spacedBy(10.dp),
			modifier = Modifier
				.align(Alignment.BottomCenter)
				.safeDrawingPadding()
				.padding(bottom = 24.dp),
		) {
			Text(
				text = "${selectedIds.size} of ${segmentation.subjects.size} selected",
				color = OpenMoshColors.TextPrimary,
				fontSize = 13.sp,
				fontWeight = FontWeight.Medium,
				modifier = Modifier
					.clip(RoundedCornerShape(999.dp))
					.background(OpenMoshColors.ScrimGlass)
					.border(1.dp, OpenMoshColors.LineStrong, RoundedCornerShape(999.dp))
					.padding(horizontal = 14.dp, vertical = 8.dp),
			)
			Text(
				text = if (maskMode == SubjectMaskMode.BACKGROUND) "Mosh: BG" else "Mosh: Subject",
				color = OpenMoshColors.Ink,
				fontSize = 13.sp,
				fontWeight = FontWeight.SemiBold,
				modifier = Modifier
					.clip(RoundedCornerShape(999.dp))
					.background(accent)
					.clickable(onClick = onToggleMaskSide)
					.padding(horizontal = 14.dp, vertical = 8.dp),
			)
		}
	}
}

@Composable
private fun SubjectDetectorPill(
	selected: SubjectMaskDetector,
	accent: Color,
	onSelect: (SubjectMaskDetector) -> Unit,
) {
	Row(
		horizontalArrangement = Arrangement.spacedBy(2.dp),
		verticalAlignment = Alignment.CenterVertically,
		modifier = Modifier
			.clip(RoundedCornerShape(999.dp))
			.background(OpenMoshColors.ScrimGlass)
			.border(1.dp, OpenMoshColors.LineStrong, RoundedCornerShape(999.dp))
			.padding(3.dp),
	) {
		val options = listOf(
			SubjectMaskDetector.ANY to "Any subject",
			SubjectMaskDetector.PERSON to "Person",
		)
		for ((detector, label) in options) {
			val active = detector == selected
			Text(
				text = label,
				color = if (active) OpenMoshColors.Ink else OpenMoshColors.TextSecondary,
				fontSize = 12.sp,
				fontWeight = if (active) FontWeight.SemiBold else FontWeight.Medium,
				modifier = Modifier
					.clip(RoundedCornerShape(999.dp))
					.background(if (active) accent else Color.Transparent)
					.clickable { onSelect(detector) }
					.padding(horizontal = 12.dp, vertical = 5.dp),
			)
		}
	}
}

@Composable
private fun PhotoCaptureOverlay(
	cameraReady: Boolean,
	canFlipCamera: Boolean,
	busy: Boolean,
	shutterFlash: Boolean,
	onFlipCamera: () -> Unit,
	onShutter: () -> Unit,
	onCancel: () -> Unit,
) {
	Box(Modifier.fillMaxSize()) {
		Box(
			Modifier
				.fillMaxWidth()
				.height(120.dp)
				.align(Alignment.TopCenter)
				.background(Brush.verticalGradient(listOf(Color(0xA6000000), Color.Transparent))),
		)
		Box(
			Modifier
				.fillMaxWidth()
				.height(180.dp)
				.align(Alignment.BottomCenter)
				.background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xCC000000)))),
		)

		Row(
			verticalAlignment = Alignment.CenterVertically,
			modifier = Modifier
				.fillMaxWidth()
				.align(Alignment.TopCenter)
				.safeDrawingPadding()
				.padding(horizontal = 14.dp, vertical = 10.dp),
		) {
			Box(contentAlignment = Alignment.CenterStart, modifier = Modifier.weight(1f)) {
				TopIconButton(
					icon = MoshIcons.Close,
					contentDescription = "Cancel",
					onClick = onCancel,
				)
			}
			Text(
				text = "Take a photo",
				color = OpenMoshColors.TextPrimary,
				fontSize = 16.sp,
				fontWeight = FontWeight.SemiBold,
			)
			Box(contentAlignment = Alignment.CenterEnd, modifier = Modifier.weight(1f)) {
				if (canFlipCamera) {
					TopIconButton(
						icon = MoshIcons.FlipCamera,
						contentDescription = "Flip camera",
						onClick = onFlipCamera,
					)
				}
			}
		}

		AnimatedVisibility(
			visible = !cameraReady,
			enter = fadeIn(),
			exit = fadeOut(),
			modifier = Modifier.align(Alignment.Center),
		) {
			Row(
				verticalAlignment = Alignment.CenterVertically,
				horizontalArrangement = Arrangement.spacedBy(10.dp),
				modifier = Modifier
					.clip(RoundedCornerShape(999.dp))
					.background(OpenMoshColors.ScrimGlass)
					.border(1.dp, OpenMoshColors.LineStrong, RoundedCornerShape(999.dp))
					.padding(horizontal = 16.dp, vertical = 10.dp),
			) {
				CircularProgressIndicator(
					color = OpenMoshColors.Live,
					strokeWidth = 2.dp,
					modifier = Modifier.size(16.dp),
				)
				Text(
					text = "Starting camera...",
					color = OpenMoshColors.TextPrimary,
					fontSize = 13.sp,
					fontWeight = FontWeight.Medium,
				)
			}
		}

		Box(
			contentAlignment = Alignment.Center,
			modifier = Modifier
				.align(Alignment.BottomCenter)
				.safeDrawingPadding()
				.padding(bottom = 28.dp)
				.size(68.dp)
				.clip(CircleShape)
				.border(3.dp, Color.White.copy(alpha = if (cameraReady) 0.9f else 0.4f), CircleShape)
				.clickable(
					enabled = cameraReady && !busy,
					interactionSource = remember { MutableInteractionSource() },
					indication = null,
					onClick = onShutter,
				),
		) {
			Box(
				Modifier
					.size(52.dp)
					.clip(CircleShape)
					.background(Color.White.copy(alpha = if (cameraReady) 1f else 0.45f)),
			)
		}

		AnimatedVisibility(
			visible = shutterFlash,
			enter = fadeIn(),
			exit = fadeOut(),
			modifier = Modifier.fillMaxSize(),
		) {
			Box(
				Modifier
					.fillMaxSize()
					.background(Color.White.copy(alpha = 0.65f)),
			)
		}
	}
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PhotoSourceSheet(
	onTakePhoto: () -> Unit,
	onPickGallery: () -> Unit,
	onDismiss: () -> Unit,
) {
	ModalBottomSheet(
		onDismissRequest = onDismiss,
		containerColor = OpenMoshColors.Surface,
	) {
		Column(
			verticalArrangement = Arrangement.spacedBy(10.dp),
			modifier = Modifier
				.fillMaxWidth()
				.padding(horizontal = 16.dp)
				.padding(bottom = 28.dp),
		) {
			Text(
				text = "Photo source",
				color = OpenMoshColors.TextPrimary,
				fontSize = 18.sp,
				fontWeight = FontWeight.SemiBold,
			)
			Spacer(Modifier.height(2.dp))
			PhotoSourceRow(
				icon = MoshIcons.Shutter,
				accent = OpenMoshColors.Live,
				title = "Take a photo",
				subtitle = "Snap a picture with your camera",
				onClick = onTakePhoto,
			)
			PhotoSourceRow(
				icon = MoshIcons.Photo,
				accent = OpenMoshColors.Mosh,
				title = "Choose from gallery",
				subtitle = "Pick a photo from your device",
				onClick = onPickGallery,
			)
		}
	}
}

@Composable
private fun PhotoSourceRow(
	icon: ImageVector,
	accent: Color,
	title: String,
	subtitle: String,
	onClick: () -> Unit,
) {
	Row(
		verticalAlignment = Alignment.CenterVertically,
		modifier = Modifier
			.fillMaxWidth()
			.clip(RoundedCornerShape(14.dp))
			.background(OpenMoshColors.Raised)
			.border(1.dp, OpenMoshColors.LineStrong, RoundedCornerShape(14.dp))
			.clickable(onClick = onClick)
			.padding(horizontal = 14.dp, vertical = 14.dp),
	) {
		Box(
			contentAlignment = Alignment.Center,
			modifier = Modifier
				.size(40.dp)
				.clip(CircleShape)
				.background(accent.copy(alpha = 0.16f)),
		) {
			Icon(
				imageVector = icon,
				contentDescription = null,
				tint = accent,
				modifier = Modifier.size(20.dp),
			)
		}
		Spacer(Modifier.width(12.dp))
		Column(Modifier.weight(1f)) {
			Text(
				text = title,
				color = OpenMoshColors.TextPrimary,
				fontSize = 15.sp,
				fontWeight = FontWeight.Medium,
			)
			Text(
				text = subtitle,
				color = OpenMoshColors.TextSecondary,
				fontSize = 12.sp,
			)
		}
	}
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
			@Suppress("DEPRECATION")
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

private val HOME_EFFECTS = 2..3
private const val HOME_CLEAN_MILLIS = 900L
private const val HOME_LOOK_MILLIS = 2600L

private const val MAX_RECORDING_SECONDS = 30f
