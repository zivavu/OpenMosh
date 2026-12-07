import { describe, expect, it } from "bun:test";
import { installFakeLocalStorage } from "../testing/fake-storage";
import { getDefinition, type EffectInstance } from "../effects";
import { applyPreset, savePreset } from "../effects/presets";
import { fanOutChainEdit, sameLiveChain } from "../editor/chain-fanout";
import { handBuiltLabel } from "../editor/sequence";
import { planBatch } from "./plan";
import type { FieldSpec } from "./field/spec";
import type { ShaderMotion } from "./render";
import {
	GENERATOR_DEFINITIONS,
	generatorEffect,
	isLiveSpec,
	LiveMotion,
	liveKind,
	ringCentre,
	liveValues,
	specValues,
	withGeneratorEffect,
	type LiveSpec,
} from "./live";

function specsOf(kind: "gradient" | "plasma" | "rings"): LiveSpec[] {
	const specs = planBatch(3, {
		count: 32,
		variety: "wild",
		kind: [kind],
		palette: null,
	});
	return specs.filter(isLiveSpec);
}

const KINDS = ["gradient", "plasma", "rings"] as const;

const SAMPLES: [number, number][] = [
	[0, 0],
	[0.7, -0.3],
	[-1.9, 1.2],
	[3.1, 2.4],
];

const STILL = (spec: LiveSpec): ShaderMotion => ({
	phase: 0,
	anchor: [0, 0],
	phases: [0, 0, 0, 0],
	radii: [0, 0, 0, 0],
	linPhase: 0,
	seedBase: spec.seed,
});

/** fieldPlasma and fieldRings from the field shader, at a point in pattern space. */
function field(spec: FieldSpec, p: [number, number], m: ShaderMotion): number {
	const TAU = Math.PI * 2;
	const [a, b, c, d] = spec.params;
	const s = spec.seed;
	if (spec.field === "plasma") {
		const qx = p[0] - m.anchor[0];
		const qy = p[1] - m.anchor[1];
		const r = Math.hypot(
			p[0] - Math.sin(s * 0.7) * 1.5,
			p[1] - Math.cos(s * 1.3) * 1.5,
		);
		const v =
			Math.sin(qx * a + s + m.phases[0]) +
			Math.sin(qy * b + s * 0.5 + m.phases[1]) +
			Math.sin((qx + qy) * c * 0.5 + m.phases[2]) +
			Math.sin((r - m.radii[0]) * d + m.phases[3]);
		return v * 0.125 + 0.5;
	}
	let v = 0;
	for (let i = 0; i < 4; i++) {
		const w = Math.min(1, Math.max(0, a - i));
		if (w <= 0) break;
		const [cx, cy] = ringCentre(i, s, m.seedBase);
		const r = Math.hypot(p[0] - cx, p[1] - cy);
		v +=
			w *
			Math.sin(((r - m.radii[i]) * b + m.phases[i]) * TAU) *
			Math.exp(-c * r);
	}
	v += d * Math.sin(((p[0] - m.anchor[0]) * b + m.linPhase) * TAU);
	return Math.min(1, Math.max(0, (v / (a + d)) * 0.5 + 0.5));
}

function effect(defId: string, enabled = true): EffectInstance {
	return {
		instanceId: `${defId}-1`,
		defId,
		enabled,
		locked: false,
		expanded: false,
		values: {},
	};
}

