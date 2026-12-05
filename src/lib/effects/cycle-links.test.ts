import { describe, expect, it } from "bun:test";
import {
	cloneEffectInstance,
	createEffectInstance,
	getDefinition,
	loadInitialEffects,
} from ".";
import { fanOutChainEdit } from "../editor/chain-fanout";
import { generateMosh, rerollEffect } from "../editor/mosh";
import type { CycleClock, CycleLink } from "./cycle";
import {
	chainAtCycleTime,
	hydrateCycleLinks,
	setCycleLink,
} from "./cycle-links";
import { hydrateEffects } from "./hydrate";
import { chainAtKeyTime } from "./param-keys";
import { applyPreset, savePreset } from "./presets";
import type { EffectInstance } from "./types";
import { applyVolumeLinksToEffects } from "../audio/audio-utils";
import { DEFAULT_AUDIO_RESPONSE } from "../audio/auto-range";
import { installFakeLocalStorage } from "../testing/fake-storage";

/** 120 BPM, one bar: a wave every two seconds. */
const CLOCK: CycleClock = { bpm: 120, beatOffset: 0, bars: 1 };

const SQUARE: CycleLink = {
	shape: "square",
	min: 4,
	max: 12,
	rate: 1,
	offset: 0,
	seed: 1,
};

function posterize(): EffectInstance {
	return {
		...createEffectInstance(getDefinition("posterize")!),
		enabled: true,
	};
}

function cycled(): EffectInstance {
	return setCycleLink(posterize(), "levels", SQUARE);
}

describe("sampling a cycle", () => {
	it("reads timeline time, wherever the clip starts", () => {
		const chain = [cycled()];
		expect(chainAtKeyTime(chain, 0, 0.5, CLOCK)[0].values.levels).toBe(12);
		expect(chainAtKeyTime(chain, 0, 1.5, CLOCK)[0].values.levels).toBe(4);
		expect(chainAtKeyTime(chain, 9, 1.5, CLOCK)[0].values.levels).toBe(4);
		expect(chain[0].values.levels).toBe(8);
	});

	it("runs on single mode's main chain, and leaves one without cycles alone", () => {
		const plain = [posterize()];
		expect(chainAtCycleTime(plain, 1, CLOCK)).toBe(plain);
		const out = chainAtCycleTime([cycled()], 0.5, CLOCK);
		expect(out[0].values.levels).toBe(12);
	});

	it("lets the music move another slider of the same effect", () => {
		const e: EffectInstance = {
			...setCycleLink(createEffectInstance(getDefinition("vhs")!), "static", {
				...SQUARE,
				min: 0,
				max: 1,
			}),
			volumeLinks: { tracking: { min: 0.9, max: 0.9 } },
		};
		const heard = chainAtKeyTime([e], 0, 0.5, CLOCK)[0];
		applyVolumeLinksToEffects(
			[heard],
			1,
			null,
			48000,
			2048,
			1 / 60,
			DEFAULT_AUDIO_RESPONSE,
		);
		expect(e.values.tracking).toBe(0.9);
		const drawn = chainAtKeyTime([e], 0, 0.5, CLOCK)[0];
		expect(drawn.values).toMatchObject({ tracking: 0.9, static: 1 });
	});
});

describe("setCycleLink", () => {
	it("drops the field with the last cycle", () => {
		expect(setCycleLink(cycled(), "levels", null).cycleLinks).toBeUndefined();
	});
});

describe("a cycle saved and read back", () => {
	it("survives a save, a copy and a preset", () => {
		const storage = installFakeLocalStorage();
		const [read] = hydrateEffects(JSON.parse(JSON.stringify([cycled()])));
		expect(read.cycleLinks?.levels).toEqual(SQUARE);
		expect(cloneEffectInstance(read).cycleLinks?.levels).toEqual(SQUARE);
		const [preset] = savePreset("cycle test", [read]).filter(
			(p) => p.name === "cycle test",
		);
		expect(applyPreset(preset)[0].cycleLinks?.levels).toEqual(SQUARE);
		storage.restore();
	});

	it("goes from a param that is no longer a slider", () => {
		expect(hydrateCycleLinks("posterize", { gone: SQUARE })).toBeUndefined();
	});
});

describe("rolls", () => {
	function chainWithCycles() {
		const effects = loadInitialEffects();
		const rolled = effects.findIndex((e) => e.defId === "posterize");
		effects[rolled] = setCycleLink(effects[rolled], "levels", SQUARE);
		const locked = effects.findIndex((e) => e.defId === "pixelate");
		effects[locked] = {
			...setCycleLink(effects[locked], "size", { ...SQUARE, min: 1, max: 9 }),
			locked: true,
		};
		return effects;
	}

	it("a mosh drops cycles from what it rolls, and Lock keeps them", () => {
		const effects = chainWithCycles();
		generateMosh(effects, {
			moshMin: 1,
			moshMax: 3,
			randomizeOrder: false,
			moshAudioLink: false,
			moshAudioLinkStrength: 0,
			hasAudio: false,
		});
		const find = (id: string) => effects.find((e) => e.defId === id)!;
		expect(find("posterize").cycleLinks).toBeUndefined();
		expect(find("pixelate").cycleLinks?.size).toBeDefined();
	});

	it("rolling one effect keeps its cycle and gives it a fresh range", () => {
		const effect = cycled();
		effect.cycleLinks!.levels = { ...SQUARE, min: 20, max: 20 };
		rerollEffect(effect);
		const link = effect.cycleLinks!.levels;
		expect(link.shape).toBe("square");
		expect(link.max).toBeGreaterThan(link.min);
	});
});

describe("fanOutChainEdit", () => {
	it("cycling one selected clip's slider cycles the others", () => {
		const before = [posterize()];
		const after = [setCycleLink(before[0], "levels", SQUARE)];
		const target = [{ ...posterize(), instanceId: "other" }];
		const [out] = fanOutChainEdit(before, after, target);
		expect(out.cycleLinks?.levels).toEqual(SQUARE);
	});
});
