/** Live generators: in the editor a gradient, plasma or rings image is redrawn every
 * frame from its spec. Its settings ride on the clip as a locked effect that never
 * runs as a pass, so they take audio links, keys and groups like any slider. */

import type {
	EffectDefinition,
	EffectInstance,
	EffectParam,
	RangeParam,
} from "../effects/types";
import type { FieldSpec } from "./field/spec";
import type { GradientSpec } from "./gradient/spec";
import type { Colors } from "./palette";
import type { ShaderMotion } from "./render";
import { planBatch } from "./plan";
import { mulberry32, randIn, randomSeed } from "../rng";
import type { GeneratedSpec } from "./types";

export type LiveSpec = GradientSpec | FieldSpec;
export type LiveKind = "gradient" | "plasma" | "rings";

export function liveKind(
	spec: GeneratedSpec | null | undefined,
): LiveKind | null {
	if (spec?.gen === "gradient") return "gradient";
	if (
		spec?.gen === "field" &&
		(spec.field === "plasma" || spec.field === "rings")
	)
		return spec.field;
	return null;
}

export function isLiveSpec(
	spec: GeneratedSpec | null | undefined,
): spec is LiveSpec {
	return liveKind(spec) !== null;
}

export const GENERATOR_EFFECT_IDS: Record<LiveKind, string> = {
	gradient: "gen-gradient",
	plasma: "gen-plasma",
	rings: "gen-rings",
};

const IDS = new Set(Object.values(GENERATOR_EFFECT_IDS));

export function isGeneratorEffect(defId: string): boolean {
	return IDS.has(defId);
}

export function generatorEffectId(spec: LiveSpec): string {
	return GENERATOR_EFFECT_IDS[liveKind(spec)!];
}

function range(
	key: string,
	label: string,
	min: number,
	max: number,
	step = 0.01,
	defaultValue = min,
): RangeParam {
	return { key, label, type: "range", min, max, step, defaultValue };
}

const MOTION_KEYS = ["speed", "evolve", "drift", "driftAngle"];

const MOTION: EffectParam[] = [
	range("speed", "Speed", 0, 4),
	range("evolve", "Evolve", 0, 3, 0.01, 1),
	range("drift", "Drift", 0, 3),
	range("driftAngle", "Drift direction", 0, 360, 1),
];

/** Frame heights from where the picture was generated, at its own scale: the same
 * distance on screen whatever the kind or Scale, so a link moves it a sane amount. */
const PAN_REACH = 2;

const PLACEMENT: EffectParam[] = [
	range("panX", "Pan X", -PAN_REACH, PAN_REACH, 0.001, 0),
	range("panY", "Pan Y", -PAN_REACH, PAN_REACH, 0.001, 0),
];

const FINISH: EffectParam[] = [
	range("light", "Relief", 0, 6, 0.01, 2),
	range("lightAngle", "Light angle", 0, 360, 1),
	range("contrast", "Contrast", 0.2, 3, 0.01, 1.2),
	range("gamma", "Gamma", 0.2, 2.5, 0.01, 0.6),
	range("grain", "Grain", 0, 5),
	range("seed", "Seed", 0, 100),
];

const COLORS: EffectParam[] = [0, 1, 2, 3, 4].map((i) => ({
	key: `color${i + 1}`,
	label: `Color ${i + 1}`,
	type: "color",
	defaultValue: ["#101018", "#3a2f6b", "#c0457a", "#f29e4c", "#f7f0d8"][i],
}));

const DOMAIN: EffectParam = {
	key: "domain",
	label: "Space",
	type: "select",
	defaultValue: "0",
	options: [
		{ label: "Flat", value: "0" },
		{ label: "Tunnel", value: "1" },
		{ label: "Kaleidoscope", value: "2" },
	],
};

const BANDS = range("cycles", "Bands", 0.5, 8, 0.01, 1);

const HINT =
	"These settings draw the picture itself. Link any slider to the music or key it, as you would an effect's.";