describe("live generators", () => {
	it("only gradient, plasma and rings go live", () => {
		const mixed = planBatch(1, {
			count: 64,
			variety: "wild",
			kind: "mix",
			palette: null,
		});
		for (const spec of mixed) {
			const live =
				spec.gen === "gradient" ||
				(spec.gen === "field" &&
					(spec.field === "plasma" || spec.field === "rings"));
			expect(isLiveSpec(spec)).toBe(live);
		}
	});

	it("draws a spec as generated from its own values at rest", () => {
		for (const kind of KINDS) {
			const specs = specsOf(kind);
			expect(specs.length).toBe(32);
			for (const spec of specs) {
				expect(liveKind(spec)).toBe(kind);
				const { spec: drawn, motion } = new LiveMotion().step(
					spec,
					specValues(spec),
					0,
				);
				expect(motion.phase).toBe(0);
				const flat = (s: LiveSpec) =>
					JSON.stringify({ ...s, angle: undefined }, (_, v) =>
						typeof v === "number" ? Math.round(v * 1e6) / 1e6 : v,
					);
				expect(flat(drawn)).toBe(flat(spec));
				expect(Math.cos(drawn.angle)).toBeCloseTo(Math.cos(spec.angle), 6);
				expect(Math.sin(drawn.angle)).toBeCloseTo(Math.sin(spec.angle), 6);
			}
		}
	});

	it("holds every value to its slider's range", () => {
		for (const kind of KINDS)
			for (const spec of specsOf(kind)) {
				const def = getDefinition(generatorEffect(spec, "x").defId)!;
				const values = specValues(spec);
				for (const p of def.params) {
					expect(values[p.key]).toBeDefined();
					if (p.type === "range") {
						expect(values[p.key] as number).toBeGreaterThanOrEqual(p.min);
						expect(values[p.key] as number).toBeLessThanOrEqual(p.max);
					}
				}
			}
	});

	it("moves with its clock: evolve turns the phase, drift pans", () => {
		const [spec] = specsOf("gradient");
		const values = {
			...specValues(spec),
			speed: 1,
			evolve: 2,
			drift: 1,
			driftAngle: 90,
		};
		const motion = new LiveMotion();
		const still = motion.step(spec, values, 0);
		const later = motion.step(spec, values, 2);
		expect(later.motion.phase).toBeCloseTo(4, 9);
		expect(later.spec.offset[0]).toBeCloseTo(still.spec.offset[0], 6);
		expect(later.spec.offset[1]).toBeGreaterThan(still.spec.offset[1]);
		const parked = { ...values, speed: 0 };
		const held = motion.step(spec, parked, 5);
		expect(held.motion.phase).toBe(later.motion.phase);
		expect(held.spec.offset).toEqual(later.spec.offset);
	});

	it("changes speed, not place, when a rate moves", () => {
		const [spec] = specsOf("gradient");
		const values = { ...specValues(spec), speed: 1, evolve: 1, drift: 1 };
		const motion = new LiveMotion();
		let frame = motion.step(spec, values, 0);
		for (let i = 0; i < 60 * 60; i++) frame = motion.step(spec, values, 1 / 60);
		const nudged = { ...values, evolve: 1.5, drift: 1.5, driftAngle: 40 };
		const next = motion.step(spec, nudged, 1 / 60);
		expect(Math.abs(next.motion.phase - frame.motion.phase)).toBeLessThan(0.05);
		expect(
			Math.hypot(
				next.spec.offset[0] - frame.spec.offset[0],
				next.spec.offset[1] - frame.spec.offset[1],
			),
		).toBeLessThan(0.05);
	});

	it("draws plasma and rings at rest exactly as the still", () => {
		for (const kind of ["plasma", "rings"] as const)
			for (const spec of specsOf(kind).filter(
				(s) => s.gen === "field" && s.domain === 0,
			)) {
				const { spec: live, motion } = new LiveMotion().step(
					spec,
					specValues(spec),
					0,
				);
				for (const p of SAMPLES) {
					const at: [number, number] = [
						p[0] + spec.offset[0],
						p[1] + spec.offset[1],
					];
					expect(field(live as FieldSpec, at, motion)).toBeCloseTo(
						field(spec as FieldSpec, at, STILL(spec)),
						9,
					);
				}
			}
	});

	it("reshapes plasma and rings from the view's centre, not from far off", () => {
		for (const kind of ["plasma", "rings"] as const) {
			const [spec] = specsOf(kind).filter(
				(s) => s.gen === "field" && s.domain === 0,
			);
			const values: Record<string, number | string> = {
				...specValues(spec),
				speed: 1,
				drift: 3,
				panX: 9,
			};
			const motion = new LiveMotion();
			let frame = motion.step(spec, values, 0);
			for (let i = 0; i < 600; i++) frame = motion.step(spec, values, 1 / 30);
			const keys =
				kind === "plasma"
					? ["waveX", "waveY", "waveDiag", "waveRadial"]
					: ["frequency"];
			const pushed = { ...values };
			for (const k of keys) pushed[k] = (values[k] as number) + 0.5;
			const next = motion.step(spec, pushed, 0);
			const centre = frame.motion.anchor;
			expect(field(next.spec as FieldSpec, centre, next.motion)).toBeCloseTo(
				field(frame.spec as FieldSpec, centre, frame.motion),
				6,
			);
		}
	});

	it("pans plasma and rings without reshaping them", () => {
		for (const kind of ["plasma", "rings"] as const) {
			const [spec] = specsOf(kind).filter(
				(s) => s.gen === "field" && s.domain === 0,
			);
			const values = specValues(spec);
			const motion = new LiveMotion();
			const before = motion.step(spec, values, 0);
			const after = motion.step(
				spec,
				{
					...values,
					panX: (values.panX as number) + 0.3,
					panY: (values.panY as number) - 0.2,
				},
				0,
			);
			for (const p of SAMPLES) {
				const at: [number, number] = [p[0] + 1, p[1] - 1];
				expect(field(after.spec as FieldSpec, at, after.motion)).toBeCloseTo(
					field(before.spec as FieldSpec, at, before.motion),
					6,
				);
			}
		}
	});

	it("pans in frame heights at the picture's own scale", () => {
		for (const kind of KINDS) {
			const [spec] = specsOf(kind);
			const values = specValues(spec);
			expect(values.panX).toBe(0);
			expect(values.panY).toBe(0);
			const at = (panX: number, scale = spec.scale) =>
				new LiveMotion().step(spec, { ...values, panX, scale }, 0).spec
					.offset[0];
			// One frame height across, whatever the kind or its Scale.
			expect(at(1) - at(0)).toBeCloseTo(spec.scale, 9);
			// Zooming doesn't move what the pan points at.
			expect(at(1, spec.scale * 3) - at(0)).toBeCloseTo(spec.scale, 9);
		}
	});

	it("slides ring centres with the seed instead of jumping", () => {
		const base = 41.3;
		for (let i = 0; i < 4; i++) {
			expect(ringCentre(i, base + 1, base)).toEqual(
				ringCentre(i, base + 1 + 1e-9, base + 1 + 1e-9),
			);
			const a = ringCentre(i, base + 0.5, base);
			const b = ringCentre(i, base + 0.501, base);
			expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(0.05);
		}
	});

	it("draws as generated while its settings are off", () => {
		const [spec] = specsOf("rings");
		const own = generatorEffect(spec, "g");
		own.values = { ...own.values, scale: 9 };
		expect(liveValues(spec, [own]).scale).toBe(9);
		own.enabled = false;
		expect(liveValues(spec, [own]).scale).toBe(specValues(spec).scale);
		expect(liveValues(spec, []).scale).toBe(specValues(spec).scale);
	});

	it("shows its source's settings up front, and only those", () => {
		const [plasma] = specsOf("plasma");
		const [rings] = specsOf("rings");
		const blur = effect("blur");
		const shown = withGeneratorEffect([blur], plasma, "c1");
		expect(shown.map((e) => e.defId)).toEqual(["gen-plasma", "blur"]);
		expect(shown[0].locked).toBe(true);

		const stored = [generatorEffect(plasma, "g"), blur];
		expect(withGeneratorEffect(stored, plasma, "c1")).toBe(stored);
		expect(
			withGeneratorEffect(stored, rings, "c1").map((e) => e.defId),
		).toEqual(["gen-rings", "blur"]);
		expect(withGeneratorEffect(stored, null, "c1")).toEqual([blur]);
		const plain = [blur];
		expect(withGeneratorEffect(plain, undefined, "c1")).toBe(plain);
	});

	it("keeps one of its source's settings when a chain doubled them", () => {
		const [plasma] = specsOf("plasma");
		const blur = effect("blur");
		const doubled = [
			generatorEffect(plasma, "g1"),
			blur,
			generatorEffect(plasma, "g2"),
		];
		const healed = withGeneratorEffect(doubled, plasma, "c1");
		expect(healed.map((e) => e.defId)).toEqual(["gen-plasma", "blur"]);
		expect(healed[0]).toBe(doubled[0]);
	});

	it("is known to the effect registry but listed nowhere", async () => {
		const { EFFECT_DEFINITIONS } = await import("../effects");
		for (const def of GENERATOR_DEFINITIONS) {
			expect(getDefinition(def.id)).toBe(def);
			expect(EFFECT_DEFINITIONS.some((d) => d.id === def.id)).toBe(false);
		}
	});

	it("stays out of presets and clip labels", () => {
		const [spec] = specsOf("gradient");
		const chain = [generatorEffect(spec, "g"), effect("blur")];
		expect(handBuiltLabel(chain)).toBe("blur");
		expect(handBuiltLabel([generatorEffect(spec, "g")])).toBe("clean");
		const ls = installFakeLocalStorage();
		let saved;
		try {
			saved = savePreset("live test", chain);
		} finally {
			ls.restore();
		}
		const preset = saved[saved.length - 1];
		expect(preset.effects.map((e) => e.defId)).toEqual(["blur"]);
		expect(
			applyPreset({
				...preset,
				effects: [...preset.effects, { ...chain[0] }],
			}).map((e) => e.defId),
		).toEqual(["blur"]);
	});

	it("never carries one clip's settings onto another picture", () => {
		const [a] = specsOf("plasma");
		const [b] = specsOf("rings");
		const blur = effect("blur");
		const before = [blur];
		const after = [
			generatorEffect(a, "ga"),
			{ ...blur, values: { amount: 1 } },
		];
		const target = [generatorEffect(b, "gb"), { ...blur, instanceId: "b2" }];
		expect(sameLiveChain([before, target])).toBe(true);
		const out = fanOutChainEdit(before, after, target);
		expect(out.map((e) => e.defId)).toEqual(["blur", "gen-rings"]);
		expect(out[0].values.amount).toBe(1);
	});
});

