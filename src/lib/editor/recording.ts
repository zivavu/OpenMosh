import type { EffectInstance } from "../effects";
import type { GlRenderer } from "../gl/renderer";
import {
	DEFAULT_AUDIO_RESPONSE,
	type AudioResponse,
} from "../audio/auto-range";
import { downloadBlob, recordVideo } from "../recorder";
import { cycleClock } from "../effects/cycle-clock.svelte";
import {
	getExportFormat,
	getExportQuality,
	getExportTransparent,
} from "../export-format.svelte";
import { preloadCaptionFonts } from "../caption";
import {
	createTextChainSource,
	preloadTextTimelineFonts,
	type ResolvedTextLayer,
	type TextTimeline,
} from "../text";
import { openDecodableVideo } from "../video/decode";
import { uprightFrame } from "../video/upright";
import type { AudioLinkGroup } from "../audio/audio-utils";
import {
	createFxLayerSource,
	flattenFxLayers,
	laneAudioResponse,
	type FxLane,
} from "./fx-lanes";
import type { MoshOptions } from "./mosh";
import { createMediaExportLayers } from "./media-export-layers";
import { createMediaChainSource, laneSourceIds } from "../media";
import type { MediaTimeline, ResolvedMediaLayer, SourceEdit } from "../media";
import type { Mesh } from "../mesh/mesh";
import type { SequenceSource } from "./sequence-sources.svelte";

const SEEK_FAILED =
	"The export stopped because the video couldn't be read past this point.";

export interface RecordingContext {
	fps: number;
	recordDuration: number;
	canvas: HTMLCanvasElement;
	renderer: GlRenderer;
	effects: EffectInstance[];
	trackFile: File | null;
	trackDuration: number;
	spanStart: number;
	spanEnd: number;
	isVideo: boolean;
	/** Whether the source video has an audio track; false means no audio is decoded/muxed. */
	videoHasAudio: boolean;
	videoEl: HTMLVideoElement | null;
	videoDuration: number;
	videoSpanStart: number;
	videoSpanEnd: number;
	/** Video playback speed factor (1 = normal). Defaults to 1. */
	videoSpeed?: number;
	/** The opened file; null in the Editor when its pool is empty. */
	file: File | null;
	/** Single mode's webcam; the export runs in real time, not frame by frame. */
	live?: HTMLVideoElement | null;
	/** Fired as the first live frame is taken, so the host can start the song. */
	onLiveStart?: () => void;
	/** Sequence mode: fx lanes over a blank base, on the master timeline. */
	sequence?: {
		moshOptions: MoshOptions;
		/** Master timeline length (audio track duration when masterIsAudio, else video duration). */
		duration: number;
		/** True when an external track drives the clock; clips are keyed to audio time. */
		masterIsAudio: boolean;
		/** Stacked effect lanes, run in lane order over the layers. */
		fxLanes?: FxLane[];
		/** The export span on the project timeline; overrides the track and video spans. */
		span?: { start: number; end: number };
		/** The span's sound, already mixed from every lane. */
		mix?: { mix: AudioBuffer | null; drive: AudioBuffer | null };
	} | null;
	onProgress: (p: number) => void;
	onFinalizing: () => void;
	onNotice?: (message: string) => void;
	signal: AbortSignal;
	/** Linear normalize gain to apply to audio. Defaults to 1.0. */
	normalizeGain?: number;
	/** How band levels are followed and shaped. Must match the preview. */
	audioResponse?: AudioResponse;
	/** Optional text lanes, keyed to the master clock. */
	textTimeline?: TextTimeline | null;
	/** Optional media lanes, on the same clock. */
	mediaTimeline?: MediaTimeline | null;
	/** What the media clips roll under; an auto clip re-rolls per tick. */
	moshOptions?: MoshOptions;
	/** The pool the media lanes draw from. Both modes have one. */
	layerSources?: SequenceSource[];
	/** Lookup for already-parsed 3D meshes, so export doesn't parse them again. */
	meshOf?: (id: string) => Mesh | undefined;
	/** Per-source edits: the rate each clip walks its media at. */
	sourceEdits?: Record<string, SourceEdit>;
	/** Master-clock time the export's frame 0 lands on. */
	textTimeOffset?: number;
	/** Frame-time-to-master-clock rate (video speed). */
	textTimeScale?: number;
	/** Song tempo, for beat-synced effects. 0 = unknown. */
	bpm?: number;
	/** Seconds into the song of its first beat. */
	beatOffset?: number;
	/** What the downloaded file is named after. */
	title?: string;
}