export const GENERATOR_DEFINITIONS: EffectDefinition[] = [
	{
		id: GENERATOR_EFFECT_IDS.gradient,
		name: "Gradient",
		hint: HINT,
		moshable: false,
		params: [
			...MOTION,
			{
				key: "mode",
				label: "Mode",
				type: "select",
				defaultValue: "0",
				options: [
					{ label: "Flow", value: "0" },
					{ label: "Scatter", value: "1" },
				],
			},
			range("scale", "Scale", 0.2, 16, 0.01, 1.5),
			range("warp", "Warp", 0, 10, 0.01, 4),
			...PLACEMENT,
			range("thresh", "Carve", -0.5, 1.5, 0.01, 0),
			range("soft", "Carve softness", 0.005, 1, 0.005, 0.01),
			range("spread", "Carve width", 0.05, 2, 0.01, 0.6),
			...FINISH,
			...COLORS,
		],
	},
	{
		id: GENERATOR_EFFECT_IDS.plasma,
		name: "Plasma",
		hint: HINT,
		moshable: false,
		params: [
			...MOTION,
			range("scale", "Scale", 0.2, 16, 0.01, 3),
			range("waveX", "X waves", 0, 10, 0.01, 4),
			range("waveY", "Y waves", 0, 10, 0.01, 4),
			range("waveDiag", "Diagonal waves", 0, 10, 0.01, 4),
			range("waveRadial", "Radial waves", 0, 10, 0.01, 4),
			BANDS,
			DOMAIN,
			...PLACEMENT,
			...FINISH,
			...COLORS,
		],
	},
	{
		id: GENERATOR_EFFECT_IDS.rings,
		name: "Rings",
		hint: HINT,
		moshable: false,
		params: [
			...MOTION,
			range("scale", "Scale", 0.2, 16, 0.01, 3),
			range("centres", "Centres", 1, 4, 0.01, 2),
			range("frequency", "Frequency", 0.1, 8, 0.01, 2),
			range("falloff", "Falloff", 0, 2, 0.01, 0.2),
			range("wave", "Wave", 0, 1, 0.01, 0),
			BANDS,
			DOMAIN,
			...PLACEMENT,
			...FINISH,
			...COLORS,
		],
	},
];

const DEFINITIONS = new Map(GENERATOR_DEFINITIONS.map((d) => [d.id, d]));

const DEG = 180 / Math.PI;
const TAU = Math.PI * 2;

/** Values a spec draws as, held to each slider's range. */
export function specValues(spec: LiveSpec): Record<string, number | string> {
	const def = DEFINITIONS.get(generatorEffectId(spec))!;
	const raw: Record<string, number | string> = {
		scale: spec.scale,
		light: spec.light,
		lightAngle: (((spec.angle % TAU) + TAU) % TAU) * DEG,
		contrast: spec.contrast,
		gamma: spec.gamma,
		grain: spec.grain,
		seed: spec.seed,
	};
	spec.colors.forEach((c, i) => (raw[`color${i + 1}`] = c));
	if (spec.gen === "gradient") {
		Object.assign(raw, {
			mode: String(spec.mode),
			warp: spec.warp,
			thresh: spec.thresh,
			soft: spec.soft,
			spread: spec.spread,
		});
	} else {
		raw.cycles = spec.cycles;
		raw.domain = String(spec.domain);
		const [a, b, c, d] = spec.params;
		Object.assign(
			raw,
			spec.field === "plasma"
				? { waveX: a, waveY: b, waveDiag: c, waveRadial: d }
				: { centres: a, frequency: b, falloff: c, wave: d },
		);
	}
	const values: Record<string, number | string> = {};
	for (const p of def.params) {
		const v = raw[p.key] ?? p.defaultValue;
		values[p.key] =
			p.type === "range" && typeof v === "number"
				? Math.min(p.max, Math.max(p.min, v))
				: v;
	}
	return values;
}

function num(values: Record<string, number | string>, key: string): number {
	const v = Number(values[key]);
	return Number.isFinite(v) ? v : 0;
}

/** How far a Drift of 1 carries the picture per second of clock, in frame heights. */
const DRIFT_RATE = 0.25;