describe("randomizeGenerator", () => {
	it("rolls a new look of the same kind and keeps its motion", async () => {
		const { randomizeGenerator } = await import("./live");
		const [spec] = specsOf("rings");
		const own = generatorEffect(spec, "g");
		own.values = { ...own.values, speed: 1.5, drift: 2 };
		own.keys = {
			speed: [{ t: 0, v: 1 }],
			scale: [{ t: 0, v: 4 }],
		} as unknown as EffectInstance["keys"];
		own.enabled = false;
		const before = { ...own.values };
		randomizeGenerator(own, 12345);
		expect(own.defId).toBe("gen-rings");
		expect(own.enabled).toBe(true);
		expect(own.values.speed).toBe(1.5);
		expect(own.values.drift).toBe(2);
		expect(own.values.color1).not.toBe(before.color1);
		expect(Object.keys(own.keys ?? {})).toEqual(["speed"]);
		const def = getDefinition("gen-rings")!;
		expect(Object.keys(own.values).sort()).toEqual(
			def.params.map((p) => p.key).sort(),
		);
	});

	it("rolls a linked or grouped slider's range, not its value", async () => {
		const { randomizeGenerator } = await import("./live");
		const [spec] = specsOf("plasma");
		const own = generatorEffect(spec, "g");
		own.values = { ...own.values, scale: 7, light: 1, waveX: 3 };
		own.volumeLinks = {
			scale: { min: 1, max: 2, freqMin: 20, freqMax: 500 },
			light: { min: 5.5, max: 5, inverted: true },
			speed: { min: 0, max: 3 },
		};
		own.keyLinks = {
			waveX: { group: "A", min: 1, max: 3, keys: [] },
		};
		const unlinked = own.values.waveY;
		randomizeGenerator(own, 777);
		const v = own.values;
		expect(v.scale).toBe(7);
		expect(v.light).toBe(1);
		expect(v.waveX).toBe(3);
		expect(v.waveY).not.toBe(unlinked);

		const scale = own.volumeLinks.scale;
		expect(scale).not.toMatchObject({ min: 1, max: 2 });
		expect(scale.freqMax).toBe(500);
		const light = own.volumeLinks.light;
		expect(light.inverted).toBe(true);
		expect(light).not.toMatchObject({ min: 5.5, max: 5 });
		expect(own.volumeLinks.speed).toEqual({ min: 0, max: 3 });
		const wave = own.keyLinks.waveX;
		expect(wave).not.toMatchObject({ min: 1, max: 3 });
		expect(wave.group).toBe("A");

		const def = getDefinition("gen-plasma")!;
		for (const [key, range] of [
			["scale", scale],
			["light", light],
			["waveX", wave],
		] as const) {
			const p = def.params.find((x) => x.key === key)!;
			if (p.type !== "range") throw new Error(key);
			for (const end of [range.min, range.max]) {
				expect(end).toBeGreaterThanOrEqual(p.min);
				expect(end).toBeLessThanOrEqual(p.max);
			}
		}
	});

	it("rests a rolled range on the look it rolled", async () => {
		const { randomizeGenerator } = await import("./live");
		const [spec] = specsOf("rings");
		const a = generatorEffect(spec, "a");
		const b = generatorEffect(spec, "b");
		a.volumeLinks = { frequency: { min: 0.1, max: 8 } };
		b.volumeLinks = { frequency: { min: 8, max: 0.1, inverted: true } };
		randomizeGenerator(a, 99);
		randomizeGenerator(b, 99);
		// Without the link, the same seed rolls this as the slider's value.
		const plain = generatorEffect(spec, "c");
		randomizeGenerator(plain, 99);
		expect(a.volumeLinks.frequency.min).toBe(plain.values.frequency as number);
		expect(b.volumeLinks.frequency.max).toBe(plain.values.frequency as number);
		expect(b.volumeLinks.frequency.min).toBe(a.volumeLinks.frequency.max);
	});
});

