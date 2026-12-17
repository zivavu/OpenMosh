import type { MoshOptions } from "../editor/mosh";
import type { EffectInstance } from "../effects";
import type { GlRenderer } from "../gl/renderer";
import { downloadBlob, recordVideo } from "../recorder";
import {
	getExportFormat,
	getExportQuality,
	getExportTransparent,
} from "../export-format.svelte";
import { preloadCaptionFonts } from "../caption";
import { createTextChainSource, preloadTextTimelineFonts } from "../text";
import { SlideshowFrameDriver, slideIndexAtTime } from "./frame-driver";
import { cloneEffects } from "./sequencer";
import { withRetries } from "./load-retry";
import { decodeFittedOffThread } from "./slide-bitmap";
import type { SlideshowConfig, SlideshowSlide } from "./types";
import { SlideVideoSampler } from "./video-sampler";

const EXPORT_IMAGE_CACHE_MAX = 12;
const EXPORT_IMAGE_PREFETCH = 4;
const EXPORT_SAMPLER_CACHE_MAX = 4;

export interface SlideshowRecordContext {
	fps: number;
	slides: SlideshowSlide[];
	config: SlideshowConfig;
	baseEffects: EffectInstance[];
	/** Null = silent export; length then comes from noAudioDuration. */
	audioFile: File | null;
	audioStart: number;
	audioEnd: number;
	/** Export length in seconds when no audio track is set. */
	noAudioDuration?: number;
	/** Linear normalize gain applied to audio before FFT analysis and muxing. */
	normalizeGain?: number;
	canvas: HTMLCanvasElement;
	renderer: GlRenderer;
	/** If set, recording uses these dimensions instead of the first slide's image size. */
	outputWidth?: number;
	outputHeight?: number;
	moshOptions: MoshOptions;
	onProgress: (p: number) => void;
	onFinalizing: () => void;
	onNotice?: (message: string) => void;
	signal: AbortSignal;
	/** What the downloaded file is named after. */
	title?: string;
}

