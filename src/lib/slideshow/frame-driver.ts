import type { MoshOptions } from "../editor/mosh";
import type { EffectInstance } from "../effects";
import type { GlRenderer, SourceImage } from "../gl/renderer";
import { beatAtTime } from "./beat-clock";
import { cloneEffects, computeEffectsForBeat } from "./sequencer";
import type { SlideshowConfig, SlideshowSlide } from "./types";
import type { SlideVideoSampler } from "./video-sampler";

/** beatAtTime's "stopped" sentinel (subdivision 0). */
const HOLD_BEAT = Number.MAX_SAFE_INTEGER;

/** Slide index under the playhead at `time`, matching what playback holds there. */
export function slideIndexAtTime(
	time: number,
	config: SlideshowConfig,
	slideCount: number,
): number {
	if (slideCount <= 0) return -1;
	if (!(config.bpm > 0) || !Number.isFinite(config.bpm)) return 0;
	const t = Math.max(0, time);
	const beat = beatAtTime(
		t,
		config.bpm,
		config.beatOffset,
		config.segments,
		config.subdivision,
	);
	if (beat.index !== HOLD_BEAT) return beat.index % slideCount;

	// Inside a stop (subdivision 0): walk back across earlier segment edges to
	// find the last running beat whose slide is being held.
	const earlier = config.segments
		.flatMap((s) =>
			s.endTime != null ? [s.startTime, s.endTime] : [s.startTime],
		)
		.filter((edge) => edge > 0 && edge <= t)
		.sort((a, b) => b - a);
	for (const edge of earlier) {
		const prev = beatAtTime(
			Math.max(0, edge - 1e-6),
			config.bpm,
			config.beatOffset,
			config.segments,
			config.subdivision,
		);
		if (prev.index !== HOLD_BEAT) return prev.index % slideCount;
	}
	return 0;
}

export interface SlideshowFrameSources {
	getImage(slide: SlideshowSlide): SourceImage | undefined;
	getSampler(slide: SlideshowSlide): SlideVideoSampler | undefined;
}

export interface SlideshowFrameDriverOptions {
	/** Read live: preview applies config edits mid-playback. */
	getConfig: () => SlideshowConfig;
	getSlides: () => SlideshowSlide[];
	baseEffects: EffectInstance[];
	getMoshOptions: () => MoshOptions;
	/** Read per frame: the preview's renderer is rebuilt on WebGL context loss. */
	getRenderer: () => GlRenderer;
	sources: SlideshowFrameSources;
	/** Whether a video slide's advance may stall waiting for its decoder. Export
	 * needs the exact frame; preview holds the one on screen instead. */
	waitForFrames?: boolean;
	/** Every source is loaded up front (an export), so a slide without one couldn't be
	 * read: it shows blank instead of holding the slide before it. */
	blankMissing?: boolean;
}

export interface SlideshowFrame {
	effects: EffectInstance[];
	/** Resolves once this frame's video-slide upload has landed, or null when
	 * there is nothing to wait for. Export awaits it; preview ignores it. */
	ready: Promise<void> | null;
}

/**
 * Beat to frame resolution shared by the live preview and the export, so what a
 * preview shows and what an export writes can't drift apart.
 */
export class SlideshowFrameDriver {
	#getConfig: () => SlideshowConfig;
	#getSlides: () => SlideshowSlide[];
	#baseEffects: EffectInstance[];
	#getMoshOptions: () => MoshOptions;
	#getRenderer: () => GlRenderer;
	#sources: SlideshowFrameSources;
	#waitForFrames: boolean;
	#blankMissing: boolean;

	#smoothState: { effects: EffectInstance[] };
	#effects: EffectInstance[];
	#lastBeatIndex = -1;
	#currentSlideId: string | null = null;
	#disposed = false;

	constructor(opts: SlideshowFrameDriverOptions) {
		this.#getConfig = opts.getConfig;
		this.#getSlides = opts.getSlides;
		this.#baseEffects = opts.baseEffects;
		this.#getMoshOptions = opts.getMoshOptions;
		this.#getRenderer = opts.getRenderer;
		this.#sources = opts.sources;
		this.#waitForFrames = opts.waitForFrames ?? true;
		this.#blankMissing = opts.blankMissing ?? false;
		this.#smoothState = { effects: cloneEffects(opts.baseEffects) };
		this.#effects = cloneEffects(opts.baseEffects);
	}

	/**
	 * Resolve the frame at `time` (seconds on the beat timeline). A video slide
	 * is shown at the moment `time` picks out of its clip, so the same song
	 * position always yields the same frame.
	 */
	advance(time: number): SlideshowFrame {
		const config = this.#getConfig();
		const slides = this.#getSlides();
		const { index: beatIndex } = beatAtTime(
			Math.max(0, time),
			config.bpm,
			config.beatOffset,
			config.segments,
			config.subdivision,
		);

		// Stopped (subdivision 0): hold the current slide and effects.
		if (beatIndex === HOLD_BEAT || slides.length === 0) {
			return { effects: this.#effects, ready: null };
		}

		const slide = slides[beatIndex % slides.length];
		if (!slide) return { effects: this.#effects, ready: null };

		// A slide still decoding keeps the previous texture and retries every frame
		// (currentSlideId only advances once the upload happened).
		if (slide.kind === "image" && slide.id !== this.#currentSlideId) {
			const img = this.#sources.getImage(slide);
			if (img) {
				this.#getRenderer().updateSourceImage(img);
				this.#currentSlideId = slide.id;
			} else if (this.#blankMissing) {
				this.#getRenderer().clearSource();
				this.#currentSlideId = slide.id;
			}
		}

		if (beatIndex !== this.#lastBeatIndex) {
			this.#lastBeatIndex = beatIndex;
			this.#effects = computeEffectsForBeat(
				config,
				this.#baseEffects,
				this.#smoothState,
				this.#getMoshOptions(),
			);
		}

		let ready: Promise<void> | null = null;
		if (slide.kind === "video") {
			if (
				this.#blankMissing &&
				slide.id !== this.#currentSlideId &&
				!this.#sources.getSampler(slide)
			) {
				this.#getRenderer().clearSource();
			}
			ready = this.#advanceVideo(slide, time);
			this.#currentSlideId = slide.id;
		}

		return { effects: this.#effects, ready };
	}

	/** Stop late video uploads from landing after playback ends. */
	dispose() {
		this.#disposed = true;
	}

	#advanceVideo(slide: SlideshowSlide, time: number): Promise<void> | null {
		const sampler = this.#sources.getSampler(slide);
		if (!sampler) return null;
		if (!this.#waitForFrames && typeof sampler.takeSync === "function") {
			const syncFrame = sampler.takeSync(time);
			if (syncFrame !== "async") {
				if (syncFrame) {
					this.#getRenderer().updateSourceFrame(syncFrame);
					syncFrame.close();
				}
				return null;
			}
		}
		// The clip runs against the song, not its own appearances: a slide that
		// comes back shows where the track has got to.
		return sampler.at(time, this.#waitForFrames).then((frame) => {
			if (!frame) return;
			// Landed after the cut: the slide on screen now is another one's.
			const current = this.#currentSlideId === slide.id;
			if (!this.#disposed && current) {
				this.#getRenderer().updateSourceFrame(frame);
			}
			frame.close();
		});
	}
}