describe("isAnimatedEffect", () => {
	it("counts a generator as moving only while its Speed is up", async () => {
		const { isAnimatedEffect } = await import("../gl/effect-shaders");
		const [spec] = specsOf("gradient");
		const own = generatorEffect(spec, "g");
		expect(isAnimatedEffect(own)).toBe(false);
		own.values = { ...own.values, speed: 0.5 };
		expect(isAnimatedEffect(own)).toBe(true);
		own.enabled = false;
		expect(isAnimatedEffect(own)).toBe(false);
	});
});

describe("randomizeGenerator and pan", () => {
	it("gives a linked pan a stretch of travel inside its slider", async () => {
		const { randomizeGenerator } = await import("./live");
		for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
			const [spec] = specsOf("gradient");
			const own = generatorEffect(spec, "g");
			own.volumeLinks = { panX: { min: -2, max: 2 } };
			randomizeGenerator(own, seed);
			const { min, max } = own.volumeLinks.panX;
			expect(Math.abs(max - min)).toBeGreaterThan(0.1);
			for (const end of [min, max]) {
				expect(end).toBeGreaterThanOrEqual(-2);
				expect(end).toBeLessThanOrEqual(2);
			}
			expect(Math.abs(own.values.panY as number)).toBeLessThanOrEqual(1);
		}
	});
});