export async function executeRecording(ctx: RecordingContext): Promise<void> {
	const {
		fps,
		recordDuration,
		canvas,
		renderer,
		effects,
		trackFile,
		trackDuration,
		spanStart,
		spanEnd,
		isVideo,
		videoHasAudio,
		videoEl,
		videoDuration,
		videoSpanStart,
		videoSpanEnd,
		videoSpeed = 1,
		file,
		live = null,
		onLiveStart,
		onProgress,
		onFinalizing,
		signal,
		normalizeGain = 1.0,
		audioResponse = DEFAULT_AUDIO_RESPONSE,
		textTimeline = null,
		mediaTimeline = null,
		moshOptions,
		sourceEdits = {},
		layerSources = [],
		meshOf,
		textTimeOffset = 0,
		textTimeScale = 1,
		bpm = 0,
		beatOffset = 0,
	} = ctx;
	// The preview's mask tint must never reach a file.
	renderer.maskPreviewId = null;

	const hasExplicitAudio = !!trackFile && trackDuration > 0;
	const videoSpanDuration = videoSpanEnd - videoSpanStart;
	// Output-time length of the video span once playback speed is applied
	const playedSpanDuration = videoSpanDuration / videoSpeed;

	// Priority: audio span > video span > manual slider; each tier only if its
	// span duration > 0
	const projectSpan = ctx.sequence?.span;
	const exportDuration = projectSpan
		? projectSpan.end - projectSpan.start
		: hasExplicitAudio && spanEnd - spanStart > 0
			? spanEnd - spanStart
			: isVideo && videoDuration > 0 && videoSpanDuration > 0
				? playedSpanDuration
				: recordDuration;

	if (exportDuration < 0.1) {
		throw new Error(
			"That export is too short (0.1s minimum). Widen the span and try again.",
		);
	}

	// Looping is implicit: loop when video span is shorter than export duration
	const loopVideo =
		isVideo && videoSpanDuration > 0 && playedSpanDuration < exportDuration;

	// Map output time to a source-video timestamp, honoring speed + looping
	const sourceTimeAt = (time: number): number => {
		const srcElapsed = time * videoSpeed;
		return loopVideo && videoSpanDuration > 0
			? videoSpanStart + (srcElapsed % videoSpanDuration)
			: Math.min(videoSpanStart + srcElapsed, videoSpanEnd);
	};
	// Only decode the video's own audio when it has a track; decodeAudioData throws on silence.
	const videoFile = isVideo ? file : null;
	const useVideoSourceAudio = !!videoFile && !hasExplicitAudio && videoHasAudio;

	// A span dragged shut plays as no span at all, so the song exports whole too.
	const songSpanShut = hasExplicitAudio && !(spanEnd - spanStart > 0);
	const audioStart = projectSpan
		? projectSpan.start
		: hasExplicitAudio
			? songSpanShut
				? 0
				: spanStart
			: isVideo
				? videoSpanStart
				: 0;
	// When explicit audio is present, audioEnd is always spanEnd (the full selected span)
	const audioEnd = hasExplicitAudio
		? songSpanShut
			? trackDuration
			: spanEnd
		: isVideo
			? videoSpanEnd
			: exportDuration;

	if (isVideo && videoEl) videoEl.pause();

	// Every clip carries its own chain, so captions can live outside the base
	// one too.
	await preloadCaptionFonts([
		...effects,
		...(ctx.sequence?.fxLanes ?? []).flatMap((l) =>
			l.clips.flatMap((c) => c.effects),
		),
		...(mediaTimeline?.lanes ?? []).flatMap((l) =>
			l.clips.flatMap((c) => c.effects),
		),
	]);
	await preloadTextTimelineFonts(textTimeline);
	signal.throwIfAborted();

	// Sequential WebCodecs decode: each packet decoded at most once, vs. a seek per frame.
	let videoFrames: AsyncGenerator<
		import("mediabunny").VideoSample | null,
		void,
		unknown
	> | null = null;

	let videoInput: { dispose(): void } | null = null;
	if (videoFile && videoEl) {
		const opened = await openDecodableVideo(videoFile);
		videoInput = opened?.input ?? null;
		if (opened) {
			const totalFrames = Math.ceil(exportDuration * fps);
			// One timestamp per recorder frame, so the generator stays in lockstep with onBeforeRender.
			const frameTimes = function* () {
				for (let i = 0; i < totalFrames; i++) {
					yield sourceTimeAt(i / fps);
				}
			};
			videoFrames = opened.sink.samplesAtTimestamps(frameTimes());
		}
	}

	// A video that errors never fires `seeked`, which would stall the export unannounced.
	const seekBeforeRender = async (_frameIndex: number, time: number) => {
		const video = videoEl!;
		if (video.error) throw new Error(SEEK_FAILED);
		await new Promise<void>((resolve, reject) => {
			const settle = (failed: boolean) => {
				video.removeEventListener("seeked", onSeeked);
				video.removeEventListener("error", onError);
				if (failed) reject(new Error(SEEK_FAILED));
				else resolve();
			};
			const onSeeked = () => settle(false);
			const onError = () => settle(true);
			video.addEventListener("seeked", onSeeked);
			video.addEventListener("error", onError);
			video.currentTime = sourceTimeAt(time);
		});
		renderer.updateSourceFrame(video);
	};

	// Single mode's video: one sample per recorder frame, uploaded as it lands.
	let lastSampleTs = Number.NaN;
	const decodeBeforeRender = async () => {
		const sample = (await videoFrames!.next()).value;
		if (!sample) return;
		if (sample.timestamp === lastSampleTs) {
			sample.close();
			return;
		}
		lastSampleTs = sample.timestamp;
		const frame = await uprightFrame(sample);
		renderer.updateSourceFrame(frame);
		frame.close();
	};

	// Live camera: the frame is due at `start + time`; wait for it, then grab.
	let liveStart = 0;
	const liveBeforeRender = async (_frameIndex: number, time: number) => {
		if (!liveStart) {
			liveStart = performance.now();
			onLiveStart?.();
		}
		const wait = liveStart + time * 1000 - performance.now();
		if (wait > 0) await new Promise<void>((r) => setTimeout(r, wait));
		renderer.updateSourceFrame(live!);
	};

	// Sequence mode: fx lanes over a blank base; clip times live on the master clock.
	const sequence = ctx.sequence;
	const seqTimeAt = (time: number): number =>
		sequence?.masterIsAudio ? audioStart + time : sourceTimeAt(time);

	// Cloned: this chain gets each frame's audio-link values, which must not reach the clips.
	const fxSource =
		sequence && (sequence.fxLanes?.length ?? 0) > 0
			? createFxLayerSource(
					() => sequence.fxLanes,
					() => sequence.moshOptions,
					{ clone: true },
				)
			: null;
	/** Rebuilt per frame: each active lane under its own response. */
	const audioGroupsRef: { current: AudioLinkGroup[] | null } = {
		current: null,
	};
	const effectsRef = sequence
		? {
				current: effects.map((e): EffectInstance => ({
					...e,
					values: { ...e.values },
					volumeLinks: e.volumeLinks ? { ...e.volumeLinks } : undefined,
				})),
			}
		: undefined;

	let exportLayers: Awaited<ReturnType<typeof createMediaExportLayers>> | null =
		null;

	const fxLaneById = new Map((sequence?.fxLanes ?? []).map((l) => [l.id, l]));

	const sequenceBeforeRender = (_frameIndex: number, time: number) => {
		const t = seqTimeAt(time);
		// The base is black; the layers are the picture.
		const fxLayers = fxSource?.(t) ?? [];
		effectsRef!.current = flattenFxLayers(fxLayers);
		audioGroupsRef.current =
			fxLayers.length > 0
				? fxLayers.map((layer) => {
						const lane = fxLaneById.get(layer.laneId);
						return {
							scope: layer.laneId,
							effects: layer.effects,
							response: lane
								? laneAudioResponse(lane, audioResponse)
								: audioResponse,
						};
					})
				: null;
		// Rendered through the same layered call the preview uses, so a lane's fade ramps here too.
		return (
			textLayers: ResolvedTextLayer[],
			mediaLayers: ResolvedMediaLayer[],
		) => renderer.render([], time, textLayers, fxLayers, mediaLayers);
	};

	const chainNeedsAudio = (list: readonly EffectInstance[]) => {
		for (const e of list) {
			if (e.enabled && e.defId === "audio-bars") return true;
			if (e.volumeLinks) {
				for (const _ in e.volumeLinks) return true;
			}
		}
		return false;
	};
	const clipNeedsAudio = (c: { mode?: string; effects: EffectInstance[] }) =>
		c.mode === "interval" || chainNeedsAudio(c.effects);
	const needsAudioAnalysis =
		chainNeedsAudio(effects) ||
		(sequence?.fxLanes ?? []).some(
			(l) => l.enabled && l.clips.some(clipNeedsAudio),
		) ||
		(mediaTimeline?.enabled
			? mediaTimeline.lanes.some(
					(l) => l.enabled && l.clips.some(clipNeedsAudio),
				)
			: false) ||
		(textTimeline?.enabled
			? textTimeline.lanes.some(
					(l) => l.enabled && l.clips.some(clipNeedsAudio),
				)
			: false);

	// A file gets every frame of a live generator, in full.
	const { generatorQuality, capGeneratorRate } = renderer;
	renderer.generatorQuality = "full";
	renderer.capGeneratorRate = false;
	try {
		// Keyed by lane, matching how the preview driver holds its decoders.
		const laneSources = new Map<string, string[]>();
		if (mediaTimeline?.enabled) {
			for (const lane of mediaTimeline.lanes) {
				if (!lane.enabled) continue;
				const ids = laneSourceIds(lane);
				if (ids.length > 0) laneSources.set(lane.id, ids);
			}
		}
		if (laneSources.size > 0) {
			exportLayers = await createMediaExportLayers(
				layerSources,
				laneSources,
				renderer,
				Math.max(canvas.width, canvas.height),
				meshOf,
			);
		}
		signal.throwIfAborted();
		const modelIds = new Set(
			(layerSources ?? []).filter((s) => s.kind === "model").map((s) => s.id),
		);
		const cutLists = new Map(
			layerSources.flatMap((s) => (s.cutList ? [[s.id, s.cutList]] : [])),
		);
		// Same resolver the preview builds, so interval rolls reproduce exactly.
		const mediaChains =
			mediaTimeline && moshOptions
				? createMediaChainSource(() => moshOptions, {
						clone: true,
						isModel: (id) => modelIds.has(id),
						cutList: (id) => cutLists.get(id),
					})
				: null;
		const textChains =
			textTimeline && moshOptions
				? createTextChainSource(() => moshOptions, { clone: true })
				: null;
		const container = getExportFormat();
		const blob = await recordVideo({
			duration: exportDuration,
			fps,
			canvas,
			renderer,
			normalizeGain,
			audioResponse,
			textTimeline,
			mediaTimeline: exportLayers ? mediaTimeline : null,
			mediaChains,
			textChains,
			sourceEdits,
			sourceDurations: Object.fromEntries(
				layerSources.map((s) => [s.id, s.duration]),
			),
			mediaLayerSink: exportLayers
				? (layers) => exportLayers!.advance(layers)
				: null,
			textTimeOffset,
			textTimeScale,
			bpm,
			beatOffset,
			needsAudioAnalysis,
			cycleClock: { ...cycleClock() },
			effects: effects.map((e): EffectInstance => ({
				...e,
				values: { ...e.values },
				volumeLinks: e.volumeLinks ? { ...e.volumeLinks } : undefined,
			})),
			onProgress,
			onFinalizing,
			onNotice: ctx.onNotice,
			container,
			transparent: getExportTransparent(),
			quality: getExportQuality(),
			signal,
			...(ctx.sequence?.mix && { audioMix: ctx.sequence.mix }),
			// Explicit audio track: always include for both mux output and FFT reactivity
			...(hasExplicitAudio && {
				audioFile: trackFile!,
				audioStart,
				audioEnd,
			}),
			// Video source audio: include when no explicit track, loop if video loops
			...(useVideoSourceAudio &&
				videoFile && {
					audioFile: videoFile,
					audioStart,
					audioEnd,
					audioSpeed: videoSpeed,
					...(loopVideo && { loopAudio: true }),
				}),
			...(sequence
				? { onBeforeRender: sequenceBeforeRender }
				: live
					? { onBeforeRender: liveBeforeRender }
					: isVideo && videoEl
						? {
								onBeforeRender: videoFrames
									? decodeBeforeRender
									: seekBeforeRender,
							}
						: {}),
			...(effectsRef && { effectsRef, audioGroupsRef }),
		});
		downloadBlob(blob, container, ctx.title);
	} finally {
		renderer.generatorQuality = generatorQuality;
		renderer.capGeneratorRate = capGeneratorRate;
		// Stops mediabunny's pre-decode pipeline and closes its decoder on abort/error.
		// Not awaited: a cancel can leave a read pending, and return() queues behind it.
		void videoFrames?.return().catch(() => {});
		videoInput?.dispose();
		exportLayers?.dispose();
	}
}