export async function executeSlideshowRecording(
	ctx: SlideshowRecordContext,
): Promise<void> {
	const {
		fps,
		slides,
		config,
		baseEffects,
		audioFile,
		audioStart,
		audioEnd,
		normalizeGain = 1.0,
		canvas,
		renderer,
		outputWidth,
		outputHeight,
		moshOptions,
		onProgress,
		onFinalizing,
		signal,
	} = ctx;
	// The preview's mask tint must never reach a file.
	renderer.maskPreviewId = null;

	const duration = audioFile
		? audioEnd - audioStart
		: Math.max(0.5, ctx.noAudioDuration ?? 5);

	const maxTex = renderer.maxTextureSize;
	const decodeCap =
		outputWidth && outputHeight
			? Math.min(maxTex, Math.max(outputWidth, outputHeight))
			: maxTex;

	// Sliding-window bitmap and video sampler caches bound peak memory on large slideshows.
	const imageMap = new Map<string, ImageBitmap>();
	const imageJobs = new Map<string, Promise<ImageBitmap | null>>();
	const samplerMap = new Map<string, SlideVideoSampler>();
	const samplerJobs = new Map<string, Promise<SlideVideoSampler | null>>();
	const failedIds = new Set<string>();
	let notifiedUnreadable = false;
	let disposed = false;

	const noteUnreadable = (id: string, err?: unknown) => {
		if (failedIds.has(id)) return;
		failedIds.add(id);
		console.warn(`Slide ${id} couldn't be read for the export:`, err);
		if (!notifiedUnreadable) {
			notifiedUnreadable = true;
			ctx.onNotice?.(
				"One or more slides couldn't be read and will be blank in the video",
			);
		}
	};

	const touchLru = <K, V>(map: Map<K, V>, key: K, value: V) => {
		map.delete(key);
		map.set(key, value);
	};

	const evictImages = (keepId: string) => {
		for (const [id, bmp] of imageMap) {
			if (imageMap.size <= EXPORT_IMAGE_CACHE_MAX) break;
			if (id === keepId) continue;
			bmp.close();
			imageMap.delete(id);
		}
	};

	const evictSamplers = (keepId: string) => {
		for (const [id, sampler] of samplerMap) {
			if (samplerMap.size <= EXPORT_SAMPLER_CACHE_MAX) break;
			if (id === keepId) continue;
			sampler.dispose();
			samplerMap.delete(id);
		}
	};

	const loadImage = (slide: SlideshowSlide): Promise<ImageBitmap | null> => {
		const cached = imageMap.get(slide.id);
		if (cached) {
			touchLru(imageMap, slide.id, cached);
			return Promise.resolve(cached);
		}
		if (failedIds.has(slide.id)) return Promise.resolve(null);
		const pending = imageJobs.get(slide.id);
		if (pending) return pending;
		// The URL is read on each try: a generated slide's can be replaced meanwhile.
		const read = async () => {
			const res = await fetch(slide.objectUrl);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			return decodeFittedOffThread(await res.blob(), decodeCap);
		};
		const job = withRetries(read, signal)
			.then((bmp) => {
				if (disposed) {
					bmp.close();
					return null;
				}
				touchLru(imageMap, slide.id, bmp);
				evictImages(slide.id);
				return bmp;
			})
			.catch((err) => {
				if (!disposed && !signal.aborted) noteUnreadable(slide.id, err);
				return null;
			})
			.finally(() => imageJobs.delete(slide.id));
		imageJobs.set(slide.id, job);
		return job;
	};

	const loadSampler = (
		slide: SlideshowSlide,
	): Promise<SlideVideoSampler | null> => {
		const cached = samplerMap.get(slide.id);
		if (cached) {
			touchLru(samplerMap, slide.id, cached);
			return Promise.resolve(cached);
		}
		if (failedIds.has(slide.id)) return Promise.resolve(null);
		const pending = samplerJobs.get(slide.id);
		if (pending) return pending;
		const job = withRetries(() => SlideVideoSampler.create(slide.file), signal)
			.then((sampler) => {
				if (!sampler || disposed) {
					sampler?.dispose();
					if (!disposed) noteUnreadable(slide.id);
					return null;
				}
				touchLru(samplerMap, slide.id, sampler);
				evictSamplers(slide.id);
				return sampler;
			})
			.catch((err) => {
				if (!disposed && !signal.aborted) noteUnreadable(slide.id, err);
				return null;
			})
			.finally(() => samplerJobs.delete(slide.id));
		samplerJobs.set(slide.id, job);
		return job;
	};

	const ensureSlideAt = async (index: number) => {
		const slide = slides[index];
		if (!slide) return;
		if (slide.kind === "image") await loadImage(slide);
		else await loadSampler(slide);
		for (let k = 1; k <= EXPORT_IMAGE_PREFETCH && k < slides.length; k++) {
			const next = slides[(index + k) % slides.length];
			if (next.kind === "image") void loadImage(next);
		}
	};

	let blob: Blob;
	const container = getExportFormat();
	try {
		const firstSlide = slides[0];
		if (firstSlide.kind === "video") {
			const sampler = await loadSampler(firstSlide);
			if (sampler) renderer.initVideoSource(sampler.width, sampler.height);
		} else {
			const firstImg = await loadImage(firstSlide);
			if (firstImg) renderer.loadImage(firstImg);
		}
		if (
			outputWidth != null &&
			outputHeight != null &&
			outputWidth > 0 &&
			outputHeight > 0
		) {
			renderer.resize(outputWidth, outputHeight);
		}

		const effectsRef = { current: cloneEffects(baseEffects) };

		// Same driver the preview runs on, so slide selection, per-beat effects and
		// video advancement match.
		const driver = new SlideshowFrameDriver({
			getConfig: () => config,
			getSlides: () => slides,
			baseEffects,
			getMoshOptions: () => moshOptions,
			getRenderer: () => renderer,
			sources: {
				getImage: (slide) => imageMap.get(slide.id),
				getSampler: (slide) => samplerMap.get(slide.id),
			},
			blankMissing: true,
		});

		await preloadCaptionFonts(baseEffects);
		await preloadTextTimelineFonts(config.text);

		blob = await recordVideo({
			onNotice: ctx.onNotice,
			container,
			transparent: getExportTransparent(),
			quality: getExportQuality(),
			duration,
			fps,
			canvas,
			renderer,
			effects: baseEffects,
			effectsRef,
			onProgress,
			onFinalizing,
			signal,
			// Clips are placed against audio time; a silent export starts its beat
			// clock at 0, so the offset follows the same rule the driver uses.
			textTimeline: config.text?.enabled ? config.text : null,
			textChains: createTextChainSource(() => moshOptions, { clone: true }),
			textTimeOffset: audioFile ? audioStart : 0,
			bpm: config.bpm,
			beatOffset: audioFile ? config.beatOffset : 0,
			...(audioFile && { audioFile, audioStart, audioEnd, normalizeGain }),
			async onBeforeRender(_frameIndex: number, time: number) {
				// time is 0..duration (recording window); segments use "seconds from
				// audio start" (silent export: the beat clock starts at 0)
				const at = time + (audioFile ? audioStart : 0);
				const idx = slideIndexAtTime(at, config, slides.length);
				if (idx >= 0) await ensureSlideAt(idx);
				const frame = driver.advance(at);
				// Video slides must have their frame uploaded before this frame renders.
				if (frame.ready) await frame.ready;
				effectsRef.current = frame.effects;
			},
		});
	} finally {
		disposed = true;
		for (const bmp of imageMap.values()) bmp.close();
		imageMap.clear();
		for (const sampler of samplerMap.values()) sampler.dispose();
		samplerMap.clear();
	}

	downloadBlob(blob, container, ctx.title);
}