/** The spec a clip's values draw, panned to `offset`. */
export function liveSpec(
	base: LiveSpec,
	values: Record<string, number | string>,
	offset: [number, number],
): LiveSpec {
	const shared = {
		offset,
		scale: num(values, "scale") || base.scale,
		light: num(values, "light"),
		angle: num(values, "lightAngle") / DEG,
		contrast: num(values, "contrast"),
		gamma: Math.max(0.01, num(values, "gamma")),
		grain: num(values, "grain"),
		seed: num(values, "seed"),
		colors: [1, 2, 3, 4, 5].map((i) =>
			hexOr(values[`color${i}`], base.colors[i - 1]),
		) as Colors,
	};
	if (base.gen === "gradient") {
		return {
			...base,
			...shared,
			mode: values.mode === "1" ? 1 : 0,
			warp: num(values, "warp"),
			thresh: num(values, "thresh"),
			soft: Math.max(0.001, num(values, "soft")),
			spread: Math.max(0.001, num(values, "spread")),
		};
	}
	const domain = Number(values.domain);
	return {
		...base,
		...shared,
		cycles: num(values, "cycles"),
		domain: domain === 1 || domain === 2 ? domain : 0,
		params:
			base.field === "plasma"
				? [
						num(values, "waveX"),
						num(values, "waveY"),
						num(values, "waveDiag"),
						num(values, "waveRadial"),
					]
				: [
						num(values, "centres"),
						num(values, "frequency"),
						num(values, "falloff"),
						num(values, "wave"),
					],
	};
}

type Four = [number, number, number, number];

/**
 * A live layer's motion, stepped once per frame. Anything that moves with time is
 * added up in steps, never multiplied by the time run so far, so changing a rate
 * only changes the speed from then on. Plasma's and rings' frequencies scale about
 * the view's centre, with each wave's phase built up as the picture pans, so a
 * frequency the music pushes reshapes it from the middle out instead of sweeping
 * across from far off. In a tunnel or kaleidoscope the centre isn't a fixed point,
 * so there the waves stay on the plain phase.
 */
export class LiveMotion {
	#drift: [number, number] = [0, 0];
	#phase = 0;
	#waves: Four = [0, 0, 0, 0];
	#lin = 0;
	/** What the waves were last built against; null starts them again. */
	#last: { key: string; offset: [number, number]; radii: Four } | null = null;

	/** Run `dt` seconds of clock at the values' Speed, and the frame to draw. */
	step(
		base: LiveSpec,
		values: Record<string, number | string>,
		dt: number,
	): { spec: LiveSpec; motion: ShaderMotion } {
		const t = dt * Math.max(0, num(values, "speed"));
		const scale = num(values, "scale") || base.scale;
		const heading = num(values, "driftAngle") / DEG;
		const travel = num(values, "drift") * DRIFT_RATE * t * scale;
		this.#drift[0] += Math.cos(heading) * travel;
		this.#drift[1] += Math.sin(heading) * travel;
		const turn = num(values, "evolve") * t;
		this.#phase += turn;
		const offset: [number, number] = [
			base.offset[0] + num(values, "panX") * base.scale + this.#drift[0],
			base.offset[1] + num(values, "panY") * base.scale + this.#drift[1],
		];
		const spec = liveSpec(base, values, offset);
		const motion: ShaderMotion = {
			phase: this.#phase,
			anchor: [0, 0],
			phases: [0, 0, 0, 0],
			radii: [0, 0, 0, 0],
			linPhase: 0,
			seedBase: base.seed,
		};
		if (spec.gen === "field") this.#field(spec, base.seed, turn, motion);
		return { spec, motion };
	}

