import { describe, expect, it } from "bun:test";
import {
	EFFECT_DEFINITIONS,
	loadInitialEffects,
	type EffectInstance,
} from "../effects";
import { withSeededRandom } from "../editor/sequence";
import type { MoshOptions, MoshStyle } from "../editor/mosh";
import { computeEffectsForBeat } from "./sequencer";
import {
	DEFAULT_SLIDESHOW_CONFIG,
	savedMoshStyle,
	type SlideshowConfig,
} from "./types";

const OPTIONS: MoshOptions = {
	moshMin: 3,
	moshMax: 6,
	randomizeOrder: true,
	moshAudioLink: false,
	moshAudioLinkStrength: 0,
	hasAudio: false,
};

describe("computeEffectsForBeat random mode", () => {
	const excluded = new Set(
		EFFECT_DEFINITIONS.filter((d) => d.moshable === false).map((d) => d.id),
	);
	const base = loadInitialEffects();
	/** Whether any of 200 rolls turned on an effect only Random picks. */
	const picksExcluded = (moshStyle: MoshStyle) => {
		for (let seed = 1; seed <= 200; seed++) {
			const beat = withSeededRandom(seed, () =>
				computeEffectsForBeat(
					{ ...DEFAULT_SLIDESHOW_CONFIG, moshMode: "random" },
					base,
					{ effects: base },
					{ ...OPTIONS, moshStyle },
				),
			);
			if (beat.some((e) => e.enabled && excluded.has(e.defId))) return true;
		}
		return false;
	};

	it("rolls in the slideshow's style", () => {
		expect(excluded.size).toBeGreaterThan(0);
		expect(picksExcluded("curated")).toBe(false);
		expect(picksExcluded("random")).toBe(true);
	});
});

describe("savedMoshStyle", () => {
	it("keeps a style that was picked", () => {
		expect(savedMoshStyle("random", "random")).toBe("random");
		expect(savedMoshStyle("curated", "smooth")).toBe("curated");
	});

	it("gives a save from before the setting the style its mode used", () => {
		expect(savedMoshStyle(undefined, "random")).toBe("curated");
		expect(savedMoshStyle(undefined, "consistent")).toBe("curated");
		expect(savedMoshStyle(undefined, "smooth")).toBe("random");
		expect(savedMoshStyle("bogus", "smooth")).toBe("random");
	});
});

const on = (effects: EffectInstance[]) => effects.filter((e) => e.enabled);
const toggled = (a: EffectInstance[], b: EffectInstance[]) =>
	a.filter((e, i) => e.enabled !== b[i].enabled).map((e) => e.defId);

function withOn(ids: number) {
	return loadInitialEffects().map((e, i) => ({ ...e, enabled: i < ids }));
}

describe("computeEffectsForBeat consistent mode", () => {
	it("hands back the base chain as a copy, ids kept", () => {
		const base = withOn(2);
		const beat = computeEffectsForBeat(
			{ ...DEFAULT_SLIDESHOW_CONFIG, moshMode: "consistent" },
			base,
			{ effects: base },
			OPTIONS,
		);
		expect(beat).toEqual(base);
		expect(beat.map((e) => e.instanceId)).toEqual(
			base.map((e) => e.instanceId),
		);
		beat[0].values.x = 123;
		expect(base[0].values.x).toBeUndefined();
	});
});

describe("computeEffectsForBeat smooth mode", () => {
	const smooth = (smoothSpeed = 1): SlideshowConfig => ({
		...DEFAULT_SLIDESHOW_CONFIG,
		moshMode: "smooth",
		smoothSpeed,
	});
	const beat = (
		state: { effects: EffectInstance[] },
		config = smooth(),
		options = OPTIONS,
	) => computeEffectsForBeat(config, [], state, options);

	it("toggles exactly one effect a beat and carries the state on", () => {
		for (let seed = 1; seed <= 50; seed++) {
			const start = withOn(4);
			const state = { effects: start };
			const next = withSeededRandom(seed, () => beat(state));
			expect(toggled(start, next)).toHaveLength(1);
			expect(state.effects).toEqual(next);
		}
	});

	it("only switches effects on while at or below the minimum", () => {
		for (let seed = 1; seed <= 50; seed++) {
			const state = { effects: withOn(OPTIONS.moshMin) };
			const next = withSeededRandom(seed, () => beat(state));
			expect(on(next)).toHaveLength(OPTIONS.moshMin + 1);
		}
	});

	it("only switches effects off while at or above the maximum", () => {
		for (let seed = 1; seed <= 50; seed++) {
			const state = { effects: withOn(OPTIONS.moshMax) };
			const next = withSeededRandom(seed, () => beat(state));
			expect(on(next)).toHaveLength(OPTIONS.moshMax - 1);
		}
	});

	it("never touches a locked effect", () => {
		const start = loadInitialEffects().map((e, i) => ({
			...e,
			enabled: i === 0,
			locked: i < 3,
		}));
		const state = { effects: start };
		for (let seed = 1; seed <= 100; seed++) {
			withSeededRandom(seed, () => beat(state));
			expect(state.effects.slice(0, 3)).toEqual(start.slice(0, 3));
		}
	});

	it("takes one step per unit of speed", () => {
		const start = withOn(0);
		const state = { effects: start };
		const options = { ...OPTIONS, moshMin: 10, moshMax: 20 };
		const next = withSeededRandom(7, () => beat(state, smooth(3), options));
		expect(on(next)).toHaveLength(3);
	});

	it("hands back a copy the renderer can't write into the state through", () => {
		const state = { effects: withOn(4) };
		const next = beat(state);
		next[0].values.x = 123;
		expect(state.effects[0].values.x).toBeUndefined();
	});
});
