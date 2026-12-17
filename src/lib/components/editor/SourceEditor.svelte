<script module lang="ts">
	let loopPreference = true;
</script>

<script lang="ts">
	import { backdropClose } from "../../actions/backdrop-close";
	import {
		createStroke,
		DEFAULT_BRUSH_SOFTNESS,
		maskDab,
	} from "../../brush/soft-dab";
	import { modalDialog } from "../../actions/modal-dialog";
	import { modKey } from "../../input-device";
	import Checkbox from "../ui/Checkbox.svelte";
	import {
		Crop,
		Eraser,
		Move,
		Wand,
		Pause,
		Pipette,
		Play,
		Redo2,
		Repeat,
		RotateCcw,
		Undo2,
		X,
	} from "lucide-svelte";
	import { untrack } from "svelte";
	import { hexToVec3, rgbToHex } from "../../color";
	import { KEY_RANGE_MAX, KEY_SOFTNESS_MAX } from "../../color-key";
	import { formatTime } from "../../audio/audio-utils";
	import { createSnapshotHistory } from "../../timeline/snapshot-history.svelte";
	import {
		createChromaKey,
		createKeyPoint,
		DEFAULT_KEY_POINT,
		DEFAULT_STILL_CUT,
		IMAGE_STILL_CUT,
		IMAGE_STILL_RANGE_MAX,
		IMAGE_STILL_SOFTNESS_MAX,
		FULL_CROP,
		IDENTITY_MASK_TRANSFORM,
		isDefaultKeyPoints,
		isFullCrop,
		KEY_NEAR,
		clampCrop,
		MASK_MAX,
		MAX_KEY_POINTS,
		putKeyframe,
		removeKeyframe,
		sampleSourceEdit,
		sourceSpan,
		sourceSpeed,
		SPEED_MAX,
		SPEED_MIN,
		STILL_CLEAN_MAX,
		STILL_RANGE_MAX,
		STILL_SOFTNESS_MAX,
		type AnimatedKey,
		type ChromaKey,
		type CropRect,
		type KeyColor,
		type Keyframe,
		type KeyPoint,
		type KeyTune,
		type MaskKey,
		type MaskTransform,
		type SourceEdit,
		type SourceEditAnim,
		type SourceSpan,
		type StillCut,
	} from "../../media";
	import { edgePlate } from "../../media/edge-plate";
	import { readPlateFrames } from "../../media/plate-frames";
	import {
		buildPlate,
		plateDab,
		plateSize,
		strokeTarget,
	} from "../../media/still-plate";
	import {
		maskShift,
		maskToSdf,
		sdfCoverage,
		type MaskField,
	} from "../../media/mask-sdf";
	import {
		cropCursor as cropCursorFor,
		dragCrop,
		edgesAt,
		grabTolerance,
		insideCrop,
		startCropDrag,
		type CropDrag,
	} from "../../media/crop-drag";
	import type { SequenceSource } from "../../editor/sequence-sources.svelte";
	import { SourceEditPreview } from "../../gl/source-edit-preview";
	import { SlideVideoSampler } from "../../slideshow/video-sampler";
	import ColorPicker from "../ui/ColorPicker.svelte";
	import { probeSource } from "../../color-probe/probe.svelte";
	import RangeSlider from "../ui/RangeSlider.svelte";
	import { percent, percentOf, speedFactor } from "../../value-field";
	import SourceKeyframes, { type KeyTrackView } from "./SourceKeyframes.svelte";
	import SourceTrim from "./SourceTrim.svelte";
	import KeyPicker, {
		type PickerKey,
		type PickerPatch,
	} from "./KeyPicker.svelte";
	import type { MaskBox } from "./mask-tools";

	interface Props {
		/** The media being edited; the edit belongs to it, not to a layer. */
		source: SequenceSource;
		edit: SourceEdit;
		onChange: (edit: SourceEdit) => void;
		onClose: () => void;
	}

	let { source, edit, onChange, onClose }: Props = $props();

	/** Long edge of the grid the pointer, brush and erase mask work in. The picture
	 * itself is keyed on the GPU at full resolution. */
	const PREVIEW_MAX = 640;

	/** Undo for the dialog's own edits; every tool writes through `onChange`. */
	const history = createSnapshotHistory<SourceEdit>();

	/** Snapshot the edit as it stands, before whatever is about to change it. */
	function beforeEdit(coalesceKey?: string) {
		history.push(edit, coalesceKey);
	}

	function undo() {
		const prev = history.undo(edit);
		if (prev) onChange(prev);
	}

	function redo() {
		const next = history.redo(edit);
		if (next) onChange(next);
	}

	/** Which tool the preview's pointer belongs to. Only one can own a drag. */
	type Tool = "key" | "crop" | "erase" | "motion";
	let tool = $state<Tool>("key");
	/** The track each tool animates, for shortcuts that act on "this" track. */
	const TOOL_TRACK: Partial<Record<Tool, TrackId>> = {
		key: "key",
		crop: "crop",
		erase: "mask",
	};

	const TOOLS: { value: Tool; label: string; hint: string }[] = [
		{
			value: "key",
			label: "Key",
			hint: "Click a color to remove it, dragging outward to set its range. Drag a dot to move it, or the ring around it to change its range",
		},
		{
			value: "crop",
			label: "Crop",
			hint: "Drag a rectangle to keep. Drag an edge or corner to resize it, inside it to move it",
		},
		{
			value: "erase",
			label: "Erase",
			hint: "Paint over what should go; Alt paints it back. With the Erase track on, each key holds the shape painted at it — and Shift-drag or Shape X/Y moves that shape",
		},
		{
			value: "motion",
			label: "Motion",
			hint: "Keeps what moves and removes the background that stays put, learned from the whole clip. Where it gets something wrong, paint over it with the brush below: a stroke fixes every frame",
		},
	];
	/** An image has no motion to go by, so its background is guessed from its edges. */
	const IMAGE_MOTION = {
		label: "Cutout",
		hint: "Removes the background, guessed from the colors along the image's edges. Where it guesses wrong, paint over it with the brush below.",
	};
	let isImage = $derived(source.kind === "image");
	let tools = $derived(
		TOOLS.map((t) =>
			t.value === "motion" && isImage ? { ...t, ...IMAGE_MOTION } : t,
		),
	);

	/** Brush width as a share of the preview's long edge. */
	const BRUSH_DEFAULT = 0.12;
	let brush = $state(BRUSH_DEFAULT);
	let softness = $state(DEFAULT_BRUSH_SOFTNESS);
	/** Alt, or the toggle: paint coverage back instead of taking it away. */
	let restoring = $state(false);
	let canvasEl = $state<HTMLCanvasElement | undefined>(undefined);
	let loadError = $state<string | null>(null);
	/** True once the media is decoded and its first frame is on the canvas. */
	let ready = $state(false);
	/** The media's own pixels, for the head's readout. */
	let mediaSize = $state<{ w: number; h: number } | null>(null);

	// A duration of 0 covers both "still an image" and "not loaded yet".
	let duration = $state(0);
	let currentTime = $state(0);
	let playing = $state(false);
	/** Wrap at the end instead of stopping; remembered across openings. */
	let loop = $state(loopPreference);

	/** The edit as it stands under the playhead; everything on screen reads from here. */
	let live = $derived(sampleSourceEdit(edit, currentTime));
	let key = $derived(live.chromaKey);
	let crop = $derived(live.crop ?? FULL_CROP);
	let maskXform = $derived(live.maskTransform ?? IDENTITY_MASK_TRANSFORM);

	/** The pointer and mask grid: the source's aspect, at most PREVIEW_MAX long. */
	let raw: { width: number; height: number } | null = null;
	/** The grid's size, mirrored into state for the fit below. */
	let rawW = $state(0);
	let rawH = $state(0);
	/** The transport: a video's clock and scrubbing. Its pixels are not what is shown. */
	let media: HTMLImageElement | HTMLVideoElement | null = null;
	/** The decoder the editor's preview uses, so the dialog keys the same frames. */
	let sampler: SlideVideoSampler | null = null;
	/** The key and erase, drawn by the renderer's own shader. */
	let preview: SourceEditPreview | null = null;

	// A track is on when it holds at least one key; only videos have anywhere to put one.
	type TrackId = "crop" | "key" | "mask";

	let anim = $derived(edit.anim);
	let cropKeys = $derived(anim?.crop);
	let keyKeys = $derived(anim?.key);
	let maskKeys = $derived(anim?.mask);
	let animatable = $derived(duration > 0);

	let trackViews = $derived<KeyTrackView[]>([
		{
			id: "crop",
			label: "Crop",
			on: !!cropKeys?.length,
			keys: cropKeys?.map((k) => k.t) ?? [],
		},
		{
			id: "key",
			label: "Key",
			on: !!keyKeys?.length,
			keys: keyKeys?.map((k) => k.t) ?? [],
			blocked: key.enabled ? null : "Switch the key on before animating it",
		},
		{
			id: "mask",
			label: "Erase",
			on: !!maskKeys?.length,
			keys: maskKeys?.map((k) => k.t) ?? [],
			blocked: live.mask
				? null
				: "Erase something first — a key holds the shape you painted and where it sits",
		},
	]);

	function trackOn(id: TrackId): boolean {
		return !!edit.anim?.[id]?.length;
	}

	/** The stored edit with one track replaced. An empty track is dropped. */
	function withTrack(
		base: SourceEdit,
		id: TrackId,
		keys: Keyframe<unknown>[],
	): SourceEdit {
		const next: SourceEditAnim = { ...base.anim };
		if (keys.length === 0) delete next[id];
		else (next as Record<string, unknown>)[id] = keys;
		const empty = !next.crop?.length && !next.key?.length && !next.mask?.length;
		const out = { ...base, anim: empty ? undefined : next };
		if (empty) delete out.anim;
		return out;
	}

	/** The animated part of the key: what it is on/off is not a keyable thing. */
	function animatedKey(k: ChromaKey): AnimatedKey {
		return {
			points: k.points.map((p) => createKeyPoint(p)),
		};
	}

	/** The value each track would write for the moment on screen. */
	function valueNow(id: TrackId): CropRect | AnimatedKey | MaskKey {
		if (id === "crop") return { ...crop };
		if (id === "key") return animatedKey(key);
		// The shape goes into the key with its position.
		return { ...maskXform, mask: live.mask };
	}

	function addKey(id: TrackId, base: SourceEdit = edit, value = valueNow(id)) {
		const keys = putKeyframe(
			(base.anim?.[id] ?? []) as Keyframe<unknown>[],
			keyTime(),
			value,
		);
		onChange(withTrack(base, id, keys));
	}

	/** The key under the playhead, if one is close enough to count. */
	function keyHere(id: TrackId): Keyframe<unknown> | null {
		let best: Keyframe<unknown> | null = null;
		for (const k of (edit.anim?.[id] ?? []) as Keyframe<unknown>[]) {
			const d = Math.abs(k.t - currentTime);
			if (d > KEY_NEAR) continue;
			if (!best || d < Math.abs(best.t - currentTime)) best = k;
		}
		return best;
	}

	function removeKey(id: TrackId) {
		const keys = removeKeyframe(
			(edit.anim?.[id] ?? []) as Keyframe<unknown>[],
			keyHere(id)?.t ?? currentTime,
		);
		// Dropping the last key leaves its value as the static one.
		onChange(withTrack(keys.length === 0 ? flatten(id) : edit, id, keys));
	}

	/** The edit with this track's value under the playhead written back as the static one. */
	function flatten(id: TrackId): SourceEdit {
		if (id === "crop") return { ...edit, crop: { ...crop } };
		if (id === "key") return { ...edit, chromaKey: { ...key } };
		// The shape under the playhead becomes the static one; its offset is not kept.
		return { ...edit, mask: live.mask };
	}

	function toggleTrack(id: TrackId) {
		beforeEdit();
		if (trackOn(id)) onChange(withTrack(flatten(id), id, []));
		else addKey(id);
	}

	function setKey<K extends keyof ChromaKey>(
		prop: K,
		value: ChromaKey[K],
		coalesceKey?: string,
	) {
		beforeEdit(coalesceKey);
		const chromaKey = { ...key, [prop]: value };
		const next = { ...edit, chromaKey };
		// `enabled` is never keyed, so it writes straight through to the stored edit.
		if (trackOn("key") && prop !== "enabled") {
			addKey("key", next, animatedKey(chromaKey));
		} else {
			onChange(next);
		}
	}

	/** The point the colour, position and reach controls act on. */
	let selectedPoint = $state(0);
	let pointIndex = $derived(Math.min(selectedPoint, key.points.length - 1));
	let point = $derived(key.points[pointIndex] ?? DEFAULT_KEY_POINT);
	/** The point whose swatch is hovered: the preview cuts with it alone. */
	let soloPoint = $state(-1);

	/** Picking switches the key on. Colour, position and tolerances are keyed values. */
	function setPoint(
		i: number,
		patch: Partial<Omit<KeyPoint, "connected" | "on">>,
		coalesceKey?: string,
	) {
		beforeEdit(coalesceKey);
		const points = key.points.map((p, j) =>
			j === i ? createKeyPoint({ ...p, ...patch }) : p,
		);
		const chromaKey = { ...key, enabled: true, points };
		const next = { ...edit, chromaKey };
		if (trackOn("key")) addKey("key", next, animatedKey(chromaKey));
		else onChange(next);
	}

	/** One of the selected point's tolerances; a slider drag is one undo entry. */
	function setTune(prop: keyof KeyTune, value: number, dragging = false) {
		const i = pointIndex;
		setPoint(i, { [prop]: value }, dragging ? `key-${prop}-${i}` : undefined);
	}

	/** A change to which points exist or how they reach: the same on every key, or
	 * keys with different point counts would stop interpolating. */
	function reshapePoints(
		fn: (points: KeyPoint[]) => KeyPoint[],
		enable = false,
		coalesceKey?: string,
	) {
		beforeEdit(coalesceKey);
		const keys = edit.anim?.key?.map((k) => ({
			...k,
			v: { ...k.v, points: fn(k.v.points) },
		}));
		const chromaKey = {
			...edit.chromaKey,
			enabled: enable || edit.chromaKey.enabled,
			points: fn(edit.chromaKey.points),
		};
		const base = { ...edit, chromaKey };
		onChange(keys ? withTrack(base, "key", keys) : base);
	}

	function removePoint(i: number) {
		if (key.points.length <= 1) return;
		reshapePoints((points) => points.filter((_, j) => j !== i));
		if (selectedPoint >= i && selectedPoint > 0) selectedPoint--;
	}

	/** Reach and on/off: the same on every key, like the points themselves. */
	/** Delete from the picker: the last point takes the key back to where it started. */
	function deletePoint(i: number) {
		soloPoint = -1;
		if (key.points.length > 1) removePoint(i);
		else resetTool("key");
	}

	function setPointFlag(patch: Pick<Partial<KeyPoint>, "connected" | "on">) {
		const i = pointIndex;
		reshapePoints((points) =>
			points.map((p, j) => (j === i ? { ...p, ...patch } : p)),
		);
	}

	/** Where the mask sits under the playhead; always a key. */
	function setMaskTransform(xf: MaskTransform) {
		// Carrying the shape through: moving a mask must not drop the key's painting.
		addKey("mask", edit, { ...xf, mask: live.mask });
	}

	let proxyVideoUrl: string | null = null;

	$effect(() => {
		const src = source;
		let cancelled = false;
		loadError = null;
		ready = false;
		// Another source's edits are not this one's to step back through.
		history.reset();
		load(src)
			.then((opened) => {
				if (cancelled) {
					opened?.dispose();
					return;
				}
				sampler = opened;
				// The canvas mounts with this; its effect shows the first frame.
				ready = true;
			})
			.catch(() => {
				if (!cancelled) loadError = "Could not read this media.";
			});
		return () => {
			cancelled = true;
			playing = false;
			if (paintRaf) {
				cancelAnimationFrame(paintRaf);
				paintRaf = 0;
			}
			buildAbort?.abort();
			if (media && "pause" in media) media.pause();
			media = null;
			if (proxyVideoUrl) {
				URL.revokeObjectURL(proxyVideoUrl);
				proxyVideoUrl = null;
			}
			sampler?.dispose();
			sampler = null;
		};
	});

	/** Opens the transport, and for a video the decoder the editor's preview reads:
	 * the proxy when there is one, as the preview does. */
	async function load(src: SequenceSource): Promise<SlideVideoSampler | null> {
		let url = src.objectUrl;
		if (src.kind === "video" && src.proxyFile) {
			if (proxyVideoUrl) URL.revokeObjectURL(proxyVideoUrl);
			proxyVideoUrl = URL.createObjectURL(src.proxyFile);
			url = proxyVideoUrl;
		}
		const el =
			src.kind === "video" ? await videoElement(url) : await imageElement(url);
		const elW = "videoWidth" in el ? el.videoWidth : el.naturalWidth;
		const elH = "videoHeight" in el ? el.videoHeight : el.naturalHeight;
		const w = (src.kind === "video" && src.width) || elW;
		const h = (src.kind === "video" && src.height) || elH;
		if (!w || !h) throw new Error("no dimensions");
		// Null falls back to the element's own frames; the preview couldn't decode it either.
		const opened =
			src.kind === "video"
				? await SlideVideoSampler.create(src.proxyFile ?? src.file)
				: null;
		media = el;
		mediaSize = { w, h };
		duration =
			"duration" in el && Number.isFinite(el.duration) ? el.duration : 0;
		currentTime = "currentTime" in el ? el.currentTime : 0;
		const k = Math.min(PREVIEW_MAX / w, PREVIEW_MAX / h, 1);
		raw = {
			width: Math.max(1, Math.round(w * k)),
			height: Math.max(1, Math.round(h * k)),
		};
		rawW = raw.width;
		rawH = raw.height;
		return opened;
	}

	// One WebGL context per open dialog, made when the canvas mounts.
	$effect(() => {
		const canvas = canvasEl;
		if (!canvas) return;
		let made: SourceEditPreview;
		try {
			made = new SourceEditPreview(canvas);
		} catch {
			loadError = "This browser can't draw the preview (WebGL2 is off).";
			return;
		}
		preview = made;
		plateUploaded = -1;
		maskUploaded = false;
		untrack(() => showFrame(true));
		return () => {
			if (preview === made) preview = null;
			made.dispose();
		};
	});

	/** The time the newest frame request asked for; a scrub outruns the decoder. */
	let wantedTime = -1;
	let fetching = false;

	/** Puts the frame at `currentTime` on the preview and repaints. `wait` holds out
	 * for the exact frame (a scrub); playback takes what has decoded. */
	function showFrame(wait: boolean) {
		const m = media;
		if (!preview || !m) return;
		if (!("videoWidth" in m)) {
			preview.setFrame(m, m.naturalWidth, m.naturalHeight);
			paint();
			return;
		}
		if (!sampler) {
			preview.setFrame(m, m.videoWidth, m.videoHeight);
			paint();
			return;
		}
		wantedTime = currentTime;
		if (fetching) return;
		fetching = true;
		const s = sampler;
		const t = wantedTime;
		void s.at(t, wait).then((frame) => {
			fetching = false;
			if (frame) {
				if (s === sampler && preview) {
					preview.setFrame(frame, frame.displayWidth, frame.displayHeight);
					paint();
				}
				frame.close();
			}
			// The playhead moved while this decoded: go again for where it is now.
			if (s === sampler && wantedTime !== t && !playing) showFrame(true);
		});
	}

	function imageElement(url: string): Promise<HTMLImageElement> {
		return new Promise((resolve, reject) => {
			const img = new Image();
			img.onload = () => resolve(img);
			img.onerror = () => reject(new Error("decode failed"));
			img.src = url;
		});
	}

	function videoElement(url: string): Promise<HTMLVideoElement> {
		return new Promise((resolve, reject) => {
			const v = document.createElement("video");
			// Silent by design: the editor's own preview may be playing behind it.
			v.muted = true;
			v.playsInline = true;
			v.preload = "auto";
			v.onerror = () => reject(new Error("decode failed"));
			// Repaints a scrub while paused; during playback the loop owns the frame.
			v.onseeked = () => {
				showFrame(true);
			};
			// Looping is the element's own: it never fires ended.
			v.onended = () => (playing = false);
			v.onloadeddata = () => {
				// Not frame 0: some encodes open on a black or faded lead-in.
				v.currentTime = Math.min(0.1, (v.duration || 1) / 2);
				resolve(v);
			};
			v.src = url;
		});
	}

	$effect(() => {
		if (!playing || !ready) return;
		const v = media;
		if (!v || !("play" in v)) return;
		// Playback starts inside the trim and wraps at its out point.
		const s = untrack(() => span);
		if (v.currentTime < s.start || v.currentTime >= s.end)
			v.currentTime = s.start;
		void v.play().catch(() => (playing = false));
		// Once per decoded frame rather than per display refresh.
		const perFrame = "requestVideoFrameCallback" in v;
		let handle = 0;
		const step = () => {
			const s = untrack(() => span);
			// Repeat loops the element natively, which wraps to 0, not the in-point.
			if (untrack(() => trimmed && loop) && v.currentTime < s.start) {
				v.currentTime = s.start;
			}
			if (untrack(() => trimmed) && v.currentTime >= s.end) {
				if (untrack(() => loop)) v.currentTime = s.start;
				else {
					v.currentTime = s.end;
					playing = false;
					return;
				}
			}
			currentTime = v.currentTime;
			showFrame(false);
			handle = perFrame
				? v.requestVideoFrameCallback(step)
				: requestAnimationFrame(step);
		};
		// Untracked: step writes currentTime and the frame it asks for reads it back.
		untrack(step);
		return () => {
			if (perFrame) v.cancelVideoFrameCallback(handle);
			else cancelAnimationFrame(handle);
			v.pause();
		};
	});

	// Sized in JS: the crop overlay is positioned against the canvas's box.
	let stageEl = $state<HTMLDivElement | undefined>(undefined);
	let stage = $state({ w: 0, h: 0 });

	$effect(() => {
		const el = stageEl;
		if (!el) return;
		const ro = new ResizeObserver(([entry]) => {
			stage = { w: entry.contentRect.width, h: entry.contentRect.height };
		});
		ro.observe(el);
		return () => ro.disconnect();
	});

	/** The buffer's aspect, fitted into the room the stage has. */
	let fitted = $derived.by(() => {
		if (!rawW || !rawH || stage.w <= 0 || stage.h <= 0) return null;
		const k = Math.min(stage.w / rawW, stage.h / rawH);
		return {
			w: Math.max(1, Math.floor(rawW * k)),
			h: Math.max(1, Math.floor(rawH * k)),
		};
	});

	function seekTo(t: number) {
		const v = media;
		if (!v || !("currentTime" in v)) return;
		currentTime = t;
		v.currentTime = t;
	}

	// Kept as a canvas while the dialog is open, written back as a PNG on pointerup.
	let maskCanvas: HTMLCanvasElement | null = null;
	let maskCtx: CanvasRenderingContext2D | null = null;
	/** The data URL the canvas was last built from, so an edit made elsewhere reloads it. */
	let maskLoaded: string | null = null;
	/** Bumped whenever the mask pixels or morph SDFs change, so paint() skips idle uploads. */
	let maskVersion = 0;
	let maskUploaded = false;
	let uploadedMaskVersion = -1;
	let uploadedPainting = false;
	let uploadedMaskFrom: string | null = null;
	let uploadedMaskTo: string | null = null;
	let uploadedMaskMix = -1;
	let uploadedMaskX = 0;
	let uploadedMaskY = 0;
	let uploadedMaskScale = 1;
	let uploadedMaskW = 0;
	let uploadedMaskH = 0;

	function ensureMask(): CanvasRenderingContext2D | null {
		if (maskCtx) return maskCtx;
		const w = raw?.width ?? 0;
		const h = raw?.height ?? 0;
		if (w <= 0 || h <= 0) return null;
		const k = Math.min(MASK_MAX / Math.max(w, h), 1);
		maskCanvas = document.createElement("canvas");
		maskCanvas.width = Math.max(1, Math.round(w * k));
		maskCanvas.height = Math.max(1, Math.round(h * k));
		maskCtx = maskCanvas.getContext("2d", { willReadFrequently: true });
		if (!maskCtx) return null;
		// White is "keep": the shader multiplies coverage by the red channel.
		maskCtx.fillStyle = "#fff";
		maskCtx.fillRect(0, 0, maskCanvas.width, maskCanvas.height);
		maskVersion++;
		return maskCtx;
	}

	/** Pull the saved mask into the working canvas, or start a clean one. */
	function loadMask() {
		// The shape under the playhead, not the stored one.
		const url = live.mask ?? null;
		if (url === maskLoaded) return;
		maskLoaded = url;
		maskCanvas = null;
		maskCtx = null;
		maskVersion++;
		const ctx = ensureMask();
		if (!ctx || !url) {
			paint();
			return;
		}
		const img = new Image();
		img.onload = () => {
			// Another source may have been opened while this decoded.
			if (maskLoaded !== url || !maskCtx || !maskCanvas) return;
			maskCtx.drawImage(img, 0, 0, maskCanvas.width, maskCanvas.height);
			maskVersion++;
			paint();
		};
		img.src = url;
	}

	let stroke: ReturnType<typeof createStroke> | null = null;

	/** Carry the stroke to a point in raw-buffer pixels. */
	function strokeTo(x: number, y: number) {
		const ctx = ensureMask();
		if (!ctx || !maskCanvas || !raw) return;
		stroke ??= createStroke((sx, sy, r) =>
			maskDab(maskCtx ?? ctx, sx, sy, r, restoring, softness),
		);
		// Back through the mask's own transform: a moved mask is painted where the brush appears.
		const u = unmoved(x / raw.width, y / raw.height);
		const r = (brush * Math.max(maskCanvas.width, maskCanvas.height)) / 2;
		stroke(u.x * maskCanvas.width, u.y * maskCanvas.height, r);
		maskVersion++;
	}

	/** A point in source space, put back into the mask's own space. */
	function unmoved(x: number, y: number): { x: number; y: number } {
		const s = Math.max(maskXform.scale, 0.0001);
		return {
			x: (x - maskXform.x - 0.5) / s + 0.5,
			y: (y - maskXform.y - 0.5) / s + 0.5,
		};
	}

	/** The stroke just painted, stored; with the track running it lands on the key. */
	function commitMask() {
		if (!maskCanvas) return;
		const url = maskCanvas.toDataURL("image/png");
		maskLoaded = url;
		if (trackOn("mask")) addKey("mask", edit, { ...maskXform, mask: url });
		else onChange({ ...edit, mask: url });
	}

	function clearMask() {
		beforeEdit();
		maskCanvas = null;
		maskCtx = null;
		maskLoaded = null;
		maskVersion++;
		// The track goes with the mask: keys moving an unpainted shape have nothing to move.
		onChange(withTrack({ ...edit, mask: null }, "mask", []));
	}

	/** The still cut as stored, or its defaults before its first use. */
	let stillDefaults = $derived(isImage ? IMAGE_STILL_CUT : DEFAULT_STILL_CUT);
	let rangeMax = $derived(isImage ? IMAGE_STILL_RANGE_MAX : STILL_RANGE_MAX);
	let softnessMax = $derived(
		isImage ? IMAGE_STILL_SOFTNESS_MAX : STILL_SOFTNESS_MAX,
	);
	let still = $derived<StillCut>(edit.still ?? stillDefaults);
	type Plate = { px: Uint8ClampedArray<ArrayBuffer>; w: number; h: number };
	/** The plate while the dialog is open, so a repair paints straight into it. */
	let plate: Plate | null = null;
	/** The data URL `plate` was last built from, so an undo reloads it. */
	let plateLoaded: string | null = null;
	/** Bumped on every change to `plate`, so the preview uploads it once. */
	let plateVersion = 0;
	let plateUploaded = -1;
	/** How far a plate being built has got, 0..1; null when none is. */
	let building = $state<number | null>(null);
	/** The repair brush's mode: Keep paints back subject the cut took. */
	let keeping = $state(false);
	/** Where the repair brush's ring sits over the preview, in its own pixels. */
	let ring = $state<{ x: number; y: number; keep: boolean } | null>(null);
	let buildError = $state<string | null>(null);
	let buildAbort: AbortController | null = null;
	/** Show the background the cut compares against, in place of the frame. */
	let showPlate = $state(false);

	function loadPlate() {
		const url = still.plate;
		if (url === plateLoaded) return;
		plateLoaded = url;
		plate = null;
		plateVersion++;
		if (!url) {
			paint();
			return;
		}
		const img = new Image();
		img.onload = () => {
			if (plateLoaded !== url) return;
			const c = document.createElement("canvas");
			c.width = img.naturalWidth;
			c.height = img.naturalHeight;
			const ctx = c.getContext("2d", { willReadFrequently: true });
			if (!ctx) return;
			ctx.drawImage(img, 0, 0);
			plate = {
				px: ctx.getImageData(0, 0, c.width, c.height).data,
				w: c.width,
				h: c.height,
			};
			plateVersion++;
			paint();
		};
		img.src = url;
	}

	function plateUrl(p: Plate): string {
		const c = document.createElement("canvas");
		c.width = p.w;
		c.height = p.h;
		c.getContext("2d")?.putImageData(new ImageData(p.px, p.w, p.h), 0, 0);
		return c.toDataURL("image/png");
	}

	function setStill(patch: Partial<StillCut>, coalesceKey?: string) {
		beforeEdit(coalesceKey);
		onChange({ ...edit, still: { ...still, ...patch } });
	}

	/** The plate guessed from the image's own pixels, drawn down to the plate's size. */
	function imagePlate(size: { w: number; h: number }) {
		if (!(media instanceof HTMLImageElement)) throw new Error("no image");
		const c = document.createElement("canvas");
		c.width = size.w;
		c.height = size.h;
		const ctx = c.getContext("2d", { willReadFrequently: true });
		if (!ctx) throw new Error("No 2D canvas.");
		ctx.imageSmoothingQuality = "high";
		ctx.drawImage(media, 0, 0, size.w, size.h);
		return edgePlate(
			ctx.getImageData(0, 0, size.w, size.h).data,
			size.w,
			size.h,
		);
	}

	/** Builds the plate, from frames across the whole clip or an image's edges, and
	 * switches the cut on. */
	async function findBackground() {
		if (building !== null || !mediaSize) return;
		const size = plateSize(mediaSize.w, mediaSize.h);
		if (isImage) {
			buildError = null;
			try {
				usePlate({ px: imagePlate(size), ...size });
			} catch {
				buildError = "Couldn't read this image.";
			}
			return;
		}
		const ac = new AbortController();
		buildAbort = ac;
		building = 0;
		buildError = null;
		try {
			const frames = await readPlateFrames(
				source.proxyFile ?? source.file,
				size.w,
				size.h,
				ac.signal,
				(p) => (building = p * 0.5),
			);
			if (frames.length < 2) throw new Error("one frame");
			const px = await buildPlate(
				frames,
				size.w,
				size.h,
				ac.signal,
				(p) => (building = 0.5 + p * 0.5),
			);
			usePlate({ px, ...size });
		} catch {
			if (!ac.signal.aborted) {
				buildError = "Couldn't read enough frames from this video.";
			}
		} finally {
			if (buildAbort === ac) {
				buildAbort = null;
				building = null;
			}
		}
	}

	function usePlate(made: Plate) {
		const url = plateUrl(made);
		plate = made;
		plateLoaded = url;
		plateVersion++;
		setStill({ enabled: true, plate: url });
	}

	function setStillOn(on: boolean) {
		if (on && !still.plate) void findBackground();
		else setStill({ enabled: on });
	}

	let plateStroke: {
		base: Uint8ClampedArray;
		target: Uint8ClampedArray;
		cover: Float32Array;
		dab: ReturnType<typeof createStroke>;
	} | null = null;

	/** A repair stroke takes the frame on screen, drawn down to the plate's size.
	 * Its edge is hard, so it acts right out to the brush ring: feathered, a Remove
	 * only cut in its core while a Keep held to the rim. The cut's Softness feathers. */
	function startPlateStroke(keep: boolean): boolean {
		const p = plate;
		const full = preview?.framePixels();
		if (!p || !full) return false;
		const src = document.createElement("canvas");
		src.width = full.width;
		src.height = full.height;
		src.getContext("2d")?.putImageData(full, 0, 0);
		const dst = document.createElement("canvas");
		dst.width = p.w;
		dst.height = p.h;
		const ctx = dst.getContext("2d", { willReadFrequently: true });
		if (!ctx) return false;
		ctx.imageSmoothingQuality = "high";
		ctx.drawImage(src, 0, 0, p.w, p.h);
		const frame = ctx.getImageData(0, 0, p.w, p.h).data;
		const base = p.px.slice();
		const target = strokeTarget(keep ? "keep" : "remove", base, frame);
		const cover = new Float32Array(p.w * p.h);
		plateStroke = {
			base,
			target,
			cover,
			dab: createStroke((x, y, r) =>
				plateDab(p.px, base, target, cover, p.w, p.h, x, y, r, 0),
			),
		};
		return true;
	}

	/** Carry the repair to a point in raw-buffer pixels. */
	function plateStrokeTo(x: number, y: number) {
		const p = plate;
		if (!p || !plateStroke || !raw) return;
		const r = (brush * Math.max(p.w, p.h)) / 2;
		plateStroke.dab((x / raw.width) * p.w, (y / raw.height) * p.h, r);
		plateVersion++;
	}

	function commitPlate() {
		plateStroke = null;
		if (!plate) return;
		const url = plateUrl(plate);
		plateLoaded = url;
		onChange({ ...edit, still: { ...still, plate: url } });
	}

	let paintRaf = 0;

	function schedulePaint() {
		if (paintRaf) return;
		paintRaf = requestAnimationFrame(() => {
			paintRaf = 0;
			paint();
		});
	}

	/** The frame on the preview, keyed and erased by the renderer's own shader. Drawn
	 * at the canvas's on-screen pixels, so every pixel shown is one the key judged. */
	function paint() {
		const canvas = canvasEl;
		if (!canvas || !preview || !raw) return;
		const box = fitted;
		const dpr = window.devicePixelRatio || 1;
		const cap = mediaSize ?? { w: raw.width, h: raw.height };
		const w = Math.max(
			1,
			Math.round(Math.min((box?.w ?? raw.width) * dpr, cap.w)),
		);
		const h = Math.max(
			1,
			Math.round(Math.min((box?.h ?? raw.height) * dpr, cap.h)),
		);
		if (canvas.width !== w) canvas.width = w;
		if (canvas.height !== h) canvas.height = h;
		const curFrom = live.mask ?? null;
		const curTo = live.maskNext ?? null;
		const curMix = live.maskMix ?? 0;
		const maskDirty =
			!maskUploaded ||
			uploadedMaskVersion !== maskVersion ||
			uploadedPainting !== painting ||
			uploadedMaskFrom !== curFrom ||
			uploadedMaskTo !== curTo ||
			uploadedMaskMix !== curMix ||
			uploadedMaskX !== maskXform.x ||
			uploadedMaskY !== maskXform.y ||
			uploadedMaskScale !== maskXform.scale ||
			uploadedMaskW !== raw.width ||
			uploadedMaskH !== raw.height;
		if (maskDirty) {
			const maskPx = maskPixels();
			preview.setMask(maskPx, raw.width, raw.height);
			maskUploaded = true;
			uploadedMaskVersion = maskVersion;
			uploadedPainting = painting;
			uploadedMaskFrom = curFrom;
			uploadedMaskTo = curTo;
			uploadedMaskMix = curMix;
			uploadedMaskX = maskXform.x;
			uploadedMaskY = maskXform.y;
			uploadedMaskScale = maskXform.scale;
			uploadedMaskW = raw.width;
			uploadedMaskH = raw.height;
		}
		if (plateUploaded !== plateVersion) {
			preview.setPlate(plate?.px ?? null, plate?.w ?? 0, plate?.h ?? 0);
			plateUploaded = plateVersion;
		}
		preview.draw(
			$state.snapshot(key) as ChromaKey,
			soloPoint,
			plate && still.enabled ? ($state.snapshot(still) as StillCut) : null,
			showPlate && !!plate,
		);
	}

	// A resized dialog changes how many pixels the canvas holds.
	$effect(() => {
		void fitted;
		if (ready && !playing) untrack(paint);
	});

	/** Distance fields per painted shape, for morphing the way the shader does. */
	const MAX_SDF_CACHE = 8;
	const sdfCache = new Map<
		string,
		{ field: MaskField; w: number; h: number } | "pending"
	>();

	function ensureSdf(url: string) {
		const held = sdfCache.get(url);
		if (held) {
			// Freshen: Map keeps insertion order, so re-inserting moves this to the young end.
			sdfCache.delete(url);
			sdfCache.set(url, held);
			return held === "pending" ? null : held;
		}
		while (sdfCache.size >= MAX_SDF_CACHE) {
			const oldest = sdfCache.keys().next();
			if (oldest.done) break;
			sdfCache.delete(oldest.value);
		}
		sdfCache.set(url, "pending");
		const img = new Image();
		img.onload = () => {
			const w = img.naturalWidth;
			const h = img.naturalHeight;
			const c = document.createElement("canvas");
			c.width = w;
			c.height = h;
			const ctx = c.getContext("2d", { willReadFrequently: true });
			if (!ctx || w <= 0 || h <= 0) {
				sdfCache.delete(url);
				return;
			}
			ctx.drawImage(img, 0, 0);
			const px = ctx.getImageData(0, 0, w, h);
			sdfCache.set(url, { field: maskToSdf(px.data, w, h), w, h });
			maskVersion++;
			// The morph was showing the shape it was leaving until this landed.
			if (ready && !playing) paint();
		};
		img.src = url;
		return null;
	}

	/** The two shapes mid-morph, resolved to one coverage canvas. */
	let morphCanvas: HTMLCanvasElement | null = null;
	// What morphCanvas currently holds, so an unchanged frame skips the pass.
	let morphFrom: string | null = null;
	let morphTo: string | null = null;
	let morphMix = -1;
	function morphedMask(): HTMLCanvasElement | null {
		const from = live.mask;
		const to = live.maskNext;
		const mix = live.maskMix ?? 0;
		if (!from || !to) return null;
		const a = ensureSdf(from);
		const b = ensureSdf(to);
		if (!a || !b || a.w !== b.w || a.h !== b.h) return null;
		const c = (morphCanvas ??= document.createElement("canvas"));
		if (c.width !== a.w || c.height !== a.h) {
			c.width = a.w;
			c.height = a.h;
		}
		const ctx = c.getContext("2d", { willReadFrequently: true });
		if (!ctx) return null;
		// One pass over every mask pixel, so it is worth not repeating for an unmoved playhead.
		if (
			from === morphFrom &&
			to === morphTo &&
			mix === morphMix &&
			c.width === a.w &&
			c.height === a.h
		) {
			return c;
		}
		morphFrom = from;
		morphTo = to;
		morphMix = mix;
		// The same alignment the shader does: both shapes slid onto the middle they travel through.
		const shift = maskShift(a.field.centre, b.field.centre);
		const dxA = Math.round(-shift.x * mix * a.w);
		const dyA = Math.round(-shift.y * mix * a.h);
		const dxB = Math.round(shift.x * (1 - mix) * b.w);
		const dyB = Math.round(shift.y * (1 - mix) * b.h);
		const out = ctx.createImageData(a.w, a.h);
		// Off the edge reads as kept, matching CLAMP_TO_EDGE in the shader.
		const enc = (
			f: MaskField,
			w: number,
			h: number,
			x: number,
			y: number,
		): number => {
			const cx = Math.min(Math.max(x, 0), w - 1);
			const cy = Math.min(Math.max(y, 0), h - 1);
			return f.data[(cy * w + cx) * 4 + 3] / 255;
		};
		for (let y = 0; y < a.h; y++) {
			for (let x = 0; x < a.w; x++) {
				const ea = enc(a.field, a.w, a.h, x + dxA, y + dyA);
				const eb = enc(b.field, b.w, b.h, x + dxB, y + dyB);
				const i = (y * a.w + x) * 4;
				// The same floor the shader applies: what both shapes erase stays erased.
				const erasedInBoth = Math.min(
					255 - a.field.data[i],
					255 - b.field.data[i],
				);
				const v = Math.min(
					Math.round(sdfCoverage(ea + (eb - ea) * mix) * 255),
					255 - erasedInBoth,
				);
				out.data[i] = v;
				out.data[i + 1] = v;
				out.data[i + 2] = v;
				out.data[i + 3] = 255;
			}
		}
		ctx.putImageData(out, 0, 0);
		return c;
	}

	/** True while a brush stroke is in flight. See maskPixels. */
	let painting = false;

	/** Freeze the morphed shape into the canvas strokes are painted on. */
	function bakeMorph() {
		const morphed = morphedMask();
		const ctx = ensureMask();
		if (!morphed || !ctx || !maskCanvas) return;
		ctx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
		ctx.drawImage(morphed, 0, 0, maskCanvas.width, maskCanvas.height);
		maskVersion++;
	}

	let maskScratch: HTMLCanvasElement | null = null;
	/** The mask at the raw buffer's size, so coverage lines up with the frame being keyed. */
	function maskPixels(): Uint8ClampedArray | null {
		// Mid-stroke the working canvas is the shape: the morph was baked in when the stroke began.
		const shape = (painting ? null : morphedMask()) ?? maskCanvas;
		if (!shape || !raw) return null;
		if (
			!maskScratch ||
			maskScratch.width !== raw.width ||
			maskScratch.height !== raw.height
		) {
			maskScratch = document.createElement("canvas");
			maskScratch.width = raw.width;
			maskScratch.height = raw.height;
		}
		const sc = maskScratch.getContext("2d", { willReadFrequently: true });
		if (!sc) return null;
		const w = maskScratch.width;
		const h = maskScratch.height;
		// White first: everything the moved mask slid off is kept, as the shader does.
		sc.fillStyle = "#fff";
		sc.fillRect(0, 0, w, h);
		const dw = w * maskXform.scale;
		const dh = h * maskXform.scale;
		sc.drawImage(
			shape,
			maskXform.x * w + (w - dw) / 2,
			maskXform.y * h + (h - dh) / 2,
			dw,
			dh,
		);
		return sc.getImageData(0, 0, w, h).data;
	}

	// The saved mask, into the working canvas; runs on open and on a new key shape.
	$effect(() => {
		void live.mask;
		if (ready) loadMask();
	});

	$effect(() => {
		void still.plate;
		if (ready) untrack(loadPlate);
	});

	// Repaint when a knob moves; playback repaints every frame on its own.
	$effect(() => {
		// Read every knob, so any of them moving re-runs this.
		void [
			key.enabled,
			key.points,
			soloPoint,
			edit.mask,
			maskXform,
			// A morph moves on with the playhead even when nothing else does.
			live.maskNext,
			live.maskMix,
			crop,
			still,
			showPlate,
		];
		if (ready && !playing) paint();
	});

	/** The picker's points; a fresh key's placeholder green isn't one anyone picked. */
	let pickerKeys = $derived<PickerKey[]>(
		!key.enabled && isDefaultKeyPoints(key.points)
			? []
			: key.points.map((p) => ({
					color: toHex(p.color),
					x: p.x,
					y: p.y,
					range: p.range,
					on: p.on,
				})),
	);

	/** The picker's box: the whole frame, as the canvas shows it. */
	let pickerBox = $derived<MaskBox | null>(
		fitted ? { left: 0, top: 0, w: fitted.w, h: fitted.h, rot: 0 } : null,
	);

	/** One picker gesture's undo step: every change in it shares the key. */
	let gesture = "";
	let gestures = 0;
	function newGesture(): string {
		gesture = `key-pick-${++gestures}`;
		return gesture;
	}

	function pickerAdd(
		x: number,
		y: number,
		range: () => number,
		added: (index: number) => void,
	) {
		// From the decoded frame the key will run on, not the scaled-down picture.
		const color = preview?.sample(x, y);
		if (!color) return;
		const p = createKeyPoint({ color, x, y, range: range() });
		const fresh = pickerKeys.length === 0;
		const index = fresh ? 0 : key.points.length;
		reshapePoints(
			(points) => (fresh ? [p] : [...points, p]),
			true,
			newGesture(),
		);
		added(index);
	}

	function pickerChange(index: number, patch: PickerPatch, extend: boolean) {
		setPoint(index, patch, extend ? gesture : newGesture());
	}

	/** The source frame under a client point: what a key runs on, not the keyed picture. */
	function probeFrame(x: number, y: number): string | null {
		const r = canvasEl?.getBoundingClientRect();
		if (!r || r.width <= 0 || r.height <= 0) return null;
		const fx = (x - r.left) / r.width;
		const fy = (y - r.top) / r.height;
		if (fx < 0 || fx > 1 || fy < 0 || fy > 1) return null;
		const c = preview?.sample(fx, fy);
		return c ? rgbToHex({ r: c.r * 255, g: c.g * 255, b: c.b * 255 }) : null;
	}

	/** A moved point takes the colour where it landed, in the same undo step. */
	function pickerMoved(index: number) {
		const p = key.points[index];
		const color = p && preview?.sample(p.x, p.y);
		if (color) setPoint(index, { color }, gesture);
	}

	// One handler for all three tools: only the selected one gets the drag.

	/** Cached canvas rect during a drag so pointermove never forces layout. */
	let dragRect: DOMRect | null = null;

	/** Pointer position in raw-buffer pixels. */
	function atEvent(
		e: PointerEvent,
		rectOverride?: DOMRect | null,
	): { x: number; y: number } | null {
		const canvas = canvasEl;
		if (!canvas || !raw) return null;
		const rect = rectOverride ?? dragRect ?? canvas.getBoundingClientRect();
		return {
			x: ((e.clientX - rect.left) / rect.width) * raw.width,
			y: ((e.clientY - rect.top) / rect.height) * raw.height,
		};
	}

	/** Normalized, for the crop rectangle. */
	function normAt(
		e: PointerEvent,
		rectOverride?: DOMRect | null,
	): { x: number; y: number } | null {
		const p = atEvent(e, rectOverride);
		if (!p || !raw) return null;
		return {
			x: Math.min(Math.max(p.x / raw.width, 0), 1),
			y: Math.min(Math.max(p.y / raw.height, 0), 1),
		};
	}

	/** Where a key written mid-gesture lands; pinned when a drag starts. */
	let gestureTime: number | null = null;

	function keyTime(): number {
		return gestureTime ?? currentTime;
	}

	type Drag =
		| { kind: "erase" }
		| { kind: "plate" }
		| {
				kind: "crop";
				crop: CropDrag;
				/** Where it was pressed, until it moves: a click alone changes nothing. */
				press: { x: number; y: number } | null;
		  }
		| { kind: "mask-move"; ax: number; ay: number; from: MaskTransform };
	let drag: Drag | null = null;

	function cropTolerance() {
		const rect = canvasEl?.getBoundingClientRect();
		return grabTolerance(crop, rect?.width ?? 0, rect?.height ?? 0);
	}

	/** What the crop tool's pointer is over, so the cursor can say so. */
	let cropCursor = $state("");

	function onPreviewDown(e: PointerEvent) {
		if (e.button !== 0) return;
		dragRect = canvasEl?.getBoundingClientRect() ?? null;
		const p = atEvent(e, dragRect);
		if (!p) {
			dragRect = null;
			return;
		}
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		gestureTime = currentTime;

		if (tool === "motion") {
			// Alt is the transient form of the Remove / Keep switch.
			if (!still.plate || !startPlateStroke(keeping !== e.altKey)) {
				dragRect = null;
				return;
			}
			beforeEdit();
			drag = { kind: "plate" };
			plateStrokeTo(p.x, p.y);
			paint();
			return;
		}

		if (tool === "erase") {
			// One entry per stroke, taken before the first dab.
			beforeEdit();
			// Shift drags the erased shape instead of painting a new one.
			if (e.shiftKey && edit.mask && raw) {
				drag = {
					kind: "mask-move",
					ax: p.x / raw.width,
					ay: p.y / raw.height,
					from: { ...maskXform },
				};
				return;
			}
			// Mid-morph the working canvas holds the shape being left, not the blend on screen.
			bakeMorph();
			painting = true;
			// Alt is the transient form of the Restore toggle.
			const held = restoring;
			if (e.altKey) restoring = !restoring;
			drag = { kind: "erase" };
			stroke = null;
			strokeTo(p.x, p.y);
			paint();
			if (e.altKey) restoring = held;
			return;
		}
		const n = normAt(e, dragRect);
		if (!n) {
			dragRect = null;
			return;
		}
		const started = startCropDrag(crop, n, cropTolerance());
		drag = {
			kind: "crop",
			crop: started.drag,
			press: { x: e.clientX, y: e.clientY },
		};
	}

	function onPreviewMove(e: PointerEvent) {
		if (tool === "motion" && still.plate) {
			const rect = dragRect ?? canvasEl?.getBoundingClientRect();
			ring = rect
				? {
						x: e.clientX - rect.left,
						y: e.clientY - rect.top,
						keep: keeping !== e.altKey,
					}
				: null;
		}
		if (!drag) {
			// Nothing is being dragged, so the only job is to say what a press here would do.
			if (tool === "crop") {
				const rect = canvasEl?.getBoundingClientRect() ?? null;
				const n = normAt(e, rect);
				const edges =
					n &&
					edgesAt(
						crop,
						n,
						grabTolerance(crop, rect?.width ?? 0, rect?.height ?? 0),
					);
				cropCursor = edges
					? cropCursorFor(edges)
					: n && insideCrop(crop, n)
						? "move"
						: "";
			}
			return;
		}
		if (drag.kind === "mask-move") {
			const p = atEvent(e);
			if (!p || !raw) return;
			setMaskTransform({
				x: drag.from.x + (p.x / raw.width - drag.ax),
				y: drag.from.y + (p.y / raw.height - drag.ay),
				scale: drag.from.scale,
			});
			schedulePaint();
			return;
		}
		if (drag.kind === "plate") {
			const p = atEvent(e);
			if (!p) return;
			plateStrokeTo(p.x, p.y);
			schedulePaint();
			return;
		}
		if (drag.kind === "erase") {
			const p = atEvent(e);
			if (!p) return;
			const held = restoring;
			if (e.altKey) restoring = !restoring;
			strokeTo(p.x, p.y);
			schedulePaint();
			if (e.altKey) restoring = held;
			return;
		}
		const n = normAt(e);
		if (!n) return;
		if (drag.press) {
			// A few pixels of slack, so a shaky click stays a click.
			const moved = Math.hypot(
				e.clientX - drag.press.x,
				e.clientY - drag.press.y,
			);
			if (moved < 3) return;
			drag.press = null;
			// Once for the gesture, before it starts: setCrop runs on every move.
			beforeEdit();
		}
		setCrop(dragCrop(drag.crop, crop, n));
	}

	function onPreviewUp(e: PointerEvent) {
		endDrag();
		(e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
	}

	function endDrag() {
		if (paintRaf) {
			cancelAnimationFrame(paintRaf);
			paintRaf = 0;
			paint();
		}
		if (drag?.kind === "erase") {
			commitMask();
			painting = false;
			stroke = null;
		}
		if (drag?.kind === "plate") commitPlate();
		drag = null;
		dragRect = null;
		gestureTime = null;
	}

	function setCrop(next: CropRect) {
		const crop = clampCrop(next);
		// The static rectangle stays up to date even while a track owns the picture.
		const withCrop = { ...edit, crop };
		if (trackOn("crop")) addKey("crop", withCrop, crop);
		else onChange(withCrop);
	}

	/** Resize the crop about its own centre. */
	function setCropSize(dim: "w" | "h", v: number) {
		beforeEdit(`crop-${dim}`);
		const axis = dim === "w" ? "x" : "y";
		const mid = crop[axis] + crop[dim] / 2;
		setCrop({
			...crop,
			[dim]: v,
			[axis]: Math.min(Math.max(mid - v / 2, 0), 1 - v),
		});
	}

	/** Whether a tool has been touched at all; its Reset is dead until it has. */
	let dirty = $derived({
		key: key.enabled || trackOn("key") || !isDefaultKeyPoints(key.points),
		crop: !isFullCrop(crop) || trackOn("crop"),
		erase: !!edit.mask || !!live.mask || trackOn("mask"),
		motion: !!edit.still,
	});

	/** Put one tool back where it started, its track included. */
	function resetTool(t: Tool) {
		if (t === "erase") {
			clearMask();
			return;
		}
		if (t === "motion") {
			beforeEdit();
			showPlate = false;
			const { still: _, ...rest } = edit;
			onChange(rest);
			return;
		}
		beforeEdit();
		if (t === "crop") {
			onChange(withTrack({ ...edit, crop: { ...FULL_CROP } }, "crop", []));
		} else {
			selectedPoint = 0;
			onChange(withTrack({ ...edit, chromaKey: createChromaKey() }, "key", []));
		}
	}

	/** A decimal under 10%, where a small step still shows. */
	function keyPct(v: number): string {
		const pct = v * 100;
		return `${pct < 10 ? pct.toFixed(1) : Math.round(pct)}%`;
	}

	function toHex({ r, g, b }: KeyColor): string {
		const h = (v: number) =>
			Math.round(Math.min(1, Math.max(0, v)) * 255)
				.toString(16)
				.padStart(2, "0");
		return `#${h(r)}${h(g)}${h(b)}`;
	}

	function setHex(hex: string) {
		// The picker fires as it is dragged, so the whole sweep is one entry.
		const [r, g, b] = hexToVec3(hex, toHex(point.color));
		setPoint(pointIndex, { color: { r, g, b } }, `key-color-${pointIndex}`);
	}

	// A clip property rather than a tool: it changes how fast the media is walked.
	const speed = $derived(sourceSpeed(edit));
	const speedLabel = $derived(
		(speed >= 1 ? speed.toFixed(1) : speed.toFixed(2)) + "×",
	);
	const showSpeed = $derived(duration > 0);

	function setSpeed(next: number) {
		beforeEdit("speed");
		const { speed: _, ...rest } = edit;
		onChange(next === 1 ? rest : { ...rest, speed: next });
	}

	/** Log₂ slider, as the clip panel's, with 1× snapped to. */
	function setSpeedFromTrack(v: number) {
		setSpeed(Math.abs(v) < 0.08 ? 1 : 2 ** v);
	}

	// Which stretch of the file the clips play; a property of the media, not a tool.
	const span = $derived<SourceSpan>(sourceSpan(edit, duration));
	const trimmed = $derived(!!edit.span);
	let trim = $state<SourceTrim | undefined>(undefined);

	function setSpan(next: SourceSpan | null) {
		const { span: _, ...rest } = edit;
		onChange(next ? { ...rest, span: next } : rest);
	}

	// The dialog's playback runs at the edited rate; keyed on `ready`, not the element.
	$effect(() => {
		if (!ready) return;
		const v = media;
		if (v && "playbackRate" in v) v.playbackRate = speed;
	});

	$effect(() => {
		loopPreference = loop;
		if (!ready) return;
		const v = media;
		if (v && "loop" in v) v.loop = loop;
	});

	/** Put every tool back: the button sits under all three, not just the key. */
	function reset() {
		beforeEdit();
		maskCanvas = null;
		maskCtx = null;
		maskLoaded = null;
		maskVersion++;
		selectedPoint = 0;
		// Every track goes with it; speed and trim belong to the media, not a tool.
		const { speed, span } = edit;
		onChange({
			chromaKey: createChromaKey(key.enabled),
			crop: { ...FULL_CROP },
			mask: null,
			...(speed !== undefined && { speed }),
			...(span && { span }),
		});
	}

	function onKeydown(e: KeyboardEvent) {
		if (e.key === "Escape") {
			e.preventDefault();
			// A stroke under way is kept, not dropped with an undo step left for it.
			endDrag();
			onClose();
			return;
		}
		const mod = e.ctrlKey || e.metaKey;
		const k = e.key.toLowerCase();
		if (mod && (k === "y" || (k === "z" && e.shiftKey))) {
			e.preventDefault();
			redo();
			return;
		}
		if (mod && k === "z") {
			e.preventDefault();
			undo();
			return;
		}
		// Delete takes out the key under the playhead, on the open tool's track.
		if (e.key === "Delete" && duration > 0) {
			if ((e.target as HTMLElement | null)?.closest("input, textarea")) return;
			const own = TOOL_TRACK[tool];
			const order: TrackId[] = [...(own ? [own] : []), "crop", "key", "mask"];
			const id = order.find((t) => keyHere(t));
			if (!id) return;
			e.preventDefault();
			beforeEdit();
			removeKey(id);
			return;
		}
		// [ and ] cut the file at the playhead, as in every NLE.
		if ((e.key === "[" || e.key === "]") && duration > 0 && trim) {
			if ((e.target as HTMLElement | null)?.closest("input, textarea")) return;
			e.preventDefault();
			if (e.key === "[") trim.setInHere();
			else trim.setOutHere();
			return;
		}
		// Space is the transport here, except while a control has focus.
		if (e.key === " " && duration > 0) {
			if ((e.target as HTMLElement | null)?.closest("button, input")) return;
			e.preventDefault();
			playing = !playing;
		}
	}
</script>

<svelte:window onkeydown={onKeydown} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<!-- svelte-ignore a11y_click_events_have_key_events -->
<div class="edit-overlay" {@attach backdropClose(onClose)}>
	<div
		class="edit-dialog"
		role="dialog"
		aria-modal="true"
		tabindex="-1"
		aria-label="Edit media"
		{@attach modalDialog()}
		onclick={(e) => e.stopPropagation()}
	>
		<div class="dialog-head">
			<div class="dialog-title">
				<span class="rack-label">Edit media</span>
				<h3 class="dialog-src" title={source.name}>{source.name}</h3>
			</div>
			<!-- What is on the bench: its pixels, and its length if it runs. -->
			{#if mediaSize}
				<span class="dialog-meta readout">
					{mediaSize.w}×{mediaSize.h}{#if duration > 0}
						<span class="meta-sep">·</span>{formatTime(duration)}{/if}
				</span>
			{/if}
			<div class="bar-cluster">
				<button
					class="bar-icon"
					onclick={onClose}
					title="Close (Esc)"
					aria-label="Close"
				>
					<X size={14} />
				</button>
			</div>
		</div>

		<div class="dialog-body">
			<div class="stage">
				<div class="preview" bind:this={stageEl}>
					{#if loadError}
						<p class="warn">{loadError}</p>
					{:else if !ready}
						<p class="warn">Reading media…</p>
					{:else}
						<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
						<div
							class="canvas-wrap"
							style:width={fitted ? `${fitted.w}px` : undefined}
							style:height={fitted ? `${fitted.h}px` : undefined}
							{@attach probeSource(probeFrame)}
						>
							<canvas
								bind:this={canvasEl}
								class="tool-{tool}"
								style:cursor={tool === "crop" && cropCursor
									? cropCursor
									: undefined}
								onpointerdown={onPreviewDown}
								onpointermove={onPreviewMove}
								onpointerup={onPreviewUp}
								onpointercancel={onPreviewUp}
								onpointerleave={() => (ring = null)}
								aria-label="Media preview"
							></canvas>
							{#if ring && tool === "motion" && fitted}
								{@const d = brush * Math.max(fitted.w, fitted.h)}
								<div
									class="brush-ring"
									class:keep={ring.keep}
									style:left="{ring.x - d / 2}px"
									style:top="{ring.y - d / 2}px"
									style:width="{d}px"
									style:height="{d}px"
								></div>
							{/if}
							{#if tool === "key"}
								<KeyPicker
									keys={pickerKeys}
									box={pickerBox}
									selected={pointIndex}
									max={MAX_KEY_POINTS}
									onselect={(i) => (selectedPoint = i)}
									onadd={pickerAdd}
									onchange={pickerChange}
									onmoved={pickerMoved}
									onfocus={(i) => (soloPoint = i)}
									ondelete={deletePoint}
								/>
							{/if}
							{#if !isFullCrop(crop)}
								{const idle = $derived(tool !== "crop")}
								<!-- Shown under every tool, not just Crop: what is cropped away is gone either way. -->
								<div
									class="crop-shade"
									class:idle
									style="left:0; top:0; right:0; height:{crop.y * 100}%"
								></div>
								<div
									class="crop-shade"
									class:idle
									style="left:0; top:{(crop.y + crop.h) *
										100}%; right:0; bottom:0"
								></div>
								<div
									class="crop-shade"
									class:idle
									style="left:0; top:{crop.y * 100}%; width:{crop.x *
										100}%; height:{crop.h * 100}%"
								></div>
								<div
									class="crop-shade"
									class:idle
									style="left:{(crop.x + crop.w) * 100}%; top:{crop.y *
										100}%; right:0; height:{crop.h * 100}%"
								></div>
								<div
									class="crop-box"
									class:idle
									style="left:{crop.x * 100}%; top:{crop.y *
										100}%; width:{crop.w * 100}%; height:{crop.h * 100}%"
								>
									<!-- Corners only: all eight would crowd a small rectangle. -->
									{#if !idle}
										<span class="crop-grip tl"></span>
										<span class="crop-grip tr"></span>
										<span class="crop-grip bl"></span>
										<span class="crop-grip br"></span>
									{/if}
								</div>
							{/if}
						</div>
					{/if}
				</div>

				{#if duration > 0}
					<!-- Videos get a transport: the background to key out rarely holds one colour. -->
					<div class="transport">
						<div class="bar-cluster">
							<button
								class="bar-icon"
								class:on={playing}
								onclick={() => (playing = !playing)}
								disabled={!ready}
								title={playing ? "Pause (Space)" : "Play (Space)"}
								aria-label={playing ? "Pause" : "Play"}
							>
								{#if playing}<Pause size={12} />{:else}<Play size={12} />{/if}
							</button>
							<button
								class="bar-icon"
								class:on={loop}
								onclick={() => (loop = !loop)}
								disabled={!ready}
								title={loop ? "Repeat: on" : "Repeat: off"}
								aria-label="Repeat"
								aria-pressed={loop}
							>
								<Repeat size={12} />
							</button>
						</div>
						<RangeSlider
							sliderOnly
							value={Math.min(currentTime, duration)}
							min={0}
							max={duration}
							step={0.01}
							disabled={!ready}
							oninput={seekTo}
						/>
						<span class="val clock">{formatTime(currentTime)}</span>
						{#if showSpeed}
							<!-- svelte-ignore a11y_no_static_element_interactions -->
							<div
								class="speed"
								title="Playback speed: {speedLabel}. Double-click to reset."
								ondblclick={() => setSpeed(1)}
							>
								<span class="val">{speedLabel}</span>
								<RangeSlider
									value={Math.log2(speed)}
									min={Math.log2(SPEED_MIN)}
									max={Math.log2(SPEED_MAX)}
									step={0.05}
									display={speedFactor}
									oninput={setSpeedFromTrack}
								/>
							</div>
						{/if}
					</div>

					<SourceTrim
						bind:this={trim}
						{duration}
						{currentTime}
						{span}
						{trimmed}
						onSeek={seekTo}
						onBeforeEdit={beforeEdit}
						onChange={setSpan}
					/>

					<!-- Videos only: an image is one instant, with nowhere for a second key. -->
					<SourceKeyframes
						tracks={trackViews}
						{duration}
						{currentTime}
						onSeek={seekTo}
						onToggle={(id) => toggleTrack(id as TrackId)}
						onAdd={(id, at) => {
							beforeEdit();
							// Seek first: the key lands under the playhead.
							if (at !== undefined) seekTo(at);
							addKey(id as TrackId);
						}}
						onRemove={(id) => {
							beforeEdit();
							removeKey(id as TrackId);
						}}
					/>
				{/if}
			</div>

			<div class="side">
				<div class="bar-cluster tool-bar">
					{#each tools as t (t.value)}
						<button
							class="tool-btn"
							class:open={tool === t.value}
							title={t.hint}
							onclick={() => (tool = t.value)}
						>
							{#if t.value === "key"}<Pipette size={12} />
							{:else if t.value === "crop"}<Crop size={12} />
							{:else if t.value === "motion"}{#if isImage}<Wand
										size={12}
									/>{:else}<Move size={12} />{/if}
							{:else}<Eraser size={12} />{/if}
							{t.label}
						</button>
					{/each}
				</div>

				<!-- Every tool opens the same way: what it does, then its Reset, then its rows. -->
				<div class="tool-head">
					<p class="tool-hint">{tools.find((t) => t.value === tool)?.hint}</p>
					<div class="bar-cluster">
						<button
							class="bar-icon"
							disabled={!dirty[tool]}
							onclick={() => resetTool(tool)}
							title="Reset {tools.find((t) => t.value === tool)?.label}"
							aria-label="Reset {TOOLS.find((t) => t.value === tool)?.label}"
						>
							<RotateCcw size={12} />
						</button>
					</div>
				</div>

				<!-- Rows are label / control / readout throughout; double-clicking one resets it. -->
				<div class="rows">
					{#if tool === "key"}
						<div class="row">
							<label for="ck-on">Remove background</label>
							<Checkbox
								id="ck-on"
								checked={key.enabled}
								onchange={(e) => setKey("enabled", e.currentTarget.checked)}
							/>
						</div>

						<div class="row">
							<span class="row-label">Points</span>
							<div class="key-points" data-key-points>
								{#each key.points as p, i (i)}
									<!-- svelte-ignore a11y_no_static_element_interactions -->
									<span
										class="key-point"
										class:selected={i === pointIndex}
										class:off={!p.on}
										onmouseenter={() => (soloPoint = i)}
										onmouseleave={() => (soloPoint = -1)}
									>
										<button
											class="key-swatch"
											title="Point {i + 1}{p.connected
												? ', connected'
												: ''}{p.on
												? ''
												: ', off'}. Select it to change its color and reach; hover to see only what it cuts."
											aria-pressed={i === pointIndex}
											style:background={toHex(p.color)}
											onclick={() => (selectedPoint = i)}
										></button>
										{#if key.points.length > 1}
											<button
												class="key-point-del"
												title="Remove point {i + 1}"
												aria-label="Remove point {i + 1}"
												onclick={() => {
													soloPoint = -1;
													removePoint(i);
												}}
											>
												<X size={9} />
											</button>
										{/if}
									</span>
								{/each}
							</div>
						</div>

						<div class="row" title="Turn this point off without deleting it">
							<label for="ck-point-on">Use point</label>
							<Checkbox
								id="ck-point-on"
								checked={point.on}
								disabled={!key.enabled}
								onchange={(e) => setPointFlag({ on: e.currentTarget.checked })}
							/>
						</div>

						<div class="row">
							<label for="ck-color">Color</label>
							<ColorPicker
								id="ck-color"
								value={toHex(point.color)}
								defaultValue={toHex(DEFAULT_KEY_POINT.color)}
								onChange={setHex}
							/>
						</div>

						<div
							class="row stacked"
							title="Whole frame cuts this color wherever it appears. Connected cuts only the patch of it that touches the point, so the same color elsewhere, in a shirt say, stays."
						>
							<span class="row-label">Reach</span>
							<div
								class="bar-cluster reach-toggle"
								role="group"
								aria-label="Reach"
							>
								<button
									class="tool-btn"
									class:open={!point.connected}
									aria-pressed={!point.connected}
									onclick={() => setPointFlag({ connected: false })}
								>
									Whole frame
								</button>
								<button
									class="tool-btn"
									class:open={point.connected}
									aria-pressed={point.connected}
									onclick={() => setPointFlag({ connected: true })}
								>
									Connected
								</button>
							</div>
						</div>

						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<div
							class="row"
							title="How close a color has to be to the selected point's to be cut. Raise it until the background is gone; lower it if the subject starts going too. Double-click to reset."
							ondblclick={() => setTune("range", DEFAULT_KEY_POINT.range)}
						>
							<label for="ck-range">Color range</label>
							<RangeSlider
								id="ck-range"
								value={point.range}
								min={0}
								max={KEY_RANGE_MAX}
								step={0.001}
								disabled={!key.enabled}
								oninput={(v) => setTune("range", v, true)}
								display={percentOf(KEY_RANGE_MAX)}
							/>
							<span class="val">{keyPct(point.range / KEY_RANGE_MAX)}</span>
						</div>

						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<div
							class="row"
							title="How soft the edge of the selected point's cut is. A little hides the jagged edge the key leaves; too much eats into the subject. Double-click to reset."
							ondblclick={() => setTune("softness", DEFAULT_KEY_POINT.softness)}
						>
							<label for="ck-soft">Softness</label>
							<RangeSlider
								id="ck-soft"
								value={point.softness}
								min={0}
								max={KEY_SOFTNESS_MAX}
								step={0.001}
								disabled={!key.enabled}
								oninput={(v) => setTune("softness", v, true)}
								display={percentOf(KEY_SOFTNESS_MAX)}
							/>
							<span class="val"
								>{keyPct(point.softness / KEY_SOFTNESS_MAX)}</span
							>
						</div>
					{:else if tool === "crop"}
						<div class="row">
							<label for="cr-w">Width</label>
							<RangeSlider
								id="cr-w"
								value={crop.w}
								min={0.01}
								max={1}
								step={0.005}
								oninput={(v) => setCropSize("w", v)}
								display={percent}
							/>
							<span class="val">{Math.round(crop.w * 100)}%</span>
						</div>

						<div class="row">
							<label for="cr-h">Height</label>
							<RangeSlider
								id="cr-h"
								value={crop.h}
								min={0.01}
								max={1}
								step={0.005}
								oninput={(v) => setCropSize("h", v)}
								display={percent}
							/>
							<span class="val">{Math.round(crop.h * 100)}%</span>
						</div>
					{:else if tool === "motion"}
						<div class="row">
							<label for="mo-on"
								>{isImage ? "Remove background" : "Keep what moves"}</label
							>
							<Checkbox
								id="mo-on"
								checked={still.enabled}
								disabled={building !== null}
								onchange={(e) => setStillOn(e.currentTarget.checked)}
							/>
						</div>

						{#if building !== null}
							<p class="tool-note">
								Looking for the background… {Math.round(building * 100)}%
							</p>
						{:else if buildError}
							<p class="tool-note">{buildError}</p>
						{/if}

						<!-- An image's guess comes out the same every time, and is only a blur. -->
						{#if !isImage}
							<div class="row stacked">
								<span class="row-label">Background</span>
								<div class="bar-cluster reach-toggle">
									<button
										class="tool-btn"
										disabled={building !== null}
										title="Look across the clip again for the background. Repairs you painted are lost."
										onclick={findBackground}
									>
										{still.plate ? "Find again" : "Find"}
									</button>
									<button
										class="tool-btn"
										class:open={showPlate}
										aria-pressed={showPlate}
										disabled={!still.plate}
										title="Shows the background each frame is compared with. Spots painted with Keep show as empty."
										onclick={() => (showPlate = !showPlate)}
									>
										Show
									</button>
								</div>
							</div>
						{/if}

						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<div
							class="row"
							title="How different from the background a pixel has to be to stay. Raise it if background is left behind; lower it if parts of the subject go. Double-click to reset."
							ondblclick={() => setStill({ range: stillDefaults.range })}
						>
							<label for="mo-range">Range</label>
							<RangeSlider
								id="mo-range"
								value={still.range}
								min={0}
								max={rangeMax}
								step={0.001}
								disabled={!still.enabled}
								oninput={(v) => setStill({ range: v }, "still-range")}
								display={percentOf(rangeMax)}
							/>
							<span class="val">{keyPct(still.range / rangeMax)}</span>
						</div>

						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<div
							class="row"
							title="How soft the cut's edge is. Double-click to reset."
							ondblclick={() => setStill({ softness: stillDefaults.softness })}
						>
							<label for="mo-soft">Softness</label>
							<RangeSlider
								id="mo-soft"
								value={still.softness}
								min={0}
								max={softnessMax}
								step={0.001}
								disabled={!still.enabled}
								oninput={(v) => setStill({ softness: v }, "still-softness")}
								display={percentOf(softnessMax)}
							/>
							<span class="val">{keyPct(still.softness / softnessMax)}</span>
						</div>

						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<div
							class="row"
							title="Clears specks of leftover background and small holes in the subject. Higher clears bigger ones, and rounds off fine detail. Double-click to reset."
							ondblclick={() => setStill({ clean: stillDefaults.clean })}
						>
							<label for="mo-clean">Clean up</label>
							<RangeSlider
								id="mo-clean"
								value={still.clean}
								min={0}
								max={STILL_CLEAN_MAX}
								step={1}
								disabled={!still.enabled}
								oninput={(v) => setStill({ clean: v }, "still-clean")}
							/>
							<span class="val">{still.clean}</span>
						</div>

						<div
							class="row stacked"
							title="Whole frame cuts background wherever it shows. Connected cuts only background joined to the frame's edge, so parts of the subject that match the background stay."
						>
							<span class="row-label">Reach</span>
							<div
								class="bar-cluster reach-toggle"
								role="group"
								aria-label="Reach"
							>
								<button
									class="tool-btn"
									class:open={!still.connected}
									aria-pressed={!still.connected}
									disabled={!still.enabled}
									onclick={() => setStill({ connected: false })}
								>
									Whole frame
								</button>
								<button
									class="tool-btn"
									class:open={still.connected}
									aria-pressed={still.connected}
									disabled={!still.enabled}
									onclick={() => setStill({ connected: true })}
								>
									Connected
								</button>
							</div>
						</div>

						<div
							class="row stacked"
							title={isImage
								? "Remove: what's under the brush counts as background and goes. Keep: what's under the brush is never cut. Hold Alt to switch while you paint."
								: "Remove: what's under the brush on this frame counts as background, and goes from every frame. Keep: what's under the brush is never cut. Hold Alt to switch while you paint."}
						>
							<span class="row-label">Brush</span>
							<div
								class="bar-cluster reach-toggle"
								role="group"
								aria-label="Brush"
							>
								<button
									class="tool-btn"
									class:open={!keeping}
									aria-pressed={!keeping}
									disabled={!still.enabled}
									onclick={() => (keeping = false)}
								>
									Remove
								</button>
								<button
									class="tool-btn"
									class:open={keeping}
									aria-pressed={keeping}
									disabled={!still.enabled}
									onclick={() => (keeping = true)}
								>
									Keep
								</button>
							</div>
							<p class="tool-note">
								{keeping
									? "Paint over parts of the subject that got cut. Nothing there is cut again."
									: isImage
										? "Paint over leftover background to take it out."
										: "Paint over leftover background on a frame where it shows. It goes from every frame."}
							</p>
						</div>

						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<div
							class="row"
							title="Size of the repair brush, as a share of the frame. Double-click to reset."
							ondblclick={() => (brush = BRUSH_DEFAULT)}
						>
							<label for="mo-brush">Brush size</label>
							<RangeSlider
								id="mo-brush"
								value={brush}
								min={0.02}
								max={0.5}
								step={0.01}
								oninput={(v) => (brush = v)}
								display={percent}
							/>
							<span class="val">{Math.round(brush * 100)}%</span>
						</div>
					{:else}
						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<div
							class="row"
							title="Size of the erase brush, as a share of the frame. Double-click to reset."
							ondblclick={() => (brush = BRUSH_DEFAULT)}
						>
							<label for="er-brush">Brush</label>
							<RangeSlider
								id="er-brush"
								value={brush}
								min={0.02}
								max={0.5}
								step={0.01}
								oninput={(v) => (brush = v)}
								display={percent}
							/>
							<span class="val">{Math.round(brush * 100)}%</span>
						</div>

						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<div
							class="row"
							title="How far the brush's edge fades. Double-click to reset."
							ondblclick={() => (softness = DEFAULT_BRUSH_SOFTNESS)}
						>
							<label for="er-softness">Softness</label>
							<RangeSlider
								id="er-softness"
								value={softness}
								min={0}
								max={1}
								step={0.01}
								oninput={(v) => (softness = v)}
								display={percent}
							/>
							<span class="val">{Math.round(softness * 100)}%</span>
						</div>

						<div class="row">
							<label for="er-restore">Paint back</label>
							<Checkbox
								id="er-restore"
								checked={restoring}
								onchange={(e) => (restoring = e.currentTarget.checked)}
							/>
						</div>

						{#if edit.mask && animatable}
							<!-- Position as sliders, not only Shift+drag on the preview: the drag is invisible. -->
							<!-- svelte-ignore a11y_no_static_element_interactions -->
							<div
								class="row"
								title="Where the erased shape sits, against where it was painted. Keyed, so the shape follows its subject across the clip. Double-click to reset."
								ondblclick={() => {
									beforeEdit();
									setMaskTransform({ ...maskXform, x: 0 });
								}}
							>
								<label for="er-x">Shape X</label>
								<RangeSlider
									id="er-x"
									value={maskXform.x}
									min={-1}
									max={1}
									step={0.005}
									oninput={(v) => {
										beforeEdit("mask-x");
										setMaskTransform({ ...maskXform, x: v });
									}}
									display={percent}
								/>
								<span class="val">{Math.round(maskXform.x * 100)}%</span>
							</div>

							<!-- svelte-ignore a11y_no_static_element_interactions -->
							<div
								class="row"
								title="Where the erased shape sits, against where it was painted. Keyed, so the shape follows its subject across the clip. Double-click to reset."
								ondblclick={() => {
									beforeEdit();
									setMaskTransform({ ...maskXform, y: 0 });
								}}
							>
								<label for="er-y">Shape Y</label>
								<RangeSlider
									id="er-y"
									value={maskXform.y}
									min={-1}
									max={1}
									step={0.005}
									oninput={(v) => {
										beforeEdit("mask-y");
										setMaskTransform({ ...maskXform, y: v });
									}}
									display={percent}
								/>
								<span class="val">{Math.round(maskXform.y * 100)}%</span>
							</div>

							<!-- svelte-ignore a11y_no_static_element_interactions -->
							<div
								class="row"
								title="How big the erased shape is drawn, against how it was painted. Keyed like its position, so a shape can grow as its subject comes closer. Double-click to reset."
								ondblclick={() => {
									beforeEdit();
									setMaskTransform({ ...maskXform, scale: 1 });
								}}
							>
								<label for="er-scale">Shape size</label>
								<RangeSlider
									id="er-scale"
									value={maskXform.scale}
									min={0.2}
									max={3}
									step={0.01}
									oninput={(v) => {
										beforeEdit("mask-scale");
										setMaskTransform({ ...maskXform, scale: v });
									}}
									display={percent}
								/>
								<span class="val">{Math.round(maskXform.scale * 100)}%</span>
							</div>
						{/if}
					{/if}
				</div>
			</div>
		</div>

		<div class="dialog-foot">
			<div class="bar-cluster">
				<button
					class="bar-icon"
					disabled={!history.canUndo}
					onclick={undo}
					title="Undo ({modKey}+Z)"
					aria-label="Undo"
				>
					<Undo2 size={13} />
				</button>
				<button
					class="bar-icon"
					disabled={!history.canRedo}
					onclick={redo}
					title="Redo ({modKey}+Shift+Z)"
					aria-label="Redo"
				>
					<Redo2 size={13} />
				</button>
			</div>
			<span class="foot-gap"></span>
			<button class="bar-key rec" onclick={reset}>Reset</button>
			<button class="bar-key done" onclick={onClose}>Done</button>
		</div>
	</div>
</div>

<style>
	/* The crop overlay is positioned against this, not the preview box. */
	.canvas-wrap {
		position: relative;
		display: block;
		line-height: 0;
		max-width: 100%;
		max-height: 100%;
	}

	.canvas-wrap canvas {
		display: block;
		width: 100%;
		height: 100%;
		/* A drag is a crop or a stroke; the dialog mustn't scroll under it. */
		touch-action: none;
	}

	.canvas-wrap canvas.tool-crop {
		cursor: crosshair;
	}

	.canvas-wrap canvas.tool-erase {
		cursor: cell;
	}

	.canvas-wrap canvas.tool-key {
		cursor: copy;
	}

	.canvas-wrap canvas.tool-motion {
		cursor: crosshair;
	}

	/* What a repair stroke will cover: red takes it out, green keeps it. */
	.brush-ring {
		position: absolute;
		border: 1.5px solid var(--rec);
		border-radius: 50%;
		box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.5);
		pointer-events: none;
	}

	.brush-ring.keep {
		border-color: var(--live);
	}

	.crop-shade {
		position: absolute;
		background: rgba(0, 0, 0, 0.6);
		pointer-events: none;
	}

	/* Under another tool the rectangle is not being edited, so it stops looking like a handle. */
	.crop-shade.idle {
		background: rgba(0, 0, 0, 0.75);
	}

	.crop-box {
		position: absolute;
		border: 1px dashed var(--live);
		pointer-events: none;
	}

	.crop-box.idle {
		border: 1px solid rgba(255, 255, 255, 0.25);
	}

	.crop-grip {
		position: absolute;
		width: 7px;
		height: 7px;
		background: var(--live);
		border-radius: 1px;
	}

	/* Pulled half off the corner so the square is centred on it. */
	.crop-grip.tl {
		left: -4px;
		top: -4px;
	}

	.crop-grip.tr {
		right: -4px;
		top: -4px;
	}

	.crop-grip.bl {
		left: -4px;
		bottom: -4px;
	}

	.crop-grip.br {
		right: -4px;
		bottom: -4px;
	}

	/* The tools as one segmented strip; the picked one is held down. */
	.tool-bar {
		display: flex;
		flex-shrink: 0;
	}

	/* Sized by their labels, so four fit across the panel. */
	.tool-bar .tool-btn {
		flex: 1 1 auto;
		gap: 0.3rem;
		padding: 0 0.3rem;
		white-space: nowrap;
	}

	.tool-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.35rem;
		flex: 1;
		height: 28px;
		padding: 0 0.4rem;
		border: none;
		border-left: 1px solid var(--line);
		background: none;
		color: var(--text-3);
		font-family: var(--font-mono);
		font-size: 0.62rem;
		font-weight: 600;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		cursor: pointer;
		transition:
			color var(--t-fast),
			background var(--t-fast);
	}

	.tool-btn:first-child {
		border-left: none;
	}

	.tool-btn:hover {
		color: var(--text);
		background: rgba(255, 255, 255, 0.05);
	}

	.tool-btn.open {
		background: rgba(255, 255, 255, 0.08);
		color: var(--text);
	}

	/* What the tool does, with its Reset beside it. */
	.tool-head {
		display: flex;
		align-items: flex-start;
		gap: 0.6rem;
		padding-bottom: 0.7rem;
		border-bottom: 1px solid var(--line);
	}

	.tool-note {
		margin: 0;
		font-size: 0.7rem;
		color: var(--text-3);
	}

	.tool-hint {
		flex: 1;
		margin: 0;
		font-size: 0.7rem;
		line-height: 1.45;
		color: var(--text-3);
	}

	.edit-overlay {
		position: fixed;
		inset: 0;
		z-index: 300;
		display: flex;
		align-items: center;
		justify-content: center;
		background: rgba(4, 4, 8, 0.72);
		backdrop-filter: blur(4px);
		-webkit-backdrop-filter: blur(4px);
		animation: overlay-in 0.16s cubic-bezier(0.2, 0.8, 0.2, 1);
	}

	/* A module lifted out of the rack: one surface with hairlines between its parts. */
	.edit-dialog {
		display: flex;
		flex-direction: column;
		width: min(1080px, calc(100vw - 3rem));
		height: min(720px, calc(100vh - 3rem));
		background: var(--surface);
		border: 1px solid var(--line-strong);
		border-radius: var(--r-3);
		box-shadow:
			inset 0 1px 0 rgba(255, 255, 255, 0.05),
			0 24px 64px rgba(4, 4, 8, 0.75);
		overflow: hidden;
		animation: dialog-in 0.2s cubic-bezier(0.2, 0.8, 0.2, 1);
	}

	@keyframes overlay-in {
		from {
			opacity: 0;
		}
	}

	@keyframes dialog-in {
		from {
			opacity: 0;
			transform: translateY(6px) scale(0.985);
		}
	}

	.dialog-head {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		flex-shrink: 0;
		padding: 0.7rem 0.85rem 0.7rem 1rem;
		border-bottom: 1px solid var(--line);
	}

	/* The engraved label, then the file it is about. */
	.dialog-title {
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
		flex: 1;
		min-width: 0;
	}

	.dialog-src {
		margin: 0;
		font-size: 0.82rem;
		font-weight: 500;
		line-height: 1.25;
		color: var(--text);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.dialog-meta {
		flex-shrink: 0;
		font-size: 0.62rem;
		letter-spacing: 0.06em;
		color: var(--text-3);
		white-space: nowrap;
	}

	.meta-sep {
		margin: 0 0.35rem;
		color: var(--text-4);
	}

	/* The picture and its transport on the left, every control on the right. */
	.dialog-body {
		display: flex;
		flex: 1;
		min-height: 0;
	}

	.stage {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 0.6rem;
		min-width: 0;
		padding: 0.85rem 1rem;
	}

	/* The controls, in a column off the bench with a hairline between. */
	.side {
		display: flex;
		flex-direction: column;
		flex-shrink: 0;
		gap: 0.7rem;
		width: 17.5rem;
		padding: 0.85rem 1rem;
		border-left: 1px solid var(--line);
		overflow-y: auto;
		scrollbar-width: thin;
	}

	/* Checkerboard, so a cut-out reads as transparent rather than as black. */
	.preview {
		display: flex;
		flex: 1;
		align-items: center;
		justify-content: center;
		min-height: 0;
		border: 1px solid var(--line);
		border-radius: var(--r-2);
		overflow: hidden;
		background-color: var(--sunken);
		background-image:
			linear-gradient(45deg, rgba(255, 255, 255, 0.05) 25%, transparent 25%),
			linear-gradient(-45deg, rgba(255, 255, 255, 0.05) 25%, transparent 25%),
			linear-gradient(45deg, transparent 75%, rgba(255, 255, 255, 0.05) 75%),
			linear-gradient(-45deg, transparent 75%, rgba(255, 255, 255, 0.05) 75%);
		background-size: 12px 12px;
		background-position:
			0 0,
			0 6px,
			6px -6px,
			-6px 0;
	}

	.preview canvas {
		cursor: crosshair;
	}

	/* Below this the two columns won't both hold their width, so they stack. */
	@media (max-width: 720px) {
		.edit-dialog {
			height: auto;
			max-height: calc(100vh - 3rem);
			overflow-y: auto;
		}

		.dialog-body {
			flex-direction: column;
		}

		.side {
			width: auto;
			overflow: visible;
			border-left: none;
			border-top: 1px solid var(--line);
		}

		.preview {
			min-height: 14rem;
		}

		.dialog-meta {
			display: none;
		}
	}

	.warn {
		margin: 0;
		padding: 1rem;
		font-size: 0.7rem;
		color: var(--text-3);
	}

	.transport {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		flex-shrink: 0;
	}

	.clock {
		color: var(--text-2);
	}

	/* Wider than the video bar's: 0.25× to 8× on a log track is five octaves. */
	.speed {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		flex-shrink: 0;
		width: 11rem;
		padding-left: 0.6rem;
		border-left: 1px solid var(--line);
	}

	.rows {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
	}

	/* Flex, not grid: RangeSlider's input is `flex: 1; width: 0`. */
	.row {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.row label {
		flex-shrink: 0;
		min-width: 6.5rem;
		font-size: 0.7rem;
		color: var(--text-2);
		/* The row's double-click resets the control; without this it also selects the label. */
		user-select: none;
	}

	.row .row-label {
		flex-shrink: 0;
		min-width: 6.5rem;
		font-size: 0.7rem;
		color: var(--text-2);
		user-select: none;
	}

	/* Same chips as the Mask's Key shape. */
	.key-points {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.35rem;
	}

	.key-point {
		position: relative;
		display: inline-flex;
	}

	.key-swatch {
		width: 20px;
		height: 20px;
		padding: 0;
		border: 1px solid var(--line);
		border-radius: 4px;
		cursor: pointer;
	}

	/* A point that's off: faded and struck through. */
	.key-point.off .key-swatch {
		opacity: 0.35;
		background-image: linear-gradient(
			to top right,
			transparent calc(50% - 1px),
			var(--text-2) 50%,
			transparent calc(50% + 1px)
		) !important;
	}

	.key-point.selected .key-swatch {
		border-color: var(--live);
		box-shadow: 0 0 0 1px var(--live);
	}

	.key-point-del {
		position: absolute;
		top: -5px;
		right: -5px;
		display: none;
		align-items: center;
		justify-content: center;
		width: 13px;
		height: 13px;
		padding: 0;
		border: none;
		border-radius: 50%;
		background: var(--ink);
		color: var(--text-2);
		cursor: pointer;
	}

	.key-point:hover .key-point-del,
	.key-point-del:focus-visible {
		display: inline-flex;
	}

	/* Beside the label column the toggle got too little width for its two labels. */
	.row.stacked {
		flex-direction: column;
		align-items: stretch;
		gap: 0.35rem;
	}

	.reach-toggle {
		display: flex;
	}

	/* Equal halves on one line, whatever the labels' lengths. */
	.reach-toggle .tool-btn {
		flex: 1 1 0;
		min-width: 0;
		white-space: nowrap;
		height: 24px;
		font-size: 0.56rem;
		letter-spacing: 0.08em;
	}

	.val {
		min-width: 2.6rem;
		font-family: var(--font-mono);
		font-variant-numeric: tabular-nums;
		font-size: 0.62rem;
		text-align: right;
		color: var(--text-3);
	}

	.dialog-foot {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		flex-shrink: 0;
		padding: 0.6rem 1rem;
		border-top: 1px solid var(--line);
	}

	/* Undo and redo sit at the left, away from Reset. */
	.foot-gap {
		flex: 1;
	}

	/* The one filled key: the way out. */
	.done {
		background: rgba(255, 255, 255, 0.08);
		color: var(--text);
	}
</style>