	#field(spec: FieldSpec, seedBase: number, turn: number, out: ShaderMotion) {
		const ph = this.#phase;
		const plasma = spec.field === "plasma";
		if (spec.domain !== 0) {
			this.#last = null;
			out.phases = plasma
				? [ph, ph * 1.3, ph * 0.7, -ph * 1.1]
				: [-ph, -ph, -ph, -ph];
			out.linPhase = -ph;
			return;
		}
		const o = spec.offset;
		const key = spec.field;
		const last = this.#last?.key === key ? this.#last : null;
		const dx = last ? o[0] - last.offset[0] : 0;
		const dy = last ? o[1] - last.offset[1] : 0;
		const w = this.#waves;
		let radii: Four;
		if (plasma) {
			const [a, b, c, d] = spec.params;
			const s = spec.seed;
			const r0 = Math.hypot(
				o[0] - Math.sin(s * 0.7) * 1.5,
				o[1] - Math.cos(s * 1.3) * 1.5,
			);
			radii = [r0, 0, 0, 0];
			if (!last) {
				this.#waves = [
					a * o[0] + ph,
					b * o[1] + ph * 1.3,
					c * 0.5 * (o[0] + o[1]) + ph * 0.7,
					d * r0 - ph * 1.1,
				].map(wrapTau) as Four;
			} else {
				this.#waves = [
					w[0] + a * dx + turn,
					w[1] + b * dy + turn * 1.3,
					w[2] + c * 0.5 * (dx + dy) + turn * 0.7,
					w[3] + d * (r0 - last.radii[0]) - turn * 1.1,
				].map(wrapTau) as Four;
			}
		} else {
			const freq = spec.params[1];
			radii = [0, 1, 2, 3].map((i) => {
				const [cx, cy] = ringCentre(i, spec.seed, seedBase);
				return Math.hypot(o[0] - cx, o[1] - cy);
			}) as Four;
			this.#waves = radii.map((r, i) =>
				wrap1(last ? w[i] + freq * (r - last.radii[i]) - turn : freq * r - ph),
			) as Four;
			this.#lin = wrap1(last ? this.#lin + freq * dx - turn : freq * o[0] - ph);
		}
		this.#last = { key, offset: [o[0], o[1]], radii };
		out.anchor = [o[0], o[1]];
		out.phases = [...this.#waves];
		out.radii = radii;
		out.linPhase = this.#lin;
	}
}

/** Kept small so float32 holds them: plasma's waves repeat every 2π, rings' every 1. */
const wrapTau = (x: number) => x - Math.floor(x / TAU) * TAU;
const wrap1 = (x: number) => x - Math.floor(x);

/* The field shader's hash in float32, for where the ring centres sit. It only has to
   come close: it places the anchor, and the waves are built up against it. */
const f32 = Math.fround;
const fract = (x: number) => f32(x - Math.floor(x));

function hash21(x: number, y: number): number {
	let px = fract(f32(x * f32(123.34)));
	let py = fract(f32(y * f32(345.45)));
	const d = f32(
		f32(px * f32(px + f32(34.345))) + f32(py * f32(py + f32(34.345))),
	);
	px = f32(px + d);
	py = f32(py + d);
	return fract(f32(px * py));
}

function hash22(x: number, y: number): [number, number] {
	return [hash21(x, y), hash21(f32(x + f32(17.3)), f32(y + f32(91.7)))];
}

/** `ringCentre` in the field shader. */
export function ringCentre(
	i: number,
	seed: number,
	seedBase: number,
): [number, number] {
	const ds = f32(seed - seedBase);
	const k = Math.floor(ds);
	let fr = f32(ds - k);
	fr = fr * fr * (3 - 2 * fr);
	const s0 = f32(seedBase + k);
	const s1 = f32(s0 + 1);
	const h0 = hash22(f32(f32(i * 3.7) + s0), f32(s0 * f32(0.3)));
	const h1 = hash22(f32(f32(i * 3.7) + s1), f32(s1 * f32(0.3)));
	return [
		(h0[0] + (h1[0] - h0[0]) * fr - 0.5) * 4,
		(h0[1] + (h1[1] - h0[1]) * fr - 0.5) * 4,
	];
}

const HEX = /^#[0-9a-f]{6}$/i;

function hexOr(v: unknown, fallback: string): string {
	return typeof v === "string" && HEX.test(v) ? v : fallback;
}

/** The settings a clip with no stored generator effect draws with. */
export function generatorEffect(
	spec: LiveSpec,
	instanceId: string,
): EffectInstance {
	return {
		instanceId,
		defId: generatorEffectId(spec),
		enabled: true,
		locked: true,
		expanded: true,
		values: specValues(spec),
	};
}

/** The values a live layer draws with: its clip's generator effect while switched
 * on, else the spec as generated. */
