<script lang="ts">
	import LoadFailed from "../ui/LoadFailed.svelte";
	import { onMount, tick as domSettled, untrack } from "svelte";
	import { fileDrop } from "../../actions/file-drop";
	import { readJson, writeJson } from "../../storage";
	import {
		generateId,
		loadInitialEffects,
		withoutHiddenEffects,
		setVolumeLink,
		type EffectInstance,
	} from "../../effects";
	import { FolderDown, MicVocal, Plus } from "lucide-svelte";
	import {
		appendTextLane,
		createTextChainSource,
		createTextHistory,
		EMPTY_TEXT_TIMELINE,
		findTextClip,
		findTextClipLane,
		normalizeTextTimeline,
		resolveTextLayersAt,
		applyLyricsToTimeline,
		replaceTextClip,
		toggledTextTimeline,
		updateLane,
		type TextClip,
		type TextLane,
		type TextTimeline,
	} from "../../text";
	import type { LyricsSyncProps } from "../text/LyricsSyncModal.svelte";
	import TextTimelineLane from "../text/TextTimeline.svelte";
	import { setFeedbackChain } from "../ui/feedback.svelte";
	import TextClipPanel from "../text/TextClipPanel.svelte";
	import {
		applyLayerMoves,
		combinedLayerOrder,
		nextLayerZ,
		moveLayerTo,
		startLayerRowDrag,
	} from "../../timeline/layer-order";
	import type { GlRenderer, SourceFit } from "../../gl/renderer";
	import { fitPreviewSize, measureDisplaySize } from "../../gl/preview-size";
	import { computePeaks } from "../../mix/source-audio.svelte";
	import { detectBpm } from "../../slideshow/bpm-detector";
	import {
		SlideshowFrameDriver,
		slideIndexAtTime,
	} from "../../slideshow/frame-driver";
	import { executeSlideshowRecording } from "../../slideshow/slideshow-recorder";
	import { downloadBlob } from "../../recorder";
	import { ownProjectName } from "../../editor/project-names";
	import { projectFileModeOf } from "../../project-file/file-type";
	import { pastedFiles } from "../../media/paste";
	import { COMPARE_KEY, compareView } from "../../compare-view.svelte";
	import { shortcutsModal } from "../ui/shortcuts-modal.svelte";
	import type {
		SlideshowConfig,
		SlideshowMoshMode,
		SlideshowSlide,
	} from "../../slideshow/types";
	import {
		BEAT_LANE_ID,
		DEFAULT_SLIDESHOW_CONFIG,
		savedMoshStyle,
	} from "../../slideshow/types";
	import {
		probeSlideVideo,
		SlideVideoSampler,
	} from "../../slideshow/video-sampler";
	import { dismissToast, showToast, UNDO_TOAST_MS } from "../ui/toast.svelte";
	import { modKey } from "../../input-device";
	import { shuffleInPlace } from "../../utils";
	import { lazy } from "../../lazy";
	import {
		GeneratedSizeSync,
		readGenerated,
		specRender,
	} from "../../generators";
	import GlCanvas from "../editor/GlCanvas.svelte";
	import RecordOverlay from "../editor/RecordOverlay.svelte";
	import AudioTimeline from "../ui/AudioTimeline.svelte";
	import TimelineStack from "../ui/TimelineStack.svelte";
	import NumberField from "../ui/NumberField.svelte";
	import type { TimelineStackState } from "../../editor/timeline-stack.svelte";
	import TimelineSegments from "./TimelineSegments.svelte";
	import EffectsPanel from "../ui/EffectsPanel.svelte";
	import MobileSheet from "../ui/MobileSheet.svelte";
	import TrackAddBar from "../ui/TrackAddBar.svelte";
	import TrackLibrary from "../ui/TrackLibrary.svelte";
	import SlideshowActionBar from "./SlideshowActionBar.svelte";
	import SlideshowConfigPanel from "./SlideshowConfigPanel.svelte";
	import EmptyMediaState from "../ui/EmptyMediaState.svelte";
	import SlideshowGridView from "./SlideshowGridView.svelte";
	import SlideshowTopBar from "./SlideshowTopBar.svelte";
	import SaveIndicator from "../ui/SaveIndicator.svelte";
	import { SaveTracker } from "../../editor/save-status.svelte";
	import ConfirmDialog from "../ui/ConfirmDialog.svelte";
	import { AudioManager } from "../../audio/audio-manager.svelte";
	import { getDecodedAudioBuffer } from "../../audio/audio-buffer-cache";
	import { songProfileOf } from "../../audio/build-song-profile";
	import { publishSongProfile } from "../../audio/song-profile";
	import { DEFAULT_AUDIO_RESPONSE } from "../../audio/auto-range";
	import { createTrackStore } from "../../audio/track-persistence";
	import {
		loadRenderSettings,
		saveRenderSettings,
	} from "../../editor/render-settings";
	import { createRecordingState } from "../../editor/recording-state.svelte";
	import { createMoshSession } from "../../editor/mosh-session";
	import { PanelBurstController } from "../../editor/panel-burst";
	import { PENDING_EDIT } from "../../editor/edit-clock";
	import {
		redoLatest,
		undoLatest,
		type UndoSource,
	} from "../../editor/undo-router";
	import { snapshotUndoSource } from "../../timeline/snapshot-history.svelte";
	import { createSpanHistory } from "../../audio/span-history.svelte";
	import {
		isInteractiveTarget,
		isTextEntryTarget,
	} from "../../editor/shortcut-target";
	import { isModalKeyboardOpen } from "../../modal-keyboard";
	import {
		DEFAULT_SETTINGS,
		loadSettings,
		updateSettings,
	} from "../../editor/settings";
	import { linkBand } from "../../editor/link-band.svelte";
	import { newSessionKey, saveSession } from "../../editor/sessions";
	import {
		deleteSequenceMediaProxy,
		getSequenceMediaProxy,
		pruneSequenceMediaThrottled,
		putSequenceMediaProxy,
		StaleWriteError,
		stableSourceId,
	} from "../../editor/sequence-media-store";
	import { needsProxy, startProxyJob, type ProxyJob } from "../../video/proxy";
	import { gifsToVideo } from "../../media/gif";
	import { withMediaType } from "../../media/file-type";
	import {
		isProxyDisabled,
		setProxyDisabled,
	} from "../../video/proxy-preference";
	import { uiPrefs } from "../../ui-prefs.svelte";
	import { touchDeep } from "../../reactive-touch";
	import { decodeFittedOffThread } from "../../slideshow/slide-bitmap";

	interface Props {
		initialFiles: File[];
		initialAudioFile?: File | null;
		initialTrackId?: string | null;
		initialConfig?: SlideshowConfig | null;
		/** What this slideshow saves under. */
		sessionKey?: string | null;
		warmCanvas?: HTMLCanvasElement | null;
		warmRenderer?: import("../../gl/renderer").GlRenderer | null;
		onExit?: () => void;
		/** Open another saved slideshow in place of this one. */
		onOpenProject?: (key: string) => void;
		/** A dropped or pasted project file, opened in place of this slideshow. */
		onProjectFile?: (file: File) => void;
		/** The slideshow now saves under this key. */
		onProjectReady?: (key: string) => void;
	}

	let {
		initialFiles,
		initialAudioFile = null,
		initialTrackId = null,
		initialConfig = null,
		sessionKey = null,
		warmCanvas = null,
		warmRenderer = null,
		onExit,
		onOpenProject,
		onProjectFile,
		onProjectReady,
	}: Props = $props();

	let slides: SlideshowSlide[] = $state([]);

	async function addFiles(files: FileList | File[]) {
		const imageTypes = [
			"image/png",
			"image/jpeg",
			"image/webp",
			"image/avif",
			"image/gif",
		];
		const videoTypes = ["video/mp4", "video/webm", "video/quicktime"];
		const all = await gifsToVideo(Array.from(files));
		const skipped = all.filter(
			(f) => !imageTypes.includes(f.type) && !videoTypes.includes(f.type),
		);
		if (skipped.length > 0) {
			showToast(
				skipped.length === all.length
					? `Can't add ${skipped.length === 1 ? `"${skipped[0].name}"` : "those files"}. Supported formats: PNG, JPG, WEBP, AVIF, GIF, MP4, WEBM, MOV`
					: `Skipped ${skipped.length} unsupported file${skipped.length === 1 ? "" : "s"}`,
				skipped.length === all.length ? "error" : "info",
				6000,
			);
		}
		for (const file of all) {
			if (imageTypes.includes(file.type)) {
				const slide: SlideshowSlide = {
					id: generateId(),
					file,
					objectUrl: URL.createObjectURL(file),
					thumbUrl: null,
					thumbPending: true,
					kind: "image",
				};
				slides.push(slide);
				generateThumb(slide.id, slide.file, slide.objectUrl);
				void readGenerated(file).then((info) => {
					if (info && slides.some((s) => s.id === slide.id))
						sizeSync.track(
							slide.id,
							specRender(info.spec),
							info.width,
							info.height,
						);
				});
			} else if (videoTypes.includes(file.type)) {
				const slide: SlideshowSlide = {
					id: generateId(),
					file,
					objectUrl: URL.createObjectURL(file),
					thumbUrl: null,
					thumbPending: true,
					kind: "video",
				};
				slides.push(slide);
				void probeVideoSlide(slide.id, file);
			}
		}
	}

	async function probeVideoSlide(id: string, file: File) {
		const probe = await probeSlideVideo(file);
		const i = slides.findIndex((s) => s.id === id);
		if (i === -1) return;
		if (!probe) {
			showToast(`Couldn't decode video "${file.name}"`, "error");
			removeSlide(id, false);
			return;
		}
		const s = slides[i];
		s.duration = probe.duration;
		s.width = probe.width;
		s.height = probe.height;
		if (probe.thumb) s.thumbUrl = URL.createObjectURL(probe.thumb);
		// The probe is the only shot at a video thumbnail.
		s.thumbPending = false;
		if (needsProxy(probe.width, probe.height)) {
			// The user's choice for this file decides whether a transcode happens.
			if (isProxyDisabled(file)) {
				s.proxyDisabled = true;
			} else {
				s.proxyPending = true;
				void makeSlideProxy(s.id, file);
			}
		}
	}

	/** Attach a <=1080p preview proxy: reuse the persisted one or transcode in the background. */
	async function makeSlideProxy(id: string, file: File) {
		const stored = await getSequenceMediaProxy(file);
		let proxy = stored;
		if (!proxy) {
			const job = startProxyJob(file, {
				onProgress: (progress) => {
					const live = slides.find((s) => s.id === id);
					if (live) live.proxyProgress = progress;
				},
				onSized: (width, height) => {
					const live = slides.find((s) => s.id === id);
					if (live) {
						live.proxyWidth = width;
						live.proxyHeight = height;
					}
				},
				onFailed: (reason) => {
					const live = slides.find((s) => s.id === id);
					if (live) live.proxyReason = reason;
				},
			});
			proxyJobs.set(id, job);
			proxy = await job.promise;
			// Stopped, or replaced by a newer job: that one reports instead.
			if (proxyJobs.get(id) !== job) return;
			proxyJobs.delete(id);
		}
		// A proxy that won't open would freeze the preview, so it gets the same
		// decodability check an added file gets.
		let opened: { width: number; height: number } | null = null;
		if (proxy) {
			const sampler = await SlideVideoSampler.create(proxy);
			if (sampler) opened = { width: sampler.width, height: sampler.height };
			sampler?.dispose();
			if (!sampler) {
				proxy = null;
				// A stored proxy that no longer opens must go, or the retry finds it again.
				if (stored) void deleteSequenceMediaProxy(file).catch(() => {});
			}
		}
		const live = slides.find((s) => s.id === id);
		if (!live) return;
		// Persisted under the slide file's own id so the next run skips the transcode.
		if (proxy && !stored)
			void putSequenceMediaProxy(file, proxy).catch(() => {});
		// Turned off during the transcode: stored above, but the slide's state stays put.
		if (live.proxyDisabled) return;
		if (proxy) {
			live.proxyFile = proxy;
			live.proxyWidth = opened?.width;
			live.proxyHeight = opened?.height;
			live.proxyPending = false;
			live.proxyFailed = false;
			live.proxyProgress = undefined;
			// A sampler on the original costs 4x the per-frame work; drop it for the proxy.
			videoSamplers.get(id)?.dispose();
			videoSamplers.delete(id);
			samplerPromises.delete(id);
		} else {
			live.proxyPending = false;
			live.proxyFailed = true;
		}
	}

	/** Turn the preview proxy on or off, the badge's click action. */
	function setSlideProxyEnabled(id: string, enabled: boolean) {
		const s = slides.find((x) => x.id === id);
		if (!s || s.kind !== "video") return;
		setProxyDisabled(s.file, !enabled);
		applySlideProxy(s, enabled);
	}

	function applySlideProxy(s: SlideshowSlide, enabled: boolean) {
		const id = s.id;
		proxyJobs.get(id)?.cancel();
		proxyJobs.delete(id);
		s.proxyFile = undefined;
		s.proxyWidth = undefined;
		s.proxyHeight = undefined;
		s.proxyProgress = undefined;
		s.proxyFailed = false;
		s.proxyReason = undefined;
		s.proxyDisabled = !enabled;
		videoSamplers.get(id)?.dispose();
		videoSamplers.delete(id);
		samplerPromises.delete(id);
		const wanted = enabled && needsProxy(s.width ?? 0, s.height ?? 0);
		s.proxyPending = wanted;
		if (wanted) void makeSlideProxy(s.id, s.file);
	}

	// "Optimize large videos" changed: follow it wherever a file has no say.
	$effect(() => {
		uiPrefs.previewProxies;
		untrack(() => {
			for (const s of slides) {
				if (s.kind !== "video" || !needsProxy(s.width ?? 0, s.height ?? 0))
					continue;
				const enabled = !isProxyDisabled(s.file);
				if (enabled !== !s.proxyDisabled) applySlideProxy(s, enabled);
			}
		});
	});

	function retrySlideProxy(id: string) {
		const s = slides.find((x) => x.id === id);
		if (!s || s.kind !== "video" || !s.proxyFailed) return;
		s.proxyFailed = false;
		s.proxyReason = undefined;
		s.proxyWidth = undefined;
		s.proxyHeight = undefined;
		s.proxyPending = true;
		void makeSlideProxy(s.id, s.file);
	}

	const THUMB_SIZE = 100;
	const THUMB_CONCURRENCY = 4;
	let thumbCanvas: OffscreenCanvas | null = null;
	let thumbRunning = 0;
	const thumbQueue: (() => void)[] = [];

	function enqueueThumb(task: () => Promise<void>) {
		const run = () => {
			thumbRunning++;
			void task().finally(() => {
				thumbRunning--;
				const next = thumbQueue.shift();
				if (next) next();
			});
		};
		if (thumbRunning < THUMB_CONCURRENCY) run();
		else thumbQueue.push(run);
	}

	function generateThumb(id: string, file: File, objectUrl: string) {
		enqueueThumb(async () => {
			if (!slideIndexById.has(id)) return;
			let thumbUrl: string;
			try {
				const full = await createImageBitmap(file);
				try {
					const scale = Math.max(
						THUMB_SIZE / full.width,
						THUMB_SIZE / full.height,
					);
					const cropW = THUMB_SIZE / scale;
					const cropH = THUMB_SIZE / scale;
					const canvas = (thumbCanvas ??= new OffscreenCanvas(
						THUMB_SIZE,
						THUMB_SIZE,
					));
					const ctx = canvas.getContext("2d")!;
					ctx.clearRect(0, 0, THUMB_SIZE, THUMB_SIZE);
					ctx.drawImage(
						full,
						(full.width - cropW) / 2,
						(full.height - cropH) / 2,
						cropW,
						cropH,
						0,
						0,
						THUMB_SIZE,
						THUMB_SIZE,
					);
					const blob = await canvas.convertToBlob({
						type: "image/jpeg",
						quality: 0.8,
					});
					thumbUrl = URL.createObjectURL(blob);
				} finally {
					full.close();
				}
			} catch {
				thumbUrl = objectUrl;
			}
			const idx = slideIndexById.get(id);
			const s = idx !== undefined ? slides[idx] : undefined;
			if (s) {
				s.thumbUrl = thumbUrl;
				s.thumbPending = false;
			} else if (thumbUrl !== objectUrl) {
				URL.revokeObjectURL(thumbUrl);
			}
		});
	}

	/** Slides whose objectUrl was replaced by sizeSync (so loadSlideBitmap fetches the URL instead of slide.file). */
	const resizedSlideIds = new Set<string>();

	/** Removed slides awaiting Undo; their object URLs stay alive until the toast closes. */
	const pendingRemovals = new Map<string, SlideshowSlide>();
	const removalToastIds = new Set<number>();

	const sizeSync = new GeneratedSizeSync((id, url) => {
		const idx = slideIndexById.get(id);
		const s =
			(idx !== undefined ? slides[idx] : undefined) ?? pendingRemovals.get(id);
		if (!s) {
			URL.revokeObjectURL(url);
			return;
		}
		const old = s.objectUrl;
		s.objectUrl = url;
		resizedSlideIds.add(id);
		if (previewImageSrc === old) previewImageSrc = url;
		dropCachedImage(id);
		URL.revokeObjectURL(old);
	});

	$effect(() => {
		sizeSync.resize(resizeWidth, resizeHeight);
	});

	const loadGeneratePanel = lazy(
		() => import("../generators/GeneratePanel.svelte"),
	);
	let generateOpen = $state(false);

	// Photo booth on the beat: the song plays and the panel snaps a still per beat.
	const loadWebcamPanel = lazy(() => import("../webcam/WebcamPanel.svelte"));
	let webcamOpen = $state(false);
	let burstWallStart = 0;

	function burstTransport(playing: boolean) {
		burstWallStart = performance.now();
		if (playing) audio.playAudio();
		else audio.pauseAudio();
	}

	function burstBeat(): number | null {
		if (config.bpm <= 0) return null;
		if (audio.trackFile && audio.audioPlaying) {
			audio.tickCurrentTime();
			return beatsAt(audio.trackCurrentTime);
		}
		return ((performance.now() - burstWallStart) / 1000) * (config.bpm / 60);
	}

	function disposeSlide(s: SlideshowSlide) {
		sizeSync.untrack(s.id);
		if (previewImageSrc === s.objectUrl) previewImageSrc = "";
		if (uploadedSlideId === s.id) {
			uploadedSlideId = null;
			uploadedSlideUrl = null;
			uploadedVideoTime = null;
		}
		URL.revokeObjectURL(s.objectUrl);
		if (s.thumbUrl && s.thumbUrl !== s.objectUrl)
			URL.revokeObjectURL(s.thumbUrl);
		videoSamplers.get(s.id)?.dispose();
		videoSamplers.delete(s.id);
		samplerPromises.delete(s.id);
		dropCachedImage(s.id);
	}

	function stageSlideRemoval(
		removed: { slide: SlideshowSlide; index: number }[],
		message: string,
	) {
		for (const { slide } of removed) {
			proxyJobs.get(slide.id)?.cancel();
			proxyJobs.delete(slide.id);
			pendingRemovals.set(slide.id, slide);
		}
		if (slides.length === 0 && previewPlaying) stopPreview();
		const toastId = showToast(
			message,
			"info",
			UNDO_TOAST_MS,
			{
				label: "Undo",
				run: () => {
					removalToastIds.delete(toastId);
					restoreSlides(removed);
				},
			},
			() => {
				removalToastIds.delete(toastId);
				discardSlides(removed.map((r) => r.slide.id));
			},
		);
		removalToastIds.add(toastId);
	}

	function removeSlide(id: string, undoable = true) {
		const i = slides.findIndex((s) => s.id === id);
		if (i === -1) return;
		const [slide] = slides.splice(i, 1);
		if (!undoable) {
			proxyJobs.get(id)?.cancel();
			proxyJobs.delete(id);
			disposeSlide(slide);
			if (slides.length === 0 && previewPlaying) stopPreview();
			return;
		}
		stageSlideRemoval([{ slide, index: i }], `Removed "${slide.file.name}"`);
	}

	function restoreSlides(removed: { slide: SlideshowSlide; index: number }[]) {
		for (const { slide, index } of removed) {
			if (!pendingRemovals.has(slide.id)) continue;
			pendingRemovals.delete(slide.id);
			slides.splice(Math.min(index, slides.length), 0, slide);
			// The removal stopped its preview copy mid-transcode; start it again.
			if (slide.kind === "video" && slide.proxyPending && !slide.proxyFile) {
				void makeSlideProxy(slide.id, slide.file);
			}
		}
	}

	function discardSlides(ids: string[]) {
		for (const id of ids) {
			const slide = pendingRemovals.get(id);
			if (!slide) continue;
			pendingRemovals.delete(id);
			disposeSlide(slide);
		}
	}

	let showClearSlidesConfirm = $state(false);
	let slideInput = $state<HTMLInputElement | undefined>(undefined);

	function clearSlides() {
		showClearSlidesConfirm = false;
		if (slides.length === 0) return;
		const removed = slides.map((slide, index) => ({ slide, index }));
		slides = [];
		stageSlideRemoval(removed, "Removed all media");
	}

	function reorderSlides(from: number, to: number) {
		const [item] = slides.splice(from, 1);
		slides.splice(to, 0, item);
	}

	function shuffleSlides() {
		const previousOrder = slides.map((s) => s.id);
		shuffleInPlace(slides);
		showToast("Slides shuffled", "info", UNDO_TOAST_MS, {
			label: "Undo",
			run: () => restoreOrder(previousOrder),
		});
	}

	function restoreOrder(order: string[]) {
		const byId = new Map(slides.map((s) => [s.id, s]));
		const restored = order
			.map((id) => byId.get(id))
			.filter((s): s is SlideshowSlide => s !== undefined);
		const known = new Set(order);
		slides = [...restored, ...slides.filter((s) => !known.has(s.id))];
	}

	/** Read once: the slideshow keeps its key for life. */
	const ownSessionKey = untrack(() => sessionKey ?? newSessionKey("slideshow"));

	let sessionSaveTimer: ReturnType<typeof setTimeout> | undefined;
	/** A debounced save hasn't run yet; leaving the page must not drop it. */
	let sessionSavePending = false;

	/** Every autosave reports here, for the top bar's saved/saving/failed word. */
	const saves = new SaveTracker();

	/** Another tab saved or deleted this slideshow since: writing would undo that. */
	let sessionStale = false;

	function saveSlideshowSession() {
		sessionSavePending = false;
		if (!sessionKept || sessionStale) {
			saves.drop("session");
			return;
		}
		const write = saveSession(
			ownSessionKey,
			"slideshow",
			slides.map((s) => s.file),
			{ config: sessionConfig() },
			currentTrackId,
		).catch((e) => {
			if (e instanceof StaleWriteError) {
				sessionStale = true;
				showToast(
					"This slideshow changed in another tab. Reload the page to see it; changes here won't be saved.",
					"error",
					0,
				);
				return false;
			}
			// Logged, not swallowed: a silent failure here is invisible.
			if (import.meta.env.DEV)
				console.error("Slideshow session save failed:", e);
			return false;
		});
		void saves.track("session", write).then((ok) => {
			if (!ok) return;
			onProjectReady?.(ownSessionKey);
			void pruneSequenceMediaThrottled().catch(() => {});
		});
	}

	/** The config as saved, with the span the audio holds. */
	function sessionConfig(): SlideshowConfig {
		return {
			...($state.snapshot(config) as SlideshowConfig),
			span: spanForSave(),
		};
	}

	$effect(() => {
		// Track only persisted slide fields so thumbnail/proxy progress doesn't re-arm saves.
		for (let i = 0; i < slides.length; i++) {
			slides[i].id;
			slides[i].file;
		}
		touchDeep(config);
		audio.spanStart;
		audio.spanEnd;
		// Loading a different song re-keys the session, so it has to re-save.
		currentTrackId;
		if (!sessionKept) return;
		clearTimeout(sessionSaveTimer);
		untrack(() => saves.schedule("session"));
		sessionSavePending = true;
		sessionSaveTimer = setTimeout(saveSlideshowSession, 600);
		return () => clearTimeout(sessionSaveTimer);
	});

	/** Write a save the debounce is still holding. */
	function flushSlideshowSave() {
		clearTimeout(sessionSaveTimer);
		if (sessionSavePending) saveSlideshowSession();
	}

	// A reload, or Back out of the editor, lands inside the debounce as often as not.
	// Hidden counts too: a phone can discard a background tab without a pagehide.
	onMount(() => {
		const onVisibility = () => {
			if (document.visibilityState === "hidden") flushSlideshowSave();
		};
		window.addEventListener("pagehide", flushSlideshowSave);
		document.addEventListener("visibilitychange", onVisibility);
		return () => {
			window.removeEventListener("pagehide", flushSlideshowSave);
			document.removeEventListener("visibilitychange", onVisibility);
			flushSlideshowSave();
		};
	});

	function handleExit() {
		if (!onExit) return;
		if (recordingState.recording) {
			showToast(
				"Cancel or wait for the recording to finish before exiting",
				"error",
			);
			return;
		}
		// No confirm: the slideshow is saved as a session and offered back on upload.
		clearTimeout(sessionSaveTimer);
		saveSlideshowSession();
		onExit();
	}

	/** Leaving for another slideshow saves this one on the way out, as exiting does. */
	function openOtherProject(key: string) {
		if (!onOpenProject) return;
		if (recordingState.recording) {
			showToast(
				"Cancel or wait for the recording to finish before switching projects",
				"error",
			);
			return;
		}
		flushSlideshowSave();
		onOpenProject(key);
	}

	// svelte-ignore state_referenced_locally
	if (initialFiles.length > 0) {
		addFiles(initialFiles);
	}

	$effect(() => {
		return () => {
			for (const s of slides) {
				URL.revokeObjectURL(s.objectUrl);
				if (s.thumbUrl && s.thumbUrl !== s.objectUrl)
					URL.revokeObjectURL(s.thumbUrl);
			}
			for (const id of [...removalToastIds]) dismissToast(id);
			removalToastIds.clear();
			for (const slide of pendingRemovals.values()) disposeSlide(slide);
			pendingRemovals.clear();
			sizeSync.dispose();
			for (const job of proxyJobs.values()) job.cancel();
			proxyJobs.clear();
			for (const sampler of videoSamplers.values()) sampler.dispose();
			videoSamplers.clear();
			samplerPromises.clear();
		};
	});

	const videoSamplers = new Map<string, SlideVideoSampler>();
	const samplerPromises = new Map<string, Promise<SlideVideoSampler | null>>();
	/** In-flight proxy transcodes, keyed by slide id, so removeSlide can stop one. */
	const proxyJobs = new Map<string, ProxyJob>();

	function ensureSampler(
		slide: SlideshowSlide,
	): Promise<SlideVideoSampler | null> {
		let p = samplerPromises.get(slide.id);
		if (!p) {
			// The proxy decodes at a fraction of the per-frame cost; the original is the fallback.
			const file = slide.proxyFile ?? slide.file;
			p = SlideVideoSampler.create(file).then((s) => {
				if (s) {
					// A proxy landed mid-creation: keeping the sampler would pin the slow path.
					if (slide.proxyFile && slide.proxyFile !== file) {
						s.dispose();
						return null;
					}
					videoSamplers.set(slide.id, s);
				}
				return s;
			});
			samplerPromises.set(slide.id, p);
		}
		return p;
	}

	const CONFIG_KEY = "openmosh-slideshow-config";
	/** Saves from before the per-image preset mode was removed play their base chain. */
	function knownMoshMode(mode: string | undefined): SlideshowMoshMode {
		return mode === "random" || mode === "smooth" || mode === "consistent"
			? mode
			: mode === undefined
				? DEFAULT_SLIDESHOW_CONFIG.moshMode
				: "consistent";
	}
	function loadConfig(): SlideshowConfig {
		// A reopened session carries its own config; the global key is the new-session default.
		const restored = untrack(() => initialConfig);
		if (restored) {
			const moshMode = knownMoshMode(restored.moshMode);
			return {
				...DEFAULT_SLIDESHOW_CONFIG,
				...restored,
				moshMode,
				moshStyle: savedMoshStyle(restored.moshStyle, moshMode),
				text: normalizeTextTimeline(restored.text),
			};
		}
		const saved = readJson<Partial<SlideshowConfig> | null>(CONFIG_KEY, null);
		if (saved) {
			// Only the last slideshow's settings carry over, not its cuts, text or tempo.
			const {
				segments: _segments,
				text: _text,
				bpm: _bpm,
				beatOffset: _beatOffset,
				span: _span,
				...settings
			} = saved;
			const moshMode = knownMoshMode(settings.moshMode);
			return {
				...DEFAULT_SLIDESHOW_CONFIG,
				...settings,
				moshMode,
				moshStyle: savedMoshStyle(settings.moshStyle, moshMode),
			};
		}
		return { ...DEFAULT_SLIDESHOW_CONFIG };
	}
	let config: SlideshowConfig = $state(loadConfig());

	$effect(() => {
		const {
			segments: _segments,
			text: _text,
			bpm: _bpm,
			beatOffset: _beatOffset,
			span: _span,
			...settings
		} = config;
		writeJson(CONFIG_KEY, settings);
	});

	let currentTrackId = $state<string | null>(null);

	// Latches once the slideshow has been saved or had slides so clearing them all still saves.
	let sessionKept = $state(untrack(() => Boolean(initialConfig)));
	$effect(() => {
		if (slides.length > 0) sessionKept = true;
	});

	/** A slideshow's work on one song. */
	interface SegmentsEntry {
		segments: SlideshowConfig["segments"];
		bpm?: number;
		/** Absent on entries saved before the text timeline existed. */
		text?: TextTimeline;
		spanStart?: number;
		spanEnd?: number;
	}

	/** Where slideshows kept their work per song before each carried its own; read
	 * only to open one saved back then. */
	const segmentsStore = createTrackStore<SegmentsEntry>(
		"openmosh-track-segments",
		// Backward compat: old format stored the segments array directly
		(raw) => (Array.isArray(raw) ? { segments: raw } : (raw as SegmentsEntry)),
	);

	/** The span worth saving: between adopting a track id and the audio element
	 * reporting its duration the live span reads 0/0, which would wipe the saved one. */
	function spanForSave(): SlideshowConfig["span"] {
		const pending = audio.pendingSpan;
		if (pending) return { start: pending.start, end: pending.end };
		if (audio.trackDuration > 0 && audio.spanEnd > audio.spanStart) {
			return { start: audio.spanStart, end: audio.spanEnd };
		}
		return config.span;
	}

	function entrySpan(entry: SegmentsEntry): SlideshowConfig["span"] {
		return entry.spanStart !== undefined && entry.spanEnd !== undefined
			? { start: entry.spanStart, end: entry.spanEnd }
			: undefined;
	}

	/** This slideshow's work on each song it has played, so switching back finds it. */
	const songEdits = new Map<string, SegmentsEntry>();
	/** Where `songEdits` keeps the cuts made with no song loaded. */
	const NO_SONG = "";

	/** Keep the work on whatever plays now, song or none, before another takes over. */
	function stashCurrentEdit() {
		if (currentTrackId) stashSongEdit(currentTrackId);
		else if (!audio.trackFile) stashSongEdit(NO_SONG);
	}

	function stashSongEdit(trackId: string) {
		const span = spanForSave();
		songEdits.set(trackId, {
			segments: $state.snapshot(config.segments),
			bpm: config.bpm,
			text: $state.snapshot(config.text) as TextTimeline,
			spanStart: span?.start,
			spanEnd: span?.end,
		});
	}

	function onConfigChange(next: SlideshowConfig) {
		// A tempo set by hand outranks a detection still running.
		if (next.bpm !== config.bpm) bpmEpoch++;
		config = next;
	}

	let selectedSegmentId = $state<string | null>(null);

	let effects: EffectInstance[] = $state(loadInitialEffects());

	// The feedback modal is mounted at the app root and can't otherwise see the chain.
	$effect(() => {
		setFeedbackChain(() => $state.snapshot(effects) as EffectInstance[]);
		return () => setFeedbackChain(null);
	});

	const moshSession = createMoshSession({
		getEffects: () => effects,
		setEffects: (v) => (effects = withoutHiddenEffects(v)),
		getMoshOptions,
		cancelBurst: () => panelBurst.cancel(),
		endBurst: () => panelBurst.end(),
	});

	let canvasEl: HTMLCanvasElement | null = $state(null);
	let glRenderer: GlRenderer | null = $state(null);
	let naturalWidth = $state<number | undefined>(undefined);
	let naturalHeight = $state<number | undefined>(undefined);
	let currentFps = $state(0);
	// GlCanvas is externally driven here, so the preview loop feeds this counter instead.
	let frameTimes: number[] = [];
	let lastFpsUpdate = 0;
	/** Only called while the overlay is on; see GlCanvas.trackFps. */
	function trackFps(now: number) {
		frameTimes.push(now);
		if (now - lastFpsUpdate < 400) return;
		lastFpsUpdate = now;
		frameTimes = frameTimes.filter((t) => t > now - 1000);
		currentFps = frameTimes.length;
	}
	// Slides rarely share the output aspect, so this one matters here.
	let sourceFit = $state<SourceFit>(
		loadSettings().sourceFit ?? DEFAULT_SETTINGS.sourceFit,
	);
	$effect(() => {
		updateSettings({ sourceFit });
	});
	let resizeWidth = $state(0);
	let resizeHeight = $state(0);
	let previewFullscreen = $state(false);

	/** Set when a project restores its output size, so slides finishing their load don't
	 * default it back to their own. */
	let sizeRestoredFromProject = false;

	$effect(() => {
		const nw = naturalWidth;
		const nh = naturalHeight;
		if (nw != null && nh != null && nw > 0 && nh > 0) {
			if (sizeRestoredFromProject) {
				sizeRestoredFromProject = false;
				return;
			}
			resizeWidth = nw;
			resizeHeight = nh;
		}
	});

	// Preview render size, decoupled from the output size; the video-first path drives it itself.
	let previewArea = $state<HTMLDivElement | null>(null);
	let displayW = $state(0);
	let displayH = $state(0);
	$effect(() => {
		const el = previewArea;
		if (!el) return;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const measure = () => {
			const { width, height } = measureDisplaySize(el);
			displayW = width;
			displayH = height;
		};
		measure();
		const ro = new ResizeObserver(() => {
			clearTimeout(timer);
			timer = setTimeout(measure, 150);
		});
		ro.observe(el);
		return () => {
			clearTimeout(timer);
			ro.disconnect();
		};
	});
	const previewRenderSize = $derived(
		fitPreviewSize(resizeWidth, resizeHeight, displayW, displayH),
	);

	let previewImageSrc = $state("");
	$effect(() => {
		const first = slides[0];
		if (!first) return;
		if (first.kind === "image") {
			if (!previewImageSrc) previewImageSrc = first.objectUrl;
			return;
		}
		if (previewImageSrc || !glRenderer || naturalWidth != null) return;
		if (first.width && first.height) {
			glRenderer.initVideoSource(first.width, first.height);
			naturalWidth = first.width;
			naturalHeight = first.height;
		}
	});

	const slideIndexById = $derived.by(() => {
		const map = new Map<string, number>();
		for (let i = 0; i < slides.length; i++) map.set(slides[i].id, i);
		return map;
	});

	const hasTextVolumeLinks = $derived.by(() => {
		const tl = config.text;
		if (!tl?.enabled) return false;
		for (const lane of tl.lanes) {
			if (!lane.enabled) continue;
			for (const clip of lane.clips) {
				for (const e of clip.effects) {
					if (e.volumeLinks) {
						for (const _ in e.volumeLinks) return true;
					}
				}
			}
		}
		return false;
	});

	const playheadSlide = $derived.by(() => {
		if (previewPlaying) return null;
		const idx = slideIndexAtTime(textTime, config, slides.length);
		return idx >= 0 ? (slides[idx] ?? null) : null;
	});

	let pausedSlideGen = 0;
	let uploadedRenderer: GlRenderer | null = null;
	let uploadedSlideId: string | null = null;
	let uploadedSlideUrl: string | null = null;
	let uploadedVideoTime: number | null = null;

	function renderPausedPreview() {
		if (!glRenderer || previewPlaying || recordingState.recording) return;
		if (!previewImageSrc && previewRenderSize) {
			glRenderer.resize(previewRenderSize.width, previewRenderSize.height);
		}
		// Set here too: this effect can run before GlCanvas's, leaving no later frame to fix it.
		glRenderer.setSourceFit(sourceFit);
		glRenderer.setBeat(beatsAt(textTime), config.bpm / 60);
		glRenderer.render(compareView.on ? [] : effects, 0, currentTextLayers());
	}

	// While paused, keep the canvas on the slide under the playhead and redraw on edits.
	$effect(() => {
		const gen = ++pausedSlideGen;
		const recording = recordingState.recording;
		const playing = previewPlaying;
		if (playing || recording) {
			uploadedSlideId = null;
			uploadedSlideUrl = null;
			uploadedVideoTime = null;
			return;
		}
		const r = glRenderer;
		if (!r || naturalWidth == null) return;

		previewRenderSize;
		sourceFit;
		compareView.on;
		for (const e of effects) {
			e.enabled;
			for (const k of Object.keys(e.values)) e.values[k];
		}
		const t = Math.max(0, textTime);
		textTimeline;
		const slide = playheadSlide;
		const slideUrl = slide?.objectUrl ?? null;

		if (!slide) {
			if (uploadedRenderer !== r || uploadedSlideId !== null) {
				r.clearSource();
				uploadedRenderer = r;
				uploadedSlideId = null;
				uploadedSlideUrl = null;
				uploadedVideoTime = null;
			}
			renderPausedPreview();
			return;
		}

		const sameRenderer = uploadedRenderer === r;
		if (slide.kind === "image") {
			if (
				sameRenderer &&
				uploadedSlideId === slide.id &&
				uploadedSlideUrl === slideUrl
			) {
				renderPausedPreview();
				return;
			}
			const cached = getCachedImage(slide);
			if (cached) {
				r.updateSourceImage(cached);
				uploadedRenderer = r;
				uploadedSlideId = slide.id;
				uploadedSlideUrl = slideUrl;
				uploadedVideoTime = null;
				renderPausedPreview();
				return;
			}
			// GlCanvas already uploaded previewImageSrc on first load, so draw it at once.
			if (uploadedRenderer === null && slideUrl === previewImageSrc) {
				uploadedRenderer = r;
				uploadedSlideId = slide.id;
				uploadedSlideUrl = slideUrl;
				uploadedVideoTime = null;
				renderPausedPreview();
				return;
			}
			const target = slide;
			void loadSlideBitmap(target).then(() => {
				if (
					gen !== pausedSlideGen ||
					previewPlaying ||
					recordingState.recording ||
					glRenderer !== r
				)
					return;
				const bmp = imageCache.get(target.id);
				if (!bmp) return;
				r.updateSourceImage(bmp);
				uploadedRenderer = r;
				uploadedSlideId = target.id;
				uploadedSlideUrl = slideUrl;
				uploadedVideoTime = null;
				renderPausedPreview();
			});
			return;
		}

		if (
			sameRenderer &&
			uploadedSlideId === slide.id &&
			uploadedVideoTime === t
		) {
			renderPausedPreview();
			return;
		}
		const target = slide;
		void ensureSampler(target).then(async (sampler) => {
			if (
				gen !== pausedSlideGen ||
				!sampler ||
				glRenderer !== r ||
				previewPlaying ||
				recordingState.recording
			)
				return;
			const frame = await sampler.at(t);
			if (!frame) return;
			if (
				gen !== pausedSlideGen ||
				glRenderer !== r ||
				previewPlaying ||
				recordingState.recording
			) {
				frame.close();
				return;
			}
			r.updateSourceFrame(frame);
			frame.close();
			uploadedRenderer = r;
			uploadedSlideId = target.id;
			uploadedSlideUrl = null;
			uploadedVideoTime = t;
			renderPausedPreview();
		});
	});

	const audio = new AudioManager({
		// One group: the slideshow drives effects from beats, so there are no per-lane responses.
		getLinkGroups: () => [
			{
				scope: "",
				effects:
					previewPlaying && previewEffects.length > 0
						? previewEffects
						: effects,
				response: DEFAULT_AUDIO_RESPONSE,
			},
			// Each text layer's chain follows the music too, read off the resolved layers.
			...(hasTextVolumeLinks
				? currentTextLayers().map((layer) => ({
						scope: layer.laneId,
						effects: layer.effects,
						response: DEFAULT_AUDIO_RESPONSE,
					}))
				: []),
		],
		initialOutputVolume:
			loadSettings().outputVolume ?? DEFAULT_SETTINGS.outputVolume,
		initialLoop: loadSettings().loopAudio ?? false,
	});

	$effect(() => {
		updateSettings({ outputVolume: audio.outputVolume });
	});

	function toggleLoop() {
		audio.loopAudio = !audio.loopAudio;
		updateSettings({ loopAudio: audio.loopAudio });
	}

	// Close the AudioContext on unmount so repeated visits don't leak contexts.
	$effect(() => () => audio.disposeAudioGraph());

	let audioEl = $state<HTMLAudioElement | undefined>(undefined);
	$effect(() => {
		audio.setAudioEl(audioEl);
	});

	let trackPeaks = $state<Float32Array | null>(null);
	$effect(() => {
		const file = audio.trackFile;
		trackPeaks = null;
		if (!file) return;
		let cancelled = false;
		void getDecodedAudioBuffer(file)
			.then((buf) => {
				if (!cancelled) trackPeaks = computePeaks(buf);
			})
			.catch(() => {});
		return () => {
			cancelled = true;
		};
	});

	// Audio links and Audio Bars read each moment against the whole song.
	$effect(() => {
		const song = audio.trackFile;
		const gain = audio.normalizeGain;
		publishSongProfile(
			song
				? () => getDecodedAudioBuffer(song).then((b) => songProfileOf(b, gain))
				: null,
		);
	});
	$effect(() => () => publishSongProfile(null));

	let trackInput: HTMLInputElement;

	function openTrackPicker() {
		trackInput?.click();
	}

	function onTrackInputChange() {
		const f = trackInput?.files?.[0];
		if (f) {
			// Also drops the previous track's normalize gain until the auto-add measurement lands.
			clearTrack();
			audio.trackFile = f;
			trackInput.value = "";
		}
	}

	function clearTrack() {
		// Unloading is a song change too, so its work is kept like a switch keeps it.
		stashCurrentEdit();
		audio.clearTrack();
		currentTrackId = null;
		const edit = songEdits.get(NO_SONG);
		config = {
			...config,
			segments: edit?.segments ?? [],
			...(edit?.bpm !== undefined ? { bpm: edit.bpm } : {}),
			span: undefined,
		};
	}

	function onLibraryLoadTrack(file: File, trackId: string, autoplay = false) {
		stopPreview();
		stashCurrentEdit();
		// Partial reset: trackDuration and trackFile are left, so AudioTimeline doesn't flash.
		audio.resetPlayback();
		currentTrackId = null;
		audio.disposeAudioGraph();
		audio.trackFile = file;
		adoptLibraryTrack(trackId);
		if (autoplay) audio.autoplayOnLoad = true;
	}

	/** A reopened session's song. One saved before it carried its own segments takes
	 * them, and its span, from what the song kept back then. */
	function restoreSessionTrack(trackId: string) {
		currentTrackId = trackId;
		const own = untrack(() => initialConfig);
		const legacy = segmentsStore.load(trackId);
		if (!Array.isArray(own?.segments)) {
			if (legacy) applySongEdit(trackId, legacy);
			return;
		}
		// The session's tempo was set for these segments; a detection mustn't move it.
		bpmEpoch++;
		bpmRestoredFor = trackId;
		applySpan(own.span ?? (legacy ? entrySpan(legacy) : undefined));
	}

	function applySongEdit(trackId: string, edit: SegmentsEntry) {
		config = {
			...config,
			segments: edit.segments,
			...(edit.bpm !== undefined ? { bpm: edit.bpm } : {}),
			...(edit.text !== undefined
				? { text: normalizeTextTimeline(edit.text) }
				: {}),
		};
		if (edit.bpm !== undefined) {
			// The song brought its own tempo back; a running detection must not overwrite it.
			bpmEpoch++;
			bpmRestoredFor = trackId;
		}
		applySpan(entrySpan(edit));
	}

	function applySpan(span: SlideshowConfig["span"]) {
		// An empty span is an older build's leftover, never a choice; use the whole track.
		if (span && span.end > span.start) audio.pendingSpan = { ...span };
	}

	/** A song picked or added here. Another slideshow's work on it stays with that one. */
	function adoptLibraryTrack(trackId: string) {
		if (currentTrackId === trackId) return;
		currentTrackId = trackId;
		const edit = songEdits.get(trackId);
		if (edit) applySongEdit(trackId, edit);
		// A song new to this slideshow starts from a fresh flat line (see TimelineSegments).
		else config = { ...config, segments: [], span: undefined };
	}

	let bpmDetecting = $state(false);
	let bpmDetectAbort: AbortController | null = $state(null);
	/** Bumped when the BPM is settled elsewhere; older detections yield to it. */
	let bpmEpoch = 0;
	let autoBpmFor: File | null = null;
	let bpmRestoredFor: string | null = null;

	// Before the first render: the timeline fits its cuts to the export length until a song is set.
	untrack(() => {
		if (!initialAudioFile) return;
		audio.trackFile = initialAudioFile;
		if (initialTrackId) restoreSessionTrack(initialTrackId);
	});

	// A new track detects its own tempo: everything here is cut to the beat.
	$effect(() => {
		const file = audio.trackFile;
		if (!file) return;
		untrack(() => {
			if (autoBpmFor === file) return;
			autoBpmFor = file;
			if (currentTrackId && bpmRestoredFor === currentTrackId) return;
			void runBpmDetection(true);
		});
	});

	let bpmDetectingFor: File | null = null;

	async function runBpmDetection(auto = false) {
		const file = audio.trackFile;
		if (!file || (bpmDetecting && bpmDetectingFor === file)) return;
		// A pass still measuring the previous track is moot.
		bpmDetectAbort?.abort();
		const abort = new AbortController();
		bpmDetectAbort = abort;
		bpmDetectingFor = file;
		const epoch = bpmEpoch;
		bpmDetecting = true;
		try {
			const result = await detectBpm(file, abort.signal);
			// The automatic pass never overrules what landed while it ran.
			if (auto && (bpmEpoch !== epoch || audio.trackFile !== file)) return;
			config = { ...config, bpm: result.bpm, beatOffset: result.offset };
		} catch (e) {
			if (!(e instanceof DOMException && e.name === "AbortError")) {
				console.error("BPM detection failed:", e);
				showToast(
					"Couldn't detect the BPM for this track. Set it by hand or use Tap.",
					"error",
					6000,
				);
			}
		} finally {
			if (bpmDetectAbort === abort) {
				bpmDetecting = false;
				bpmDetectAbort = null;
				bpmDetectingFor = null;
			}
		}
	}

	// A reopened show lands on the preview; a fresh pile of media starts on the grid.
	let activeView: "grid" | "preview" = $state(
		untrack(() => initialConfig) ? "preview" : "grid",
	);
	let previewPlaying = $state(false);
	let previewRafId = $state<number | null>(null);
	let previewEffects: EffectInstance[] = $state([]);
	// A silent preview runs on a wall clock; these anchor it at the static marker.
	let noTrackAnchor = 0;
	let noTrackWallStart = 0;
	let previewDriver: SlideshowFrameDriver | null = null;

	// ImageBitmaps, not <img>: uploading an <img> re-decodes it on every texImage2D.
	const imageCache = new Map<string, ImageBitmap>();
	/** In-flight decodes, so a slide recurring before it lands isn't decoded twice. */
	const imageDecodes = new Map<string, Promise<void>>();

	/** Bitmaps are decoded at the size the preview draws, not the file's size, rounded
	 * up to 512px steps so window resizing doesn't invalidate the whole cache. */
	const bitmapCap = $derived(
		Math.max(
			1024,
			Math.ceil(
				Math.max(
					previewRenderSize?.width ?? 0,
					previewRenderSize?.height ?? 0,
				) / 512,
			) * 512,
		),
	);

	/** Backstop for pools too big to hold at preview size (~256 MB of RGBA). */
	const IMAGE_CACHE_PIXELS = 64_000_000;
	let cachedPixels = 0;
	/** Play position of the last slide asked for; eviction measures against it. */
	let lastRequestedIndex = 0;

	/** The cap each cached bitmap was decoded against. A preview that outgrows it
	 * re-decodes that slide, showing the smaller bitmap until the new one lands. */
	const imageCaps = new Map<string, number>();
	/** Slides decoded ahead of the playhead, so a beat never waits on a decode. */
	const IMAGE_PREFETCH = 6;

	function dropCachedImage(id: string) {
		const bitmap = imageCache.get(id);
		if (!bitmap) return;
		cachedPixels -= bitmap.width * bitmap.height;
		bitmap.close();
		imageCache.delete(id);
		imageCaps.delete(id);
	}

	function evictImages() {
		// Slides loop in order, so evict the one furthest ahead of the playhead, not the oldest.
		while (cachedPixels > IMAGE_CACHE_PIXELS && imageCache.size > 4) {
			let victim: string | null = null;
			let furthest = -1;
			for (const id of imageCache.keys()) {
				const i = slideIndexById.get(id);
				const ahead =
					i === undefined
						? Number.MAX_SAFE_INTEGER
						: (i - lastRequestedIndex + slides.length) % slides.length;
				if (ahead > furthest) {
					furthest = ahead;
					victim = id;
				}
			}
			if (!victim) break;
			dropCachedImage(victim);
		}
	}

	function loadSlideBitmap(slide: SlideshowSlide): Promise<void> {
		const cap = bitmapCap;
		if ((imageCaps.get(slide.id) ?? 0) >= cap) return Promise.resolve();
		const pending = imageDecodes.get(slide.id);
		if (pending) return pending;
		const sourcePromise = resizedSlideIds.has(slide.id)
			? fetch(slide.objectUrl).then((r) => r.blob())
			: Promise.resolve(slide.file);
		const job = sourcePromise
			.then((blob) => decodeFittedOffThread(blob, cap))
			.then((bitmap) => {
				// Dropped while decoding, or decoded against a cap that has since changed.
				if (!slideIndexById.has(slide.id) || cap < bitmapCap) {
					bitmap.close();
					return;
				}
				dropCachedImage(slide.id);
				imageCache.set(slide.id, bitmap);
				imageCaps.set(slide.id, cap);
				cachedPixels += bitmap.width * bitmap.height;
				evictImages();
			})
			.catch(() => {})
			.finally(() => imageDecodes.delete(slide.id));
		imageDecodes.set(slide.id, job);
		return job;
	}

	function getCachedImage(slide: SlideshowSlide): ImageBitmap | undefined {
		const at = slideIndexById.get(slide.id);
		if (at !== undefined) {
			lastRequestedIndex = at;
			for (let k = 1; k <= IMAGE_PREFETCH && k < slides.length; k++) {
				const next = slides[(at + k) % slides.length];
				if (next.kind === "image") void loadSlideBitmap(next);
				else if (!videoSamplers.has(next.id)) void ensureSampler(next);
			}
		}
		void loadSlideBitmap(slide);
		return imageCache.get(slide.id);
	}

	/** Bumped by every start and stop: a start still decoding when it's overtaken
	 * must not run a render loop of its own beside the newer one. */
	let previewRun = 0;

	/** The grid hides the preview, so going fullscreen shows it first. */
	function toggleFullscreen() {
		if (!previewFullscreen) activeView = "preview";
		previewFullscreen = !previewFullscreen;
	}

	async function startPreview() {
		if (slides.length === 0) return;
		const run = ++previewRun;
		activeView = "preview";
		previewPlaying = true;

		// Measure the preview box now, or a pool decoded against the grid's size is thrown out.
		await domSettled();
		if (previewArea) {
			const { width, height } = measureDisplaySize(previewArea);
			displayW = width;
			displayH = height;
		}

		// Pre-decode only the initial sliding window around the start position so large
		// slideshows start right away; getCachedImage keeps the window warm as playback runs.
		const startAt = timelineAxis?.staticTime ?? textTime;
		const firstIdx = Math.max(
			0,
			slideIndexAtTime(startAt, config, slides.length),
		);
		const preloadCount = Math.min(slides.length, IMAGE_PREFETCH + 1);
		const preloadJobs: Promise<void>[] = [];
		for (let k = 0; k < preloadCount; k++) {
			const slide = slides[(firstIdx + k) % slides.length];
			if (slide.kind === "image") preloadJobs.push(loadSlideBitmap(slide));
			else preloadJobs.push(ensureSampler(slide).then(() => {}));
		}
		await Promise.all(preloadJobs);

		if (run !== previewRun || !previewPlaying || !glRenderer) return;

		// Fresh run: video slides start from their beginning, like the export
		for (const sampler of videoSamplers.values()) sampler.reset();

		if (audio.trackFile) {
			// Resume from the static marker rather than wherever it last stopped.
			if (timelineAxis) audio.seekTo(timelineAxis.staticTime);
			audio.playAudio();
			selectedSegmentId = null;
		} else {
			noTrackAnchor = timelineAxis?.staticTime ?? textTime;
			noTrackWallStart = performance.now() / 1000;
		}

		previewDriver?.dispose();
		const driver = new SlideshowFrameDriver({
			getConfig: () => config,
			getSlides: () => slides,
			baseEffects: effects,
			getMoshOptions,
			getRenderer: () => glRenderer!,
			sources: {
				getImage: getCachedImage,
				getSampler: (slide) => {
					const sampler = videoSamplers.get(slide.id);
					// Dropped for its preview copy, or back, mid-run: build the next one.
					if (!sampler) void ensureSampler(slide);
					return sampler;
				},
			},
			// Preview ignores the `ready` promise; this stops the decoder stalling inside it too.
			waitForFrames: false,
		});
		previewDriver = driver;
		// Raw reference of the last chain handed to `previewEffects`; the proxy never matches.
		let lastAppliedEffects: EffectInstance[] | null = null;

		function tick() {
			if (run !== previewRun || !previewPlaying || !glRenderer) return;

			let t: number;
			if (audio.trackFile && audio.audioPlaying) {
				audio.tickCurrentTime();
				t = audio.trackCurrentTime;
				// A run started past the span end ignores it and plays out the track.
				if (audio.pastSpan) {
					if (t >= audio.trackDuration) {
						stopPreview();
						return;
					}
				} else if (t >= audio.spanEnd) {
					if (audio.loopAudio) {
						audio.seekTo(audio.spanStart);
						t = audio.spanStart;
					} else {
						stopPreview();
						return;
					}
				}
			} else if (audio.trackFile && audio.trackDuration > 0) {
				// The track stopped on its own, so the preview goes with it, not the silent clock.
				stopPreview();
				return;
			} else {
				// No song: a wall clock going round the slideshow's own length.
				const elapsed = performance.now() / 1000 - noTrackWallStart;
				t = (noTrackAnchor + elapsed) % recordDuration;
			}

			// The video-frame upload is unawaited: the render loop must not stall on the decoder.
			const nowMs = performance.now();
			if (uiPrefs.showFps) trackFps(nowMs);
			const frame = driver.advance(t);
			if (frame.effects !== lastAppliedEffects) {
				lastAppliedEffects = frame.effects;
				previewEffects = frame.effects;
			}

			textTime = t;
			// Slideshow drives the renderer itself, so it owns this call too.
			glRenderer.setSpectrum(
				audio.frequencyData,
				nowMs / 1000,
				audio.audioSampleRate,
			);
			glRenderer.setBeat(beatsAt(t), config.bpm / 60);
			glRenderer.render(
				compareView.on
					? []
					: previewEffects.length > 0
						? previewEffects
						: effects,
				nowMs / 1000,
				currentTextLayers(),
			);

			previewRafId = requestAnimationFrame(tick);
		}

		previewRafId = requestAnimationFrame(tick);
	}

	function stopPreview() {
		previewRun++;
		previewPlaying = false;
		frameTimes = [];
		currentFps = 0;
		if (previewRafId !== null) {
			cancelAnimationFrame(previewRafId);
			previewRafId = null;
		}
		if (audio.audioPlaying) {
			audio.pauseAudio();
		}
		previewDriver?.dispose();
		previewDriver = null;
		previewEffects = [];
	}

	function togglePreview() {
		if (previewPlaying) stopPreview();
		else startPreview();
	}

	function addTextLane() {
		pushTextHistory();
		setTextTimeline(appendTextLane(textTimeline, nextLayerZ(layerOrder)));
	}

	function seekMaster(t: number) {
		textTime = t;
		if (audio.trackFile) audio.seekTo(t);
		else if (previewPlaying) {
			// The silent preview runs off a wall clock, so a seek mid-run has to re-anchor it.
			noTrackAnchor = t;
			noTrackWallStart = performance.now() / 1000;
		}
	}

	function getMoshOptions() {
		return {
			moshMin: config.moshMin,
			moshMax: config.moshMax,
			moshStyle: config.moshStyle,
			randomizeOrder: true,
			moshAudioLink: config.moshAudioLink,
			moshAudioLinkStrength: config.moshAudioLinkStrength,
			moshLinkBand: linkBand.value,
			hasAudio: !!audio.trackFile && !!audio.audioContext,
		};
	}

	// Panel edits mutate in place, so the post-edit state is pushed once the burst settles.
	const panelBurst = new PanelBurstController({
		onEditStart: () => () => moshSession.pushEdit(effects),
	});
	const endPanelBurst = () => panelBurst.end();
	const panelBeforeEdit = (coalesceKey?: string) =>
		panelBurst.beforeEdit(coalesceKey);

	// The span handles are an edit like any other; see span-history.svelte.ts.
	const spanHistory = createSpanHistory(audio);
	$effect(() => spanHistory.trackChanged(currentTrackId));

	// Ctrl+Z lands on whichever stack was edited last, not the selected one. See
	// Editor.svelte and undo-router.ts.
	let segmentUndo = $state<UndoSource | undefined>(undefined);
	const undoSources = (): (UndoSource | undefined)[] => [
		spanHistory.undoSource,
		snapshotUndoSource(
			textHistory,
			() => $state.snapshot(textTimeline) as TextTimeline,
			setTextTimeline,
		),
		segmentUndo,
		{
			get undoSeq() {
				// A burst inside its coalescing window hasn't reached its stack yet, and is newest.
				return panelBurst.open ? PENDING_EDIT : moshSession.undoSeq;
			},
			get redoSeq() {
				return moshSession.redoSeq;
			},
			undo: () => moshSession.undoEdit(),
			redo: () => moshSession.redoEdit(),
		},
	];

	/** Random and smooth decide what is on themselves, so the switches would set
	 * something overwritten before it renders. */
	let panelRolledNote = $derived(
		config.moshMode === "random"
			? "Random mode rolls the switches, order and params every beat. Hide an effect to keep it out of the roll."
			: config.moshMode === "smooth"
				? "Smooth mode toggles the chain as the track runs, so the switches follow it. Hide an effect to keep it out of the drift."
				: null,
	);

	let recordFps = $state(60);
	/** The export's length, and the slideshow's own while it has no song. */
	let recordDuration = $state(30);
	const MAX_LENGTH = 10 * 3600;

	function setLength(length: number) {
		recordDuration = length;
		if (textTime > length) seekMaster(0);
	}

	/** This slideshow's export settings. One saved before they were its own reads
	 * what its song kept. */
	function restoreRenderSettings() {
		const songKey =
			untrack(() => initialConfig) && untrack(() => initialTrackId);
		const saved =
			loadRenderSettings(ownSessionKey) ??
			(songKey ? loadRenderSettings(`slideshow:${songKey}`) : null);
		if (saved?.fps) recordFps = saved.fps;
		if (saved?.duration) recordDuration = saved.duration;
		if (saved?.width && saved?.height) {
			resizeWidth = saved.width;
			resizeHeight = saved.height;
			sizeRestoredFromProject = true;
		}
	}
	restoreRenderSettings();

	$effect(() => {
		const fps = recordFps;
		const duration = recordDuration;
		const width = resizeWidth;
		const height = resizeHeight;
		if (!sessionKept) return;
		saveRenderSettings(ownSessionKey, {
			fps,
			duration,
			...(width > 0 && height > 0 ? { width, height } : {}),
		});
	});

	// Keyed to audio time, the same clock the beat driver runs on.
	let selectedTextClipId = $state<string | null>(null);
	let lyricsOpen = $state(false);
	let textTime = $state(0);
	const textHistory = createTextHistory();
	// A switch brings the next song's text in; undo mustn't put the last song's over it.
	let textHistoryTrack: string | null = null;
	$effect(() => {
		const id = currentTrackId;
		if (!id || id === textHistoryTrack) return;
		if (textHistoryTrack !== null) untrack(() => textHistory.reset());
		textHistoryTrack = id;
	});

	let textTimeline = $derived(config.text ?? EMPTY_TEXT_TIMELINE);
	let textDuration = $derived(
		audio.trackFile && audio.trackDuration > 0
			? audio.trackDuration
			: recordDuration,
	);
	/** The slideshow has text lanes only, but the stack order is the same one. */
	let layerOrder = $derived(combinedLayerOrder([], textTimeline.lanes));

	function reorderLayer(laneId: string, toIndex: number, coalesceKey?: string) {
		const moves = moveLayerTo(layerOrder, laneId, toIndex);
		if (!moves) return;
		pushTextHistory(coalesceKey);
		setTextTimeline({
			...textTimeline,
			lanes: applyLayerMoves(textTimeline.lanes, moves),
		});
	}

	let draggingLaneId = $state<string | null>(null);

	function startLayerDrag(laneId: string, e: PointerEvent) {
		startLayerRowDrag(e, laneId, {
			order: () => layerOrder,
			reorder: reorderLayer,
			setDragging: (id) => (draggingLaneId = id),
		});
	}
	let selectedTextClip = $derived(
		findTextClip(textTimeline, selectedTextClipId),
	);
	let selectedTextLane = $derived(
		findTextClipLane(textTimeline, selectedTextClipId),
	);

	// Same resolver the export builds, so an auto clip's rolls reproduce.
	const previewTextChains = createTextChainSource(getMoshOptions);

	function currentTextLayers() {
		return resolveTextLayersAt(
			textTimeline,
			textTime,
			previewTextChains,
			beatsAt(textTime),
			config.bpm,
		);
	}

	function beatsAt(t: number): number | null {
		if (config.bpm <= 0) return null;
		return ((t - config.beatOffset) * config.bpm) / 60;
	}

	function setTextTimeline(next: TextTimeline) {
		onConfigChange({ ...config, text: next });
	}

	function pushTextHistory(coalesceKey?: string) {
		textHistory.push(
			$state.snapshot(textTimeline) as TextTimeline,
			coalesceKey,
		);
	}

	function updateTextClip(next: TextClip) {
		setTextTimeline(replaceTextClip(textTimeline, next));
	}

	function updateTextLane(next: TextLane) {
		setTextTimeline(updateLane(textTimeline, next.id, () => next));
	}

	function toggleTextTimeline() {
		pushTextHistory();
		setTextTimeline(toggledTextTimeline(textTimeline, nextLayerZ(layerOrder)));
		if (!textTimeline.enabled) {
			selectedTextClipId = null;
			lyricsOpen = false;
		}
	}

	let lyricsSync = $derived<LyricsSyncProps | null>(
		textTimeline.enabled
			? {
					isPlaying: previewPlaying,
					spanStart: audio.spanStart,
					spanEnd: audio.spanEnd,
					getCurrentTime: () => textTime,
					onPlay: () => void startPreview(),
					onPause: stopPreview,
					onSeek: (t) => {
						textTime = t;
						if (audio.trackFile) audio.seekTo(t);
					},
					onApply: applyLyrics,
				}
			: null,
	);

	function applyLyrics(clips: TextClip[]) {
		if (clips.length === 0) return;
		pushTextHistory();
		setTextTimeline(applyLyricsToTimeline(textTimeline, clips));
		selectedTextClipId = clips[0].id;
	}
	const recordingState = createRecordingState();

	function exportTitle(): string | undefined {
		return ownProjectName(ownSessionKey, "slideshow") ?? audio.trackFile?.name;
	}

	async function startRecording() {
		if (
			!canvasEl ||
			!glRenderer ||
			recordingState.recording ||
			slides.length === 0
		)
			return;

		if (previewPlaying) stopPreview();
		// The record overlay lives outside the fullscreen element, so staying in it would hide it.
		previewFullscreen = false;
		// Generated slides may still be catching up with a size change.
		await sizeSync.settle();

		await recordingState.run(
			(signal) =>
				executeSlideshowRecording({
					title: exportTitle(),
					fps: recordFps,
					slides: [...slides],
					config,
					baseEffects: effects.map((e) => ({
						...e,
						values: { ...e.values },
						volumeLinks: e.volumeLinks
							? JSON.parse(JSON.stringify(e.volumeLinks))
							: undefined,
					})),
					audioFile: audio.trackFile,
					audioStart: audio.spanStart,
					audioEnd: audio.spanEnd,
					normalizeGain: audio.normalizeGain,
					noAudioDuration: recordDuration,
					canvas: canvasEl!,
					renderer: glRenderer!,
					outputWidth: resizeWidth > 0 ? resizeWidth : undefined,
					outputHeight: resizeHeight > 0 ? resizeHeight : undefined,
					moshOptions: getMoshOptions(),
					onProgress: (p) => {
						recordingState.recordProgress = p;
					},
					onFinalizing: () => {
						recordingState.recordFinalizing = true;
					},
					onNotice: (message) => showToast(message, "info", 8000),
					signal,
				}),
			{
				onError: (message) =>
					import("../../components/ui/toast.svelte").then(({ showToast }) =>
						showToast(message, "error"),
					),
				fallbackErrorMessage: "Recording failed.",
			},
		);

		if (canvasEl && glRenderer) {
			if (previewRenderSize) {
				glRenderer.resize(previewRenderSize.width, previewRenderSize.height);
			}
			glRenderer.render(effects, performance.now() / 1000, currentTextLayers());
		}
	}

	function cancelRecording() {
		recordingState.cancel();
	}

	let dragging = $state(false);

	function handleDroppedFiles(files: FileList | File[]) {
		const project = Array.from(files).find(
			(f) => projectFileModeOf(f.name) !== null,
		);
		if (project && onProjectFile) return onProjectFile(project);
		const first = withMediaType(files[0]);
		if (first.type.startsWith("audio/")) {
			clearTrack();
			audio.trackFile = first;
		} else {
			addFiles(files);
		}
	}

	/** The timeline's shared axis, once mounted: the C shortcut fires from the window. */
	let timelineAxis = $state<TimelineStackState | undefined>(undefined);

	/** The frame on screen as a PNG, re-rendered at the output size; effects at time 0, as the editor saves. */
	function saveFrame() {
		const canvas = canvasEl;
		const r = glRenderer;
		if (!canvas || !r || recordingState.recording) return;
		if (slides.length === 0) {
			showToast("Add images before saving a frame", "info");
			return;
		}
		const shown =
			previewPlaying && previewEffects.length > 0 ? previewEffects : effects;
		const prevW = canvas.width;
		const prevH = canvas.height;
		const w = resizeWidth || prevW;
		const h = resizeHeight || prevH;
		const needsResize = w !== prevW || h !== prevH;
		const draw = () => {
			r.setBeat(beatsAt(textTime), config.bpm / 60);
			r.render(shown, 0, currentTextLayers());
		};
		if (needsResize) r.resize(w, h);
		draw();
		canvas.toBlob((blob) => {
			if (needsResize) {
				r.resize(prevW, prevH);
				draw();
			}
			if (blob) downloadBlob(blob, "png", exportTitle());
		}, "image/png");
	}

	/** Save the slideshow as a `.openmosh` file: its slides, song, settings and fonts,
	 * as they are on screen. */
	async function saveProjectFile() {
		const { downloadProjectFile } = await import("../../project-file/export");
		await downloadProjectFile(ownSessionKey, {
			live: {
				mode: "slideshow",
				entry: null,
				state: { config: sessionConfig() },
				trackId: currentTrackId,
				media: slides.map((s) => ({
					id: stableSourceId(s.file),
					file: s.file,
				})),
				render: loadRenderSettings(ownSessionKey),
			},
		});
	}

	function handleKeydown(e: KeyboardEvent) {
		// A dialog, the lightbox or a recording has the keyboard.
		if (isModalKeyboardOpen()) return;

		const mod = e.ctrlKey || e.metaKey;
		const key = e.key.toLowerCase();

		// Undo/redo reach the app even while a dropdown holds focus; only a text field owns it.
		if (mod && (key === "y" || (key === "z" && e.shiftKey))) {
			if (isTextEntryTarget(e.target)) return;
			e.preventDefault();
			redoLatest(undoSources());
			return;
		}
		if (mod && key === "z") {
			if (isTextEntryTarget(e.target)) return;
			e.preventDefault();
			undoLatest(undoSources());
			return;
		}
		if (mod && key === "s" && e.shiftKey) {
			e.preventDefault();
			void saveProjectFile();
			return;
		}
		if (mod && key === "s" && !e.shiftKey) {
			e.preventDefault();
			saveFrame();
			return;
		}
		// Leave every other modifier combo (copy, paste…) to the browser.
		if (mod) return;

		// Space is the transport whatever holds focus, or a focused dropdown would swallow it.
		if (e.code === "Space") {
			if (isTextEntryTarget(e.target)) return;
			e.preventDefault();
			togglePreview();
			return;
		}

		// Bare keys belong to whichever control has focus, if any.
		if (isInteractiveTarget(e.target)) return;

		if (e.key === "?") {
			e.preventDefault();
			shortcutsModal.open = true;
		} else if (e.code === "Escape" && previewPlaying) {
			e.preventDefault();
			stopPreview();
		} else if (e.key === "ArrowRight") {
			e.preventDefault();
			moshSession.forward();
		} else if (e.key === "ArrowLeft") {
			e.preventDefault();
			moshSession.back();
		} else if (key === "f" && !e.altKey && !e.shiftKey) {
			e.preventDefault();
			toggleFullscreen();
		} else if (key === "c" && !e.altKey && !e.shiftKey) {
			e.preventDefault();
			if (timelineAxis)
				timelineAxis.followPlayhead = !timelineAxis.followPlayhead;
		} else if (key === "d" && !e.altKey && !e.shiftKey) {
			e.preventDefault();
			timelineAxis?.markStartHere();
		} else if (key === COMPARE_KEY && !e.altKey && !e.shiftKey) {
			e.preventDefault();
			compareView.on = true;
		} else if (key === "s" && !e.altKey && !e.shiftKey) {
			e.preventDefault();
			if (!timelineAxis) return;
			// No lane touched yet, or the last one is gone: cut the beat lane.
			if (!timelineAxis.activeLaneSplitAt)
				timelineAxis.markLaneUsed(BEAT_LANE_ID);
			timelineAxis.activeLaneSplitAt?.(timelineAxis.currentTime);
		} else if (e.key === "+" || e.key === "=") {
			// "=" as well as "+": on most layouts the latter needs Shift.
			e.preventDefault();
			timelineAxis?.vp.zoomStep(true);
		} else if (e.key === "-" || e.key === "_") {
			e.preventDefault();
			timelineAxis?.vp.zoomStep(false);
		} else if (e.key === "\\") {
			e.preventDefault();
			timelineAxis?.frameSelection();
		} else if (
			(e.key === "ArrowUp" || e.key === "ArrowDown") &&
			!e.altKey &&
			!e.shiftKey
		) {
			e.preventDefault();
			timelineAxis?.jumpEdit(e.key === "ArrowUp" ? -1 : 1);
		} else if (e.key === "Home" || e.key === "End") {
			e.preventDefault();
			timelineAxis?.seekStatic(
				e.key === "Home" ? 0 : timelineAxis.trackDuration,
			);
		}
	}
