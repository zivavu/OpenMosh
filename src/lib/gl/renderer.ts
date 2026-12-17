import { getDefinition, type EffectInstance } from "../effects";
import { hexToVec3, rgbToHex } from "../color";
import {
	MASK_BRUSH_UNIT,
	MASK_EFFECT_ID,
	MASK_REACH_UNIT,
	isMaskEffect,
} from "../effects/catalog/mask";
import { KEY_REACH_SEED_FRAG, setKeyUniforms } from "../color-key";
import { keyUniforms } from "../effects/mask-keys";
import { ensureFontLoaded, fontsVersion } from "../text-overlay";
import { drawTextToCanvas, textSignature } from "../text/render-text-clip";
import type { ResolvedTextLayer } from "../text/resolve";
import {
	MASK_SDF_RANGE,
	MASK_SDF_SOFT,
	type MaskCentre,
	type MaskField,
	maskShift,
	maskToSdf,
} from "../media/mask-sdf";
import {
	altLayerKey,
	mediaLayerSides,
	type MediaLayerSide,
	type ResolvedMediaLayer,
} from "../media/resolve";
import {
	isIdleSourceEdit,
	sampleSourceEdit,
	wrapSourceTime,
	type SourceEdit,
} from "../media/source-edit";
import type { MediaStyle } from "../media/types";
import type { SlideFrame } from "../media/cut-list";
import {
	CAPTION_EFFECT_ID,
	captionSignature,
	drawCaptionToCanvas,
	readCaptionParams,
} from "../caption";
import { DEFAULT_AUDIO_RESPONSE } from "../audio/auto-range";
import { dropSpectrumBars, stepSpectrumBars } from "../audio/spectrum-bars";
import {
	cancelPendingProgram,
	clearShaderCache,
	createProgram,
	finishProgram,
	getUniformLocations,
	isProgramComplete,
	startProgram,
	type ParallelShaderCompile,
	type PendingProgram,
} from "./utils";
import { effectFrameSize, PYRAMID_DOWN_FRAG } from "./shader-lib";
import {
	VERTEX_SHADER,
	PASSTHROUGH_FRAG,
	LAYER_EDGE_FRAG,
	TEXT_BLEND_FRAG,
	TEXT_MOVE_FRAG,
	LAYER_TRANSFORM_FRAG,
	LAYER_PLACE_PLAIN_FRAG,
	LAYER_PLACE_AXIS_FRAG,
	LAYER_PLACE_COMPOSITE_FRAG,
	EFFECT_SHADERS,
	type EffectShaderDef,
} from "./effect-shaders";
import { KeyReachPass, ReachFill, setKeyPointUniforms } from "./key-pass";
import { PlateMatte } from "./plate-matte";
import { MeshPass } from "./mesh-pass";
import {
	ShaderSpecPass,
	type ShaderMotion,
	type ShaderSpec,
} from "../generators/shader-pass";
import { PARKED_CANVAS_STYLE } from "./parked-canvas";
import {
	isGeneratorEffect,
	LiveMotion,
	liveKind,
	liveValues,
	type LiveKind,
	type LiveSpec,
} from "../generators/live";
import { isCarrierEffect } from "../effects/carriers";
import { fitTextureSize } from "./preview-size";
import type { Mesh } from "../mesh";
import {
	meshCamera,
	modelFootprint,
	TRANSFORM_3D_ID,
	type Transform3dValues,
} from "../mesh/camera";
import { TRANSITION_SHADERS } from "./transition-shaders";
import {
	isStillMove,
	type TextMove,
	type TextOverlayBlendMode,
} from "../text-overlay";
import {
	TRACKING_EFFECT_ID,
	computeSaliency,
	lumFromRGBA,
	hudParamSignature,
	readTrackingParams,
	syncBoxes,
	resolveFrame,
	trackBoxes,
	drawTrackingToCanvas,
	trackingFrameSignature,
	type TrackingParams,
	type TrackingState,
} from "../tracking";
import {
	analyzeBlocks,
	BLOCK_FILLS,
	blocksParamSignature,
	buildLinkRibbons,
	RIBBON_FLOATS,
	RIBBON_MAX_FLOATS,
	BLOCKS_TEX_H,
	BLOCKS_TEX_W,
	easeBlocks,
	gridFromRGBA,
	newBlocksState,
	packBlocks,
	reanalyzeBlocks,
	type BlocksState,
} from "../tracking/blocks";
import {
	BLOCKS_FRAG,
	BLOCKS_POOL_FRAG,
	RIBBON_FRAG,
	RIBBON_VERT,
} from "../tracking/blocks-shader";

/** Cached 2D-drawn overlay texture; `sig` covers everything the draw depends on. */
interface OverlayTexture {
	tex: WebGLTexture;
	w: number;
	h: number;
	sig: string;
	mipmapped?: boolean;
	pivot?: [number, number] | null;
	/** True when `tex` is borrowed from `stillTextureCache` rather than owned by the lane. */
	cached?: boolean;
	cacheKey?: string;
	/** The share of the texture the last draw kept after the source's crop. */
	crop?: { w: number; h: number };
}

interface StillCacheEntry {
	tex: WebGLTexture;
	w: number;
	h: number;
	mipmapped: boolean;
	bytes: number;
}

/** GPU budget for cached cut-list slide textures so fast cuts reuse resident textures. */
const MAX_STILL_CACHE_BYTES = 256 * 1024 * 1024;

function liveSignature(
	w: number,
	h: number,
	aa: number,
	spec: ShaderSpec,
	motion: ShaderMotion,
): string {
	const c = spec.colors;
	const base = `${w}x${h}@${aa}|${spec.gen}|${spec.seed}|${spec.offset[0]},${spec.offset[1]}|${spec.scale}|${spec.angle}|${spec.light}|${spec.contrast}|${spec.gamma}|${spec.grain}|${c[0]},${c[1]},${c[2]},${c[3]},${c[4]}`;
	if (spec.gen === "gradient") {
		return `${base}|${spec.mode}|${spec.warp}|${spec.spread}|${spec.thresh}|${spec.soft}|${motion.phase}`;
	}
	const p = spec.params;
	const ph = motion.phases;
	const r = motion.radii;
	return `${base}|${spec.field}|${spec.domain}|${spec.cycles}|${spec.style ?? 0}|${p[0]},${p[1]},${p[2]},${p[3]}|${motion.anchor[0]},${motion.anchor[1]}|${ph[0]},${ph[1]},${ph[2]},${ph[3]}|${r[0]},${r[1]},${r[2]},${r[3]}|${motion.linPhase}|${motion.seedBase}`;
}

interface LiveLayer {
	spec: LiveSpec;
	fbo: WebGLFramebuffer | null;
	sig: string;
	motion: LiveMotion;
	/** Seconds of clock since it last stepped, held while a redraw waits. */
	pending: number;
}

export type GeneratorQuality = "full" | "preview" | "light";

/** Supersampling for a live generator in a file, under the 3× a still gets. */
const LIVE_GENERATOR_AA = 2;
/** The lighter preview's resolution, by kind: soft fields hold up at half size; rings'
 * fine lines don't. */
const LIGHT_GENERATOR_SCALE: Record<LiveKind, number> = {
	gradient: 0.5,
	plasma: 0.5,
	rings: 1,
};
/** A capped preview redraws a live generator at most this often. */
const GENERATOR_FRAME = 1 / 60;

/** Framebuffer statuses already reported, so a broken target logs once. */
const reportedFBOStatuses = new Set<number>();

/** Effect ids already warned about, so a stale preset logs once, not per frame. */
const reportedUnknownEffects = new Set<string>();

interface PyramidLevel {
	w: number;
	h: number;
	down: WebGLTexture;
	downFBO: WebGLFramebuffer;
	up: WebGLTexture;
	upFBO: WebGLFramebuffer;
}

interface CompiledProgram {
	program: WebGLProgram;
	uniforms: Record<string, WebGLUniformLocation>;
}

/** How a source whose aspect differs from the output is fitted (mixed media pool only). */
export type SourceFit = "stretch" | "contain" | "cover";

/** A still source the renderer can upload. ImageBitmap is the cheap form (already decoded). */
export type SourceImage = HTMLImageElement | ImageBitmap;

function imageWidth(image: SourceImage): number {
	return image instanceof HTMLImageElement ? image.naturalWidth : image.width;
}

function imageHeight(image: SourceImage): number {
	return image instanceof HTMLImageElement ? image.naturalHeight : image.height;
}

/** Copies drawn down to the texture limit, per image, so a re-upload doesn't redraw. */
const fittedImages = new WeakMap<SourceImage, HTMLCanvasElement>();

/** A layer with its chain already rendered, ready to composite. */
interface PreparedLayer {
	tex: WebGLTexture;
	/** Order among all layers. Prepared layers arrive already sorted by it. */
	z: number;
	opacity: number;
	blendMode: TextOverlayBlendMode;
}

/** Where a media layer's frame sits, in output pixels. The placement pass's
 * alpha is the only coverage downstream reads. */
interface LayerBox {
	drawW: number;
	drawH: number;
	/** Centre, in frame uv. */
	cx: number;
	cy: number;
	/** Radians, clockwise. */
	rot: number;
	/** Mirrored across that axis: a negative scale. */
	flipX?: boolean;
	flipY?: boolean;
}

type ChainOp =
	| { kind: "effect"; eff: EffectInstance }
	| { kind: "layer"; layer: PreparedLayer };

/** The effects, then the layers over the finished frame. Callers pass layers
 * sorted by z. */
function buildChainOps(
	effects: EffectInstance[],
	layers: PreparedLayer[],
): ChainOp[] {
	const ops: ChainOp[] = [];
	for (const eff of effects) {
		// A live generator's settings feed its layer's picture, a text clip's motion its
		// placement; neither is a pass.
		if (eff.enabled && !isCarrierEffect(eff.defId))
			ops.push({ kind: "effect", eff });
	}
	for (const layer of layers) ops.push({ kind: "layer", layer });
	return ops;
}

/** A Mask's scope ends at the top of its own lane, even with the lanes run as one
 * chain. Only worked out when some lane holds a Mask. */
function laneScopeStarts(
	post: PostChainLayer[],
): Set<EffectInstance> | undefined {
	if (!post.some((l) => l.effects.some((e) => e.enabled && isMaskEffect(e)))) {
		return undefined;
	}
	const starts = new Set<EffectInstance>();
	for (const l of post) {
		const first = l.effects.find((e) => e.enabled);
		if (first) starts.add(first);
	}
	return starts;
}

function lastMaskIndex(ops: ChainOp[]): number {
	for (let i = ops.length - 1; i >= 0; i--) {
		const op = ops[i];
		if (op.kind === "effect" && isMaskEffect(op.eff)) return i;
	}
	return -1;
}

/** One stacked fx lane's contribution for a frame. A weight below 1 mixes the
 * lane's output back over its input, fading its clip in and out. */
export interface PostChainLayer {
	effects: EffectInstance[];
	/** 0 = lane absent, 1 = fully applied. */
	weight: number;
	/** Place in the stack shared with the layers; higher runs later. */
	z: number;
}

/** One rung of the stack over the root chain: a prepared layer, a deferred media
 * layer (evaluated & placed+composited in one pass), or an fx lane's chain. */
type StackStep =
	| { kind: "layer"; layer: PreparedLayer }
	| { kind: "media"; layer: ResolvedMediaLayer }
	| { kind: "fx"; lane: PostChainLayer };

function buildStack(
	layers: PreparedLayer[],
	post: PostChainLayer[],
	deferredMedia: ResolvedMediaLayer[] = [],
): StackStep[] {
	const steps: StackStep[] = [
		...layers.map((layer) => ({ kind: "layer" as const, layer })),
		...deferredMedia.map((layer) => ({ kind: "media" as const, layer })),
		...post.map((lane) => ({ kind: "fx" as const, lane })),
	];
	return steps.sort((a, b) => stepZ(a) - stepZ(b));
}

function stepZ(step: StackStep): number {
	return step.kind === "fx" ? step.lane.z : step.layer.z;
}

/** Lanes that actually change the frame, in stack order. Sorted here because the
 * flattened fast path concatenates them into one chain. */
function livePostLayers(layers: PostChainLayer[]): PostChainLayer[] {
	return layers
		.filter((l) => l.weight > 0 && l.effects.some((e) => e.enabled))
		.sort((a, b) => a.z - b.z);
}

/** True when every live lane applies at full strength, so they run as one concatenated chain. */
function allFullWeight(layers: PostChainLayer[]): boolean {
	return layers.every((l) => l.weight >= 1);
}

/** Collect instance ids into `live`, so feedback buffers survive the GC. */
function addInstanceIds(live: Set<string>, effects: EffectInstance[]): void {
	for (const e of effects) live.add(e.instanceId);
}

function addLayerInstanceIds(
	live: Set<string>,
	layers: ResolvedTextLayer[],
): void {
	for (const layer of layers) addInstanceIds(live, layer.effects);
}

function addMediaInstanceIds(
	live: Set<string>,
	layers: ResolvedMediaLayer[],
): void {
	for (const side of mediaLayerSides(layers))
		addInstanceIds(live, side.effects);
}

function addPostInstanceIds(live: Set<string>, post: PostChainLayer[]): void {
	for (const l of post) addInstanceIds(live, l.effects);
}

/** A layer the preview outlines by its drawn pixels. See GlRenderer.traceHighlight. */
export type HighlightTarget =
	{ kind: "media"; laneId: string } | { kind: "text"; clipId: string };

export function highlightKey(target: HighlightTarget): string {
	return target.kind === "media"
		? `media:${target.laneId}`
		: `text:${target.clipId}`;
}

export interface LayerHighlight {
	/** highlightKey of the target it was traced for. */
	key: string;
	/** Null when the layer wasn't on screen. */
	image: ImageData | null;
}

/** One clear texel; see GlRenderer.clearSource. */
const CLEAR_PIXEL = new Uint8Array([0, 0, 0, 0]);

/** Model boxes grow in steps of this many pixels. */
const MODEL_BOX_STEP = 16;
/** A model's texture is at most this many times the frame's longer side. */
const MODEL_MAX_TEXTURE = 2;
/** How far a layer's chain buffer grows past the frame to keep its media sharp
 * inside a bleed margin; a wider bleed renders the media softer from here. */
const MAX_LAYER_CHAIN_SCALE = 2;
/** Preview caps wide bleeds tighter than export so stacked bled layers stay fluid. */
const MAX_PREVIEW_LAYER_CHAIN_SCALE = 1.5;
/** Pixel ceiling for bled layer chains in preview once the canvas itself is large
 * (1080p/1440p fullscreen): keeps small previews 1.5× sharp without 4K buffers per layer. */
const PREVIEW_LAYER_CHAIN_MAX_PIXELS = 1920 * 1080;
/** A rotation this small still lands a layer's pixels on the frame's. */
const UNROTATED = 1e-6;
/** Chain buffer sets kept for bled layers, one per size in use. */
const MAX_LAYER_CHAIN_SETS = 12;
/** Idle frames before an unused chain buffer set or pooled feedback pair is freed. */
const LAYER_CHAIN_IDLE_FRAMES = 120;
/** Retired feedback pairs held for reuse by auto-mosh cuts at the same layer size. */
const MAX_FEEDBACK_POOL = 8;

interface FxFeedbackPair {
	textures: [WebGLTexture, WebGLTexture];
	fbos: [WebGLFramebuffer, WebGLFramebuffer];
	idx: number;
	hdr: boolean;
	/** The size it was made at: a layer's chain can change size under it. */
	w: number;
	h: number;
}

/** What a chain sizes from the frame, held for a layer whose chain runs bigger than
 * it. Swapped in for that chain alone; the field names mirror the renderer's own. */
interface LayerChainSet {
	imgW: number;
	imgH: number;
	/** The frame's own `effectFrame`, which effects measure pixels in. */
	chainFrame: [number, number] | null;
	ppTextures: [WebGLTexture, WebGLTexture] | null;
	ppFBOs: [WebGLFramebuffer, WebGLFramebuffer] | null;
	hdrTextures: [WebGLTexture, WebGLTexture] | null;
	hdrFBOs: [WebGLFramebuffer, WebGLFramebuffer] | null;
	hdrW: number;
	hdrH: number;
	pyramidLevels: PyramidLevel[];
	maskBase: { tex: WebGLTexture; fbo: WebGLFramebuffer } | null;
	/** The media placed for the chain, and where the chain ends. */
	src: { tex: WebGLTexture; fbo: WebGLFramebuffer };
	dst: { tex: WebGLTexture; fbo: WebGLFramebuffer };
	/** Render sequence number when this set was last used. */
	lastUsed: number;
}

export class GlRenderer {
	private gl: WebGL2RenderingContext;
	/** Whether half-float textures can be rendered to. */
	private floatTargets: boolean;
	private _maxTextureSize: number;
	private quadVAO: WebGLVertexArrayObject;
	private quadVBO: WebGLBuffer | null = null;
	private sourceTexture: WebGLTexture | null = null;
	private sourceFit: SourceFit = "contain";
	/** True while sourceTexture holds the 1×1 CLEAR_PIXEL from clearSource(). */
	private sourceIsClear = false;
	/** Second source texture, holding the outgoing media while a transition runs.
	 * Only allocated once a transition crosses two different sources. */
	private altSourceTexture: WebGLTexture | null = null;
	private altTexW = 0;
	private altTexH = 0;
	private altStageTexture: WebGLTexture | null = null;
	private altStageFBO: WebGLFramebuffer | null = null;
	private altStageDirty = true;
	/** Output-sized copy of the source, letterboxed or cropped. Only allocated when
	 * a source's aspect differs from the output. */
	private stageTexture: WebGLTexture | null = null;
	private stageFBO: WebGLFramebuffer | null = null;
	private stageDirty = true;
	private liveMediaKeys = new Set<string>();
	private liveTextKeys = new Set<string>();
	private cachedEffectFrame: [number, number] = [0, 0];
	private cachedEffectFrameW = 0;
	private cachedEffectFrameH = 0;
	/** Allocated dimensions of sourceTexture, so per-frame uploads take the
	 * texSubImage2D fast path when the size is unchanged. */
	private srcTexW = 0;
	private srcTexH = 0;
	private ppTextures: [WebGLTexture, WebGLTexture] | null = null;
	private ppFBOs: [WebGLFramebuffer, WebGLFramebuffer] | null = null;
	/** Final result buffer, needed only when an overlay composites over the chain;
	 * otherwise the last effect draws straight to the canvas. */
	private fbTexture: WebGLTexture | null = null;
	private fbFBO: WebGLFramebuffer | null = null;
	/** Half-float ping-pong for HDR multi-pass effects (bloom/blur), at half the
	 * output resolution: the Gaussian pre-passes are low-frequency, so half-res is fine. */
	private hdrTextures: [WebGLTexture, WebGLTexture] | null = null;
	private hdrFBOs: [WebGLFramebuffer, WebGLFramebuffer] | null = null;
	private hdrW = 0;
	private hdrH = 0;
	/** Mip levels for pyramid pre-passes, from half the HDR size down. */
	private pyramidLevels: PyramidLevel[] = [];
	private pyramidDownProgram: CompiledProgram | null = null;
	/** Per-side outputs for transitions: chain A and chain B render into these. */
	private sceneTextures: [WebGLTexture, WebGLTexture] | null = null;
	private sceneFBOs: [WebGLFramebuffer, WebGLFramebuffer] | null = null;
	/** Holds a finished transition blend while a post chain runs over it. Only
	 * allocated when something stacks on top of a blend. */
	private blendTexture: WebGLTexture | null = null;
	private blendFBO: WebGLFramebuffer | null = null;
	/** Rotation for the stacked fx lanes. Three, not two: fading a lane needs its
	 * input and output readable while a third takes the mix. */
	private stackTextures: WebGLTexture[] | null = null;
	private stackFBOs: WebGLFramebuffer[] | null = null;
	private programBySource = new Map<string, CompiledProgram>();
	private pendingBySource = new Map<string, PendingProgram>();
	private transitionPrograms = new Map<string, CompiledProgram>();
	/** Private history buffers for feedback-reading effects (u_feedback), keyed by
	 * instanceId: each feeds back its own output, so downstream effects can't loop. */
	private fxFeedback = new Map<string, FxFeedbackPair>();
	/** Retired feedback pairs pooled by size/format so auto-mosh cuts reuse GPU buffers. */
	private fxFeedbackPool: { pair: FxFeedbackPair; lastUsed: number }[] = [];
	private passthrough: CompiledProgram;
	private compiled = new Map<
		string,
		{
			program: CompiledProgram;
			def: EffectShaderDef;
			prePasses?: {
				program: CompiledProgram;
				linearFilter?: boolean;
				feedback?: boolean;
				pyramid?: boolean;
				skip?: (values: Record<string, number | string>) => boolean;
			}[];
		}
	>();
	private textBlendProgram: CompiledProgram | null = null;
	private textMoveProgram: CompiledProgram | null = null;
	private layerTransformProgram: CompiledProgram | null = null;
	private layerPlacePlainProgram: CompiledProgram | null = null;
	private layerPlaceAxisProgram: CompiledProgram | null = null;
	private layerPlaceCompositeProgram: CompiledProgram | null = null;
	/** How many painted shapes stay resident: loose enough not to thrash a hand-keyed
	 * track, tight enough to bound a long session. */
	private static readonly MAX_MASK_TEXTURES = 24;
	/** Reused for turning decoded masks into distance fields. */
	private maskScratch: HTMLCanvasElement | null = null;
	/** One erase mask per source, and the data URL it was decoded from. */
	private maskTextures = new Map<
		string,
		{
			tex: WebGLTexture;
			url: string;
			ready: boolean;
			/** Middle of the erased region, for aligning a morph. See maskShift. */
			centre: MaskCentre;
		}
	>();

	/** Painted Mask effects, decoded once per painting. Coverage, not distance fields. */
	private brushTextures = new Map<
		string,
		{ tex: WebGLTexture; ready: boolean }
	>();
	/** A Mask being painted, read straight off the painting canvas each frame. */
	private liveBrush: {
		instanceId: string;
		/** The painting last committed: clip chains render from copies with new ids. */
		paint: string;
		canvas: HTMLCanvasElement;
		tex: WebGLTexture;
		dirty: boolean;
	} | null = null;
	/** The Mask whose area the preview tints. Never set while exporting. */
	maskPreviewId: string | null = null;
	/** How strongly, 0..1, so the preview can ease the tint in and out. */
	maskPreviewStrength = 1;
	/** A Key colour tinted alone, or -1 for the whole Mask. */
	maskPreviewKey = -1;
	/** A colour wanted from where a Mask's scope starts, read on the next draw. */
	private maskPick: {
		instanceId: string;
		u: number;
		v: number;
		done: (hex: string) => void;
	} | null = null;
	private pickTarget: { tex: WebGLTexture; fbo: WebGLFramebuffer } | null =
		null;
	/** Where a Mask's scope started, kept apart from the ping-pong that overwrites it. */
	private maskBase: { tex: WebGLTexture; fbo: WebGLFramebuffer } | null = null;

	/** The connected key's fill; its programs and buffers are built on first use. */
	private keyReach: KeyReachPass;
	/** The Key shape's touching fill, run per Mask over where its scope starts. */
	private maskReach: ReachFill;
	/** The still background cut, compared against each source's plate. */
	private plateMatte: PlateMatte;
	/** Still background plates, decoded once per plate. */
	private plateTextures = new Map<
		string,
		{ tex: WebGLTexture; w: number; h: number; ready: boolean }
	>();
	private static readonly MAX_PLATE_TEXTURES = 8;

	/** Solo: chainSource hands back black rather than the source. Requested for the
	 * next render and cleared by it, so a caller that never asks can't inherit it. */
	private pendingBlank = false;
	private blankSource = false;
	/** Solo: lanes still driven but not drawn, whose textures the next render keeps. */
	private heldMediaLayers: ResolvedMediaLayer[] = [];
	private blankTex: WebGLTexture | null = null;
	private mediaScratch: { tex: WebGLTexture; fbo: WebGLFramebuffer } | null =
		null;
	/** By size, least recently used first. */
	private layerChainSets = new Map<string, LayerChainSet>();
	private renderSeq = 0;
	private checkedFbo = false;
	private checkedHdrFbo = false;
	/** Set while a layer's chain runs at its own size: effects still measure the frame. */
	private chainFrame: [number, number] | null = null;
	/** Uploaded (pre-effect) media per media lane, keyed by lane id. */
	private mediaLayerTextures = new Map<string, OverlayTexture>();
	/** Targets onto the lanes drawing slides in a slideshow's frame, by lane key. */
	private framedLayerFBOs = new Map<string, WebGLFramebuffer>();
	/** A framed slide's raw upload, drawn into its lane's frame straight away. */
	private frameStage: { tex: WebGLTexture; w: number; h: number } | null = null;
	/** LRU cache of uploaded cut-list slide textures on the GPU. */
	private stillTextureCache = new Map<string, StillCacheEntry>();
	private stillCacheBytes = 0;
	/** Reusable FBO for rendering framed cut-list slides into cached textures. */
	private slideCacheFBO: WebGLFramebuffer | null = null;
	/** Lanes showing a 3D model, and which one; their texture is redrawn every frame. */
	private modelLayers = new Map<string, string>();
	/** Last drawn pose/camera key per model layer, to skip redundant redraws. */
	private modelDrawKeys = new Map<string, string>();
	/** A model lane's box in frame pixels, before the lane's scale; set as it draws. */
	private modelBoxes = new Map<
		string,
		{ w: number; h: number; dx: number; dy: number }
	>();
	private meshPass: MeshPass;
	/** Lanes showing a live generator, redrawn whenever its settings or motion move. */
	private generatorLayers = new Map<string, LiveLayer>();
	private specPass: ShaderSpecPass | null = null;
	/** Single mode's source when it's a live generator: drawn onto the source texture
	 * before the chain runs, from the chain's own generator settings. */
	private liveSource:
		| (LiveLayer & {
				/** The source texture `fbo` draws into; a new one needs a new target. */
				tex: WebGLTexture | null;
		  })
		| null = null;
	/** How live generators draw: "full" supersamples them, for a file; the preview
	 * draws them at 1×, or "light" under that (the "Optimize live generators"
	 * setting). Export and saved frames set "full". */
	generatorQuality: GeneratorQuality = "full";
	/** A preview shortcut: live generators redraw at most 60 times a second. */
	capGeneratorRate = false;
	/** Per-source edits, keyed by source id. See setSourceEdits. */
	private sourceEdits = new Map<string, SourceEdit>();
	/** Per-source media length, keyed by source id. See setSourceDurations. */
	private sourceDurations = new Map<string, number>();
	/** Drawn (pre-effect) text per clip, keyed by clip id. */
	private textLayerTextures = new Map<string, OverlayTexture>();
	private textTexturePool: { tex: WebGLTexture; w: number; h: number }[] = [];
	private textLayerCanvas: HTMLCanvasElement | null = null;
	/** Scratch targets holding each layer's own chain output for this frame. */
	private layerBuffers: { tex: WebGLTexture; fbo: WebGLFramebuffer }[] = [];
	private layerBlendBuffers: { tex: WebGLTexture; fbo: WebGLFramebuffer }[] =
		[];
	private imgW = 0;
	private imgH = 0;
	/** How much of the chain buffer the media fills, centred; under 1 when a layer bleeds. */
	private chainMediaFill = 1;
	/** Width over height of what the chain lands on: a media layer's box, or 0 for the frame. */
	private chainAspect = 0;
	private lastTime = -1;
	/** Refilled every frame by beginLiveIds, so the GC pass costs no allocation. */
	private liveIds = new Set<string>();
	/** Reused by getEffectTime; read out before the next call overwrites it. */
	private effectTimeOut = { time: 0, delta: 0 };
	private phaseMap = new Map<string, number>();