export function liveValues(
	spec: LiveSpec,
	effects: readonly EffectInstance[],
): Record<string, number | string> {
	const id = generatorEffectId(spec);
	const own = effects.find((e) => e.defId === id);
	if (own?.enabled) return own.values;
	let values = asGenerated.get(spec);
	if (!values) asGenerated.set(spec, (values = specValues(spec)));
	return values;
}

const asGenerated = new WeakMap<LiveSpec, Record<string, number | string>>();

/** A clip's chain as its panel shows it: its source's generator effect up front
 * (made from the spec until the first edit stores it), any other's dropped. */
export function withGeneratorEffect(
	effects: EffectInstance[],
	spec: LiveSpec | null | undefined,
	clipId: string,
): EffectInstance[] {
	const wanted = spec ? generatorEffectId(spec) : null;
	// One per chain: a second copy, from a chain that once doubled it, goes too.
	const first = effects.find((e) => e.defId === wanted);
	const kept = effects.filter(
		(e) => !isGeneratorEffect(e.defId) || e === first,
	);
	if (spec && !kept.some((e) => e.defId === wanted)) {
		return [generatorEffect(spec, `gen-${clipId}`), ...kept];
	}
	return kept.length === effects.length ? effects : kept;
}

const KIND_OF_ID = new Map(
	Object.entries(GENERATOR_EFFECT_IDS).map(([kind, id]) => [
		id,
		kind as LiveKind,
	]),
);

/** A fresh look of the same kind, in place: new pattern and colors, the same motion.
 * A linked or grouped slider keeps its value and rolls its range instead: from this
 * look, where it rests, to a second one. The keys of what it rolled go. */
export function randomizeGenerator(
	effect: EffectInstance,
	seed = randomSeed(),
) {
	const kind = KIND_OF_ID.get(effect.defId);
	if (!kind) return;
	const [rest, far] = planBatch(seed, {
		count: 2,
		variety: "wild",
		kind: [kind],
		palette: null,
	});
	if (!isLiveSpec(rest) || !isLiveSpec(far)) return;
	const look = specValues(rest);
	const reach = specValues(far);
	// A rolled look has no pan of its own; it lands somewhere new, and a linked pan
	// gets a stretch of travel from there.
	const rng = mulberry32(seed ^ 0x5bd1e995);
	for (const key of ["panX", "panY"]) {
		const at = randIn(rng, -1, 1);
		const toward = (rng() < 0.5 ? -1 : 1) * randIn(rng, 0.25, 1);
		look[key] = at;
		reach[key] = Math.max(-PAN_REACH, Math.min(PAN_REACH, at + toward));
	}
	const values = { ...look };
	const def = DEFINITIONS.get(effect.defId)!;
	for (const param of def.params) {
		const key = param.key;
		if (MOTION_KEYS.includes(key)) {
			if (key in effect.values) values[key] = effect.values[key];
			continue;
		}
		const link = effect.volumeLinks?.[key];
		const group = effect.keyLinks?.[key];
		const cycle = effect.cycleLinks?.[key];
		if (!link && !group && !cycle) continue;
		if (key in effect.values) values[key] = effect.values[key];
		const from = look[key] as number;
		const to = reach[key] as number;
		if (link)
			effect.volumeLinks![key] = { ...link, ...rangeBetween(from, to, link) };
		if (group)
			effect.keyLinks![key] = { ...group, ...rangeBetween(from, to, group) };
		if (cycle)
			effect.cycleLinks![key] = { ...cycle, ...rangeBetween(from, to, cycle) };
	}
	effect.values = values;
	effect.enabled = true;
	if (effect.keys) {
		const kept = Object.fromEntries(
			Object.entries(effect.keys).filter(([key]) => MOTION_KEYS.includes(key)),
		);
		if (Object.keys(kept).length > 0) effect.keys = kept;
		else delete effect.keys;
	}
}

/** A range resting on `from` (its min, or its max when inverted) and reaching `to`. */
function rangeBetween(
	from: number,
	to: number,
	range: { inverted?: boolean },
): { min: number; max: number } {
	return range.inverted ? { min: to, max: from } : { min: from, max: to };
}