</script>

<svelte:window
	onkeydown={handleKeydown}
	onpaste={(e) => {
		// Pasted the way a drop lands: images and videos join the slides, a song sets the track.
		const files = pastedFiles(e);
		if (files.length > 0) handleDroppedFiles(files);
	}}
	onpointerdown={() => audio.audioContext?.resume()}
/>

{#if audio.trackObjectUrl}
	<audio
		bind:this={audioEl}
		src={audio.trackObjectUrl}
		onloadedmetadata={() => audio.onAudioLoadedMetadata()}
		onerror={() => showToast("Could not load this audio track", "error")}
		ontimeupdate={() => audio.onAudioTimeUpdate()}
		onended={() => audio.onAudioEnded()}
		onplay={() => {
			audio.audioPlaying = true;
			if (!previewPlaying) startPreview();
		}}
		onpause={() => {
			audio.audioPlaying = false;
			if (previewPlaying) stopPreview();
		}}
		hidden
	></audio>
{/if}

<input
	bind:this={trackInput}
	type="file"
	accept="audio/*"
	onchange={onTrackInputChange}
	hidden
/>

<div
	class="editor"
	class:drag-over={dragging}
	{@attach fileDrop({
		onDraggingChange: (d) => (dragging = d),
		onDrop: handleDroppedFiles,
	})}
>
	<TrackLibrary
		activeTrackName={audio.trackFile?.name ?? null}
		activeTrackId={currentTrackId}
		onLoadTrack={onLibraryLoadTrack}
		onUnloadTrack={clearTrack}
		onPlay={() => startPreview()}
		onPause={stopPreview}
		mainPlaying={audio.audioPlaying}
		pendingTrack={audio.trackFile}
		onNormalizeChange={(gain) => audio.setNormalizeGain(gain)}
		onAutoAdded={adoptLibraryTrack}
		openKey={ownSessionKey}
		projectMode="slideshow"
		activeProjectKey={ownSessionKey}
		onOpenProject={onOpenProject ? openOtherProject : undefined}
	/>
	<div class="main-area">
		<SlideshowTopBar
			{activeView}
			slideCount={slides.length}
			onViewChange={(view) => {
				activeView = view;
				if (view === "grid" && previewPlaying) stopPreview();
			}}
			onShuffle={shuffleSlides}
			onAdd={() => slideInput?.click()}
			onGenerate={() => (generateOpen = true)}
			onSnap={() => (webcamOpen = true)}
			onClear={() => (showClearSlidesConfirm = true)}
			onExit={onExit ? handleExit : undefined}
		>
			{#snippet status()}
				<SaveIndicator state={saves.state} lastSavedAt={saves.lastSavedAt}>
					{#snippet action()}
						<button
							class="save-file-btn"
							title={`Save the slideshow as a file you can keep or share (${modKey}+Shift+S)`}
							aria-label="Save project file"
							onclick={saveProjectFile}
						>
							<FolderDown size={14} />
						</button>
					{/snippet}
				</SaveIndicator>
			{/snippet}
		</SlideshowTopBar>
		<input
			bind:this={slideInput}
			type="file"
			accept="image/*,video/*"
			multiple
			hidden
			onchange={(e) => {
				const picked = Array.from(e.currentTarget.files ?? []);
				if (picked.length > 0) void addFiles(picked);
				e.currentTarget.value = "";
			}}
		/>

		{#if activeView === "grid"}
			<SlideshowGridView
				{slides}
				onAddFiles={(files) => addFiles(files)}
				onGenerate={() => (generateOpen = true)}
				onSnap={() => (webcamOpen = true)}
				onRemoveSlide={removeSlide}
				onReorderSlides={reorderSlides}
				onProxyAction={(id, action) => {
					if (action === "retry") retrySlideProxy(id);
					else setSlideProxyEnabled(id, action === "enable");
				}}
			/>
		{/if}
		{#snippet noSlidesOverlay()}
			<EmptyMediaState
				card
				text="This slideshow has no media. Add images or videos and the preview has something to show."
				hint="or drop files anywhere"
				recordLabel="Snap"
				onAdd={() => slideInput?.click()}
				onGenerate={() => (generateOpen = true)}
				onRecord={() => (webcamOpen = true)}
			/>
		{/snippet}

		<div
			class="preview-area"
			class:hidden={activeView === "grid"}
			bind:this={previewArea}
		>
			<GlCanvas
				overlay={slides.length === 0 ? noSlidesOverlay : undefined}
				imageSrc={previewImageSrc}
				effects={previewPlaying && previewEffects.length > 0
					? previewEffects
					: effects}
				canvasWidth={resizeWidth || undefined}
				canvasHeight={resizeHeight || undefined}
				bind:canvasEl
				bind:glRenderer
				bind:naturalWidth
				bind:naturalHeight
				fps={currentFps}
				showFps={uiPrefs.showFps}
				freezeAnimation={!previewPlaying}
				suspended={recordingState.recording}
				externallyDriven
				{warmCanvas}
				{warmRenderer}
				{sourceFit}
				bind:fullscreen={previewFullscreen}
			/>
		</div>

		<SlideshowActionBar
			{previewPlaying}
			slidesEmpty={slides.length === 0}
			trackFile={audio.trackFile}
			bind:resizeWidth
			bind:resizeHeight
			{naturalWidth}
			{naturalHeight}
			recording={recordingState.recording}
			{recordFps}
			recordDuration={audio.trackFile && audio.trackDuration > 0
				? audio.spanEnd - audio.spanStart
				: recordDuration}
			textEnabled={textTimeline.enabled}
			onToggleText={toggleTextTimeline}
			onTogglePreview={togglePreview}
			onStartRecording={startRecording}
			bind:sourceFit
			fullscreen={previewFullscreen}
			onToggleFullscreen={toggleFullscreen}
			onRecordFpsChange={(fps) => (recordFps = fps)}
		/>

		<RecordOverlay
			recording={recordingState.recording}
			recordProgress={recordingState.recordProgress}
			recordFinalizing={recordingState.recordFinalizing}
			onCancel={cancelRecording}
		/>

		<TimelineStack
			bind:axis={timelineAxis}
			onUndo={() => undoLatest(undoSources())}
			selectionBar={false}
			trackDuration={textDuration}
			currentTime={textTime}
			isPlaying={previewPlaying}
			onTogglePlay={() => (previewPlaying ? stopPreview() : startPreview())}
			onSeek={seekMaster}
			bpm={config.bpm}
			beatOffset={config.beatOffset}
			spanStart={audio.spanStart}
			loopEnabled={audio.loopAudio}
			onToggleLoop={audio.trackFile ? toggleLoop : null}
		>
			{#snippet toolbar()}
				{#if !audio.trackFile}
					<div class="tl-tool-sep"></div>
					<span
						class="tl-tool-label"
						title="How long the slideshow runs. Add a song and the song sets it."
					>
						Length
					</span>
					<NumberField
						value={recordDuration}
						min={1}
						max={MAX_LENGTH}
						step={1}
						fineStep={0.1}
						allowEmpty={false}
						unit="duration"
						upTitle="Longer (shift for a tenth of a second)"
						downTitle="Shorter (shift for a tenth of a second)"
						commitOnBlur
						onChange={setLength}
					/>
				{/if}
				{#if textTimeline.enabled}
					<div class="tl-tool-sep"></div>
					<span class="tl-tool-label">Text</span>
					<button
						class="tl-tool-btn"
						title="Add a text lane"
						onclick={addTextLane}
					>
						<Plus size={12} /> Lane
					</button>
					{#if lyricsSync}
						<button
							class="tl-tool-btn"
							class:active={lyricsOpen}
							title="Sync lyrics to the song: paste them, then press Space as it plays"
							onclick={() => (lyricsOpen = true)}
						>
							<MicVocal size={12} /> Lyrics
						</button>
					{/if}
				{/if}
			{/snippet}
			<!-- Read bottom to top, the way a frame is built: the track at the foot is
			     the input, the beat segments above it drive the chain. -->
			<div class="tl-layers">
				{#if textTimeline.enabled}
					<TextTimelineLane
						timeline={textTimeline}
						{layerOrder}
						{draggingLaneId}
						onLaneDragStart={startLayerDrag}
						bind:selectedClipId={selectedTextClipId}
						onChange={setTextTimeline}
						onBeforeEdit={pushTextHistory}
						{lyricsSync}
						bind:lyricsOpen
					/>
				{/if}
			</div>
			{#if !audio.trackFile || audio.trackDuration > 0}
				<!-- Each song's cuts keep their own undo stack. -->
				{#key currentTrackId}
					<TimelineSegments
						{config}
						{onConfigChange}
						bind:selectedSegmentId
						bind:undoSource={segmentUndo}
						onSeek={seekMaster}
						durationKnown={!audio.trackFile ||
							audio.durationFile === audio.trackFile}
					/>
				{/key}
			{/if}
			{#if audio.trackFile && audio.trackDuration > 0}
				<AudioTimeline
					layout="lane"
					label="AUD"
					waveformPeaks={trackPeaks}
					trackDuration={audio.trackDuration}
					trackCurrentTime={audio.trackCurrentTime}
					spanStart={audio.spanStart}
					spanEnd={audio.spanEnd}
					isPlaying={previewPlaying}
					outputVolume={audio.outputVolume}
					onPlay={() => startPreview()}
					onPause={stopPreview}
					onSeek={seekMaster}
					onSpanCommit={spanHistory.push}
					onSpanStartChange={(t) => (audio.spanStart = t)}
					onSpanEndChange={(t) => (audio.spanEnd = t)}
					onVolumeChange={(v) => audio.setOutputVolume(v)}
				/>
			{/if}
		</TimelineStack>
		{#if !audio.trackFile}
			<TrackAddBar
				onOpenPicker={openTrackPicker}
				hintText="Add music to sync transitions to the beat"
			/>
		{/if}
	</div>

	{#snippet textPanel(section: "clip" | "chain")}
		<TextClipPanel
			lane={selectedTextLane}
			clip={selectedTextClip}
			onLaneChange={updateTextLane}
			onClipChange={updateTextClip}
			onBeforeEdit={pushTextHistory}
			onClose={() => (selectedTextClipId = null)}
			hasTrack={!!audio.trackFile}
			beatSync={config.bpm > 0}
			spectrumData={audio.spectrumData}
			response={DEFAULT_AUDIO_RESPONSE}
			{section}
			bpm={config.bpm}
		/>
	{/snippet}

	<MobileSheet
		topPanel={selectedTextClip ? textPanel : undefined}
		topPanelLabel="Text clip"
	>
		{#snippet settings()}
			<SlideshowConfigPanel
				{config}
				{bpmDetecting}
				hasTrack={!!audio.trackFile}
				onDetectBpm={runBpmDetection}
				{onConfigChange}
				trackCurrentTime={textTime}
				songTime={() => (previewPlaying ? textTime : null)}
			/>
		{/snippet}
		{#snippet effectsPanel()}
			<EffectsPanel
				headless
				bind:effects
				hasTrack={!!audio.trackFile}
				beatSync={config.bpm > 0}
				spectrumData={audio.spectrumData}
				rolledNote={panelRolledNote}
				rolledChain={config.moshMode === "random"}
				rolledScope="moshable"
				onVolumeLinkChange={(index, paramKey, link) => {
					panelBeforeEdit(`link:${index}:${paramKey}`);
					effects = setVolumeLink(effects, index, paramKey, link);
				}}
				onBeforeUserEdit={panelBeforeEdit}
				onEffectsReplaced={endPanelBurst}
			/>
		{/snippet}
	</MobileSheet>

	{#if dragging}
		<div class="drop-overlay">
			<span>Drop to add images or replace audio</span>
		</div>
	{/if}

	{#if showClearSlidesConfirm}
		<ConfirmDialog
			title="Clear all images?"
			message="Every image and video is removed from this slideshow. The files stay where they came from."
			confirmLabel="Clear images"
			cancelLabel="Cancel"
			danger
			onConfirm={clearSlides}
			onCancel={() => (showClearSlidesConfirm = false)}
		/>
	{/if}

	{#if webcamOpen}
		{#await loadWebcamPanel() then WebcamPanel}
			<WebcamPanel
				mode="burst"
				onTransport={burstTransport}
				beatAt={burstBeat}
				onSnaps={(files) => void addFiles(files)}
				onClose={() => (webcamOpen = false)}
			/>
		{:catch}
			<LoadFailed onclose={() => (webcamOpen = false)} />
		{/await}
	{/if}

	{#if generateOpen}
		{#await loadGeneratePanel() then GeneratePanel}
			<GeneratePanel
				single={false}
				size={resizeWidth > 0 && resizeHeight > 0
					? { width: resizeWidth, height: resizeHeight }
					: null}
				onUse={(files) => {
					generateOpen = false;
					addFiles(files);
				}}
				onClose={() => (generateOpen = false)}
			/>
		{:catch}
			<LoadFailed onclose={() => (generateOpen = false)} />
		{/await}
	{/if}
</div>

<style>
	/* The lane renders straight into this (display:contents), so gap and order live here. */
	.tl-layers {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.editor {
		display: flex;
		height: 100%;
		overflow: hidden;
	}

	.main-area {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
		overflow: hidden;
	}

	.preview-area {
		flex: 1;
		min-height: 0;
		display: flex;
		align-items: stretch;
		justify-content: center;
		overflow: hidden;
		background: #0a0a0a;
	}

	.preview-area.hidden {
		display: none;
	}

	.editor {
		position: relative;
	}

	.editor.drag-over::before {
		content: "";
		position: absolute;
		inset: 0;
		z-index: 99;
		border: 2px dashed var(--text-3);
		border-radius: 8px;
		pointer-events: none;
	}

	.drop-overlay {
		position: absolute;
		inset: 0;
		z-index: 100;
		display: flex;
		align-items: center;
		justify-content: center;
		background: rgba(0, 0, 0, 0.6);
		pointer-events: none;
	}

	.drop-overlay span {
		font-size: 1.2rem;
		font-weight: 600;
		color: var(--text);
		letter-spacing: 0.04em;
	}

	@media (max-width: 800px) {
		.main-area {
			padding-bottom: 44px;
		}
	}

	.save-file-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 24px;
		height: 24px;
		flex-shrink: 0;
		padding: 0;
		border: 1px solid transparent;
		border-radius: var(--r-1);
		background: none;
		color: var(--text-3);
		cursor: pointer;
		transition:
			color var(--t-fast),
			border-color var(--t-fast);
	}

	.save-file-btn:hover:not(:disabled) {
		color: var(--text);
		border-color: var(--line-hover);
	}

	.save-file-btn:disabled {
		opacity: 0.4;
		cursor: default;
	}
</style>