	/** Caption overlay textures, keyed by instanceId: one chain can hold any number
	 * of captions. */
	private captionTextures = new Map<string, OverlayTexture>();
	private captionCanvas: HTMLCanvasElement | null = null;

	private trackingStates = new Map<string, TrackingState>();
	private trackingCanvas: HTMLCanvasElement | null = null;
	private trackingTexture: WebGLTexture | null = null;
	private trackingTexW = 0;
	private trackingTexH = 0;
	/** Signature of the HUD currently uploaded in trackingTexture (skip redraws). */
	private lastTrackingSig = "";
	private blocksProgram: CompiledProgram | null = null;
	private blocksPoolProgram: CompiledProgram | null = null;
	private blocksData: WebGLTexture | null = null;
	private blocksBuf = new Float32Array(BLOCKS_TEX_W * BLOCKS_TEX_H * 4);
	private ribbonBuf = new Float32Array(RIBBON_MAX_FLOATS);
	private ribbon: {
		program: CompiledProgram;
		vao: WebGLVertexArrayObject;
		vbo: WebGLBuffer;
	} | null = null;
	private salFBO: WebGLFramebuffer | null = null;
	private salTexture: WebGLTexture | null = null;
	private salBuf: Uint8Array | null = null;
	private salW = 0;
	private salH = 0;
	/** PBO for non-blocking saliency readback + the in-flight fence, if any. */
	private salPBO: WebGLBuffer | null = null;
	private salFence: WebGLSync | null = null;
	private salPending: {
		state: TrackingState;
		params: TrackingParams;
		time: number;
	} | null = null;

	/** Asked for by traceHighlight, consumed by the next render. */
	private highlightRequest: {
		target: HighlightTarget;
		w: number;
		h: number;
	} | null = null;
	/** The requested layer's prepared texture, found while preparing layers. */
	private highlightTex: WebGLTexture | null = null;
	private highlightTarget: {
		tex: WebGLTexture;
		fbo: WebGLFramebuffer;
		pbo: WebGLBuffer;
		w: number;
		h: number;
		pixels: Uint8ClampedArray<ArrayBuffer>;
	} | null = null;
	private highlightFence: WebGLSync | null = null;
	private highlightPendingKey = "";
	private highlightResult: LayerHighlight | null = null;
	/** Small target the canvas is shrunk into when a roll is judged. */
	private sampleTarget: {
		tex: WebGLTexture;
		fbo: WebGLFramebuffer;
		w: number;
		h: number;
	} | null = null;

	constructor(private canvas: HTMLCanvasElement) {
		// antialias defaults to true, which multisamples and resolves the default
		// framebuffer every present; every pass here is a full-viewport quad with no edge.
		const gl = canvas.getContext("webgl2", {
			preserveDrawingBuffer: true,
			antialias: false,
			// Premultiplied, which `drawPass` writes: some compositors show a straight-alpha
			// canvas as if it were premultiplied, so a soft glow turns into a bright wash.
			premultipliedAlpha: true,
		});
		if (!gl) throw new Error("WebGL2 not supported");
		this.gl = gl;
		this.keyReach = new KeyReachPass(gl);
		this.maskReach = new ReachFill(gl, KEY_REACH_SEED_FRAG);
		this.plateMatte = new PlateMatte(gl);
		this.meshPass = new MeshPass(gl);
		// Without either, half-float targets are incomplete and the blur and glow
		// passes would draw nothing; 8-bit keeps them working, with less headroom.
		this.floatTargets =
			!!gl.getExtension("EXT_color_buffer_float") ||
			!!gl.getExtension("EXT_color_buffer_half_float");
		this._maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
		this.quadVAO = this.createQuad();
		this.passthrough = this.compile(PASSTHROUGH_FRAG);
		this.textBlendProgram = this.compile(TEXT_BLEND_FRAG);
		this.textMoveProgram = this.compile(TEXT_MOVE_FRAG);
		this.layerTransformProgram = this.compile(LAYER_TRANSFORM_FRAG);
		this.layerPlacePlainProgram = this.compile(LAYER_PLACE_PLAIN_FRAG);
		this.layerPlaceAxisProgram = this.compile(LAYER_PLACE_AXIS_FRAG);
		this.layerPlaceCompositeProgram = this.compile(LAYER_PLACE_COMPOSITE_FRAG);
		// Effect and transition programs compile on first use: linking all ~60 costs
		// Firefox nearly two seconds on the main thread, and a constructor can't yield.
	}

	/** How a canvas parked in <body> is styled to hold its GL context without
	 * affecting the page: `position:fixed` with an explicit 1px box, not `absolute`. */
	static readonly PARKED_CANVAS_STYLE = PARKED_CANVAS_STYLE;

	/** Pre-compile all shaders on a hidden 1x1 canvas so the first real render
	 * doesn't pay for it. */
	static warmup(): { canvas: HTMLCanvasElement; renderer: GlRenderer } {
		// Sweep any warm canvas parked from a previous cycle. Only direct children of
		// <body>: one adopted into an editor is still in use.
		for (const stale of document.body.querySelectorAll(
			":scope > canvas[data-openmosh-warm]",
		)) {
			stale.remove();
		}
		const canvas = document.createElement("canvas");
		canvas.width = 1;
		canvas.height = 1;
		canvas.dataset.openmoshWarm = "1";
		canvas.style.cssText = GlRenderer.PARKED_CANVAS_STYLE;
		document.body.appendChild(canvas);
		const renderer = new GlRenderer(canvas);
		return { canvas, renderer };
	}

	/** Point at the canvas element after it has moved in the DOM. The GL context
	 * stays intact. */
	adoptCanvas(canvas: HTMLCanvasElement) {
		this.canvas = canvas;
	}

	/** The largest texture side this GPU takes. */
	get maxTextureSize(): number {
		return this._maxTextureSize;
	}

	/** Whether this GPU renders into float/half-float textures. */
	get hasFloatTargets(): boolean {
		return this.floatTargets;
	}

	/** The image as it can go on a texture: past the GPU's limit it would upload
	 * blank, so a copy drawn down to fit goes instead. */
	private fitImage(image: SourceImage): TexImageSource {
		const w = imageWidth(image);
		const h = imageHeight(image);
		const max = this.maxTextureSize;
		if (w <= max && h <= max) return image;
		let fitted = fittedImages.get(image);
		if (!fitted) {
			const size = fitTextureSize(w, h, max);
			fitted = document.createElement("canvas");
			fitted.width = size.width;
			fitted.height = size.height;
			fitted.getContext("2d")?.drawImage(image, 0, 0, size.width, size.height);
			fittedImages.set(image, fitted);
		}
		return fitted;
	}

	loadImage(image: SourceImage) {
		const fitted = this.fitImage(image);
		const { width, height } = fitTextureSize(
			imageWidth(image),
			imageHeight(image),
			this.maxTextureSize,
		);
		if (!this.resetSource(width, height)) return;
		const gl = this.gl;
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, fitted);
		this.sourceIsClear = false;
		this.stageDirty = true;
	}

	loadVideo(video: HTMLVideoElement) {
		if (!this.resetSource(video.videoWidth, video.videoHeight)) return;
		const gl = this.gl;
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
		this.sourceIsClear = false;
		this.stageDirty = true;
	}

	/** Allocate the source texture and FBOs for externally-decoded VideoFrames
	 * (WebCodecs preview). */
	initVideoSource(w: number, h: number) {
		this.resetSource(w, h);
		this.sourceIsClear = false;
		this.stageDirty = true;
	}

	/** Size the frame with nothing on the source texture: the sequence editor's
	 * base, black under the layers. */
	initBlankSource(w: number, h: number) {
		if (!this.resetSource(w, h)) return;
		this.clearSource();
	}

	/** Put one clear pixel on the source texture, stretched over the frame by the
	 * fit: cheaper than clearing a full-size texture. */
	clearSource() {
		if (!this.sourceTexture) return;
		const gl = this.gl;
		gl.bindTexture(gl.TEXTURE_2D, this.sourceTexture);
		gl.texImage2D(
			gl.TEXTURE_2D,
			0,
			gl.RGBA,
			1,
			1,
			0,
			gl.RGBA,
			gl.UNSIGNED_BYTE,
			CLEAR_PIXEL,
		);
		this.srcTexW = 1;
		this.srcTexH = 1;
		this.sourceIsClear = true;
		this.stageDirty = true;
	}

	/** Size the output to `w`x`h` and hand back a freshly bound source texture.
	 * False when the dimensions aren't usable: a 0x0 source texture breaks every later draw. */
	private resetSource(w: number, h: number): boolean {
		if (w === 0 || h === 0) return false;
		const gl = this.gl;
		const sameSize =
			this.imgW === w &&
			this.imgH === h &&
			this.sourceTexture !== null &&
			this.ppTextures !== null &&
			this.ppFBOs !== null;
		this.imgW = w;
		this.imgH = h;
		if (this.canvas.width !== w) this.canvas.width = w;
		if (this.canvas.height !== h) this.canvas.height = h;
		if (this.liveSource) this.liveSource.sig = "";

		if (sameSize) {
			gl.bindTexture(gl.TEXTURE_2D, this.sourceTexture);
			if (this.srcTexW !== w || this.srcTexH !== h) {
				gl.texImage2D(
					gl.TEXTURE_2D,
					0,
					gl.RGBA,
					w,
					h,
					0,
					gl.RGBA,
					gl.UNSIGNED_BYTE,
					null,
				);
				this.srcTexW = w;
				this.srcTexH = h;
			}
			return true;
		}

		if (this.sourceTexture) gl.deleteTexture(this.sourceTexture);
		this.sourceTexture = this.createTexture(w, h);
		this.srcTexW = w;
		this.srcTexH = h;

		this.setupPingPong();
		// setupPingPong binds its own textures last, so rebind before returning:
		// callers upload straight into TEXTURE_2D.
		gl.bindTexture(gl.TEXTURE_2D, this.sourceTexture);
		return true;
	}

	/** Wall-clock ms spent uploading frames since the reader last zeroed it, and the
	 * switch that collects it. Off by default: a stat nobody shows costs no clock read. */
	measureUploads = false;
	uploadMs = 0;

	/** What the chain actually runs at, and what the source texture holds: a preview
	 * drawing far more pixels than it shows is invisible from the outside without them. */
	get sizes() {
		return {
			w: this.imgW,
			h: this.imgH,
			srcW: this.srcTexW,
			srcH: this.srcTexH,
		};
	}

	#timeUpload(upload: () => void) {
		if (!this.measureUploads) return upload();
		const started = performance.now();
		upload();
		this.uploadMs += performance.now() - started;
	}

	updateSourceFrame(source: HTMLVideoElement | VideoFrame) {
		if (!this.sourceTexture) return;
		// Skip uploads while the element has no decoded frame (seeking or stalled):
		// Firefox uploads zeros, flashing black instead of holding the frame
		if (
			source instanceof HTMLVideoElement &&
			(source.readyState < 2 || source.videoWidth === 0)
		) {
			return;
		}
		const w =
			source instanceof HTMLVideoElement
				? source.videoWidth
				: source.displayWidth;
		const h =
			source instanceof HTMLVideoElement
				? source.videoHeight
				: source.displayHeight;
		const gl = this.gl;
		gl.bindTexture(gl.TEXTURE_2D, this.sourceTexture);
		this.sourceIsClear = false;
		this.stageDirty = true;
		// Fast path: texSubImage2D writes into the existing allocation, where
		// texImage2D would reallocate and revalidate storage every frame.
		this.altStageDirty = true;
		this.#timeUpload(() => {
			if (w === this.srcTexW && h === this.srcTexH) {
				gl.texSubImage2D(
					gl.TEXTURE_2D,
					0,
					0,
					0,
					gl.RGBA,
					gl.UNSIGNED_BYTE,
					source,
				);
			} else {
				gl.texImage2D(
					gl.TEXTURE_2D,
					0,
					gl.RGBA,
					gl.RGBA,
					gl.UNSIGNED_BYTE,
					source,
				);
				this.srcTexW = w;
				this.srcTexH = h;
			}
		});
	}

	updateSourceImage(original: SourceImage) {
		if (!this.sourceTexture) return;
		if (this.liveSource) this.liveSource.sig = "";
		const gl = this.gl;
		const image = this.fitImage(original);
		const { width: w, height: h } = fitTextureSize(
			imageWidth(original),
			imageHeight(original),
			this.maxTextureSize,
		);
		gl.bindTexture(gl.TEXTURE_2D, this.sourceTexture);
		this.sourceIsClear = false;
		this.stageDirty = true;
		// Same fast path as updateSourceFrame: a slideshow cutting between same-sized
		// images reuses the allocation.
		if (w === this.srcTexW && h === this.srcTexH) {
			gl.texSubImage2D(
				gl.TEXTURE_2D,
				0,
				0,
				0,
				gl.RGBA,
				gl.UNSIGNED_BYTE,
				image,
			);
			return;
		}
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
		this.srcTexW = w;
		this.srcTexH = h;
	}

	// A layer's frame is uploaded by the caller, keyed by lane: a lane shows one
	// clip at a time, so one texture per lane is all it needs.

	/** Per-source edits, pushed in when they change rather than carried on each
	 * frame's resolved layers: the edit belongs to the media, so every lane sees the same. */
	setSourceEdits(edits: Map<string, SourceEdit>) {
		this.sourceEdits = edits;
	}

	/** How long each source's media runs, so a keyed edit can be sampled where the
	 * frame sampler wrapped to. A source missing from the map is an image. */
	setSourceDurations(durations: Map<string, number>) {
		this.sourceDurations = durations;
	}

	/** Seconds into a source's own media, wrapped as the frame sampler wraps it. */
	private editTime(sourceId: string | null, time: number): number {
		return wrapSourceTime(time, this.sourceDurations.get(sourceId ?? "") ?? 0);
	}

	/** Start the next render's chain from black instead of the source; the solo
	 * button uses it. One-shot: the preview re-asks every frame. */
	setBlankSource(on: boolean) {
		this.pendingBlank = on;
	}

	/** Keep these lanes' textures through the next render though it doesn't draw them,
	 * or the driver would upload them again every frame. One-shot, like setBlankSource. */
	holdMediaLayers(layers: ResolvedMediaLayer[]) {
		this.heldMediaLayers = layers;
	}

	private takeBlankSource() {
		this.blankSource = this.pendingBlank;
		this.pendingBlank = false;
	}

	/** 1x1 opaque black, stretched over the frame by the sampler. */
	private blankTexture(): WebGLTexture {
		if (this.blankTex) return this.blankTex;
		const gl = this.gl;
		const tex = gl.createTexture()!;
		gl.bindTexture(gl.TEXTURE_2D, tex);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texImage2D(
			gl.TEXTURE_2D,
			0,
			gl.RGBA,
			1,
			1,
			0,
			gl.RGBA,
			gl.UNSIGNED_BYTE,
			new Uint8Array([0, 0, 0, 255]),
		);
		this.blankTex = tex;
		return tex;
	}

	/** The erase mask for a source, decoding it on first use. Returns null until the
	 * image lands, so a frame drawn meanwhile shows the media whole. Keyed by the mask. */
	private maskTexture(url: string): WebGLTexture | null {
		const held = this.maskTextures.get(url);
		if (held) return held.ready ? held.tex : null;
		// A track has as many shapes as it has keys, so keeping every one would leak.
		// Oldest out first; Map keeps insertion order.
		while (this.maskTextures.size >= GlRenderer.MAX_MASK_TEXTURES) {
			const oldest = this.maskTextures.keys().next();
			if (oldest.done) break;
			const drop = this.maskTextures.get(oldest.value);
			if (drop) this.gl.deleteTexture(drop.tex);
			this.maskTextures.delete(oldest.value);
		}
		const gl = this.gl;
		const tex = gl.createTexture()!;
		gl.bindTexture(gl.TEXTURE_2D, tex);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		const entry = { tex, url, ready: false, centre: null as MaskCentre };
		this.maskTextures.set(url, entry);
		const img = new Image();
		img.onload = () => {
			// The edit may have moved on, or the context been rebuilt, while this
			// decoded; only fill the texture this load was started for.
			if (this.maskTextures.get(url) !== entry) return;
			gl.bindTexture(gl.TEXTURE_2D, tex);
			// Stored as a distance field rather than coverage, so two keys interpolate at
			// their boundary. Built once per painted shape, where the decode already costs a frame.
			const sdf = this.sdfPixels(img);
			if (sdf) {
				entry.centre = sdf.field.centre;
				gl.texImage2D(
					gl.TEXTURE_2D,
					0,
					gl.RGBA,
					sdf.width,
					sdf.height,
					0,
					gl.RGBA,
					gl.UNSIGNED_BYTE,
					sdf.field.data,
				);
			} else {
				gl.texImage2D(
					gl.TEXTURE_2D,
					0,
					gl.RGBA,
					gl.RGBA,
					gl.UNSIGNED_BYTE,
					img,
				);
			}
			entry.ready = true;
			this.onMaskReady?.();
		};
		img.src = url;
		return null;
	}

	/** A still background plate, decoding it on first use. Null until it lands. */
	private plateTexture(url: string) {
		const held = this.plateTextures.get(url);
		if (held) return held.ready ? held : null;
		while (this.plateTextures.size >= GlRenderer.MAX_PLATE_TEXTURES) {
			const oldest = this.plateTextures.keys().next();
			if (oldest.done) break;
			const drop = this.plateTextures.get(oldest.value);
			if (drop) this.gl.deleteTexture(drop.tex);
			this.plateTextures.delete(oldest.value);
		}
		const gl = this.gl;
		const tex = gl.createTexture()!;
		gl.bindTexture(gl.TEXTURE_2D, tex);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		const entry = { tex, w: 0, h: 0, ready: false };
		this.plateTextures.set(url, entry);
		const img = new Image();
		img.onload = () => {
			if (this.plateTextures.get(url) !== entry) return;
			gl.bindTexture(gl.TEXTURE_2D, tex);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
			entry.w = img.naturalWidth;
			entry.h = img.naturalHeight;
			entry.ready = true;
			this.onMaskReady?.();
		};
		img.src = url;
		return null;
	}

	/** What of `tex` the still background cut takes out, or null when it's off. */
	private stillMatte(
		tex: WebGLTexture,
		texSize: { w: number; h: number },
		edit: SourceEdit | undefined,
	): WebGLTexture | null {
		const cut = edit?.still;
		if (!cut?.enabled || !cut.plate) return null;
		const plate = this.plateTexture(cut.plate);
		if (!plate) return null;
		return this.plateMatte.run(
			tex,
			texSize.w,
			texSize.h,
			plate.tex,
			plate.w,
			plate.h,
			cut,
		);
	}

	/** A Mask effect's painting, decoding it on first use. Null until it lands. */
	private brushTexture(url: string): WebGLTexture | null {
		const held = this.brushTextures.get(url);
		if (held) {
			// Re-inserted so the oldest is the least recently drawn.
			this.brushTextures.delete(url);
			this.brushTextures.set(url, held);
			return held.ready ? held.tex : null;
		}
		while (this.brushTextures.size >= GlRenderer.MAX_MASK_TEXTURES) {
			const oldest = this.brushTextures.keys().next();
			if (oldest.done) break;
			this.gl.deleteTexture(this.brushTextures.get(oldest.value)!.tex);
			this.brushTextures.delete(oldest.value);
		}
		const tex = this.createBrushTexture();
		const entry = { tex, ready: false };
		this.brushTextures.set(url, entry);
		const img = new Image();
		img.onload = () => {
			if (this.brushTextures.get(url) !== entry) return;
			const gl = this.gl;
			gl.bindTexture(gl.TEXTURE_2D, tex);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
			gl.generateMipmap(gl.TEXTURE_2D);
			entry.ready = true;
			this.onMaskReady?.();
		};
		img.src = url;
		return null;
	}

	/** Start decoding a painting before it is drawn, so swapping it in doesn't blink. */
	preloadBrush(url: string) {
		this.brushTexture(url);
	}

	private createBrushTexture(): WebGLTexture {
		const gl = this.gl;
		const tex = gl.createTexture()!;
		gl.bindTexture(gl.TEXTURE_2D, tex);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		// Mipmapped for the brush's feather, which blurs from a coarser level.
		gl.texParameteri(
			gl.TEXTURE_2D,
			gl.TEXTURE_MIN_FILTER,
			gl.LINEAR_MIPMAP_LINEAR,
		);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		return tex;
	}

	/** Show a Mask's painting from `canvas` while it is being painted; null stops. */
	setLiveBrush(
		instanceId: string,
		canvas: HTMLCanvasElement | null,
		paint = "",
	) {
		if (!canvas) {
			if (this.liveBrush) this.gl.deleteTexture(this.liveBrush.tex);
			this.liveBrush = null;
			return;
		}
		if (this.liveBrush?.canvas === canvas) {
			Object.assign(this.liveBrush, { instanceId, paint, dirty: true });
			return;
		}
		if (this.liveBrush) this.gl.deleteTexture(this.liveBrush.tex);
		const tex = this.createBrushTexture();
		this.liveBrush = { instanceId, paint, canvas, tex, dirty: true };
	}

	/** The Key shape's touching fill for this Mask, or black when no key touches. */
	private bindMaskReach(eff: EffectInstance, base: WebGLTexture) {
		const gl = this.gl;
		let reach: WebGLTexture | null = null;
		if (eff.values.shape === "key") {
			const keys = keyUniforms(String(eff.values.keys ?? ""));
			if (keys.anyTouching) {
				reach = this.maskReach.run(base, this.imgW, this.imgH, (prog) =>
					setKeyUniforms(gl, prog.uniforms, keys),
				);
			}
		}
		gl.activeTexture(gl.TEXTURE0 + MASK_REACH_UNIT);
		gl.bindTexture(gl.TEXTURE_2D, reach ?? this.blankTexture());
		gl.activeTexture(gl.TEXTURE0);
	}

	/** What a Mask reads its painting or loaded image from; black (nothing) by default. */
	private bindBrush(eff: EffectInstance) {
		const gl = this.gl;
		let tex: WebGLTexture | null = null;
		const live = this.liveBrush;
		if (
			live &&
			(live.instanceId === eff.instanceId ||
				(eff.values.shape === "brush" && eff.values.paint === live.paint))
		) {
			if (live.dirty) {
				gl.bindTexture(gl.TEXTURE_2D, live.tex);
				gl.texImage2D(
					gl.TEXTURE_2D,
					0,
					gl.RGBA,
					gl.RGBA,
					gl.UNSIGNED_BYTE,
					live.canvas,
				);
				gl.generateMipmap(gl.TEXTURE_2D);
				live.dirty = false;
			}
			tex = live.tex;
		} else if (eff.values.shape === "brush" || eff.values.shape === "image") {
			const url =
				eff.values.shape === "brush" ? eff.values.paint : eff.values.image;
			if (typeof url === "string" && url) tex = this.brushTexture(url);
		}
		gl.activeTexture(gl.TEXTURE0 + MASK_BRUSH_UNIT);
		gl.bindTexture(gl.TEXTURE_2D, tex ?? this.blankTexture());
		gl.activeTexture(gl.TEXTURE0);
	}

	private ensureMaskBase(): {
		tex: WebGLTexture;
		fbo: WebGLFramebuffer;
	} | null {
		if (this.maskBase) return this.maskBase;
		const tex = this.createTexture(this.imgW, this.imgH);
		const fbo = this.createRenderTarget(tex);
		if (!fbo) {
			this.gl.deleteTexture(tex);
			return null;
		}
		this.maskBase = { tex, fbo };
		return this.maskBase;
	}

	private deleteMaskBase() {
		if (!this.maskBase) return;
		this.gl.deleteTexture(this.maskBase.tex);
		this.gl.deleteFramebuffer(this.maskBase.fbo);
		this.maskBase = null;
	}

	/** The colour at `u`,`v` (chain uv, y down) of the picture Mask `instanceId`
	 * starts from, handed over after the next draw that reaches it. */
	pickMaskColor(
		instanceId: string,
		u: number,
		v: number,
		done: (hex: string) => void,
	) {
		this.maskPick = { instanceId, u, v, done };
	}

	/** A small patch of `tex` around `u`,`v`, averaged: one pixel of a photo is noise. */
	private readPatch(tex: WebGLTexture, u: number, v: number): string {
		const gl = this.gl;
		const N = 5;
		if (!this.pickTarget) {
			const t = this.createTexture(N, N);
			const fbo = this.createRenderTarget(t);
			if (!fbo) {
				gl.deleteTexture(t);
				return "#000000";
			}
			this.pickTarget = { tex: t, fbo };
		}
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.pickTarget.fbo);
		// The whole frame drawn offset, so the point lands mid-patch.
		gl.viewport(
			Math.round(N / 2 - u * this.imgW),
			Math.round(N / 2 - v * this.imgH),
			this.imgW,
			this.imgH,
		);
		gl.useProgram(this.passthrough.program);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, tex);
		if (this.passthrough.uniforms["u_texture"]) {
			gl.uniform1i(this.passthrough.uniforms["u_texture"], 0);
		}
		if (this.passthrough.uniforms["u_flipY"]) {
			gl.uniform1f(this.passthrough.uniforms["u_flipY"], 1.0);
		}
		gl.drawArrays(gl.TRIANGLES, 0, 6);
		const px = new Uint8Array(N * N * 4);
		gl.readPixels(0, 0, N, N, gl.RGBA, gl.UNSIGNED_BYTE, px);
		let r = 0;
		let g = 0;
		let b = 0;
		for (let i = 0; i < px.length; i += 4) {
			r += px[i];
			g += px[i + 1];
			b += px[i + 2];
		}
		const n = N * N;
		return rgbToHex({ r: r / n, g: g / n, b: b / n });
	}

	private deletePickTarget() {
		if (!this.pickTarget) return;
		this.gl.deleteTexture(this.pickTarget.tex);
		this.gl.deleteFramebuffer(this.pickTarget.fbo);
		this.pickTarget = null;
	}

	/** Park `tex` as the next Mask scope's starting picture. */
	private holdMaskBase(tex: WebGLTexture, time: number): WebGLTexture {
		const base = this.ensureMaskBase();
		if (!base) return tex;
		this.drawPass(this.passthrough, base.fbo, tex, 1.0, time);
		return base.tex;
	}

	/** The decoded mask as a distance field, or null if 2D canvas is unavailable. */
	private sdfPixels(
		img: HTMLImageElement,
	): { field: MaskField; width: number; height: number } | null {
		const w = img.naturalWidth;
		const h = img.naturalHeight;
		if (w <= 0 || h <= 0) return null;
		const canvas = (this.maskScratch ??= document.createElement("canvas"));
		canvas.width = w;
		canvas.height = h;
		const ctx = canvas.getContext("2d", { willReadFrequently: true });
		if (!ctx) return null;
		ctx.clearRect(0, 0, w, h);
		ctx.drawImage(img, 0, 0);
		const px = ctx.getImageData(0, 0, w, h);
		return { field: maskToSdf(px.data, w, h), width: w, height: h };
	}

	/** Called when a mask finishes decoding, so a paused preview redraws. */
	onMaskReady: (() => void) | null = null;

	hasLayerTexture(key: string): boolean {
		return this.mediaLayerTextures.has(key);
	}

	/** Where this lane's media lands in the output, for the preview's selection
	 * outline. Reads the same `layerBox` the placement pass draws with, so it can't drift. */
	mediaLayerRect(
		key: string,
		style: MediaStyle,
	): { x: number; y: number; w: number; h: number; rot: number } | null {
		// A lane id finds its clip on either texture: one mid-blend draws into the second.
		const drawn = this.mediaLayerTextures.has(key) ? key : altLayerKey(key);
		const entry = this.mediaLayerTextures.get(drawn);
		if (!entry || entry.w <= 0 || this.imgW <= 0) return null;
		// The box as drawn: a cropped source is fitted at its cropped size.
		const box = this.sideBox(
			drawn,
			style,
			entry.w * (entry.crop?.w ?? 1),
			entry.h * (entry.crop?.h ?? 1),
		);
		return {
			x: box.cx * this.imgW - box.drawW / 2,
			y: box.cy * this.imgH - box.drawH / 2,
			w: box.drawW,
			h: box.drawH,
			rot: box.rot,
		};
	}

	/** Bind a previously cached cut-list slide texture to `key` without re-uploading. */
	useCachedLayerImage(key: string, cacheKey: string): boolean {
		const hit = this.stillTextureCache.get(cacheKey);
		if (!hit) return false;
		// Refresh LRU order.
		this.stillTextureCache.delete(cacheKey);
		this.stillTextureCache.set(cacheKey, hit);
		this.leaveModel(key);
		this.leaveGenerator(key);
		const prev = this.mediaLayerTextures.get(key);
		if (prev && !prev.cached) {
			const fbo = this.framedLayerFBOs.get(key);
			if (fbo) {
				this.gl.deleteFramebuffer(fbo);
				this.framedLayerFBOs.delete(key);
			}
			this.gl.deleteTexture(prev.tex);
		}
		this.mediaLayerTextures.set(key, {
			tex: hit.tex,
			w: hit.w,
			h: hit.h,
			sig: "",
			mipmapped: hit.mipmapped,
			cached: true,
			cacheKey,
		});
		return true;
	}

	/** Sized as the image itself, whatever the texture holds: the layer's box comes from
	 * it. In a slideshow's frame, the box is the frame's. When `cacheKey` is set (cut-list
	 * slides), the uploaded/framed texture is kept in a bounded GPU LRU cache. */
	updateLayerImage(
		key: string,
		image: SourceImage,
		slideFrame?: SlideFrame,
		cacheKey?: string,
	) {
		if (cacheKey && this.useCachedLayerImage(key, cacheKey)) return;
		const source = this.fitImage(image);
		const w = imageWidth(image);
		const h = imageHeight(image);
		if (cacheKey) {
			this.uploadCachedLayerImage(key, source, w, h, slideFrame, cacheKey);
			return;
		}
		if (slideFrame) this.uploadFramedLayer(key, source, w, h, slideFrame);
		else this.uploadLayerTexture(key, source, w, h);
	}

	updateLayerFrame(key: string, frame: VideoFrame, slideFrame?: SlideFrame) {
		const w = frame.displayWidth;
		const h = frame.displayHeight;
		if (slideFrame) this.uploadFramedLayer(key, frame, w, h, slideFrame);
		else this.uploadLayerTexture(key, frame, w, h);
	}

	/** Show a 3D model on this lane; the mesh uploads once per source. */
	updateLayerModel(key: string, sourceId: string, mesh: Mesh) {
		this.leaveGenerator(key);
		const prev = this.modelLayers.get(key);
		this.modelLayers.set(key, sourceId);
		if (prev !== sourceId) {
			this.modelDrawKeys.delete(key);
			if (prev) this.releaseMesh(prev);
		}
		this.meshPass.upload(sourceId, mesh);
		// Sized on first draw, to the frame.
		this.layerEntry(key);
	}

	/** Show a live generator on this lane; it draws on the frame, at the output's size. */
	updateLayerGenerator(key: string, spec: LiveSpec) {
		this.leaveModel(key);
		const live = this.generatorLayers.get(key);
		if (live) {
			if (live.spec !== spec) live.sig = "";
			live.spec = spec;
		} else {
			this.generatorLayers.set(key, {
				spec,
				fbo: null,
				sig: "",
				motion: new LiveMotion(),
				pending: 0,
			});
		}
		this.layerEntry(key);
	}

	/** Draw the source as a live generator, or null to show what was uploaded. */
	setLiveSource(spec: LiveSpec | null) {
		if (this.liveSource?.spec === spec) return;
		if (this.liveSource?.fbo) this.gl.deleteFramebuffer(this.liveSource.fbo);
		this.liveSource = spec
			? {
					spec,
					fbo: null,
					tex: null,
					sig: "",
					motion: new LiveMotion(),
					pending: 0,
				}
			: null;
	}

	/** Redraws the live source onto the source texture when what it shows changed. */
	private drawLiveSource(effects: EffectInstance[], safeDt: number) {
		const live = this.liveSource;
		const tex = this.sourceTexture;
		const w = this.srcTexW;
		const h = this.srcTexH;
		// A 1×1 source is a cleared one, waiting for the picture.
		if (!live || !tex || w <= 1 || h <= 1) return;
		if (live.tex !== tex) {
			if (live.fbo) this.gl.deleteFramebuffer(live.fbo);
			live.fbo = this.createRenderTarget(tex);
			live.tex = tex;
			live.sig = "";
		}
		if (!live.fbo) return;
		if (
			this.paintLive(live, live.fbo, w, h, effects, safeDt, false) === "drawn"
		) {
			this.sourceIsClear = false;
			this.stageDirty = true;
		}
	}

	/** Steps a live generator and draws it into `fbo` when what it shows changed.
	 * `fresh` is a target with nothing of it yet. False when it couldn't draw. */
	private paintLive(
		live: LiveLayer,
		fbo: WebGLFramebuffer,
		w: number,
		h: number,
		effects: EffectInstance[],
		safeDt: number,
		fresh: boolean,
	): "held" | "drawn" | false {
		live.pending += safeDt;
		// Only while the clock runs: a paused preview redraws on an edit, at once.
		const waiting =
			this.capGeneratorRate &&
			safeDt > 0 &&
			!fresh &&
			live.sig !== "" &&
			live.pending < GENERATOR_FRAME - 1e-6;
		if (waiting) return "held";
		const values = liveValues(live.spec, effects);
		const { spec, motion } = live.motion.step(live.spec, values, live.pending);
		live.pending = 0;
		const aa =
			this.generatorQuality === "light"
				? LIGHT_GENERATOR_SCALE[liveKind(spec)!]
				: this.generatorQuality === "preview"
					? 1
					: LIVE_GENERATOR_AA;
		const sig = liveSignature(w, h, aa, spec, motion);
		if (!fresh && sig === live.sig) return "held";
		try {
			this.specPass ??= new ShaderSpecPass(this.gl);
		} catch (err) {
			console.warn("Live generator shaders failed to link", err);
			return false;
		}
		this.specPass.draw(spec, w, h, fbo, aa, motion);
		this.gl.bindVertexArray(this.quadVAO);
		live.sig = sig;
		return "drawn";
	}

	/** Release a lane's frame: its source was cleared, or the lane is gone. */
	dropLayerTexture(key: string) {
		this.leaveModel(key);
		this.leaveGenerator(key);
		const fbo = this.framedLayerFBOs.get(key);
		if (fbo) {
			this.gl.deleteFramebuffer(fbo);
			this.framedLayerFBOs.delete(key);
		}
		const entry = this.mediaLayerTextures.get(key);
		if (!entry) return;
		if (!entry.cached) this.gl.deleteTexture(entry.tex);
		this.mediaLayerTextures.delete(key);
	}

	/** Frees a mesh once no lane shows it. */
	private releaseMesh(sourceId: string) {
		for (const id of this.modelLayers.values()) if (id === sourceId) return;
		this.meshPass.drop(sourceId);
	}

	/** The lane moved on from a generator to something uploaded. */
	private leaveGenerator(key: string) {
		const live = this.generatorLayers.get(key);
		if (!live) return;
		if (live.fbo) this.gl.deleteFramebuffer(live.fbo);
		this.generatorLayers.delete(key);
	}

	/** The lane moved on from a model to a picture. */
	private leaveModel(key: string) {
		const model = this.modelLayers.get(key);
		if (!model) return;
		this.modelLayers.delete(key);
		this.modelDrawKeys.delete(key);
		this.modelBoxes.delete(key);
		this.releaseMesh(model);
	}

	/** LINEAR and clamped, unlike the chain's buffers: the placement pass samples it at
	 * an arbitrary scale, where NEAREST would alias a shrunk photo. */
	private createLayerTexture(): WebGLTexture {
		const gl = this.gl;
		const tex = gl.createTexture()!;
		gl.bindTexture(gl.TEXTURE_2D, tex);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		return tex;
	}

	private layerEntry(key: string): OverlayTexture {
		let entry = this.mediaLayerTextures.get(key);
		if (!entry || entry.cached) {
			entry = { tex: this.createLayerTexture(), w: 0, h: 0, sig: "" };
			this.mediaLayerTextures.set(key, entry);
		}
		return entry;
	}

	private uploadCachedLayerImage(
		key: string,
		source: TexImageSource,
		w: number,
		h: number,
		slideFrame: SlideFrame | undefined,
		cacheKey: string,
	) {
		if (w <= 0 || h <= 0) return;
		const gl = this.gl;
		const tw = slideFrame ? slideFrame.width : w;
		const th = slideFrame ? slideFrame.height : h;
		const bytes = tw * th * 4;
		if (bytes > MAX_STILL_CACHE_BYTES) {
			if (slideFrame) this.uploadFramedLayer(key, source, w, h, slideFrame);
			else this.uploadLayerTexture(key, source, w, h);
			return;
		}
		this.evictStillCache(bytes);
		const tex = this.createLayerTexture();
		if (slideFrame) {
			const stage = (this.frameStage ??= {
				tex: this.createLayerTexture(),
				w: 0,
				h: 0,
			});
			this.uploadInto(stage, source, w, h);
			gl.bindTexture(gl.TEXTURE_2D, tex);
			gl.texImage2D(
				gl.TEXTURE_2D,
				0,
				gl.RGBA,
				tw,
				th,
				0,
				gl.RGBA,
				gl.UNSIGNED_BYTE,
				null,
			);
			const fbo = (this.slideCacheFBO ??= gl.createFramebuffer());
			if (!fbo) {
				gl.deleteTexture(tex);
				this.uploadFramedLayer(key, source, w, h, slideFrame);
				return;
			}
			gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
			gl.framebufferTexture2D(
				gl.FRAMEBUFFER,
				gl.COLOR_ATTACHMENT0,
				gl.TEXTURE_2D,
				tex,
				0,
			);
			this.drawIntoFrame(stage.tex, w, h, slideFrame);
			gl.framebufferTexture2D(
				gl.FRAMEBUFFER,
				gl.COLOR_ATTACHMENT0,
				gl.TEXTURE_2D,
				null,
				0,
			);
			gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		} else {
			this.uploadInto({ tex, w: 0, h: 0 }, source, w, h);
		}
		this.stillTextureCache.set(cacheKey, {
			tex,
			w: tw,
			h: th,
			mipmapped: false,
			bytes,
		});
		this.stillCacheBytes += bytes;
		this.useCachedLayerImage(key, cacheKey);
	}

	private evictStillCache(neededBytes: number) {
		if (this.stillCacheBytes + neededBytes <= MAX_STILL_CACHE_BYTES) return;
		const inUse = new Set<WebGLTexture>();
		for (const entry of this.mediaLayerTextures.values()) {
			if (entry.cached) inUse.add(entry.tex);
		}
		for (const [k, item] of this.stillTextureCache) {
			if (this.stillCacheBytes + neededBytes <= MAX_STILL_CACHE_BYTES) break;
			if (inUse.has(item.tex)) continue;
			this.gl.deleteTexture(item.tex);
			this.stillCacheBytes -= item.bytes;
			this.stillTextureCache.delete(k);
		}
	}

	private drawIntoFrame(
		srcTex: WebGLTexture,
		w: number,
		h: number,
		frame: SlideFrame,
	) {
		const gl = this.gl;
		const fw = frame.width;
		const fh = frame.height;
		const k =
			frame.fit === "cover"
				? Math.max(fw / w, fh / h)
				: Math.min(fw / w, fh / h);
		const dw = frame.fit === "stretch" ? fw : Math.round(w * k);
		const dh = frame.fit === "stretch" ? fh : Math.round(h * k);
		gl.viewport(0, 0, fw, fh);
		if (dw < fw || dh < fh) {
			gl.clearColor(0, 0, 0, 0);
			gl.clear(gl.COLOR_BUFFER_BIT);
		}
		gl.viewport(Math.round((fw - dw) / 2), Math.round((fh - dh) / 2), dw, dh);
		gl.useProgram(this.passthrough.program);
		gl.bindVertexArray(this.quadVAO);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, srcTex);
		if (this.passthrough.uniforms["u_texture"]) {
			gl.uniform1i(this.passthrough.uniforms["u_texture"], 0);
		}
		if (this.passthrough.uniforms["u_flipY"]) {
			gl.uniform1f(this.passthrough.uniforms["u_flipY"], 1.0);
		}
		gl.drawArrays(gl.TRIANGLES, 0, 6);
	}

	/** Upload `source` into `target`, keeping its storage when the size holds: a
	 * playing video keeps its allocation instead of revalidating it every frame. */
	private uploadInto(
		target: { tex: WebGLTexture; w: number; h: number },
		source: TexImageSource,
		w: number,
		h: number,
	) {
		const gl = this.gl;
		gl.bindTexture(gl.TEXTURE_2D, target.tex);
		this.altStageDirty = true;
		this.#timeUpload(() => {
			if (target.w === w && target.h === h) {
				gl.texSubImage2D(
					gl.TEXTURE_2D,
					0,
					0,
					0,
					gl.RGBA,
					gl.UNSIGNED_BYTE,
					source,
				);
			} else {
				gl.texImage2D(
					gl.TEXTURE_2D,
					0,
					gl.RGBA,
					gl.RGBA,
					gl.UNSIGNED_BYTE,
					source,
				);
				target.w = w;
				target.h = h;
			}
		});
	}

	private uploadLayerTexture(
		key: string,
		source: TexImageSource,
		w: number,
		h: number,
	) {
		if (w <= 0 || h <= 0) return;
		this.leaveModel(key);
		this.leaveGenerator(key);
		const entry = this.layerEntry(key);
		this.uploadInto(entry, source, w, h);
		// Defer mipmap generation until drawMediaSide actually downscales the layer,
		// so 1:1 / zoomed-in video playback skips a full mip pyramid every frame.
		this.mipmapLayer(entry.tex, false);
		entry.mipmapped = false;
	}

	/** Media shown smaller than it is reads its mip levels, so a big photo or a 4K
	 * frame doesn't alias. A layer drawn to size (a model) turns them off again. */
	private mipmapLayer(tex: WebGLTexture, on = true) {
		const gl = this.gl;
		gl.bindTexture(gl.TEXTURE_2D, tex);
		if (on) gl.generateMipmap(gl.TEXTURE_2D);
		gl.texParameteri(
			gl.TEXTURE_2D,
			gl.TEXTURE_MIN_FILTER,
			on ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR,
		);
	}

	/** A slide drawn into its slideshow's frame, fitted the way the slideshow fit it.
	 * "contain" leaves the bars transparent. */
	private uploadFramedLayer(
		key: string,
		source: TexImageSource,
		w: number,
		h: number,
		frame: SlideFrame,
	) {
		if (w <= 0 || h <= 0) return;
		this.leaveModel(key);
		this.leaveGenerator(key);
		const gl = this.gl;
		const stage = (this.frameStage ??= {
			tex: this.createLayerTexture(),
			w: 0,
			h: 0,
		});
		this.uploadInto(stage, source, w, h);

		this.layerEntry(key);
		const entry = this.sizedLayer(key, frame.width, frame.height)!;
		let fbo = this.framedLayerFBOs.get(key);
		if (!fbo) {
			const made = this.createRenderTarget(entry.tex);
			if (!made) return;
			fbo = made;
			this.framedLayerFBOs.set(key, fbo);
		}
		gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
		this.drawIntoFrame(stage.tex, w, h, frame);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		this.mipmapLayer(entry.tex, false);
		entry.mipmapped = false;
	}

	get hasAltSource(): boolean {
		return !!this.altSourceTexture;
	}

	updateAltSourceImage(image: SourceImage) {
		this.uploadAlt(image, imageWidth(image), imageHeight(image));
	}

	updateAltSourceFrame(source: HTMLVideoElement | VideoFrame) {
		if (
			source instanceof HTMLVideoElement &&
			(source.readyState < 2 || source.videoWidth === 0)
		) {
			return;
		}
		const w =
			source instanceof HTMLVideoElement
				? source.videoWidth
				: source.displayWidth;
		const h =
			source instanceof HTMLVideoElement
				? source.videoHeight
				: source.displayHeight;
		this.uploadAlt(source, w, h);
	}

	/** Forget the outgoing media so a later transition can't reuse a stale frame. */
	clearAltSource() {
		const gl = this.gl;
		if (this.altSourceTexture) gl.deleteTexture(this.altSourceTexture);
		this.altSourceTexture = null;
		this.altTexW = 0;
		this.altTexH = 0;
		this.deleteAltStageBuffer();
	}

	private uploadAlt(source: TexImageSource, w: number, h: number) {
		if (w <= 0 || h <= 0) return;
		const gl = this.gl;
		if (!this.altSourceTexture) {
			this.altSourceTexture = this.createTexture(w, h);
			this.altTexW = w;
			this.altTexH = h;
		}
		gl.bindTexture(gl.TEXTURE_2D, this.altSourceTexture);
		this.altStageDirty = true;
		this.#timeUpload(() => {
			if (w === this.altTexW && h === this.altTexH) {
				gl.texSubImage2D(
					gl.TEXTURE_2D,
					0,
					0,
					0,
					gl.RGBA,
					gl.UNSIGNED_BYTE,
					source,
				);
			} else {
				gl.texImage2D(
					gl.TEXTURE_2D,
					0,
					gl.RGBA,
					gl.RGBA,
					gl.UNSIGNED_BYTE,
					source,
				);
				this.altTexW = w;
				this.altTexH = h;
				this.deleteAltStageBuffer();
			}
		});
	}

	/** The frame effects measure pixels in: the render's aspect at a fixed short side,
	 * so a preview and its full-size export match. */
	private effectFrame(): [number, number] {
		if (this.chainFrame) return this.chainFrame;
		if (
			this.cachedEffectFrameW !== this.imgW ||
			this.cachedEffectFrameH !== this.imgH
		) {
			const [w, h] = effectFrameSize(this.imgW, this.imgH);
			this.cachedEffectFrame[0] = w;
			this.cachedEffectFrame[1] = h;
			this.cachedEffectFrameW = this.imgW;
			this.cachedEffectFrameH = this.imgH;
		}
		return this.cachedEffectFrame;
	}

	resize(width: number, height: number) {
		if (width <= 0 || height <= 0) return;
		if (width === this.imgW && height === this.imgH) return;
		this.imgW = width;
		this.imgH = height;
		if (this.canvas.width !== width) this.canvas.width = width;
		if (this.canvas.height !== height) this.canvas.height = height;
		// A still save renders one frame at output size, so effects that build up over
		// frames (Motion Mask's background) must keep their history through the resize.
		const history = new Map(this.fxFeedback);
		this.fxFeedback.clear();
		this.clearFxFeedbackPool();
		this.setupPingPong();
		this.rescaleFxFeedback(history);
	}

	private rescaleFxFeedback(history: typeof this.fxFeedback) {
		for (const [id, old] of history) this.rescaleFeedbackPair(id, old);
	}

	/** A feedback history redrawn at the current size, keeping what it held. */
	private rescaleFeedbackPair(id: string, old: FxFeedbackPair) {
		const gl = this.gl;
		const make = () =>
			old.hdr
				? this.createHdrTexture(this.imgW, this.imgH, false)
				: this.createTexture(this.imgW, this.imgH);
		const textures: [WebGLTexture, WebGLTexture] = [make(), make()];
		const fbos = this.createFBOPair(textures, old.hdr);
		const prev = old.textures[old.idx];
		gl.bindTexture(gl.TEXTURE_2D, prev);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		this.drawPass(this.passthrough, fbos[0], prev, 1.0, 0);
		this.drawPass(this.passthrough, fbos[1], prev, 1.0, 0);
		this.deleteTexturePair(old.textures);
		this.deleteFBOPair(old.fbos);
		this.fxFeedback.set(id, {
			textures,
			fbos,
			idx: 0,
			hdr: old.hdr,
			w: this.imgW,
			h: this.imgH,
		});
	}

	render(
		effects: EffectInstance[],
		time = 0,
		textLayers: ResolvedTextLayer[] = [],
		/** Stacked fx lanes, run over the finished chain. See PostChainLayer. */
		postLayers: PostChainLayer[] = [],
		/** Media lanes, composited into the chain at each lane's chain index. */
		mediaLayers: ResolvedMediaLayer[] = [],
	) {
		this.takeBlankSource();
		if (!this.sourceTexture || !this.ppTextures || !this.ppFBOs) return;
		this.renderSeq++;

		const post = livePostLayers(postLayers);
		const live = this.beginLiveIds();
		addInstanceIds(live, effects);
		addPostInstanceIds(live, post);
		addLayerInstanceIds(live, textLayers);
		addMediaInstanceIds(live, mediaLayers);
		this.gcFxFeedback(live);
		this.gcTextLayers(textLayers);
		this.gcMediaLayers(mediaLayers);
		const safeDt = this.frameDelta(time);
		this.drawLiveSource(effects, safeDt);
		// Layers run their own chains through the shared ping-pong, so they finish
		// before the main chain starts using it.
		// A read still on the GPU holds the next trace back: collecting it early would
		// stall the frame. The request waits for a render after it lands.
		if (this.highlightFence) this.pollHighlight(false);
		const trace = this.highlightFence ? null : this.highlightRequest;
		if (trace) this.highlightRequest = null;
		this.highlightTex = null;

		// In the stacked editor path, non-transitioning, non-highlighted media layers run
		// lazily inside renderStack so placement and compositing fuse into one pass.
		const canDefer = post.length > 0 && mediaLayers.length > 0;
		const eagerMedia: ResolvedMediaLayer[] = [];
		const deferredMedia: ResolvedMediaLayer[] = [];
		if (canDefer) {
			const hl = trace?.target;
			for (const layer of mediaLayers) {
				if (
					layer.transition ||
					(hl?.kind === "media" && hl.laneId === layer.laneId)
				) {
					eagerMedia.push(layer);
				} else {
					deferredMedia.push(layer);
				}
			}
		} else {
			eagerMedia.push(...mediaLayers);
		}

		const prepared = this.prepareLayers(
			textLayers,
			eagerMedia,
			time,
			safeDt,
			trace?.target ?? null,
		);
		if (trace) this.startHighlightRead(trace);

		// Nothing stacked, or nothing to interleave and nothing fading: one chain, no
		// intermediate buffers. Every non-sequence render takes this path.
		if (
			post.length === 0 ||
			(prepared.length === 0 &&
				deferredMedia.length === 0 &&
				allFullWeight(post))
		) {
			this.gcLayerChainSets();
			let flat = effects;
			let scopeStarts: Set<EffectInstance> | undefined;
			if (post.length > 0) {
				// By hand rather than flatMap, which allocates a second array per frame.
				flat = effects.slice();
				for (const l of post) flat.push(...l.effects);
				scopeStarts = laneScopeStarts(post);
			}
			const resultTex = this.renderChainTo(
				flat,
				time,
				safeDt,
				null,
				null,
				true,
				false,
				prepared,
				undefined,
				scopeStarts,
			);
			this.presentFrame(resultTex);
			return;
		}

		// A fading lane mixes against its own input and an interleaved layer composites
		// between two lanes, so the root chain lands in a buffer rather than the canvas.
		const steps = buildStack(prepared, post, deferredMedia);
		const emptyRoot =
			this.sourceIsClear &&
			!this.blankSource &&
			!this.liveSource &&
			!effects.some((e) => e.enabled);
		if (emptyRoot) {
			const result = this.renderStack(
				steps,
				this.sourceTexture!,
				time,
				safeDt,
				true,
				true,
				prepared.length,
			);
			this.gcLayerChainSets();
			this.presentFrame(result);
			return;
		}
		this.ensureSceneBuffers();
		const sceneFBOs = this.sceneFBOs;
		const sceneTextures = this.sceneTextures;
		if (!sceneFBOs || !sceneTextures) return;
		const baseTex = this.renderChainTo(
			effects,
			time,
			safeDt,
			sceneFBOs[0],
			sceneTextures[0],
			false,
		)!;
		const result = this.renderStack(
			steps,
			baseTex,
			time,
			safeDt,
			true,
			false,
			prepared.length,
		);
		this.gcLayerChainSets();
		this.presentFrame(result);
	}

	/** Blend two effect chains with a transition shader. A and B each render into
	 * their own scene buffer, then the transition pass composites along `progress`. */
	renderTransition(
		effectsA: EffectInstance[],
		effectsB: EffectInstance[],
		type: string,
		progress: number,
		seed: number,
		direction: number,
		density: number,
		time = 0,
		/** Render chain A from the outgoing source texture, set when the two sides draw
		 * from different media so the media cross-fades too. */
		useAltSourceForA = false,
		textLayers: ResolvedTextLayer[] = [],
		/** Stacked fx lanes, run over the finished blend. Deliberately not appended to
		 * both sides, or one instance would have two passes writing one feedback buffer. */
		postLayers: PostChainLayer[] = [],
		/** Media lanes, composited into both sides' chains. */
		mediaLayers: ResolvedMediaLayer[] = [],
	) {
		if (!this.sourceTexture || !this.ppTextures || !this.ppFBOs) return;
		const post = livePostLayers(postLayers);
		const prog = this.transitionProgram(type);
		if (!prog || progress >= 1) {
			this.render(effectsB, time, textLayers, post, mediaLayers);
			return;
		}
		this.renderSeq++;

		// Every chain stays alive for the whole blend, so collect feedback buffers
		// against the union or rendering A would drop B's history.
		const live = this.beginLiveIds();
		addInstanceIds(live, effectsA);
		addInstanceIds(live, effectsB);
		addPostInstanceIds(live, post);
		addLayerInstanceIds(live, textLayers);
		addMediaInstanceIds(live, mediaLayers);
		this.gcFxFeedback(live);
		this.gcTextLayers(textLayers);
		this.gcMediaLayers(mediaLayers);
		const safeDt = this.frameDelta(time);

		// One preparation feeding both sides, so the layers ride through the blend
		// rather than popping in when B takes over.
		const prepared = this.prepareLayers(textLayers, mediaLayers, time, safeDt);

		this.ensureSceneBuffers();
		const sceneFBOs = this.sceneFBOs;
		const sceneTextures = this.sceneTextures;
		if (!sceneFBOs || !sceneTextures) return;
		const texA = this.renderChainTo(
			effectsA,
			time,
			safeDt,
			sceneFBOs[0],
			sceneTextures[0],
			false,
			useAltSourceForA && !!this.altSourceTexture,
			prepared,
		);
		const texB = this.renderChainTo(
			effectsB,
			time,
			safeDt,
			sceneFBOs[1],
			sceneTextures[1],
			false,
			false,
			prepared,
		);

		this.ensurePresentBuffer();
		const presentFBO = this.fbFBO;
		if (!presentFBO) return;

		// Nothing stacked on top: blend straight into the present buffer.
		if (post.length === 0) {
			this.drawTransitionPass(
				prog,
				presentFBO,
				texA!,
				texB!,
				progress,
				seed,
				direction,
				density,
				time,
			);
			this.presentFrame(this.fbTexture);
			return;
		}

		// A post chain reads the blend, so the blend can't land in the buffer that
		// chain writes to. Park it in its own texture and hand that over as the source.
		this.ensureBlendBuffer();
		const blendFBO = this.blendFBO;
		const blendTexture = this.blendTexture;
		if (!blendFBO || !blendTexture) return;
		this.drawTransitionPass(
			prog,
			blendFBO,
			texA!,
			texB!,
			progress,
			seed,
			direction,
			density,
			time,
		);
		this.presentFrame(
			this.renderStack(buildStack(prepared, post), blendTexture, time, safeDt),
		);
	}

	setSourceFit(fit: SourceFit) {
		if (this.sourceFit === fit) return;
		this.sourceFit = fit;
		this.stageDirty = true;
		this.altStageDirty = true;
	}

	private setSourceEditUniforms(
		prog: CompiledProgram,
		edit: SourceEdit | undefined,
		/** The connected key's fill for this frame, from KeyReachPass.run. */
		reach: WebGLTexture | null = null,
		/** The still background cut for this frame, from stillMatte. */
		still: WebGLTexture | null = null,
	) {
		const gl = this.gl;
		setKeyPointUniforms(gl, prog, edit?.chromaKey);
		this.keyReach.bind(prog, reach);
		this.plateMatte.bind(prog, still);
		const crop = edit?.crop;
		if (prog.uniforms["u_crop"]) {
			gl.uniform4f(
				prog.uniforms["u_crop"],
				crop?.x ?? 0,
				crop?.y ?? 0,
				crop?.w ?? 1,
				crop?.h ?? 1,
			);
		}
		const mask = edit?.mask ? this.maskTexture(edit.mask) : null;
		// The shape being morphed into; falls back to the one being left while it decodes.
		const nextUrl = edit?.maskNext;
		const next = nextUrl ? this.maskTexture(nextUrl) : null;
		const morphing = !!mask && !!next;
		const shift =
			morphing && edit?.mask && nextUrl
				? maskShift(
						this.maskTextures.get(edit.mask)?.centre ?? null,
						this.maskTextures.get(nextUrl)?.centre ?? null,
					)
				: { x: 0, y: 0 };
		if (prog.uniforms["u_hasMask"]) {
			gl.uniform1f(prog.uniforms["u_hasMask"], mask ? 1 : 0);
		}
		if (prog.uniforms["u_maskSdf"]) {
			// Only mid-morph. On a key, and on any mask that isn't animated, the shader
			// reads the painting itself and the soft brush survives.
			gl.uniform1f(prog.uniforms["u_maskSdf"], morphing ? 1 : 0);
		}
		if (prog.uniforms["u_maskMix"]) {
			gl.uniform1f(
				prog.uniforms["u_maskMix"],
				morphing ? (edit?.maskMix ?? 0) : 0,
			);
		}
		if (prog.uniforms["u_maskShift"]) {
			gl.uniform2f(prog.uniforms["u_maskShift"], shift.x, shift.y);
		}
		if (prog.uniforms["u_maskSdfShape"]) {
			gl.uniform2f(
				prog.uniforms["u_maskSdfShape"],
				MASK_SDF_SOFT,
				MASK_SDF_RANGE,
			);
		}
		const xf = edit?.maskTransform;
		if (prog.uniforms["u_maskXform"]) {
			gl.uniform3f(
				prog.uniforms["u_maskXform"],
				xf?.x ?? 0,
				xf?.y ?? 0,
				xf?.scale ?? 1,
			);
		}
		// Bound even without a mask: a sampler keeps its unit, and a Mask effect leaves
		// the layer's own texture there, which a draw into that layer can't read.
		const keep = mask ?? this.blankTexture();
		if (prog.uniforms["u_mask"]) {
			gl.activeTexture(gl.TEXTURE3);
			gl.bindTexture(gl.TEXTURE_2D, keep);
			gl.uniform1i(prog.uniforms["u_mask"], 3);
		}
		if (prog.uniforms["u_maskNext"]) {
			gl.activeTexture(gl.TEXTURE4);
			// Bound to the same field when nothing is morphing: a sampler left pointing
			// at whatever was in the unit last is undefined, and the mix is 0 either way.
			gl.bindTexture(gl.TEXTURE_2D, morphing ? next! : keep);
			gl.uniform1i(prog.uniforms["u_maskNext"], 4);
		}
		gl.activeTexture(gl.TEXTURE0);
	}

	/** The texture the effect chain should read. A source that doesn't share the
	 * output's aspect would be stretched by 0..1 sampling, so it is copied to fit. */
	private chainSource(alt = false): WebGLTexture {
		// Solo: the chain starts from black, so the soloed layer is composited onto an
		// empty frame rather than over the picture it is meant to be told apart from.
		if (this.blankSource) return this.blankTexture();
		let src = alt ? this.altSourceTexture : this.sourceTexture;
		if (!src) return this.sourceTexture!;
		const sw = alt ? this.altTexW : this.srcTexW;
		const sh = alt ? this.altTexH : this.srcTexH;

		if (this.sourceFit === "stretch") return src;
		if (sw <= 0 || sh <= 0 || this.imgW <= 0 || this.imgH <= 0) return src;
		// Sub-pixel differences aren't worth a full-screen pass.
		if (Math.abs(sw / sh - this.imgW / this.imgH) < 0.002) return src;

		const gl = this.gl;
		let stageTex = alt ? this.altStageTexture : this.stageTexture;
		let stageFbo = alt ? this.altStageFBO : this.stageFBO;
		if (!stageTex || !stageFbo) {
			stageTex = this.createTexture(this.imgW, this.imgH);
			const fbo = this.createRenderTarget(stageTex);
			if (!fbo) {
				gl.deleteTexture(stageTex);
				return src;
			}
			stageFbo = fbo;
			if (alt) {
				this.altStageTexture = stageTex;
				this.altStageFBO = fbo;
			} else {
				this.stageTexture = stageTex;
				this.stageFBO = fbo;
			}
		}

		if (stageTex && stageFbo && !(alt ? this.altStageDirty : this.stageDirty)) {
			return stageTex;
		}

		const scale =
			this.sourceFit === "cover"
				? Math.max(this.imgW / sw, this.imgH / sh)
				: Math.min(this.imgW / sw, this.imgH / sh);
		const w = Math.round(sw * scale);
		const h = Math.round(sh * scale);
		const x = Math.round((this.imgW - w) / 2);
		const y = Math.round((this.imgH - h) / 2);

		gl.bindFramebuffer(gl.FRAMEBUFFER, stageFbo);
		// Clear at full size first, then draw into the fitted rect: "contain" leaves
		// the bars transparent, "cover" clips outside the viewport.
		gl.viewport(0, 0, this.imgW, this.imgH);
		gl.clearColor(0, 0, 0, 0);
		gl.clear(gl.COLOR_BUFFER_BIT);
		gl.viewport(x, y, w, h);
		gl.useProgram(this.passthrough.program);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, src);
		if (this.passthrough.uniforms["u_texture"]) {
			gl.uniform1i(this.passthrough.uniforms["u_texture"], 0);
		}
		if (this.passthrough.uniforms["u_flipY"]) {
			gl.uniform1f(this.passthrough.uniforms["u_flipY"], 1.0);
		}
		gl.drawArrays(gl.TRIANGLES, 0, 6);
		if (alt) this.altStageDirty = false;
		else this.stageDirty = false;

		return stageTex;
	}

	private deleteStageBuffer() {
		const gl = this.gl;
		if (this.stageTexture) gl.deleteTexture(this.stageTexture);
		if (this.stageFBO) gl.deleteFramebuffer(this.stageFBO);
		this.stageTexture = null;
		this.stageFBO = null;
		this.stageDirty = true;
		this.deleteAltStageBuffer();
	}

	private deleteAltStageBuffer() {
		const gl = this.gl;
		if (this.altStageTexture) gl.deleteTexture(this.altStageTexture);
		if (this.altStageFBO) gl.deleteFramebuffer(this.altStageFBO);
		this.altStageTexture = null;
		this.altStageFBO = null;
		this.altStageDirty = true;
	}

	/** The shared live-id set, emptied and ready to refill. */
	private beginLiveIds(): Set<string> {
		this.liveIds.clear();
		return this.liveIds;
	}

	private frameDelta(time: number): number {
		const dt = this.lastTime >= 0 ? time - this.lastTime : 0;
		this.lastTime = time;
		// Guard against time discontinuities (e.g. switching between recording and real-time)
		return dt > 0 && dt < 0.5 ? dt : 0;
	}

	/** Drop per-instance state for effects that no longer exist (deleted, or replaced
	 * by undo or a preset): feedback buffers, phase, tracking and caption maps. */
	private gcFxFeedback(live: Set<string>) {
		for (const [id, pair] of this.fxFeedback) {
			// Stateful pre-passes key their history as "<instanceId>:<pass>".
			const owner = id.includes(":") ? id.slice(0, id.indexOf(":")) : id;
			if (!live.has(owner)) {
				this.fxFeedback.delete(id);
				if (this.fxFeedbackPool.length < MAX_FEEDBACK_POOL) {
					this.fxFeedbackPool.push({ pair, lastUsed: this.renderSeq });
				} else {
					this.deleteTexturePair(pair.textures);
					this.deleteFBOPair(pair.fbos);
				}
			}
		}
		for (let i = this.fxFeedbackPool.length - 1; i >= 0; i--) {
			const entry = this.fxFeedbackPool[i];
			if (this.renderSeq - entry.lastUsed > LAYER_CHAIN_IDLE_FRAMES) {
				this.deleteTexturePair(entry.pair.textures);
				this.deleteFBOPair(entry.pair.fbos);
				this.fxFeedbackPool.splice(i, 1);
			}
		}
		for (const id of this.phaseMap.keys()) {
			if (!live.has(id)) this.phaseMap.delete(id);
		}
		for (const id of this.spectrumSmoothed.keys()) {
			if (!live.has(id)) {
				this.spectrumSmoothed.delete(id);
				dropSpectrumBars(id);
			}
		}
		for (const id of this.trackingStates.keys()) {
			if (!live.has(id)) this.trackingStates.delete(id);
		}
		for (const [id, entry] of this.captionTextures) {
			if (!live.has(id)) {
				this.gl.deleteTexture(entry.tex);
				this.captionTextures.delete(id);
			}
		}
	}

	private clearCaptionTextures() {
		for (const entry of this.captionTextures.values()) {
			this.gl.deleteTexture(entry.tex);
		}
		this.captionTextures.clear();
	}

	/** Render one effect chain, writing the final pass into `finalFbo` and returning
	 * the result texture (a private feedback buffer if the last effect reads u_feedback). */
	private renderChainTo(
		effects: EffectInstance[],
		time: number,
		safeDt: number,
		finalFbo: WebGLFramebuffer | null,
		finalTex: WebGLTexture | null,
		toCanvas: boolean,
		useAltSource = false,
		layers: PreparedLayer[] = [],
		srcOverride?: WebGLTexture,
		/** Effects that open a new Mask scope: the first of each concatenated lane. */
		scopeStarts?: ReadonlySet<EffectInstance>,
	): WebGLTexture | null {
		const srcTex = srcOverride ?? this.chainSource(useAltSource);
		const ops = buildChainOps(effects, layers);
		const lastMask = lastMaskIndex(ops);
		/** What the picture was where the current Mask scope began. */
		let scopeBase = srcTex;

		if (ops.length === 0) {
			if (toCanvas) {
				this.drawPass(this.passthrough, null, srcTex, -1.0, time);
				return null;
			}
			this.drawPass(this.passthrough, finalFbo, srcTex, 1.0, time);
			return finalTex;
		}

		let input = srcTex;
		let inputIsClear =
			!srcOverride &&
			!useAltSource &&
			!this.blankSource &&
			this.sourceIsClear &&
			!this.liveSource;
		let ppIdx = 0;
		/** Texture holding the final chain output; null when nothing rendered yet or the
		 * last pass drew to the canvas, which `producedOutput` tells apart. */
		let resultTex: WebGLTexture | null = null;
		let producedOutput = false;

		for (let i = 0; i < ops.length; i++) {
			const op = ops[i];
			const isLast = i === ops.length - 1;

			// A text layer composites over whatever the chain holds at its slot, so effects
			// below it distort it too. Always into an FBO; the final blit is left to presentFrame.
			if (op.kind === "layer") {
				// Source-over onto a clear base at full opacity is identity: skip the blend pass.
				if (inputIsClear && op.layer.opacity >= 1) {
					inputIsClear = false;
					if (isLast) {
						if (toCanvas) {
							resultTex = op.layer.tex;
							producedOutput = true;
						} else if (finalFbo && finalTex) {
							this.drawPass(
								this.passthrough,
								finalFbo,
								op.layer.tex,
								1.0,
								time,
							);
							resultTex = finalTex;
							producedOutput = true;
						}
					} else {
						input = op.layer.tex;
					}
					continue;
				}
				inputIsClear = false;
				let outFbo = finalFbo;
				let outTex = finalTex;
				if (isLast && (!outFbo || !outTex)) {
					this.ensurePresentBuffer();
					outFbo = this.fbFBO;
					outTex = this.fbTexture;
					if (!outFbo || !outTex) return null;
				}
				const target = isLast ? outFbo! : this.ppFBOs![ppIdx];
				this.compositeOverlayToFBO(
					input,
					op.layer.tex,
					target,
					op.layer.opacity,
					op.layer.blendMode,
				);
				if (isLast) {
					resultTex = outTex;
					producedOutput = true;
				} else {
					input = this.ppTextures![ppIdx];
					ppIdx = 1 - ppIdx;
				}
				continue;
			}

			const eff = op.eff;
			inputIsClear = false;
			const isMask = eff.defId === MASK_EFFECT_ID;
			const values =
				isMask && eff.instanceId === this.maskPreviewId
					? {
							...eff.values,
							preview: this.maskPreviewStrength,
							previewKey: this.maskPreviewKey,
						}
					: eff.values;
			if (scopeStarts?.has(eff) && i <= lastMask) {
				scopeBase = this.holdMaskBase(input, time);
			}

			// Tracking and captions are CPU-built 2D overlays, not shader passes.
			// Composited over the chain input at this slot so later effects distort them.
			if (eff.defId === TRACKING_EFFECT_ID || eff.defId === CAPTION_EFFECT_ID) {
				let outFbo = finalFbo;
				let outTex = finalTex;
				if (isLast && (!outFbo || !outTex)) {
					this.ensurePresentBuffer();
					outFbo = this.fbFBO;
					outTex = this.fbTexture;
					if (!outFbo || !outTex) return null;
				}
				const target = isLast ? outFbo! : this.ppFBOs![ppIdx];
				if (eff.defId === CAPTION_EFFECT_ID) {
					this.renderCaption(eff, input, target);
				} else {
					this.renderTracking(eff, input, target, time, safeDt);
				}
				if (isLast) {
					resultTex = outTex;
					producedOutput = true;
				} else {
					input = this.ppTextures![ppIdx];
					ppIdx = 1 - ppIdx;
				}
				continue;
			}

			const entry = this.effectEntry(eff.defId);
			if (!entry) {
				// A stale preset or a deleted effect. Reporting it once is what makes "my
				// preset does nothing" diagnosable.
				if (!reportedUnknownEffects.has(eff.defId)) {
					reportedUnknownEffects.add(eff.defId);
					console.warn(`No shader for effect "${eff.defId}" — skipping it.`);
				}
				continue;
			}

			if (entry.def.isNoop?.(values)) continue;
			if (entry.program.uniforms["u_spectrum"]) this.uploadSpectrumFor(eff);

			const { time: effectTime, delta: effectDelta } = this.getEffectTime(
				eff,
				time,
				safeDt,
			);

			// Multi-pass effects: pre-passes run through the half-res HDR ping-pong, then
			// composite. Blur width comes from u_resolution, so downsampling lowers resolution.
			const originalInput = input;
			if (entry.prePasses) {
				this.ensureHdrBuffers();
				let hdrIdx = 0;
				for (let p = 0; p < entry.prePasses.length; p++) {
					const pp = entry.prePasses[p];
					if (pp.skip?.(values)) continue;
					// A stateful pre-pass keeps its own full-res history (a background
					// estimate, a held keyframe) that the main pass then reads as its input.
					if (pp.feedback) {
						const pair = this.getFxFeedback(
							`${eff.instanceId}:${p}`,
							input,
							time,
						);
						const writeSlot = 1 - pair.idx;
						this.drawPass(
							pp.program,
							pair.fbos[writeSlot],
							input,
							1.0,
							effectTime,
							entry.def,
							values,
							originalInput,
							effectDelta,
							pair.textures[pair.idx],
						);
						pair.idx = writeSlot as 0 | 1;
						input = pair.textures[writeSlot];
						continue;
					}
					if (pp.pyramid) {
						input = this.runPyramid(pp.program, input, entry.def, values);
						hdrIdx = this.hdrScratch(input);
						continue;
					}
					if (pp.linearFilter) this.setTextureFilter(input, true);
					this.drawPass(
						pp.program,
						this.hdrFBOs![hdrIdx],
						input,
						1.0,
						effectTime,
						entry.def,
						values,
						originalInput,
						undefined,
						undefined,
						this.hdrW,
						this.hdrH,
					);
					if (pp.linearFilter) this.setTextureFilter(input, false);
					input = this.hdrTextures![hdrIdx];
					hdrIdx = 1 - hdrIdx;
				}
				// The composite reads the final blurred buffer at full res, so keep it LINEAR for
				// a smooth upsample: setTextureFilter may have left the shared source NEAREST above.
				this.setTextureFilter(input, true);
			}

			if (entry.def.linearFilter) this.setTextureFilter(input, true);
			if (isMask) {
				this.bindMaskReach(eff, scopeBase);
				this.bindBrush(eff);
			}
			const pick = this.maskPick;
			if (isMask && pick?.instanceId === eff.instanceId) {
				this.maskPick = null;
				const hex = this.readPatch(scopeBase, pick.u, pick.v);
				queueMicrotask(() => pick.done(hex));
			}
			const original = isMask
				? scopeBase
				: entry.prePasses
					? originalInput
					: undefined;

			if (entry.program.uniforms["u_feedback"]) {
				// Feedback effect: render into its private history buffer, reading its own
				// previous output, so downstream effects never enter the loop.
				const pair = this.getFxFeedback(
					eff.instanceId,
					input,
					time,
					entry.def.hdrFeedback,
				);
				const writeSlot = 1 - pair.idx;
				this.drawPass(
					entry.program,
					pair.fbos[writeSlot],
					input,
					1.0,
					effectTime,
					entry.def,
					values,
					original,
					effectDelta,
					pair.textures[pair.idx],
				);
				pair.idx = writeSlot as 0 | 1;
				if (entry.def.linearFilter) this.setTextureFilter(input, false);
				input = pair.textures[writeSlot];
				if (isLast) {
					resultTex = input;
					producedOutput = true;
				}
				continue;
			}

			if (isLast) {
				if (toCanvas) {
					this.drawPass(
						entry.program,
						null,
						input,
						-1.0,
						effectTime,
						entry.def,
						values,
						original,
						effectDelta,
					);
				} else {
					this.drawPass(
						entry.program,
						finalFbo,
						input,
						1.0,
						effectTime,
						entry.def,
						values,
						original,
						effectDelta,
					);
				}
				if (entry.def.linearFilter) this.setTextureFilter(input, false);
				resultTex = toCanvas ? null : finalTex;
				producedOutput = true;
			} else {
				this.drawPass(
					entry.program,
					this.ppFBOs![ppIdx],
					input,
					1.0,
					effectTime,
					entry.def,
					values,
					original,
					effectDelta,
				);
				if (entry.def.linearFilter) this.setTextureFilter(input, false);
				input = this.ppTextures![ppIdx];
				ppIdx = 1 - ppIdx;
				// The next Mask's scope starts here, and the ping-pong is about to overwrite it.
				if (isMask && i < lastMask) scopeBase = this.holdMaskBase(input, time);
			}
		}

		// The trailing effects were skipped (unknown ids): show the chain as far as it ran.
		if (!producedOutput) {
			if (toCanvas) {
				this.drawPass(this.passthrough, null, input, -1.0, time);
			} else {
				this.drawPass(this.passthrough, finalFbo, input, 1.0, time);
			}
			resultTex = toCanvas ? null : finalTex;
		}

		return resultTex;
	}

	private drawTransitionPass(
		prog: CompiledProgram,
		targetFBO: WebGLFramebuffer,
		texA: WebGLTexture,
		texB: WebGLTexture,
		progress: number,
		seed: number,
		direction: number,
		density: number,
		time: number,
	) {
		const gl = this.gl;
		gl.bindFramebuffer(gl.FRAMEBUFFER, targetFBO);
		gl.viewport(0, 0, this.imgW, this.imgH);
		gl.useProgram(prog.program);
		if (prog.uniforms["u_flipY"]) gl.uniform1f(prog.uniforms["u_flipY"], 1.0);
		if (prog.uniforms["u_progress"])
			gl.uniform1f(prog.uniforms["u_progress"], progress);
		if (prog.uniforms["u_seed"]) gl.uniform1f(prog.uniforms["u_seed"], seed);
		if (prog.uniforms["u_direction"])
			gl.uniform1i(prog.uniforms["u_direction"], direction);
		if (prog.uniforms["u_density"])
			gl.uniform1i(prog.uniforms["u_density"], density);
		if (prog.uniforms["u_resolution"])
			gl.uniform2f(prog.uniforms["u_resolution"], ...this.effectFrame());
		if (prog.uniforms["u_time"]) gl.uniform1f(prog.uniforms["u_time"], time);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, texA);
		if (prog.uniforms["u_texture"]) gl.uniform1i(prog.uniforms["u_texture"], 0);
		gl.activeTexture(gl.TEXTURE2);
		gl.bindTexture(gl.TEXTURE_2D, texB);
		if (prog.uniforms["u_texture2"])
			gl.uniform1i(prog.uniforms["u_texture2"], 2);
		gl.drawArrays(gl.TRIANGLES, 0, 6);
		gl.activeTexture(gl.TEXTURE0);
	}

	/** Blit the finished frame to the canvas, when the chain didn't already. */
	private presentFrame(mainResult: WebGLTexture | null) {
		// A feedback effect at the end of the chain writes to its own history buffer,
		// so it needs this blit; otherwise the last pass already drew to the canvas.
		if (mainResult) this.drawPass(this.passthrough, null, mainResult, -1.0, 0);
	}

	/** Get or lazily create the private history buffer for a feedback effect. New
	 * buffers are seeded with the current chain input, so it starts from valid history. */
	private getFxFeedback(
		instanceId: string,
		seedTex: WebGLTexture,
		time: number,
		hdr = false,
	) {
		let pair = this.fxFeedback.get(instanceId);
		// A layer's chain buffer changed size (its bleed, or the frame).
		if (pair && (pair.w !== this.imgW || pair.h !== this.imgH)) {
			this.rescaleFeedbackPair(instanceId, pair);
			pair = this.fxFeedback.get(instanceId);
		}
		if (!pair) {
			const recycled = this.takePooledFeedback(this.imgW, this.imgH, hdr);
			if (recycled) {
				recycled.idx = 0;
				pair = recycled;
			} else {
				const make = () =>
					hdr
						? this.createHdrTexture(this.imgW, this.imgH, false)
						: this.createTexture(this.imgW, this.imgH);
				const textures: [WebGLTexture, WebGLTexture] = [make(), make()];
				const fbos = this.createFBOPair(textures, hdr);
				pair = { textures, fbos, idx: 0, hdr, w: this.imgW, h: this.imgH };
			}
			this.fxFeedback.set(instanceId, pair);
			// Callers immediately read slot 0 (pair.idx) and overwrite slot 1, so only slot 0 needs seeding.
			this.drawPass(this.passthrough, pair.fbos[0], seedTex, 1.0, time);
		}
		return pair;
	}

	private takePooledFeedback(
		w: number,
		h: number,
		hdr: boolean,
	): FxFeedbackPair | null {
		for (let i = this.fxFeedbackPool.length - 1; i >= 0; i--) {
			const { pair } = this.fxFeedbackPool[i];
			if (pair.w === w && pair.h === h && pair.hdr === hdr) {
				this.fxFeedbackPool.splice(i, 1);
				return pair;
			}
		}
		return null;
	}

	private clearFxFeedbackPool() {
		for (const { pair } of this.fxFeedbackPool) {
			this.deleteTexturePair(pair.textures);
			this.deleteFBOPair(pair.fbos);
		}
		this.fxFeedbackPool.length = 0;
	}

	/** For effects with a speed param, accumulate phase so speed changes don't jump.
	 * Writes into a shared object: this runs per effect per frame. */
	private getEffectTime(
		eff: EffectInstance,
		time: number,
		dt: number,
	): { time: number; delta: number } {
		const out = this.effectTimeOut;
		const def = getDefinition(eff.defId);
		const rate = def?.rateParam ?? "speed";
		if (!(rate in eff.values)) {
			out.time = time;
			out.delta = dt;
			return out;
		}
		// Beat-synced: phase is read off the song's grid rather than accumulated, so
		// flashes land on beats and realign after a seek. No BPM falls back to free-running.
		if (eff.values.sync === "beat" && this.beatPhase !== null) {
			const perBeat = Number(eff.values.division) || 1;
			out.time = this.beatPhase * perBeat;
			out.delta = dt * perBeat * this.beatsPerSecond;
			return out;
		}
		const speed = (eff.values[rate] as number) ** (def?.rateExponent ?? 1);
		const prev =
			speed === 0 && def?.restsAtZeroRate
				? 0
				: (this.phaseMap.get(eff.instanceId) ?? 0);
		const phase = prev + dt * speed;
		this.phaseMap.set(eff.instanceId, phase);
		out.time = phase;
		out.delta = dt * speed;
		return out;
	}

	private getTrackingState(instanceId: string): TrackingState {
		let s = this.trackingStates.get(instanceId);
		if (!s) {
			s = {
				boxes: [],
				salPoints: [],
				lastAnalyze: -1,
				lastTick: -1,
				signature: "",
				prevLum: null,
				gridW: 0,
				gridH: 0,
				disturbance: 0,
				primaryKey: -1,
			};
			this.trackingStates.set(instanceId, s);
		}
		return s;
	}

	private ensureSalResources() {
		const gl = this.gl;
		const targetW = 128;
		const targetH = Math.max(
			24,
			Math.min(160, Math.round((targetW * this.imgH) / Math.max(1, this.imgW))),
		);
		if (
			this.salFBO &&
			this.salPBO &&
			this.salW === targetW &&
			this.salH === targetH
		) {
			return;
		}
		this.abortPendingSaliency();
		if (this.salTexture) gl.deleteTexture(this.salTexture);
		if (this.salFBO) gl.deleteFramebuffer(this.salFBO);
		if (this.salPBO) gl.deleteBuffer(this.salPBO);
		this.salW = targetW;
		this.salH = targetH;
		this.salTexture = this.createTexture(targetW, targetH);
		this.salFBO = gl.createFramebuffer()!;
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.salFBO);
		gl.framebufferTexture2D(
			gl.FRAMEBUFFER,
			gl.COLOR_ATTACHMENT0,
			gl.TEXTURE_2D,
			this.salTexture,
			0,
		);
		this.salBuf = new Uint8Array(targetW * targetH * 4);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		this.salPBO = gl.createBuffer()!;
	}

	/** Downsample `srcTex` into the small saliency FBO (leaves it bound). The
	 * Blocks look pools each cell instead, keeping its brightest pixel in alpha. */
	private drawSaliencyPass(srcTex: WebGLTexture, params: TrackingParams) {
		const gl = this.gl;
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.salFBO);
		gl.viewport(0, 0, this.salW, this.salH);
		const prog =
			params.mode === "blocks"
				? (this.blocksPoolProgram ??= this.compile(BLOCKS_POOL_FRAG))
				: this.passthrough;
		gl.useProgram(prog.program);
		if (prog.uniforms["u_flipY"]) gl.uniform1f(prog.uniforms["u_flipY"], 1.0);
		if (prog.uniforms["u_cell"]) {
			gl.uniform2f(prog.uniforms["u_cell"], 1 / this.salW, 1 / this.salH);
		}
		this.setTextureFilter(srcTex, true);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, srcTex);
		if (prog.uniforms["u_texture"]) gl.uniform1i(prog.uniforms["u_texture"], 0);
		gl.drawArrays(gl.TRIANGLES, 0, 6);
		this.setTextureFilter(srcTex, false);
	}

	private processSalBuf(
		state: TrackingState,
		params: TrackingParams,
		time: number,
	) {
		if (!this.salBuf) return;
		if (params.mode === "blocks") {
			analyzeBlocks(
				(state.blocks ??= newBlocksState()),
				gridFromRGBA(this.salBuf, this.salW, this.salH),
				this.imgW / this.imgH,
				params,
				time,
			);
			return;
		}
		const lum = lumFromRGBA(this.salBuf, this.salW * this.salH);
		state.salPoints = computeSaliency(
			lum,
			this.salW,
			this.salH,
			params,
			state.prevLum,
		);
		state.hudParamSig = hudParamSignature(params);
		trackBoxes(state, lum, this.salW, this.salH, time, params.hudFollow);
	}

	/** Blocking analyze: draw, readPixels, score and track. Only for the first
	 * analysis (or a time reset), so a single-frame render gets a populated HUD. */
	private analyzeSaliencySync(
		state: TrackingState,
		params: TrackingParams,
		srcTex: WebGLTexture,
		time: number,
	) {
		const gl = this.gl;
		this.ensureSalResources();
		if (!this.salFBO || !this.salBuf) return;
		this.drawSaliencyPass(srcTex, params);
		gl.readPixels(
			0,
			0,
			this.salW,
			this.salH,
			gl.RGBA,
			gl.UNSIGNED_BYTE,
			this.salBuf,
		);
		this.processSalBuf(state, params, time);
	}

	/** Kick off a non-blocking readback: readPixels goes into a PBO (no CPU copy, no
	 * pipeline stall) and a fence records when the GPU is done. pollSaliency collects it. */
	private startSaliencyRead(
		state: TrackingState,
		params: TrackingParams,
		srcTex: WebGLTexture,
		time: number,
	) {
		const gl = this.gl;
		this.ensureSalResources();
		if (!this.salFBO || !this.salPBO || !this.salBuf) return;
		this.drawSaliencyPass(srcTex, params);
		gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.salPBO);
		// Orphan the store every read. Chromium keeps a readback shadow per READ-usage
		// buffer and only drops it on bufferData or delete, so reuse warns every cycle.
		gl.bufferData(gl.PIXEL_PACK_BUFFER, this.salBuf.byteLength, gl.STREAM_READ);
		gl.readPixels(0, 0, this.salW, this.salH, gl.RGBA, gl.UNSIGNED_BYTE, 0);
		gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
		this.salFence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
		this.salPending = { state, params, time };
	}

	/** Collect a finished async readback, if its fence has signaled. Never stalls. */
	private pollSaliency() {
		const gl = this.gl;
		if (!this.salFence || !this.salPending || !this.salPBO || !this.salBuf) {
			return;
		}
		const status = gl.clientWaitSync(this.salFence, 0, 0);
		if (status !== gl.ALREADY_SIGNALED && status !== gl.CONDITION_SATISFIED) {
			return;
		}
		gl.deleteSync(this.salFence);
		this.salFence = null;
		const { state, params, time } = this.salPending;
		this.salPending = null;
		gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.salPBO);
		gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, this.salBuf);
		gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
		this.processSalBuf(state, params, time);
	}

	/** Drop an in-flight readback. With `drain`, the PBO is read (and discarded) so
	 * the driver's pending copy is consumed; skipping it trips Firefox's READ-usage warning. */
	private abortPendingSaliency(drain = false) {
		const gl = this.gl;
		if (this.salFence) {
			if (drain && this.salPBO && this.salBuf) {
				gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.salPBO);
				gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, this.salBuf);
				gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
			}
			gl.deleteSync(this.salFence);
			this.salFence = null;
		}
		this.salPending = null;
	}

	/** The canvas as last drawn, shrunk to at most `maxSide` px, as RGBA rows. Blocks
	 * on the GPU: for the odd judged roll, not per frame. */
	sampleFrame(
		maxSide = 96,
	): { pixels: Uint8Array; w: number; h: number } | null {
		const gl = this.gl;
		const cw = this.canvas.width;
		const ch = this.canvas.height;
		if (cw <= 0 || ch <= 0) return null;
		const k = Math.min(1, maxSide / Math.max(cw, ch));
		const w = Math.max(1, Math.round(cw * k));
		const h = Math.max(1, Math.round(ch * k));
		let target = this.sampleTarget;
		if (!target || target.w !== w || target.h !== h) {
			this.deleteSampleTarget();
			const tex = this.createTexture(w, h);
			const fbo = this.createRenderTarget(tex);
			if (!fbo) {
				gl.deleteTexture(tex);
				return null;
			}
			target = this.sampleTarget = { tex, fbo, w, h };
		}
		gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
		gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, target.fbo);
		gl.blitFramebuffer(
			0,
			0,
			cw,
			ch,
			0,
			0,
			w,
			h,
			gl.COLOR_BUFFER_BIT,
			gl.LINEAR,
		);
		gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
		const pixels = new Uint8Array(w * h * 4);
		gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		return { pixels, w, h };
	}

	private deleteSampleTarget() {
		const target = this.sampleTarget;
		if (!target) return;
		this.gl.deleteTexture(target.tex);
		this.gl.deleteFramebuffer(target.fbo);
		this.sampleTarget = null;
	}

	/** Trace `target`'s drawn edge on the next render, at `w`×`h`. Read back rather
	 * than drawn here, so the canvas an export reads never carries it. */
	traceHighlight(target: HighlightTarget | null, w = 0, h = 0) {
		this.highlightRequest = target ? { target, w, h } : null;
	}

	/** True while a trace is still on the GPU; poll takeHighlight until it isn't. */
	get highlightPending(): boolean {
		return this.highlightFence !== null;
	}

	/** A trace asked for while another was on the GPU, waiting for the next render. */
	get highlightWaiting(): boolean {
		return this.highlightRequest !== null && this.highlightFence === null;
	}

	/** The newest finished trace, handed out once. Never stalls. */
	takeHighlight(): LayerHighlight | null {
		this.pollHighlight(false);
		const result = this.highlightResult;
		this.highlightResult = null;
		return result;
	}

	private startHighlightRead(trace: {
		target: HighlightTarget;
		w: number;
		h: number;
	}) {
		const gl = this.gl;
		// Collected even if unfinished: a newer trace must never be dropped for it.
		this.pollHighlight(true);
		const key = highlightKey(trace.target);
		const tex = this.highlightTex;
		if (!tex) {
			this.highlightResult = { key, image: null };
			return;
		}
		const prog = this.helperProgram("__layerEdge", LAYER_EDGE_FRAG);
		const target = this.ensureHighlightTarget(trace.w, trace.h);
		if (!prog || !target) return;
		gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
		gl.viewport(0, 0, target.w, target.h);
		gl.useProgram(prog.program);
		if (prog.uniforms["u_flipY"]) gl.uniform1f(prog.uniforms["u_flipY"], 1.0);
		if (prog.uniforms["u_outSize"]) {
			gl.uniform2f(prog.uniforms["u_outSize"], target.w, target.h);
		}
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, tex);
		if (prog.uniforms["u_texture"]) gl.uniform1i(prog.uniforms["u_texture"], 0);
		gl.drawArrays(gl.TRIANGLES, 0, 6);
		gl.bindBuffer(gl.PIXEL_PACK_BUFFER, target.pbo);
		// Orphaned every read, for the same reason as the saliency PBO.
		gl.bufferData(
			gl.PIXEL_PACK_BUFFER,
			target.pixels.byteLength,
			gl.STREAM_READ,
		);
		gl.readPixels(0, 0, target.w, target.h, gl.RGBA, gl.UNSIGNED_BYTE, 0);
		gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
		this.highlightFence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
		this.highlightPendingKey = key;
	}

	/** Collect the in-flight trace once its fence signals, or right away with `force`. */
	private pollHighlight(force: boolean) {
		const gl = this.gl;
		const target = this.highlightTarget;
		if (!this.highlightFence || !target) return;
		if (!force) {
			const status = gl.clientWaitSync(this.highlightFence, 0, 0);
			if (status !== gl.ALREADY_SIGNALED && status !== gl.CONDITION_SATISFIED) {
				return;
			}
		}
		gl.deleteSync(this.highlightFence);
		this.highlightFence = null;
		gl.bindBuffer(gl.PIXEL_PACK_BUFFER, target.pbo);
		gl.getBufferSubData(
			gl.PIXEL_PACK_BUFFER,
			0,
			new Uint8Array(target.pixels.buffer),
		);
		gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
		this.highlightResult = {
			key: this.highlightPendingKey,
			image: new ImageData(target.pixels, target.w, target.h),
		};
	}

	private ensureHighlightTarget(w: number, h: number) {
		const current = this.highlightTarget;
		if (current && current.w === w && current.h === h) return current;
		this.deleteHighlightTarget();
		const gl = this.gl;
		const tex = this.createTexture(w, h);
		const fbo = this.createRenderTarget(tex);
		const pbo = gl.createBuffer();
		if (!fbo) {
			gl.deleteTexture(tex);
			gl.deleteBuffer(pbo);
			return null;
		}
		this.highlightTarget = {
			tex,
			fbo,
			pbo,
			w,
			h,
			pixels: new Uint8ClampedArray(w * h * 4),
		};
		return this.highlightTarget;
	}

	private deleteHighlightTarget() {
		const gl = this.gl;
		if (this.highlightFence) gl.deleteSync(this.highlightFence);
		this.highlightFence = null;
		const target = this.highlightTarget;
		if (!target) return;
		gl.deleteTexture(target.tex);
		gl.deleteFramebuffer(target.fbo);
		gl.deleteBuffer(target.pbo);
		this.highlightTarget = null;
	}

	private compositeOverlayToFBO(
		mainTex: WebGLTexture,
		overlayTex: WebGLTexture,
		targetFBO: WebGLFramebuffer,
		opacity: number,
		blendMode: TextOverlayBlendMode = "normal",
	) {
		const gl = this.gl;
		const prog = this.textBlendProgram;
		if (!prog) return;
		gl.bindFramebuffer(gl.FRAMEBUFFER, targetFBO);
		gl.viewport(0, 0, this.imgW, this.imgH);
		gl.useProgram(prog.program);
		if (prog.uniforms["u_flipY"]) gl.uniform1f(prog.uniforms["u_flipY"], 1.0);
		if (prog.uniforms["u_blendMode"])
			gl.uniform1i(
				prog.uniforms["u_blendMode"],
				GlRenderer.BLEND_MODE_VALUES[blendMode],
			);
		if (prog.uniforms["u_invert"]) gl.uniform1f(prog.uniforms["u_invert"], 0);
		if (prog.uniforms["u_opacity"])
			gl.uniform1f(prog.uniforms["u_opacity"], opacity);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, mainTex);
		if (prog.uniforms["u_texture"]) gl.uniform1i(prog.uniforms["u_texture"], 0);
		gl.activeTexture(gl.TEXTURE2);
		gl.bindTexture(gl.TEXTURE_2D, overlayTex);
		if (prog.uniforms["u_texture2"])
			gl.uniform1i(prog.uniforms["u_texture2"], 2);
		gl.drawArrays(gl.TRIANGLES, 0, 6);
		gl.activeTexture(gl.TEXTURE0);
	}

	/** Fused placement + composite for a plain layer straight onto `mainTex`,
	 * avoiding an intermediate full-frame placement buffer. */
	private compositePlacedLayerToFBO(
		mainTex: WebGLTexture,
		layerTex: WebGLTexture,
		box: LayerBox,
		edgeFade: number,
		targetFBO: WebGLFramebuffer,
		opacity: number,
		blendMode: TextOverlayBlendMode = "normal",
	) {
		const gl = this.gl;
		const prog = this.layerPlaceCompositeProgram;
		if (!prog) return;
		gl.bindFramebuffer(gl.FRAMEBUFFER, targetFBO);
		gl.viewport(0, 0, this.imgW, this.imgH);
		gl.useProgram(prog.program);
		if (prog.uniforms["u_flipY"]) gl.uniform1f(prog.uniforms["u_flipY"], 1.0);
		if (prog.uniforms["u_edgeFade"]) {
			gl.uniform1f(prog.uniforms["u_edgeFade"], edgeFade);
		}
		if (prog.uniforms["u_blendMode"]) {
			gl.uniform1i(
				prog.uniforms["u_blendMode"],
				GlRenderer.BLEND_MODE_VALUES[blendMode],
			);
		}
		if (prog.uniforms["u_opacity"]) {
			gl.uniform1f(prog.uniforms["u_opacity"], opacity);
		}
		this.setLayerBoxUniforms(prog, box);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, mainTex);
		if (prog.uniforms["u_texture"]) gl.uniform1i(prog.uniforms["u_texture"], 0);
		gl.activeTexture(gl.TEXTURE2);
		gl.bindTexture(gl.TEXTURE_2D, layerTex);
		if (prog.uniforms["u_texture2"]) {
			gl.uniform1i(prog.uniforms["u_texture2"], 2);
		}
		gl.drawArrays(gl.TRIANGLES, 0, 6);
		gl.activeTexture(gl.TEXTURE0);
	}

	/** Draw each visible text layer and run its own effect chain, so a layer can be
	 * moshed without the image underneath it moving. Returned in the order given. */
	private prepareTextLayers(
		layers: ResolvedTextLayer[],
		time: number,
		safeDt: number,
		highlight: HighlightTarget | null,
	): PreparedLayer[] {
		if (layers.length === 0 || this.imgW <= 0 || this.imgH <= 0) return [];
		const prepared: PreparedLayer[] = [];
		for (const layer of layers) {
			const entry = this.textLayerEntry(layer);
			if (!entry) continue;
			let tex = entry.tex;
			const move = layer.style.move;
			const moved = !isStillMove(move) && !!entry.pivot;
			const hasEffects = layer.effects.some(
				(e) => e.enabled && !isCarrierEffect(e.defId),
			);
			if (moved && hasEffects) {
				const scratch = this.ensureMediaScratch();
				const buf = this.ensureLayerBuffer(prepared.length);
				if (scratch && buf) {
					this.drawTextMove(entry.tex, move!, entry.pivot!, scratch.fbo);
					tex =
						this.renderChainTo(
							layer.effects,
							time,
							safeDt,
							buf.fbo,
							buf.tex,
							false,
							false,
							[],
							scratch.tex,
						) ?? buf.tex;
				}
			} else if (moved) {
				const buf = this.ensureLayerBuffer(prepared.length);
				if (buf) {
					this.drawTextMove(entry.tex, move!, entry.pivot!, buf.fbo);
					tex = buf.tex;
				}
			} else if (hasEffects) {
				const buf = this.ensureLayerBuffer(prepared.length);
				if (buf) {
					tex =
						this.renderChainTo(
							layer.effects,
							time,
							safeDt,
							buf.fbo,
							buf.tex,
							false,
							false,
							[],
							entry.tex,
						) ?? buf.tex;
				}
			}
			if (highlight?.kind === "text" && highlight.clipId === layer.clipId) {
				this.highlightTex = tex;
			}
			prepared.push({
				tex,
				z: layer.z,
				opacity: layer.style.opacity,
				blendMode: layer.style.blendMode,
			});
		}
		return prepared;
	}

	private drawTextMove(
		tex: WebGLTexture,
		move: TextMove,
		pivot: [number, number],
		targetFBO: WebGLFramebuffer,
	) {
		const gl = this.gl;
		const prog = this.textMoveProgram;
		if (!prog) return;
		gl.bindFramebuffer(gl.FRAMEBUFFER, targetFBO);
		gl.viewport(0, 0, this.imgW, this.imgH);
		gl.useProgram(prog.program);
		if (prog.uniforms["u_flipY"]) gl.uniform1f(prog.uniforms["u_flipY"], 1.0);
		if (prog.uniforms["u_frameSize"]) {
			gl.uniform2f(prog.uniforms["u_frameSize"], this.imgW, this.imgH);
		}
		if (prog.uniforms["u_pivot"]) {
			gl.uniform2f(prog.uniforms["u_pivot"], pivot[0], pivot[1]);
		}
		if (prog.uniforms["u_offset"]) {
			gl.uniform2f(
				prog.uniforms["u_offset"],
				move.dx * this.imgW,
				move.dy * this.imgH,
			);
		}
		if (prog.uniforms["u_scale"])
			gl.uniform1f(prog.uniforms["u_scale"], move.scale);
		if (prog.uniforms["u_rot"]) {
			gl.uniform1f(prog.uniforms["u_rot"], (move.rotation * Math.PI) / 180);
		}
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, tex);
		if (prog.uniforms["u_texture"]) gl.uniform1i(prog.uniforms["u_texture"], 0);
		gl.drawArrays(gl.TRIANGLES, 0, 6);
	}

	/** Both kinds of layer for this frame, in composite order: one z order spans
	 * text and media alike. */
	private prepareLayers(
		textLayers: ResolvedTextLayer[],
		mediaLayers: ResolvedMediaLayer[],
		time: number,
		safeDt: number,
		highlight: HighlightTarget | null = null,
	): PreparedLayer[] {
		const text = this.prepareTextLayers(textLayers, time, safeDt, highlight);
		if (mediaLayers.length === 0) return text;
		const media = this.prepareMediaLayers(
			mediaLayers,
			time,
			safeDt,
			text.length,
			highlight,
		);
		if (media.length === 0) return text;
		// Sorted after preparing, not before: the buffer each layer rendered into is
		// claimed by preparation order, and only the composite cares about z.
		return media.concat(text).sort((a, b) => a.z - b.z);
	}

	/** Place each visible media layer and run its own chain, so a layer can be moshed
	 * without the image underneath it moving. `bufOffset` is where text layers stopped. */
	private prepareMediaLayers(
		layers: ResolvedMediaLayer[],
		time: number,
		safeDt: number,
		bufOffset: number,
		highlight: HighlightTarget | null,
	): PreparedLayer[] {
		if (layers.length === 0 || this.imgW <= 0 || this.imgH <= 0) return [];
		const prepared: PreparedLayer[] = [];
		for (const layer of layers) {
			const out = this.ensureLayerBuffer(bufOffset + prepared.length);
			if (!out) continue;
			const drawn = layer.transition
				? this.drawMediaTransition(layer, time, safeDt, out)
				: this.drawMediaSide(layer, layer.style, time, safeDt, out);
			if (!drawn) continue;
			if (highlight?.kind === "media" && highlight.laneId === layer.laneId) {
				this.highlightTex = out.tex;
			}
			prepared.push({
				tex: out.tex,
				z: layer.z,
				// The resolved value, not the lane's: it already carries the clip fade.
				opacity: layer.opacity,
				blendMode: layer.style.blendMode,
			});
		}
		return prepared;
	}

	/** Evaluate a media layer's chain without writing a separate full-frame placement
	 * buffer yet, so `renderStack` can fuse placement and compositing into one pass. */
	private evalMediaSide(
		side: MediaLayerSide,
		style: MediaStyle,
		time: number,
		safeDt: number,
		scratchOut: () => { tex: WebGLTexture; fbo: WebGLFramebuffer } | null,
	): {
		tex: WebGLTexture;
		box: LayerBox;
		linear: boolean;
		fade: number;
		edit?: SourceEdit;
		texSize?: { w: number; h: number };
		identity?: boolean;
	} | null {
		let effects = side.effects;
		if (this.modelLayers.has(side.key)) {
			const turns = effects.filter(
				(e) => e.enabled && e.defId === TRANSFORM_3D_ID,
			);
			if (!this.drawModel(side, turns, time, safeDt)) return null;
			if (turns.length > 0) effects = effects.filter((e) => !turns.includes(e));
		}
		const live = this.generatorLayers.get(side.key);
		if (live) {
			if (
				!this.drawGenerator(side.key, live, effects, safeDt, style.scale < 0.99)
			)
				return null;
			if (effects.some((e) => isGeneratorEffect(e.defId)))
				effects = effects.filter((e) => !isGeneratorEffect(e.defId));
		}
		const entry = this.mediaLayerTextures.get(side.key);
		if (!entry || entry.w <= 0) return null;
		const stored = this.sourceEdits.get(side.sourceId);
		const edit = stored
			? sampleSourceEdit(stored, this.editTime(side.sourceId, side.sourceTime))
			: undefined;
		entry.crop = edit?.crop;
		const cropW = entry.w * (edit?.crop?.w ?? 1);
		const cropH = entry.h * (edit?.crop?.h ?? 1);
		const box = this.sideBox(side.key, style, cropW, cropH);
		const texSize = { w: entry.w, h: entry.h };
		if (!effects.some((e) => e.enabled)) {
			if (
				!entry.mipmapped &&
				(box.drawW < cropW * 0.99 || box.drawH < cropH * 0.99)
			) {
				this.mipmapLayer(entry.tex, true);
				entry.mipmapped = true;
				if (entry.cacheKey) {
					const cached = this.stillTextureCache.get(entry.cacheKey);
					if (cached) cached.mipmapped = true;
				}
			}
			return { tex: entry.tex, box, linear: false, fade: 0, edit, texSize };
		}
		const grow = this.bleedFactor(style);
		const grown = { ...box, drawW: box.drawW * grow, drawH: box.drawH * grow };
		const softLightLive =
			!!live &&
			this.generatorQuality === "light" &&
			LIGHT_GENERATOR_SCALE[liveKind(live.spec)!] < 1;
		const size = this.layerChainSize(grown, grow, softLightLive);
		if (!entry.mipmapped && (size.w < cropW * 0.99 || size.h < cropH * 0.99)) {
			this.mipmapLayer(entry.tex, true);
			entry.mipmapped = true;
			if (entry.cacheKey) {
				const cached = this.stillTextureCache.get(entry.cacheKey);
				if (cached) cached.mipmapped = true;
			}
		}
		const fade = this.edgeFade(style, grow);
		const identityOut =
			grow === 1 &&
			fade === 0 &&
			size.w === this.imgW &&
			size.h === this.imgH &&
			Math.abs(box.cx - 0.5) < 1e-4 &&
			Math.abs(box.cy - 0.5) < 1e-4 &&
			Math.abs(box.drawW - this.imgW) < 0.5 &&
			Math.abs(box.drawH - this.imgH) < 0.5 &&
			Math.abs(box.rot) < UNROTATED &&
			!box.flipX &&
			!box.flipY;
		// Frame-sized chains need a frame-sized scratch output buffer; bled chains use their set.
		const out =
			size.w === this.imgW && size.h === this.imgH ? scratchOut() : null;
		if (size.w === this.imgW && size.h === this.imgH && !out) return null;
		this.chainMediaFill = 1 / grow;
		this.chainAspect = box.drawW / Math.max(box.drawH, 1);
		const chained = this.runLayerChain(
			effects,
			time,
			safeDt,
			size,
			out!,
			(target) =>
				this.drawLayerPlacement(
					entry.tex,
					this.fullFrameBox(1 / grow),
					target,
					edit,
					0,
					texSize,
				),
			identityOut,
		);
		this.chainMediaFill = 1;
		this.chainAspect = 0;
		if (!chained) return null;
		if (identityOut && out && chained === out.tex) {
			return {
				tex: chained,
				box: this.fullFrameBox(1),
				linear: false,
				fade: 0,
				identity: true,
			};
		}
		return {
			tex: chained,
			box: size.exact ? this.pixelAligned(grown, size) : grown,
			linear: true,
			fade,
		};
	}

	/** One clip's media, placed and run through its chain, into `out`. False when its
	 * texture hasn't arrived yet. */
	private drawMediaSide(
		side: MediaLayerSide,
		style: MediaStyle,
		time: number,
		safeDt: number,
		out: { tex: WebGLTexture; fbo: WebGLFramebuffer },
	): boolean {
		const res = this.evalMediaSide(side, style, time, safeDt, () => out);
		if (!res) return false;
		if (res.identity && res.tex === out.tex) return true;
		if (res.linear) this.setTextureFilter(res.tex, true);
		this.drawLayerPlacement(
			res.tex,
			res.box,
			out.fbo,
			res.edit,
			res.fade,
			res.texSize,
		);
		if (res.linear) this.setTextureFilter(res.tex, false);
		return true;
	}

	/** The chain buffer for a layer placed at `grown` (its box and bleed margin): one
	 * buffer pixel per frame pixel, so placing the result back resamples nothing.
	 * Capped at what the frame's own buffer, grown by the bleed, would hold; past it
	 * (a zoomed-in layer, a wide bleed) the media renders softer, and `exact` is off. */
	private layerChainSize(
		grown: LayerBox,
		grow: number,
		softLightLive = false,
	): { w: number; h: number; exact: boolean } {
		const maxScale = softLightLive
			? 1
			: this.capGeneratorRate
				? MAX_PREVIEW_LAYER_CHAIN_SCALE
				: MAX_LAYER_CHAIN_SCALE;
		const scale = Math.min(grow, maxScale);
		const frameArea = this.imgW * this.imgH;
		let area = frameArea * scale * scale;
		if (this.capGeneratorRate && !softLightLive) {
			// Keep small previews 1.5× sharp, but cap large fullscreen previews at 1× frame area
			// so stacked bled layers don't each render at 4K+ on a 1440p monitor.
			area = Math.min(
				area,
				Math.max(frameArea, PREVIEW_LAYER_CHAIN_MAX_PIXELS),
			);
		}
		const max = this.maxTextureSize;
		const w = Math.max(1, grown.drawW);
		const h = Math.max(1, grown.drawH);
		const k = Math.min(1, Math.sqrt(area / (w * h)), max / w, max / h);
		return {
			w: Math.max(1, Math.round(w * k)),
			h: Math.max(1, Math.round(h * k)),
			exact: k === 1 && Math.abs(grown.rot) < UNROTATED,
		};
	}

	/** `box` at exactly `size`, its corner moved onto a frame pixel's: a texel lands on
	 * each pixel, where a half-pixel offset would blend every one with its neighbour. */
	private pixelAligned(
		box: LayerBox,
		size: { w: number; h: number },
	): LayerBox {
		const snap = (c: number, len: number, frame: number) =>
			(Math.round(c * frame - len / 2) + len / 2) / frame;
		return {
			...box,
			drawW: size.w,
			drawH: size.h,
			cx: snap(box.cx, size.w, this.imgW),
			cy: snap(box.cy, size.h, this.imgH),
		};
	}

	/** Chain first, placement second: `place` draws the media filling the chain's
	 * buffer, so an effect's centre or edges are the media's, not the canvas's. The
	 * buffer is sized to the layer on screen (`layerChainSize`). Null when a buffer
	 * can't be made. */
	private runLayerChain(
		effects: EffectInstance[],
		time: number,
		safeDt: number,
		size: { w: number; h: number },
		out: { tex: WebGLTexture; fbo: WebGLFramebuffer },
		place: (target: WebGLFramebuffer) => void,
		directOut = false,
	): WebGLTexture | null {
		const set = this.layerChainSet(size.w, size.h);
		const scratch = set ? null : this.ensureMediaScratch();
		if (!set && !scratch) return null;
		const src = set ? set.src : directOut ? scratch! : out;
		const dst = set ? set.dst : directOut ? out : scratch!;
		if (set) this.swapLayerChainSet(set);
		try {
			place(src.fbo);
			return (
				this.renderChainTo(
					effects,
					time,
					safeDt,
					dst.fbo,
					dst.tex,
					false,
					false,
					[],
					src.tex,
				) ?? dst.tex
			);
		} finally {
			if (set) this.swapLayerChainSet(set);
		}
	}

	/** The buffers for a `w` x `h` chain; null at the frame's own size, which has them. */
	private layerChainSet(w: number, h: number): LayerChainSet | null {
		if (w === this.imgW && h === this.imgH) return null;
		const key = `${w}x${h}`;
		const held = this.layerChainSets.get(key);
		if (held) {
			held.lastUsed = this.renderSeq;
			this.layerChainSets.delete(key);
			this.layerChainSets.set(key, held);
			return held;
		}
		if (this.layerChainSets.size >= MAX_LAYER_CHAIN_SETS) {
			for (const [k, s] of this.layerChainSets) {
				if (this.layerChainSets.size < MAX_LAYER_CHAIN_SETS) break;
				// Never evict a set already used in the current frame.
				if (s.lastUsed === this.renderSeq) continue;
				this.deleteLayerChainSet(s);
				this.layerChainSets.delete(k);
			}
		}
		const target = () => {
			const tex = this.createTexture(w, h);
			return { tex, fbo: this.createRenderTarget(tex)! };
		};
		const ppTextures: [WebGLTexture, WebGLTexture] = [
			this.createTexture(w, h),
			this.createTexture(w, h),
		];
		const set: LayerChainSet = {
			imgW: w,
			imgH: h,
			chainFrame: this.effectFrame(),
			ppTextures,
			ppFBOs: this.createFBOPair(ppTextures),
			hdrTextures: null,
			hdrFBOs: null,
			hdrW: 0,
			hdrH: 0,
			pyramidLevels: [],
			maskBase: null,
			src: target(),
			dst: target(),
			lastUsed: this.renderSeq,
		};
		this.layerChainSets.set(key, set);
		return set;
	}

	/** Drop chain sets that have sat idle for a while or exceed the cache cap. */
	private gcLayerChainSets() {
		if (this.layerChainSets.size === 0) return;
		for (const [key, set] of this.layerChainSets) {
			if (set.lastUsed === this.renderSeq) continue;
			const stale = this.renderSeq - set.lastUsed > LAYER_CHAIN_IDLE_FRAMES;
			const over = this.layerChainSets.size > MAX_LAYER_CHAIN_SETS;
			if (!stale && !over) continue;
			this.deleteLayerChainSet(set);
			this.layerChainSets.delete(key);
		}
	}

	/** Trade the frame-sized chain buffers for `set`'s; a second call trades back. */
	private swapLayerChainSet(set: LayerChainSet) {
		[this.imgW, set.imgW] = [set.imgW, this.imgW];
		[this.imgH, set.imgH] = [set.imgH, this.imgH];
		[this.chainFrame, set.chainFrame] = [set.chainFrame, this.chainFrame];
		[this.ppTextures, set.ppTextures] = [set.ppTextures, this.ppTextures];
		[this.ppFBOs, set.ppFBOs] = [set.ppFBOs, this.ppFBOs];
		[this.hdrTextures, set.hdrTextures] = [set.hdrTextures, this.hdrTextures];
		[this.hdrFBOs, set.hdrFBOs] = [set.hdrFBOs, this.hdrFBOs];
		[this.hdrW, set.hdrW] = [set.hdrW, this.hdrW];
		[this.hdrH, set.hdrH] = [set.hdrH, this.hdrH];
		[this.pyramidLevels, set.pyramidLevels] = [
			set.pyramidLevels,
			this.pyramidLevels,
		];
		[this.maskBase, set.maskBase] = [set.maskBase, this.maskBase];
	}

	private deleteLayerChainSet(set: LayerChainSet) {
		const gl = this.gl;
		this.swapLayerChainSet(set);
		this.deleteTexturePair(this.ppTextures);
		this.deleteFBOPair(this.ppFBOs);
		this.deleteTexturePair(this.hdrTextures);
		this.deleteFBOPair(this.hdrFBOs);
		this.deletePyramid();
		this.deleteMaskBase();
		this.ppTextures = null;
		this.ppFBOs = null;
		this.hdrTextures = null;
		this.hdrFBOs = null;
		this.swapLayerChainSet(set);
		for (const t of [set.src, set.dst]) {
			gl.deleteTexture(t.tex);
			gl.deleteFramebuffer(t.fbo);
		}
	}

	/** A clip blending in over the one before it. The shader blends colour only, so it
	 * runs a second time over both sides' coverage to keep the layer's shape. */
	/** Renders a model lane's mesh into a texture cut to the model's own box. The
	 * front view fits the frame like an image would; turning or zooming it grows or
	 * shrinks the box around the model at the same scale. */
	private drawModel(
		side: MediaLayerSide,
		turns: EffectInstance[],
		time: number,
		safeDt: number,
	): boolean {
		const sourceId = this.modelLayers.get(side.key);
		const extent = sourceId ? this.meshPass.extent(sourceId) : null;
		if (!sourceId || !extent || this.imgW <= 0 || this.imgH <= 0) return false;
		const camera = meshCamera(
			turns.map((e) => ({
				values: e.values as unknown as Transform3dValues,
				time: this.getEffectTime(e, time, safeDt).time,
			})),
		);
		const front = modelFootprint(meshCamera([]), extent, false);
		// Pixels per half-height unit, fitting the front view inside the frame.
		const unit =
			(this.imgH / 2) * Math.min(this.imgW / this.imgH / front.x, 1 / front.y);
		const half = modelFootprint(camera, extent);
		// Rounded up so a turning model doesn't reallocate its buffers every frame.
		const boxW =
			Math.ceil((2 * half.x * unit) / MODEL_BOX_STEP) * MODEL_BOX_STEP;
		const boxH =
			Math.ceil((2 * half.y * unit) / MODEL_BOX_STEP) * MODEL_BOX_STEP;
		// Position moves the model's box, not the camera, as it moves a flat layer.
		let dx = 0;
		let dy = 0;
		for (const e of turns) {
			dx += Number(e.values.posX) || 0;
			dy += Number(e.values.posY) || 0;
		}
		this.modelBoxes.set(side.key, { w: boxW, h: boxH, dx, dy });
		const cap = Math.min(
			1,
			(MODEL_MAX_TEXTURE * Math.max(this.imgW, this.imgH)) /
				Math.max(boxW, boxH),
		);
		const w = Math.max(1, Math.round(boxW * cap));
		const h = Math.max(1, Math.round(boxH * cap));
		const halfX = boxW / 2 / unit;
		const halfY = boxH / 2 / unit;
		const animated = this.meshPass.isAnimated(sourceId);
		const animTime = animated ? side.sourceTime : 0;
		const animIdx = animated ? (side.animation ?? 0) : 0;
		const r = camera.rotation;
		const drawKey = `${sourceId}|${w}|${h}|${halfX}|${halfY}|${r[0]},${r[1]},${r[2]},${r[3]},${r[4]},${r[5]},${r[6]},${r[7]},${r[8]}|${camera.radius}|${camera.distance}|${camera.focal}|${animTime}|${animIdx}`;
		const held = this.mediaLayerTextures.get(side.key);
		if (
			held &&
			held.w === w &&
			held.h === h &&
			this.modelDrawKeys.get(side.key) === drawKey
		) {
			return true;
		}
		const entry = this.sizedLayer(side.key, w, h);
		if (!entry) return false;
		const drawn = this.meshPass.draw(
			sourceId,
			entry.tex,
			entry.w,
			entry.h,
			camera,
			{ x: halfX, y: halfY },
			side.sourceTime,
			side.animation,
		);
		this.gl.bindVertexArray(this.quadVAO);
		if (drawn) this.modelDrawKeys.set(side.key, drawKey);
		else this.modelDrawKeys.delete(side.key);
		return drawn;
	}

	/** Redraws a live generator into its lane's texture when what it shows changed. */
	private drawGenerator(
		key: string,
		live: LiveLayer,
		effects: EffectInstance[],
		safeDt: number,
		needMip = true,
	): boolean {
		const w = this.imgW;
		const h = this.imgH;
		if (w <= 0 || h <= 0) return false;
		const held = this.mediaLayerTextures.get(key);
		const fresh = !(held?.w === w && held.h === h);
		const entry = fresh ? this.sizedLayer(key, w, h) : held;
		if (!entry) return false;
		live.fbo ??= this.createRenderTarget(entry.tex);
		if (!live.fbo) return false;
		const painted = this.paintLive(
			live,
			live.fbo,
			w,
			h,
			effects,
			safeDt,
			fresh,
		);
		if (painted === "drawn") {
			if (needMip) {
				this.mipmapLayer(entry.tex, true);
				entry.mipmapped = true;
			} else if (entry.mipmapped) {
				this.mipmapLayer(entry.tex, false);
				entry.mipmapped = false;
			}
		} else if (painted === "held" && needMip && !entry.mipmapped) {
			this.mipmapLayer(entry.tex, true);
			entry.mipmapped = true;
		}
		return painted !== false;
	}

	/** A generated lane's texture, reallocated when its size changed. */
	private sizedLayer(key: string, w: number, h: number) {
		const entry = this.mediaLayerTextures.get(key);
		if (!entry) return null;
		if (entry.w !== w || entry.h !== h) {
			const gl = this.gl;
			gl.bindTexture(gl.TEXTURE_2D, entry.tex);
			gl.texImage2D(
				gl.TEXTURE_2D,
				0,
				gl.RGBA,
				w,
				h,
				0,
				gl.RGBA,
				gl.UNSIGNED_BYTE,
				null,
			);
			entry.w = w;
			entry.h = h;
			this.modelDrawKeys.delete(key);
		}
		// Drawn into at its own size: whatever mip levels an upload left are stale.
		this.mipmapLayer(entry.tex, false);
		entry.mipmapped = false;
		return entry;
	}

	private drawMediaTransition(
		layer: ResolvedMediaLayer,
		time: number,
		safeDt: number,
		out: { tex: WebGLTexture; fbo: WebGLFramebuffer },
	): boolean {
		const t = layer.transition!;
		const prog = this.transitionProgram(t.concrete.type);
		const a = this.ensureMediaBlendBuffer(0);
		const b = this.ensureMediaBlendBuffer(1);
		const fallback = () =>
			this.drawMediaSide(layer, layer.style, time, safeDt, out) ||
			(!!t.from && this.drawMediaSide(t.from, layer.style, time, safeDt, out));
		if (!prog || !a || !b) return fallback();

		const hasFrom =
			!!t.from && this.drawMediaSide(t.from, layer.style, time, safeDt, a);
		if (!hasFrom) this.clearTarget(a.fbo);
		// The incoming texture can lag its first decode; hold the outgoing until it lands.
		if (!this.drawMediaSide(layer, layer.style, time, safeDt, b)) {
			return fallback();
		}
		const { progress, seed } = t;
		const { direction, density } = t.concrete;
		this.drawTransitionPass(
			prog,
			out.fbo,
			a.tex,
			b.tex,
			progress,
			seed,
			direction,
			density,
			time,
		);
		return true;
	}

	private clearTarget(fbo: WebGLFramebuffer) {
		const gl = this.gl;
		gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
		gl.viewport(0, 0, this.imgW, this.imgH);
		gl.clearColor(0, 0, 0, 0);
		gl.clear(gl.COLOR_BUFFER_BIT);
	}

	/** The box a layer's chain runs in: the whole frame, or the middle `fill` of it
	 * when the style asks for bleed. Makes an effect's idea of "the centre" the media's. */
	private fullFrameBox(fill = 1): LayerBox {
		return {
			drawW: this.imgW * fill,
			drawH: this.imgH * fill,
			cx: 0.5,
			cy: 0.5,
			rot: 0,
		};
	}

	/** Grow a placement box by the same factor the fill was shrunk by, so the media
	 * lands where it would have and the margin hangs outside. 1 + 2*bleed: both sides. */
	private bleedFactor(style: MediaStyle): number {
		return 1 + 2 * Math.max(0, style.bleed ?? 0);
	}

	/** The coverage ramp at the grown box's edges, in box uv. Sized from the margin
	 * alone, `(1 - 1/grow) / 2` being how much each side takes, so it dies at the edge. */
	private edgeFade(style: MediaStyle, grow: number): number {
		const fade = Math.max(0, Math.min(1, style.bleedFade ?? 0));
		if (fade <= 0 || grow <= 1) return 0;
		return ((1 - 1 / grow) / 2) * fade;
	}

	/** A lane's box: a model keeps the size it drew at, anything else fits the frame. */
	private sideBox(
		key: string,
		style: MediaStyle,
		texW: number,
		texH: number,
	): LayerBox {
		const model = this.modelBoxes.get(key);
		if (!model) return this.layerBox(style, texW, texH);
		const box = this.layerBox(style, model.w, model.h, true);
		return { ...box, cx: box.cx + model.dx, cy: box.cy + model.dy };
	}

	private layerBox(
		style: MediaStyle,
		texW: number,
		texH: number,
		/** Take `texW` x `texH` as the size in frame pixels rather than fitting it. */
		natural = false,
	): LayerBox {
		const fw = this.imgW;
		const fh = this.imgH;
		let w = natural ? texW : fw;
		let h = natural ? texH : fh;
		if (!natural && style.fit !== "stretch" && texW > 0 && texH > 0) {
			const k =
				style.fit === "cover"
					? Math.max(fw / texW, fh / texH)
					: Math.min(fw / texW, fh / texH);
			w = texW * k;
			h = texH * k;
		}
		const scale = Math.max(style.scale, 0.01);
		const sx = style.scaleX ?? 1;
		const sy = style.scaleY ?? 1;
		return {
			drawW: w * scale * Math.max(Math.abs(sx), 0.01),
			drawH: h * scale * Math.max(Math.abs(sy), 0.01),
			cx: style.x,
			cy: style.y,
			rot: (style.rotation * Math.PI) / 180,
			flipX: sx < 0,
			flipY: sy < 0,
		};
	}

	private setLayerBoxUniforms(prog: CompiledProgram, box: LayerBox) {
		const gl = this.gl;
		if (prog.uniforms["u_frameSize"]) {
			gl.uniform2f(prog.uniforms["u_frameSize"], this.imgW, this.imgH);
		}
		if (prog.uniforms["u_drawSize"]) {
			gl.uniform2f(prog.uniforms["u_drawSize"], box.drawW, box.drawH);
		}
		if (prog.uniforms["u_center"]) {
			gl.uniform2f(prog.uniforms["u_center"], box.cx, box.cy);
		}
		if (prog.uniforms["u_rot"]) gl.uniform1f(prog.uniforms["u_rot"], box.rot);
		if (prog.uniforms["u_mirror"]) {
			gl.uniform2f(
				prog.uniforms["u_mirror"],
				box.flipX ? 1 : 0,
				box.flipY ? 1 : 0,
			);
		}
	}

	/** Draw a layer's media into a full-frame buffer at its placement, keying out
	 * its background colour if the lane asks. */
	private drawLayerPlacement(
		tex: WebGLTexture,
		box: LayerBox,
		targetFBO: WebGLFramebuffer,
		/** The source's own edits: key, crop and erase mask. */
		edit?: SourceEdit,
		/** Coverage ramp at the box's edges, in box uv. 0 = hard edge. */
		edgeFade = 0,
		/** The media's own pixels; a connected key sizes its fill from them. */
		texSize?: { w: number; h: number },
	) {
		const gl = this.gl;
		const plain = !edit || isIdleSourceEdit(edit);
		// Axis-aligned, unmirrored, hard-edged plain placement fully inside the target
		// (e.g. every bled chain input): map via gl.viewport with a minimal shader.
		if (
			plain &&
			edgeFade === 0 &&
			Math.abs(box.rot) < UNROTATED &&
			!box.flipX &&
			!box.flipY &&
			this.layerPlaceAxisProgram
		) {
			const vx = Math.round(box.cx * this.imgW - box.drawW * 0.5);
			const vy = Math.round(box.cy * this.imgH - box.drawH * 0.5);
			const vw = Math.round(box.drawW);
			const vh = Math.round(box.drawH);
			if (
				vw > 0 &&
				vh > 0 &&
				vx >= 0 &&
				vy >= 0 &&
				vx + vw <= this.imgW &&
				vy + vh <= this.imgH
			) {
				gl.bindFramebuffer(gl.FRAMEBUFFER, targetFBO);
				if (vw < this.imgW || vh < this.imgH) {
					gl.viewport(0, 0, this.imgW, this.imgH);
					gl.clearColor(0, 0, 0, 0);
					gl.clear(gl.COLOR_BUFFER_BIT);
				}
				gl.viewport(vx, vy, vw, vh);
				const axisProg = this.layerPlaceAxisProgram;
				gl.useProgram(axisProg.program);
				if (axisProg.uniforms["u_flipY"]) {
					gl.uniform1f(axisProg.uniforms["u_flipY"], 1.0);
				}
				gl.activeTexture(gl.TEXTURE0);
				gl.bindTexture(gl.TEXTURE_2D, tex);
				if (axisProg.uniforms["u_texture"]) {
					gl.uniform1i(axisProg.uniforms["u_texture"], 0);
				}
				gl.drawArrays(gl.TRIANGLES, 0, 6);
				return;
			}
		}
		const prog = plain
			? this.layerPlacePlainProgram
			: this.layerTransformProgram;
		if (!prog) return;
		// Before the target is bound: the fill draws into its own buffers.
		const reach =
			!plain && texSize
				? this.keyReach.run(tex, texSize.w, texSize.h, edit?.chromaKey)
				: null;
		const still =
			!plain && texSize ? this.stillMatte(tex, texSize, edit) : null;
		gl.bindFramebuffer(gl.FRAMEBUFFER, targetFBO);
		gl.viewport(0, 0, this.imgW, this.imgH);

		// Clip fragment shading to the layer's axis-aligned bounding box when it
		// leaves meaningful transparent margin (e.g. bled chain inputs, corner layers).
		const c = Math.abs(Math.cos(box.rot));
		const s = Math.abs(Math.sin(box.rot));
		const halfW = (c * box.drawW + s * box.drawH) * 0.5;
		const halfH = (s * box.drawW + c * box.drawH) * 0.5;
		const cxPx = box.cx * this.imgW;
		const cyPx = box.cy * this.imgH;
		const x0 = Math.max(0, Math.floor(cxPx - halfW) - 1);
		const y0 = Math.max(0, Math.floor(cyPx - halfH) - 1);
		const x1 = Math.min(this.imgW, Math.ceil(cxPx + halfW) + 1);
		const y1 = Math.min(this.imgH, Math.ceil(cyPx + halfH) + 1);
		const sw = Math.max(0, x1 - x0);
		const sh = Math.max(0, y1 - y0);
		const scissor = sw * sh < this.imgW * this.imgH * 0.9;
		if (scissor) {
			gl.clearColor(0, 0, 0, 0);
			gl.clear(gl.COLOR_BUFFER_BIT);
			if (sw === 0 || sh === 0) return;
			gl.enable(gl.SCISSOR_TEST);
			gl.scissor(x0, y0, sw, sh);
		}

		gl.useProgram(prog.program);
		if (prog.uniforms["u_flipY"]) gl.uniform1f(prog.uniforms["u_flipY"], 1.0);
		if (prog.uniforms["u_edgeFade"]) {
			gl.uniform1f(prog.uniforms["u_edgeFade"], edgeFade);
		}
		if (!plain) this.setSourceEditUniforms(prog, edit, reach, still);
		this.setLayerBoxUniforms(prog, box);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, tex);
		if (prog.uniforms["u_texture"]) gl.uniform1i(prog.uniforms["u_texture"], 0);
		gl.drawArrays(gl.TRIANGLES, 0, 6);
		if (scissor) gl.disable(gl.SCISSOR_TEST);
	}

	private ensureMediaScratch(): {
		tex: WebGLTexture;
		fbo: WebGLFramebuffer;
	} | null {
		if (this.mediaScratch) return this.mediaScratch;
		const tex = this.createTexture(this.imgW, this.imgH);
		const fbo = this.createRenderTarget(tex);
		if (!fbo) {
			this.gl.deleteTexture(tex);
			return null;
		}
		this.mediaScratch = { tex, fbo };
		return this.mediaScratch;
	}

	/** The drawn (pre-effect, pre-move) text for a clip, redrawn only when it changes. */
	private textLayerEntry(layer: ResolvedTextLayer): OverlayTexture {
		// Bundled faces load async: the text draws with a fallback and is redrawn
		// once fontsVersion() moves.
		void ensureFontLoaded(layer.style.fontFamily);
		const sig = textSignature(
			layer.text,
			layer.style,
			this.imgW,
			this.imgH,
			fontsVersion(),
		);
		let pivot: [number, number] | null | undefined;
		this.upsertOverlayTexture(
			this.textLayerTextures,
			layer.key,
			sig,
			(canvas, w, h) => {
				pivot = drawTextToCanvas(canvas, w, h, layer.text, layer.style);
			},
			() => (this.textLayerCanvas ??= document.createElement("canvas")),
			this.textTexturePool,
		);
		const entry = this.textLayerTextures.get(layer.key)!;
		if (pivot !== undefined) entry.pivot = pivot;
		return entry;
	}

	/** The cached texture for an overlay, redrawn only when `sig` or the output size
	 * changed. Text layers and captions differ only in what they draw and key by. */
	private upsertOverlayTexture(
		cache: Map<string, OverlayTexture>,
		key: string,
		sig: string,
		draw: (canvas: HTMLCanvasElement, w: number, h: number) => void,
		canvasFor: () => HTMLCanvasElement,
		pool?: { tex: WebGLTexture; w: number; h: number }[],
	): WebGLTexture {
		const gl = this.gl;
		const w = this.imgW;
		const h = this.imgH;
		let entry = cache.get(key);
		if (entry && (entry.w !== w || entry.h !== h)) {
			gl.deleteTexture(entry.tex);
			cache.delete(key);
			entry = undefined;
		}
		if (entry && entry.sig === sig) return entry.tex;

		const canvas = canvasFor();
		draw(canvas, w, h);
		if (!entry) {
			let tex: WebGLTexture | null = null;
			if (pool) {
				while (pool.length > 0) {
					const recycled = pool.pop()!;
					if (recycled.w === w && recycled.h === h) {
						tex = recycled.tex;
						break;
					}
					gl.deleteTexture(recycled.tex);
				}
			}
			if (!tex) {
				tex = this.createTexture(w, h);
				gl.bindTexture(gl.TEXTURE_2D, tex);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
			}
			entry = { tex, w, h, sig };
			cache.set(key, entry);
		}
		gl.bindTexture(gl.TEXTURE_2D, entry.tex);
		gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
		entry.sig = sig;
		return entry.tex;
	}

	private ensureLayerBuffer(
		index: number,
	): { tex: WebGLTexture; fbo: WebGLFramebuffer } | null {
		const existing = this.layerBuffers[index];
		if (existing) return existing;
		const tex = this.createTexture(this.imgW, this.imgH);
		const fbo = this.createRenderTarget(tex);
		if (!fbo) {
			this.gl.deleteTexture(tex);
			return null;
		}
		const buf = { tex, fbo };
		this.layerBuffers[index] = buf;
		return buf;
	}

	private gcMediaLayers(layers: ResolvedMediaLayer[]) {
		const held = this.heldMediaLayers;
		this.heldMediaLayers = [];
		if (this.mediaLayerTextures.size === 0) return;
		const live = this.liveMediaKeys;
		live.clear();
		for (const l of layers) {
			live.add(l.key);
			if (l.transition?.from) live.add(l.transition.from.key);
		}
		for (const l of held) {
			live.add(l.key);
			if (l.transition?.from) live.add(l.transition.from.key);
		}
		for (const key of this.mediaLayerTextures.keys()) {
			if (!live.has(key)) this.dropLayerTexture(key);
		}
	}

	/** Scratch targets for a media blend's two sides and their coverage. */
	private ensureMediaBlendBuffer(
		index: number,
	): { tex: WebGLTexture; fbo: WebGLFramebuffer } | null {
		const existing = this.layerBlendBuffers[index];
		if (existing) return existing;
		const tex = this.createTexture(this.imgW, this.imgH);
		const fbo = this.createRenderTarget(tex);
		if (!fbo) {
			this.gl.deleteTexture(tex);
			return null;
		}
		const buf = { tex, fbo };
		this.layerBlendBuffers[index] = buf;
		return buf;
	}

	private gcTextLayers(layers: ResolvedTextLayer[]) {
		if (this.textLayerTextures.size === 0) return;
		const live = this.liveTextKeys;
		live.clear();
		for (const l of layers) live.add(l.key);
		for (const [key, entry] of this.textLayerTextures) {
			if (!live.has(key)) {
				if (
					entry.w === this.imgW &&
					entry.h === this.imgH &&
					this.textTexturePool.length < 4
				) {
					this.textTexturePool.push({
						tex: entry.tex,
						w: entry.w,
						h: entry.h,
					});
				} else {
					this.gl.deleteTexture(entry.tex);
				}
				this.textLayerTextures.delete(key);
			}
		}
	}

	private deleteLayerBuffers() {
		const gl = this.gl;
		// Filled by index, so both can have holes.
		for (const buf of this.layerBuffers) {
			if (!buf) continue;
			gl.deleteTexture(buf.tex);
			gl.deleteFramebuffer(buf.fbo);
		}
		this.layerBuffers = [];
		for (const buf of this.layerBlendBuffers) {
			if (!buf) continue;
			gl.deleteTexture(buf.tex);
			gl.deleteFramebuffer(buf.fbo);
		}
		this.layerBlendBuffers = [];
		if (this.mediaScratch) {
			gl.deleteTexture(this.mediaScratch.tex);
			gl.deleteFramebuffer(this.mediaScratch.fbo);
			this.mediaScratch = null;
		}
		for (const set of this.layerChainSets.values())
			this.deleteLayerChainSet(set);
		this.layerChainSets.clear();
	}

	private clearTextLayerTextures() {
		for (const entry of this.textLayerTextures.values()) {
			this.gl.deleteTexture(entry.tex);
		}
		this.textLayerTextures.clear();
		for (const pooled of this.textTexturePool) {
			this.gl.deleteTexture(pooled.tex);
		}
		this.textTexturePool.length = 0;
	}

	private clearMediaLayerTextures() {
		for (const entry of this.mediaLayerTextures.values()) {
			if (!entry.cached) this.gl.deleteTexture(entry.tex);
		}
		this.mediaLayerTextures.clear();
		for (const item of this.stillTextureCache.values()) {
			this.gl.deleteTexture(item.tex);
		}
		this.stillTextureCache.clear();
		this.stillCacheBytes = 0;
		if (this.slideCacheFBO) {
			this.gl.deleteFramebuffer(this.slideCacheFBO);
			this.slideCacheFBO = null;
		}
		for (const fbo of this.framedLayerFBOs.values()) {
			this.gl.deleteFramebuffer(fbo);
		}
		this.framedLayerFBOs.clear();
		if (this.frameStage) this.gl.deleteTexture(this.frameStage.tex);
		this.frameStage = null;
		this.modelLayers.clear();
		this.modelDrawKeys.clear();
		this.modelBoxes.clear();
		this.meshPass.dispose();
		for (const live of this.generatorLayers.values())
			if (live.fbo) this.gl.deleteFramebuffer(live.fbo);
		this.generatorLayers.clear();
		this.specPass?.dispose();
		this.specPass = null;
	}

	private renderCaption(
		eff: EffectInstance,
		inputTex: WebGLTexture,
		targetFBO: WebGLFramebuffer,
	) {
		if (this.imgW <= 0 || this.imgH <= 0) return;
		const params = readCaptionParams(eff.values);
		if (!params.text.trim() || params.opacity <= 0) {
			this.drawPass(this.passthrough, targetFBO, inputTex, 1.0, 0);
			return;
		}
		// Bundled faces load async: the caption draws with a fallback and is redrawn
		// once fontsVersion() moves.
		void ensureFontLoaded(params.fontFamily);

		const tex = this.upsertOverlayTexture(
			this.captionTextures,
			eff.instanceId,
			captionSignature(params, this.imgW, this.imgH, fontsVersion()),
			(canvas, w, h) => drawCaptionToCanvas(canvas, w, h, params),
			() => (this.captionCanvas ??= document.createElement("canvas")),
		);

		this.compositeOverlayToFBO(
			inputTex,
			tex,
			targetFBO,
			params.opacity,
			params.blendMode,
		);
	}

	private renderTracking(
		eff: EffectInstance,
		inputTex: WebGLTexture,
		targetFBO: WebGLFramebuffer,
		time: number,
		safeDt = 0,
	) {
		if (this.imgW <= 0 || this.imgH <= 0) return;
		const params = readTrackingParams(eff.values);
		const state = this.getTrackingState(eff.instanceId);
		const blocks = params.mode === "blocks";

		// Re-analyze on a fixed cadence in animation-time so preview and export stay
		// deterministic. HUD tracks at ~20 Hz for fluid motion; Blocks tracks at ~30 Hz
		// for tight lock on fast sparks and bursts.
		const interval = blocks ? 0.033 : 0.05;
		const bState = blocks ? (state.blocks ??= newBlocksState()) : null;
		if (
			state.lastAnalyze < 0 ||
			time < state.lastAnalyze ||
			(bState && !bState.lastGrid) ||
			(!blocks && !state.prevLum)
		) {
			if (this.capGeneratorRate && safeDt > 0) {
				// Live preview playback: avoid stalling the GPU pipeline with a sync
				// readPixels on auto-mosh cuts; the async PBO populates on the next frame.
				this.pollSaliency();
				if (!this.salFence) {
					this.startSaliencyRead(state, params, inputTex, time);
					state.lastAnalyze = time;
				}
			} else {
				// Paused, single-frame, or export: blocking analyze populates immediately.
				this.abortPendingSaliency(true);
				this.analyzeSaliencySync(state, params, inputTex, time);
				state.lastAnalyze = time;
			}
		} else {
			// Steady state: collect the previous async readback once its fence signals, then
			// start the next on cadence.
			this.pollSaliency();
			// A moving clock picks up edited params on the next analysis; refitting every
			// frame for music-linked ones would cost a detection pass a frame.
			const stillFrame = state.lastRender === time;
			if (time - state.lastAnalyze >= interval && !this.salFence) {
				this.startSaliencyRead(state, params, inputTex, time);
				state.lastAnalyze = time;
			} else if (
				stillFrame &&
				bState &&
				bState.lastGrid &&
				bState.lastSig !== blocksParamSignature(params)
			) {
				// Paused or still-image slider edit: re-fit on the cached grid immediately.
				reanalyzeBlocks(bState, params, time);
			} else if (
				stillFrame &&
				!blocks &&
				state.prevLum &&
				state.gridW > 0 &&
				state.gridH > 0 &&
				state.hudParamSig !== hudParamSignature(params)
			) {
				// Paused or still-image HUD edit: re-pick targets on the cached luminance grid.
				state.salPoints = computeSaliency(
					state.prevLum,
					state.gridW,
					state.gridH,
					params,
				);
				state.hudParamSig = hudParamSignature(params);
			}
		}
		state.lastRender = time;
		if (blocks) {
			this.drawTrackingBlocks(bState!, params, inputTex, targetFBO, time);
			return;
		}
		syncBoxes(state, params, time);
		// Render HUD at native resolution (capped at 2560px) so hairlines and monospace
		// typography stay razor-sharp; signature caching skips redraws when unchanged.
		const hudScale = Math.min(1, 2560 / Math.max(1, this.imgW, this.imgH));
		const trackingW = Math.max(1, Math.round(this.imgW * hudScale));
		const trackingH = Math.max(1, Math.round(this.imgH * hudScale));
		const frame = resolveFrame(state, time, this.imgW, this.imgH, params);
		const gl = this.gl;
		const sig =
			eff.instanceId +
			"|" +
			trackingFrameSignature(frame, params, time, trackingW, trackingH);
		const texValid =
			this.trackingTexture !== null &&
			this.trackingTexW === trackingW &&
			this.trackingTexH === trackingH;
		if (!texValid || sig !== this.lastTrackingSig) {
			if (!this.trackingCanvas) {
				this.trackingCanvas = document.createElement("canvas");
			}
			drawTrackingToCanvas(
				this.trackingCanvas,
				trackingW,
				trackingH,
				frame,
				params,
				time,
			);
			if (!texValid) {
				if (this.trackingTexture) gl.deleteTexture(this.trackingTexture);
				this.trackingTexture = this.createTexture(trackingW, trackingH);
				gl.bindTexture(gl.TEXTURE_2D, this.trackingTexture);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
				this.trackingTexW = trackingW;
				this.trackingTexH = trackingH;
			}
			gl.bindTexture(gl.TEXTURE_2D, this.trackingTexture);
			gl.texSubImage2D(
				gl.TEXTURE_2D,
				0,
				0,
				0,
				gl.RGBA,
				gl.UNSIGNED_BYTE,
				this.trackingCanvas,
			);
			this.lastTrackingSig = sig;
		}

		this.compositeOverlayToFBO(
			inputTex,
			this.trackingTexture!,
			targetFBO,
			params.opacity,
		);
	}

	private drawTrackingBlocks(
		state: BlocksState,
		params: TrackingParams,
		inputTex: WebGLTexture,
		targetFBO: WebGLFramebuffer,
		time: number,
	) {
		const gl = this.gl;
		easeBlocks(state, time);
		const count = packBlocks(state, this.blocksBuf);
		if (!this.blocksData) {
			this.blocksData = gl.createTexture()!;
			gl.bindTexture(gl.TEXTURE_2D, this.blocksData);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
			gl.texImage2D(
				gl.TEXTURE_2D,
				0,
				gl.RGBA32F,
				BLOCKS_TEX_W,
				BLOCKS_TEX_H,
				0,
				gl.RGBA,
				gl.FLOAT,
				null,
			);
		}
		gl.bindTexture(gl.TEXTURE_2D, this.blocksData);
		gl.texSubImage2D(
			gl.TEXTURE_2D,
			0,
			0,
			0,
			BLOCKS_TEX_W,
			BLOCKS_TEX_H,
			gl.RGBA,
			gl.FLOAT,
			this.blocksBuf,
		);

		const prog = (this.blocksProgram ??= this.compile(BLOCKS_FRAG));
		const u = prog.uniforms;
		gl.bindFramebuffer(gl.FRAMEBUFFER, targetFBO);
		gl.viewport(0, 0, this.imgW, this.imgH);
		gl.useProgram(prog.program);
		if (u["u_flipY"]) gl.uniform1f(u["u_flipY"], 1.0);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, inputTex);
		if (u["u_texture"]) gl.uniform1i(u["u_texture"], 0);
		gl.activeTexture(gl.TEXTURE2);
		gl.bindTexture(gl.TEXTURE_2D, this.blocksData);
		if (u["u_blocks"]) gl.uniform1i(u["u_blocks"], 2);
		if (u["u_count"]) gl.uniform1i(u["u_count"], count);
		if (u["u_fill"]) gl.uniform1i(u["u_fill"], BLOCK_FILLS[params.fill] ?? 0);
		if (u["u_res"]) gl.uniform2f(u["u_res"], this.imgW, this.imgH);
		const lineWidth = (params.thickness * Math.min(this.imgW, this.imgH)) / 720;
		if (u["u_lineWidth"]) gl.uniform1f(u["u_lineWidth"], lineWidth);
		if (u["u_opacity"]) gl.uniform1f(u["u_opacity"], params.opacity);
		const ink = hexToVec3(params.color, "#ffffff");
		if (u["u_ink"]) gl.uniform3f(u["u_ink"], ink[0], ink[1], ink[2]);
		gl.drawArrays(gl.TRIANGLES, 0, 6);
		gl.activeTexture(gl.TEXTURE0);

		const verts = buildLinkRibbons(
			state,
			this.imgW,
			this.imgH,
			lineWidth * 0.65,
			time,
			this.ribbonBuf,
		);
		// Under a pixel wide, lines fade rather than stay a pixel.
		const fade = Math.min(1, lineWidth);
		if (verts > 0 && fade > 0) {
			this.drawRibbons(verts, ink, params.opacity * fade);
		}
	}

	/** Blends the link ribbons over whatever FBO is bound. */
	private drawRibbons(
		verts: number,
		ink: [number, number, number],
		opacity: number,
	) {
		const gl = this.gl;
		if (!this.ribbon) {
			const program = createProgram(gl, RIBBON_VERT, RIBBON_FRAG);
			const vao = gl.createVertexArray()!;
			const vbo = gl.createBuffer()!;
			gl.bindVertexArray(vao);
			gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
			const stride = RIBBON_FLOATS * 4;
			gl.enableVertexAttribArray(0);
			gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
			gl.enableVertexAttribArray(1);
			gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 8);
			this.ribbon = {
				program: { program, uniforms: getUniformLocations(gl, program) },
				vao,
				vbo,
			};
		}
		const { program, vao, vbo } = this.ribbon;
		gl.useProgram(program.program);
		const u = program.uniforms;
		if (u["u_ink"]) gl.uniform3f(u["u_ink"], ink[0], ink[1], ink[2]);
		if (u["u_opacity"]) gl.uniform1f(u["u_opacity"], opacity);
		gl.bindVertexArray(vao);
		gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
		gl.bufferData(
			gl.ARRAY_BUFFER,
			this.ribbonBuf.subarray(0, verts * RIBBON_FLOATS),
			gl.DYNAMIC_DRAW,
		);
		gl.enable(gl.BLEND);
		gl.blendFuncSeparate(
			gl.SRC_ALPHA,
			gl.ONE_MINUS_SRC_ALPHA,
			gl.ONE,
			gl.ONE_MINUS_SRC_ALPHA,
		);
		gl.drawArrays(gl.TRIANGLES, 0, verts);
		gl.disable(gl.BLEND);
		gl.bindVertexArray(this.quadVAO);
	}

	/** WebGL ignores every call on a lost context without an error, so a caller that
	 * can't afford blank frames asks. */
	get contextLost(): boolean {
		return this.gl.isContextLost();
	}

	/** Stop the work still running in the background: shader warm-up, and decodes that
	 * would build masks for nothing. For a renderer replaced on the same context, where
	 * destroy()'s loseContext would take the new one down too. */
	private cancelPendingPrograms() {
		for (const pending of this.pendingBySource.values()) {
			cancelPendingProgram(this.gl, pending);
		}
		this.pendingBySource.clear();
	}

	retire() {
		this.warmCancelled = true;
		this.cancelPendingPrograms();
		const gl = this.gl;
		if (!gl.isContextLost()) {
			for (const entry of this.maskTextures.values())
				gl.deleteTexture(entry.tex);
			for (const entry of this.brushTextures.values())
				gl.deleteTexture(entry.tex);
			for (const entry of this.plateTextures.values())
				gl.deleteTexture(entry.tex);
		}
		// A load that lands finds its entry gone and drops out.
		this.maskTextures.clear();
		this.brushTextures.clear();
		this.plateTextures.clear();
	}

	destroy() {
		const gl = this.gl;
		for (const entry of this.maskTextures.values()) gl.deleteTexture(entry.tex);
		this.maskTextures.clear();
		if (this.blankTex) gl.deleteTexture(this.blankTex);
		this.blankTex = null;
		if (this.sourceTexture) gl.deleteTexture(this.sourceTexture);
		this.setLiveSource(null);
		for (const entry of this.brushTextures.values())
			gl.deleteTexture(entry.tex);
		this.brushTextures.clear();
		this.setLiveBrush("", null);
		if (this.trackingTexture) gl.deleteTexture(this.trackingTexture);
		this.trackingTexture = null;
		if (this.blocksData) gl.deleteTexture(this.blocksData);
		this.blocksData = null;
		this.blocksProgram = null;
		this.blocksPoolProgram = null;
		if (this.ribbon) {
			gl.deleteProgram(this.ribbon.program.program);
			gl.deleteVertexArray(this.ribbon.vao);
			gl.deleteBuffer(this.ribbon.vbo);
		}
		this.ribbon = null;
		this.clearCaptionTextures();
		this.clearTextLayerTextures();
		this.clearMediaLayerTextures();
		this.deleteLayerBuffers();
		this.abortPendingSaliency();
		if (this.salTexture) gl.deleteTexture(this.salTexture);
		this.salTexture = null;
		if (this.salFBO) gl.deleteFramebuffer(this.salFBO);
		this.salFBO = null;
		if (this.salPBO) gl.deleteBuffer(this.salPBO);
		this.salPBO = null;
		this.deleteHighlightTarget();
		this.deleteSampleTarget();
		this.trackingStates.clear();
		this.textBlendProgram = null;
		this.textMoveProgram = null;
		this.layerTransformProgram = null;
		this.layerPlacePlainProgram = null;
		this.layerPlaceAxisProgram = null;
		this.layerPlaceCompositeProgram = null;
		this.keyReach.dispose();
		this.maskReach.dispose();
		this.plateMatte.dispose();
		for (const entry of this.plateTextures.values())
			gl.deleteTexture(entry.tex);
		this.plateTextures.clear();
		if (this.altSourceTexture) gl.deleteTexture(this.altSourceTexture);
		this.altSourceTexture = null;
		this.deleteStageBuffer();
		this.deleteTexturePair(this.ppTextures);
		this.deleteFBOPair(this.ppFBOs);
		if (this.fbTexture) gl.deleteTexture(this.fbTexture);
		if (this.fbFBO) gl.deleteFramebuffer(this.fbFBO);
		this.deleteTexturePair(this.hdrTextures);
		this.deleteFBOPair(this.hdrFBOs);
		this.deletePyramid();
		this.pyramidDownProgram = null;
		this.deleteTexturePair(this.sceneTextures);
		this.deleteFBOPair(this.sceneFBOs);
		if (this.blendTexture) gl.deleteTexture(this.blendTexture);
		if (this.blendFBO) gl.deleteFramebuffer(this.blendFBO);
		this.deleteStackBuffers();
		this.deletePickTarget();
		this.deleteMaskBase();
		this.transitionPrograms.clear();
		for (const pair of this.fxFeedback.values()) {
			this.deleteTexturePair(pair.textures);
			this.deleteFBOPair(pair.fbos);
		}
		this.fxFeedback.clear();
		this.clearFxFeedbackPool();
		if (this.spectrumTexture) gl.deleteTexture(this.spectrumTexture);
		this.spectrumTexture = null;
		this.compiled.clear();
		this.warmCancelled = true;
		this.cancelPendingPrograms();
		for (const prog of this.programBySource.values()) {
			gl.deleteProgram(prog.program);
		}
		this.programBySource.clear();
		clearShaderCache(gl);
		gl.deleteVertexArray(this.quadVAO);
		if (this.quadVBO) gl.deleteBuffer(this.quadVBO);
		this.quadVBO = null;
		gl.getExtension("WEBGL_lose_context")?.loseContext();
	}

	/** One RG8 texel per bar: its level and its falling cap. Rewritten per audio-bars
	 * instance as the chain is walked, so each steps its own bars. */
	private spectrumTexture: WebGLTexture | null = null;
	private spectrumW = 0;
	private spectrumTime = -1;
	/** This frame's raw bins, held until the chain walk consumes them. */
	private spectrumFrame: Uint8Array | null = null;
	private spectrumSampleRate = 0;
	private spectrumDt = 0;
	/** Bumped once per setSpectrum, so a chain walked twice in one frame (a transition
	 * blend, stacked lanes) doesn't step the bars twice. */
	private spectrumSerial = 0;
	private spectrumSmoothed = new Map<
		string,
		{ buf: Uint8Array; serial: number }
	>();
	private static readonly SILENCE = new Uint8Array(2);

	/** Beat position of the frame being rendered, or null when no BPM is known. */
	private beatPhase: number | null = null;
	private beatsPerSecond = 0;

	/** Hand the renderer this frame's place on the song's beat grid, in beats from
	 * the grid's origin. Like `setSpectrum`, both drivers must keep calling it. */
	setBeat(beats: number | null, beatsPerSecond = 0): void {
		this.beatPhase = beats;
		this.beatsPerSecond = beatsPerSecond;
	}

	/** Hand the renderer this frame's FFT bins. Both drivers must keep calling it or a
	 * visualizer would preview and export differently. Null reads as silence. */
	setSpectrum(data: Uint8Array | null, time: number, sampleRate: number): void {
		// Its own clock, not frameDelta's: that one is consumed by render() and
		// reading it here would leave the effect chain with a zero delta.
		const raw = this.spectrumTime >= 0 ? time - this.spectrumTime : 0;
		this.spectrumTime = time;
		this.spectrumDt = raw > 0 && raw < 0.5 ? raw : 0;
		this.spectrumFrame = data && data.length > 0 ? data : null;
		this.spectrumSampleRate = sampleRate;
		this.spectrumSerial++;
	}

	/** Re-point the shared texture at `data`, resizing it if the bar count moved. */
	private uploadSpectrumTexture(data: Uint8Array | null): void {
		const gl = this.gl;
		const payload =
			data && data.length >= 2 ? data : (GlRenderer.SILENCE as Uint8Array);
		const width = payload.length >> 1;
		if (!this.spectrumTexture || this.spectrumW !== width) {
			if (this.spectrumTexture) gl.deleteTexture(this.spectrumTexture);
			this.spectrumTexture = gl.createTexture()!;
			this.spectrumW = width;
			gl.bindTexture(gl.TEXTURE_2D, this.spectrumTexture);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
			gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG8, width, 1);
		} else {
			gl.bindTexture(gl.TEXTURE_2D, this.spectrumTexture);
		}
		// A single row of two-byte texels: the default 4-byte row alignment would
		// misread any odd bar count.
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texSubImage2D(
			gl.TEXTURE_2D,
			0,
			0,
			0,
			width,
			1,
			gl.RG,
			gl.UNSIGNED_BYTE,
			payload as Uint8Array<ArrayBuffer>,
		);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
	}

	/** Step this instance's bars on this frame's bins and put them on the texture, right
	 * before it draws. Two Audio Bars at different settings each keep their own. */
	private uploadSpectrumFor(eff: EffectInstance): void {
		const smoothing =
			typeof eff.values.smoothing === "number"
				? eff.values.smoothing
				: DEFAULT_AUDIO_RESPONSE.smoothing;
		const bars = typeof eff.values.bars === "number" ? eff.values.bars : 48;
		let entry = this.spectrumSmoothed.get(eff.instanceId);
		if (!entry || entry.serial !== this.spectrumSerial) {
			const buf = stepSpectrumBars(
				eff.instanceId,
				this.spectrumFrame,
				this.spectrumSampleRate,
				this.spectrumDt,
				bars,
				smoothing,
			);
			entry = { buf, serial: this.spectrumSerial };
			this.spectrumSmoothed.set(eff.instanceId, entry);
		}
		// Re-uploaded even when the bars didn't step: another instance may have left
		// its own on the texture since.
		this.uploadSpectrumTexture(entry.buf);
	}

	private createQuad(): WebGLVertexArrayObject {
		const gl = this.gl;
		const vao = gl.createVertexArray()!;
		gl.bindVertexArray(vao);
		const buf = gl.createBuffer()!;
		this.quadVBO = buf;
		gl.bindBuffer(gl.ARRAY_BUFFER, buf);
		// prettier-ignore
		gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
      -1, -1,  1, -1, -1,  1,
      -1,  1,  1, -1,  1,  1,
    ]), gl.STATIC_DRAW);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
		// Left bound: every draw in this class uses this one quad, and nothing else binds
		// a VAO on this context, so re-binding per pass was pure churn.
		return vao;
	}

	private compile(fragSource: string): CompiledProgram {
		const cached = this.programBySource.get(fragSource);
		if (cached) return cached;
		const gl = this.gl;
		const pending = this.pendingBySource.get(fragSource);
		let program: WebGLProgram;
		if (pending) {
			this.pendingBySource.delete(fragSource);
			program = finishProgram(gl, pending);
		} else {
			program = createProgram(gl, VERTEX_SHADER, fragSource);
		}
		const compiled: CompiledProgram = {
			program,
			uniforms: getUniformLocations(gl, program),
		};
		this.programBySource.set(fragSource, compiled);
		return compiled;
	}

	/** Effects whose shader threw once already, so don't relink them every frame. */
	private failedEffects = new Set<string>();

	/** The compiled entry for an effect, linking it on first use. Undefined for an
	 * unknown id (a stale preset) or one whose shader failed to link. */
	private effectEntry(id: string) {
		const cached = this.compiled.get(id);
		if (cached) return cached;
		const def = EFFECT_SHADERS[id as keyof typeof EFFECT_SHADERS] as
			EffectShaderDef | undefined;
		if (!def || this.failedEffects.has(id)) return undefined;
		try {
			const program = this.compile(def.fragment);
			let prePasses:
				| {
						program: CompiledProgram;
						linearFilter?: boolean;
						feedback?: boolean;
						pyramid?: boolean;
						skip?: (values: Record<string, number | string>) => boolean;
				  }[]
				| undefined;
			if (def.prePasses) {
				prePasses = def.prePasses.map((pp) => ({
					program: this.compile(pp.fragment),
					linearFilter: pp.linearFilter,
					feedback: pp.feedback,
					pyramid: pp.pyramid,
					skip: pp.skip,
				}));
			}
			const entry = { program, def, prePasses };
			this.compiled.set(id, entry);
			return entry;
		} catch (e) {
			console.error(`Failed to compile effect "${id}":`, e);
			this.failedEffects.add(id);
			return undefined;
		}
	}

	/** A small pass kept with the transition programs, so it's freed with them. */
	private helperProgram(
		key: string,
		fragment: string,
	): CompiledProgram | undefined {
		const cached = this.transitionPrograms.get(key);
		if (cached) return cached;
		try {
			const program = this.compile(fragment);
			this.transitionPrograms.set(key, program);
			return program;
		} catch (e) {
			console.error(`Failed to compile ${key}:`, e);
			return undefined;
		}
	}

	/** The compiled program for a transition, linking it on first use. */
	private transitionProgram(id: string): CompiledProgram | undefined {
		const cached = this.transitionPrograms.get(id);
		if (cached) return cached;
		const def = TRANSITION_SHADERS[id as keyof typeof TRANSITION_SHADERS] as
			{ fragment: string } | undefined;
		if (!def) return undefined;
		try {
			const program = this.compile(def.fragment);
			this.transitionPrograms.set(id, program);
			return program;
		} catch (e) {
			console.error(`Failed to compile transition "${id}":`, e);
			return undefined;
		}
	}

	private warmCancelled = false;
	private warmStarted = false;

	/** Link remaining effects and transitions ahead of the first real render without
	 * blocking startup or frames. Uses KHR_parallel_shader_compile when available so
	 * LINK_STATUS never stalls the main thread. */
	async warmShaders(sliceMs = 6): Promise<void> {
		if (this.warmStarted) return;
		this.warmStarted = true;
		const nextIdle = (timeout?: number): Promise<void> =>
			new Promise((resolve) => {
				if (typeof requestIdleCallback === "function") {
					requestIdleCallback(
						() => resolve(),
						timeout !== undefined ? { timeout } : undefined,
					);
				} else {
					setTimeout(resolve, 16);
				}
			});

		const gl = this.gl;
		const parallel = gl.getExtension(
			"KHR_parallel_shader_compile",
		) as ParallelShaderCompile | null;

		if (parallel) {
			const sources: string[] = [];
			const seen = new Set<string>();
			const addSource = (frag: string) => {
				if (seen.has(frag) || this.programBySource.has(frag)) return;
				seen.add(frag);
				sources.push(frag);
			};
			for (const def of Object.values(EFFECT_SHADERS) as EffectShaderDef[]) {
				addSource(def.fragment);
				if (def.prePasses) {
					for (const pp of def.prePasses) addSource(pp.fragment);
				}
			}
			for (const def of Object.values(TRANSITION_SHADERS) as {
				fragment: string;
			}[]) {
				addSource(def.fragment);
			}

			const BATCH = 4;
			const inflight: string[] = [];
			let cursor = 0;
			while (
				!this.warmCancelled &&
				!gl.isContextLost() &&
				(cursor < sources.length || inflight.length > 0)
			) {
				while (inflight.length < BATCH && cursor < sources.length) {
					const frag = sources[cursor++];
					if (this.programBySource.has(frag)) continue;
					if (!this.pendingBySource.has(frag)) {
						this.pendingBySource.set(
							frag,
							startProgram(gl, VERTEX_SHADER, frag),
						);
					}
					inflight.push(frag);
				}
				await nextIdle(120);
				if (this.warmCancelled || gl.isContextLost()) return;
				const sliceStart = performance.now();
				for (let i = inflight.length - 1; i >= 0; i--) {
					const frag = inflight[i];
					if (this.programBySource.has(frag)) {
						inflight.splice(i, 1);
						continue;
					}
					const pending = this.pendingBySource.get(frag);
					if (!pending) {
						inflight.splice(i, 1);
						continue;
					}
					if (!isProgramComplete(gl, pending, parallel)) continue;
					inflight.splice(i, 1);
					this.pendingBySource.delete(frag);
					try {
						const program = finishProgram(gl, pending);
						this.programBySource.set(frag, {
							program,
							uniforms: getUniformLocations(gl, program),
						});
					} catch (e) {
						console.error("Failed to warm shader:", e);
					}
					if (performance.now() - sliceStart >= sliceMs) break;
				}
			}
			return;
		}

		const ids = [
			...Object.keys(EFFECT_SHADERS).map((id) => () => this.effectEntry(id)),
			...Object.keys(TRANSITION_SHADERS).map(
				(id) => () => this.transitionProgram(id),
			),
		];
		for (const link of ids) {
			await nextIdle();
			if (this.warmCancelled || gl.isContextLost()) return;
			link();
		}
	}

	private createTexture(width: number, height: number): WebGLTexture {
		const gl = this.gl;
		const tex = gl.createTexture()!;
		gl.bindTexture(gl.TEXTURE_2D, tex);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texImage2D(
			gl.TEXTURE_2D,
			0,
			gl.RGBA,
			width,
			height,
			0,
			gl.RGBA,
			gl.UNSIGNED_BYTE,
			null,
		);
		return tex;
	}

	private createHdrTexture(
		width: number,
		height: number,
		linear = true,
	): WebGLTexture {
		const gl = this.gl;
		const filter = linear ? gl.LINEAR : gl.NEAREST;
		const tex = gl.createTexture()!;
		gl.bindTexture(gl.TEXTURE_2D, tex);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
		gl.texImage2D(
			gl.TEXTURE_2D,
			0,
			this.floatTargets ? gl.RGBA16F : gl.RGBA8,
			width,
			height,
			0,
			gl.RGBA,
			this.floatTargets ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE,
			null,
		);
		return tex;
	}

	private deleteTexturePair(pair: [WebGLTexture, WebGLTexture] | null) {
		if (pair) {
			this.gl.deleteTexture(pair[0]);
			this.gl.deleteTexture(pair[1]);
		}
	}

	private deleteFBOPair(pair: [WebGLFramebuffer, WebGLFramebuffer] | null) {
		if (pair) {
			this.gl.deleteFramebuffer(pair[0]);
			this.gl.deleteFramebuffer(pair[1]);
		}
	}

	/** An FBO rendering into `tex`. Null only when the context refuses to make one;
	 * an incomplete one is still returned, since draws against it fail harmlessly. */
	private createRenderTarget(
		tex: WebGLTexture,
		hdr = false,
	): WebGLFramebuffer | null {
		const gl = this.gl;
		const fbo = gl.createFramebuffer();
		if (!fbo) return null;
		gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
		gl.framebufferTexture2D(
			gl.FRAMEBUFFER,
			gl.COLOR_ATTACHMENT0,
			gl.TEXTURE_2D,
			tex,
			0,
		);
		const checked = hdr ? this.checkedHdrFbo : this.checkedFbo;
		if (!checked) {
			const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
			if (status === gl.FRAMEBUFFER_COMPLETE) {
				if (hdr) this.checkedHdrFbo = true;
				else this.checkedFbo = true;
			} else if (!reportedFBOStatuses.has(status)) {
				reportedFBOStatuses.add(status);
				console.error(
					`Incomplete framebuffer (status 0x${status.toString(16)})`,
				);
			}
		}
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		return fbo;
	}

	private createFBOPair(
		textures: [WebGLTexture, WebGLTexture],
		hdr = false,
	): [WebGLFramebuffer, WebGLFramebuffer] {
		return [
			this.createRenderTarget(textures[0], hdr)!,
			this.createRenderTarget(textures[1], hdr)!,
		];
	}

	private setupPingPong() {
		const gl = this.gl;
		// Sized from imgW/imgH, which this call is the signal changed.
		this.deleteStageBuffer();
		this.deleteTexturePair(this.ppTextures);
		this.deleteFBOPair(this.ppFBOs);
		this.ppTextures = [
			this.createTexture(this.imgW, this.imgH),
			this.createTexture(this.imgW, this.imgH),
		];
		this.ppFBOs = this.createFBOPair(this.ppTextures);

		this.deleteLazyBuffers();
		this.meshPass.releaseTarget();
		this.specPass?.releaseTarget();
		for (const live of this.generatorLayers.values()) live.sig = "";
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		for (const pair of this.fxFeedback.values()) {
			this.deleteTexturePair(pair.textures);
			this.deleteFBOPair(pair.fbos);
		}
		this.fxFeedback.clear();
		this.clearFxFeedbackPool();
	}

	private deleteLazyBuffers() {
		const gl = this.gl;
		if (this.fbTexture) {
			gl.deleteTexture(this.fbTexture);
			this.fbTexture = null;
		}
		if (this.fbFBO) {
			gl.deleteFramebuffer(this.fbFBO);
			this.fbFBO = null;
		}
		this.deleteTexturePair(this.hdrTextures);
		this.deleteFBOPair(this.hdrFBOs);
		this.hdrTextures = null;
		this.hdrFBOs = null;
		this.hdrW = 0;
		this.hdrH = 0;
		this.deletePyramid();
		this.deleteTexturePair(this.sceneTextures);
		this.deleteFBOPair(this.sceneFBOs);
		this.sceneTextures = null;
		this.sceneFBOs = null;
		if (this.blendTexture) {
			gl.deleteTexture(this.blendTexture);
			this.blendTexture = null;
		}
		if (this.blendFBO) {
			gl.deleteFramebuffer(this.blendFBO);
			this.blendFBO = null;
		}
		this.deleteStackBuffers();
		this.deleteMaskBase();
		if (this.trackingTexture) {
			gl.deleteTexture(this.trackingTexture);
			this.trackingTexture = null;
		}
		this.trackingTexW = 0;
		this.trackingTexH = 0;
		this.lastTrackingSig = "";
		this.clearCaptionTextures();
		this.clearTextLayerTextures();
		this.deleteLayerBuffers();
		this.abortPendingSaliency();
		if (this.salTexture) gl.deleteTexture(this.salTexture);
		if (this.salFBO) gl.deleteFramebuffer(this.salFBO);
		if (this.salPBO) gl.deleteBuffer(this.salPBO);
		this.salTexture = null;
		this.salFBO = null;
		this.salPBO = null;
		this.salW = 0;
		this.salH = 0;
	}

	private ensureHdrBuffers() {
		const expectedW = Math.max(1, Math.round(this.imgW / 2));
		const expectedH = Math.max(1, Math.round(this.imgH / 2));
		if (
			this.hdrTextures &&
			this.hdrFBOs &&
			this.hdrW === expectedW &&
			this.hdrH === expectedH
		) {
			return;
		}
		this.deleteTexturePair(this.hdrTextures);
		this.deleteFBOPair(this.hdrFBOs);
		this.hdrW = expectedW;
		this.hdrH = expectedH;
		this.hdrTextures = [
			this.createHdrTexture(this.hdrW, this.hdrH),
			this.createHdrTexture(this.hdrW, this.hdrH),
		];
		this.hdrFBOs = this.createFBOPair(this.hdrTextures, true);
	}

	/** Levels halve from the HDR size until the short side would drop under 8px. */
	private ensurePyramid() {
		const first = this.pyramidLevels[0];
		if (
			first &&
			first.w === Math.max(1, this.hdrW >> 1) &&
			first.h === Math.max(1, this.hdrH >> 1)
		)
			return;
		this.deletePyramid();
		let w = this.hdrW,
			h = this.hdrH;
		while (this.pyramidLevels.length < 12 && Math.min(w, h) >= 16) {
			w = Math.max(1, w >> 1);
			h = Math.max(1, h >> 1);
			const down = this.createHdrTexture(w, h);
			const up = this.createHdrTexture(w, h);
			this.pyramidLevels.push({
				w,
				h,
				down,
				downFBO: this.createRenderTarget(down, true)!,
				up,
				upFBO: this.createRenderTarget(up, true)!,
			});
		}
	}

	private deletePyramid() {
		const gl = this.gl;
		for (const l of this.pyramidLevels) {
			gl.deleteTexture(l.down);
			gl.deleteTexture(l.up);
			gl.deleteFramebuffer(l.downFBO);
			gl.deleteFramebuffer(l.upFBO);
		}
		this.pyramidLevels = [];
	}

	/** Runs a pyramid pre-pass over `input` (an HDR-size texture) and returns the
	 * combined result at the HDR size. */
	private runPyramid(
		combine: CompiledProgram,
		input: WebGLTexture,
		def: EffectShaderDef,
		values: Record<string, number | string>,
	): WebGLTexture {
		this.ensurePyramid();
		const levels = this.pyramidLevels;
		if (!levels.length) return input;
		this.pyramidDownProgram ??= this.compile(PYRAMID_DOWN_FRAG);
		const down = this.pyramidDownProgram;
		let src = input,
			srcW = this.hdrW,
			srcH = this.hdrH;
		for (const l of levels) {
			this.drawPyramidPass(down, l.downFBO, l.w, l.h, src, srcW, srcH);
			src = l.down;
			srcW = l.w;
			srcH = l.h;
		}
		// The coarsest level has nothing below it, so its downsample stands as its result.
		let coarse = levels[levels.length - 1].down;
		for (let i = levels.length - 2; i >= -1; i--) {
			const l = levels[i + 1];
			const target = i >= 0 ? levels[i] : null;
			const fbo = target ? target.upFBO : this.hdrFBOs![this.hdrScratch(input)];
			const levelTex = target ? target.down : input;
			this.drawPyramidPass(
				combine,
				fbo,
				target ? target.w : this.hdrW,
				target ? target.h : this.hdrH,
				coarse,
				l.w,
				l.h,
				levelTex,
				def,
				values,
			);
			coarse = target ? target.up : this.hdrTextures![this.hdrScratch(input)];
		}
		return coarse;
	}

	/** The HDR ping-pong slot `input` isn't in, so the pyramid's top level can't overwrite it. */
	private hdrScratch(input: WebGLTexture): 0 | 1 {
		return this.hdrTextures![0] === input ? 1 : 0;
	}

	private drawPyramidPass(
		compiled: CompiledProgram,
		fbo: WebGLFramebuffer,
		w: number,
		h: number,
		src: WebGLTexture,
		srcW: number,
		srcH: number,
		level?: WebGLTexture,
		def?: EffectShaderDef,
		values?: Record<string, number | string>,
	) {
		const gl = this.gl;
		const u = compiled.uniforms;
		gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
		gl.viewport(0, 0, w, h);
		gl.useProgram(compiled.program);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, src);
		if (u["u_texture"]) gl.uniform1i(u["u_texture"], 0);
		if (u["u_flipY"]) gl.uniform1f(u["u_flipY"], 1);
		if (u["u_texel"]) gl.uniform2f(u["u_texel"], 1 / srcW, 1 / srcH);
		if (u["u_resolution"])
			gl.uniform2f(u["u_resolution"], ...this.effectFrame());
		if (u["u_finerThanFrame"]) {
			// How far this level is past the effect frame's own finest, in halvings.
			const finest = Math.min(...this.effectFrame()) / 2;
			const over = Math.log2(Math.min(w, h) / finest);
			gl.uniform1f(u["u_finerThanFrame"], Math.min(1, Math.max(0, over)));
		}
		if (level && u["u_level"]) {
			gl.activeTexture(gl.TEXTURE1);
			gl.bindTexture(gl.TEXTURE_2D, level);
			gl.uniform1i(u["u_level"], 1);
			gl.activeTexture(gl.TEXTURE0);
		}
		if (def && values) def.setUniforms(gl, u, values);
		gl.drawArrays(gl.TRIANGLES, 0, 6);
	}

	private ensureSceneBuffers() {
		if (this.sceneTextures && this.sceneFBOs) return;
		this.sceneTextures = [
			this.createTexture(this.imgW, this.imgH),
			this.createTexture(this.imgW, this.imgH),
		];
		this.sceneFBOs = this.createFBOPair(this.sceneTextures);
	}

	/** Walk the stack that runs over the root chain, bottom rung first: an fx lane
	 * applies its chain to everything beneath it, a layer composites on top. */
	private renderStack(
		steps: StackStep[],
		inputTex: WebGLTexture,
		time: number,
		safeDt: number,
		toCanvas = false,
		inputIsClear = false,
		scratchBufOffset = 0,
	): WebGLTexture | null {
		if (steps.length === 0) return inputTex;
		this.ensureStackBuffers();
		let cur = inputTex;
		let curIsClear = inputIsClear;
		// Index of the buffer `cur` lives in, or -1 while it is still the caller's
		// texture, which must never be written to.
		let curIdx = -1;

		for (let i = 0; i < steps.length; i++) {
			const step = steps[i];
			const isLast = i === steps.length - 1;
			const outIdx = this.freeStackIndex(curIdx, -1);

			if (step.kind === "layer") {
				if (curIsClear && step.layer.opacity >= 1) {
					cur = step.layer.tex;
					curIdx = -1;
					curIsClear = false;
					continue;
				}
				this.compositeOverlayToFBO(
					cur,
					step.layer.tex,
					this.stackFBOs![outIdx],
					step.layer.opacity,
					step.layer.blendMode,
				);
				cur = this.stackTextures![outIdx];
				curIdx = outIdx;
				curIsClear = false;
				continue;
			}

			if (step.kind === "media") {
				const layer = step.layer;
				const res = this.evalMediaSide(layer, layer.style, time, safeDt, () =>
					this.ensureLayerBuffer(scratchBufOffset),
				);
				if (!res) continue;
				if (res.linear) this.setTextureFilter(res.tex, true);
				if (res.identity) {
					if (curIsClear && layer.opacity >= 1) {
						cur = res.tex;
						curIdx = -1;
						curIsClear = false;
					} else {
						this.compositeOverlayToFBO(
							cur,
							res.tex,
							this.stackFBOs![outIdx],
							layer.opacity,
							layer.style.blendMode,
						);
						cur = this.stackTextures![outIdx];
						curIdx = outIdx;
						curIsClear = false;
					}
				} else if (curIsClear && layer.opacity >= 1) {
					this.drawLayerPlacement(
						res.tex,
						res.box,
						this.stackFBOs![outIdx],
						res.edit,
						res.fade,
						res.texSize,
					);
					cur = this.stackTextures![outIdx];
					curIdx = outIdx;
					curIsClear = false;
				} else if (!res.edit || isIdleSourceEdit(res.edit)) {
					this.compositePlacedLayerToFBO(
						cur,
						res.tex,
						res.box,
						res.fade,
						this.stackFBOs![outIdx],
						layer.opacity,
						layer.style.blendMode,
					);
					cur = this.stackTextures![outIdx];
					curIdx = outIdx;
					curIsClear = false;
				} else {
					const tmp = this.ensureLayerBuffer(scratchBufOffset);
					if (tmp) {
						this.drawLayerPlacement(
							res.tex,
							res.box,
							tmp.fbo,
							res.edit,
							res.fade,
							res.texSize,
						);
						this.compositeOverlayToFBO(
							cur,
							tmp.tex,
							this.stackFBOs![outIdx],
							layer.opacity,
							layer.style.blendMode,
						);
						cur = this.stackTextures![outIdx];
						curIdx = outIdx;
						curIsClear = false;
					}
				}
				if (res.linear) this.setTextureFilter(res.tex, false);
				continue;
			}

			curIsClear = false;
			const lane = step.lane;
			if (isLast && toCanvas && lane.weight >= 1) {
				return this.renderChainTo(
					lane.effects,
					time,
					safeDt,
					null,
					null,
					true,
					false,
					[],
					cur,
				);
			}
			const outTex = this.renderChainTo(
				lane.effects,
				time,
				safeDt,
				this.stackFBOs![outIdx],
				this.stackTextures![outIdx],
				false,
				false,
				[],
				cur,
			)!;

			if (lane.weight >= 1) {
				cur = outTex;
				// renderChainTo can hand back a private feedback texture rather than the
				// buffer we named, so track where the result actually is.
				curIdx = outTex === this.stackTextures![outIdx] ? outIdx : -1;
				continue;
			}

			const mixIdx = this.freeStackIndex(curIdx, outIdx);
			this.compositeOverlayToFBO(
				cur,
				outTex,
				this.stackFBOs![mixIdx],
				lane.weight,
				"normal",
			);
			cur = this.stackTextures![mixIdx];
			curIdx = mixIdx;
		}
		return cur;
	}

	private freeStackIndex(a: number, b: number): number {
		for (let i = 0; i < 3; i++) {
			if (i !== a && i !== b) return i;
		}
		return 0;
	}

	private ensureStackBuffers() {
		if (this.stackTextures && this.stackFBOs) return;
		this.stackTextures = [];
		this.stackFBOs = [];
		for (let i = 0; i < 3; i++) {
			const tex = this.createTexture(this.imgW, this.imgH);
			this.stackTextures.push(tex);
			this.stackFBOs.push(this.createRenderTarget(tex)!);
		}
	}

	private deleteStackBuffers() {
		const gl = this.gl;
		for (const tex of this.stackTextures ?? []) gl.deleteTexture(tex);
		for (const fbo of this.stackFBOs ?? []) gl.deleteFramebuffer(fbo);
		this.stackTextures = null;
		this.stackFBOs = null;
	}

	/** Lazy: only a blend with a chain stacked over it ever needs this. */
	private ensureBlendBuffer() {
		if (this.blendTexture && this.blendFBO) return;
		this.blendTexture = this.createTexture(this.imgW, this.imgH);
		this.blendFBO = this.createRenderTarget(this.blendTexture);
	}

	private ensurePresentBuffer() {
		if (this.fbTexture && this.fbFBO) return;
		this.fbTexture = this.createTexture(this.imgW, this.imgH);
		this.fbFBO = this.createRenderTarget(this.fbTexture);
	}

	private static BLEND_MODE_VALUES: Record<TextOverlayBlendMode, number> = {
		normal: 0,
		multiply: 1,
		add: 2,
		screen: 3,
		overlay: 4,
		difference: 5,
		exclusion: 6,
		subtract: 7,
	};

	private setTextureFilter(tex: WebGLTexture, linear: boolean) {
		const gl = this.gl;
		const filter = linear ? gl.LINEAR : gl.NEAREST;
		gl.bindTexture(gl.TEXTURE_2D, tex);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
	}

	private drawPass(
		compiled: CompiledProgram,
		fbo: WebGLFramebuffer | null,
		inputTex: WebGLTexture,
		flipY: number,
		time: number,
		shaderDef?: EffectShaderDef,
		values?: Record<string, number | string>,
		originalTex?: WebGLTexture,
		delta?: number,
		feedbackTex?: WebGLTexture,
		vpW?: number,
		vpH?: number,
	) {
		const gl = this.gl;

		gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
		if (fbo) {
			// vpW/vpH override for off-size render targets (half-res HDR pre-passes)
			gl.viewport(0, 0, vpW ?? this.imgW, vpH ?? this.imgH);
		} else {
			gl.viewport(0, 0, this.canvas.width, this.canvas.height);
			// Buffers hold straight alpha; only the canvas is premultiplied.
			gl.enable(gl.BLEND);
			gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ZERO, gl.ONE, gl.ZERO);
		}

		gl.useProgram(compiled.program);

		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, inputTex);
		if (compiled.uniforms["u_texture"]) {
			gl.uniform1i(compiled.uniforms["u_texture"], 0);
		}
		if (compiled.uniforms["u_flipY"]) {
			gl.uniform1f(compiled.uniforms["u_flipY"], flipY);
		}
		if (compiled.uniforms["u_resolution"]) {
			gl.uniform2f(compiled.uniforms["u_resolution"], ...this.effectFrame());
		}
		if (compiled.uniforms["u_mediaFill"]) {
			gl.uniform1f(compiled.uniforms["u_mediaFill"], this.chainMediaFill);
		}
		if (compiled.uniforms["u_chainAspect"]) {
			gl.uniform1f(
				compiled.uniforms["u_chainAspect"],
				this.chainAspect || this.imgW / Math.max(this.imgH, 1),
			);
		}
		if (compiled.uniforms["u_time"]) {
			gl.uniform1f(compiled.uniforms["u_time"], time);
		}
		if (compiled.uniforms["u_delta"] && delta !== undefined) {
			gl.uniform1f(compiled.uniforms["u_delta"], delta);
		}
		const fb = feedbackTex ?? this.fbTexture;
		if (compiled.uniforms["u_feedback"] && fb) {
			gl.activeTexture(gl.TEXTURE1);
			gl.bindTexture(gl.TEXTURE_2D, fb);
			gl.uniform1i(compiled.uniforms["u_feedback"], 1);
			gl.activeTexture(gl.TEXTURE0);
		}
		if (originalTex && compiled.uniforms["u_original"]) {
			gl.activeTexture(gl.TEXTURE3);
			gl.bindTexture(gl.TEXTURE_2D, originalTex);
			gl.uniform1i(compiled.uniforms["u_original"], 3);
			gl.activeTexture(gl.TEXTURE0);
		}
		if (compiled.uniforms["u_spectrum"]) {
			// Never leave the sampler at its default unit 0: it would read the frame
			// itself as a spectrum and paint noise.
			if (!this.spectrumTexture) this.uploadSpectrumTexture(null);
			gl.activeTexture(gl.TEXTURE5);
			gl.bindTexture(gl.TEXTURE_2D, this.spectrumTexture);
			gl.uniform1i(compiled.uniforms["u_spectrum"], 5);
			gl.activeTexture(gl.TEXTURE0);
		}

		if (shaderDef && values) {
			shaderDef.setUniforms(gl, compiled.uniforms, values);
		}

		gl.drawArrays(gl.TRIANGLES, 0, 6);
		if (!fbo) gl.disable(gl.BLEND);
	}
}
