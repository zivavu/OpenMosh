import { describe, expect, it } from "bun:test";
import type { EffectInstance } from "../effects";
import { GENERATOR_EFFECT_IDS } from "../generators/live";
import { createMediaClip, type MediaClip } from "../media/types";
import { createAudioClip } from "../mix/types";
import { TEXT_MOTION_ID } from "../text/motion";
import { createTextClip } from "../text/types";
import {
	applyLook,
	copyLooks,
	lookClipboard,
	lookOf,
	pasteAction,
	pasteLooks,
} from "./clip-look";
import { markCopied } from "./copy-stamp";
import { createFxClip, type FxClip } from "./fx-lanes";

let n = 0;
/** The real defs aren't the point here. */
function effect(defId: string): EffectInstance {
	return {
		instanceId: `${defId}-${++n}`,
		defId,
		enabled: true,
		locked: false,
		expanded: false,
		values: {},
	} as EffectInstance;
}

const defIds = (c: { effects: EffectInstance[] }) =>
	c.effects.map((e) => e.defId);

function mediaClip(over: Partial<MediaClip> = {}): MediaClip {
	return {
		...createMediaClip(0, 4, 1.5, "src-b"),
		effects: [effect("vignette")],
		...over,
	};
}

function fxClip(over: Partial<FxClip> = {}): FxClip {
	return { ...createFxClip(2, 6), effects: [effect("glow")], ...over };
}

describe("applyLook", () => {
	it("gives a media clip an fx clip's chain and fade, keeping what it shows", () => {
		const target = mediaClip({ gain: 0.5 });
		const next = applyLook.media(
			target,
			lookOf.fx(fxClip({ label: "glowy", fadeSec: 0.3 })),
		);
		expect(next.label).toBe("glowy");
		expect(defIds(next)).toEqual(["glow"]);
		expect([next.fadeInSec, next.fadeOutSec]).toEqual([0.3, 0.3]);
		expect(next.gain).toBe(0.5);
		expect(next.sourceId).toBe("src-b");
		expect(next.sourceStart).toBe(1.5);
		expect([next.id, next.start, next.end]).toEqual([target.id, 0, 4]);
	});

	it("gives an fx clip the longer of the two fades", () => {
		const look = lookOf.media(
			mediaClip({ fadeInSec: 0.2, fadeOutSec: 0.8, fadeCurve: "smooth" }),
		);
		const next = applyLook.fx(fxClip({ fadeSec: 2 }), look);
		expect(next.fadeSec).toBe(0.8);
		expect(next.fadeCurve).toBe("smooth");
		expect(defIds(next)).toEqual(["vignette"]);
	});

	it("clears fades the copied clip doesn't have", () => {
		const next = applyLook.media(
			mediaClip({ fadeInSec: 1, fadeOutSec: 1 }),
			lookOf.fx(fxClip()),
		);
		expect(next.fadeInSec).toBeUndefined();
		expect(next.fadeOutSec).toBeUndefined();
	});

	it("carries volume and fades between media and audio, and no effects", () => {
		const sound = {
			...createAudioClip(0, 3, "song"),
			gain: 1.5,
			fadeInSec: 0.4,
		};
		const media = applyLook.media(mediaClip(), lookOf.audio(sound));
		expect(media.gain).toBe(1.5);
		expect(media.fadeInSec).toBe(0.4);
		expect(defIds(media)).toEqual(["vignette"]);

		const audio = applyLook.audio(
			createAudioClip(5, 9, "other", 2),
			lookOf.media(mediaClip({ gain: 0.25, fadeOutSec: 1 })),
		);
		expect(audio.gain).toBe(0.25);
		expect(audio.fadeOutSec).toBe(1);
		expect([audio.sourceId, audio.sourceStart]).toEqual(["other", 2]);
	});

	it("keeps a text clip's words and position", () => {
		const target = { ...createTextClip(0, 2, "mine"), x: 0.2 };
		const look = lookOf.text({ ...createTextClip(4, 5, "theirs"), y: 0.9 });
		const next = applyLook.text(target, look);
		expect(next.text).toBe("mine");
		expect([next.x, next.y]).toEqual([0.2, undefined]);
	});

	it("moves text motion between text clips only", () => {
		const motion = effect(TEXT_MOTION_ID);
		const text = {
			...createTextClip(0, 2, "a"),
			effects: [motion, effect("glow")],
		};
		const ownMotion = effect(TEXT_MOTION_ID);
		const other = {
			...createTextClip(3, 4, "b"),
			effects: [ownMotion, effect("shift")],
		};

		const onText = applyLook.text(other, lookOf.text(text));
		expect(defIds(onText)).toEqual([TEXT_MOTION_ID, "glow"]);
		expect(onText.effects[0].instanceId).not.toBe(ownMotion.instanceId);

		expect(defIds(applyLook.media(mediaClip(), lookOf.text(text)))).toEqual([
			"glow",
		]);

		const fromFx = applyLook.text(other, lookOf.fx(fxClip()));
		expect(fromFx.effects[0]).toBe(ownMotion);
		expect(defIds(fromFx)).toEqual([TEXT_MOTION_ID, "glow"]);
	});

	it("keeps a live generator's settings the clip's own", () => {
		const gen = effect(GENERATOR_EFFECT_IDS.plasma);
		const target = mediaClip({ effects: [gen, effect("shift")] });
		const from = mediaClip({
			effects: [effect(GENERATOR_EFFECT_IDS.rings), effect("glow")],
		});
		const next = applyLook.media(target, lookOf.media(from));
		expect(next.effects[0]).toBe(gen);
		expect(defIds(next)).toEqual([GENERATOR_EFFECT_IDS.plasma, "glow"]);
	});

	it("carries the re-roll settings", () => {
		const look = lookOf.fx(
			fxClip({ mode: "interval", intervalSec: 0.5, intervalBeats: 1, seed: 7 }),
		);
		const next = applyLook.media(mediaClip(), look);
		expect(next.mode).toBe("interval");
		expect([next.intervalSec, next.intervalBeats, next.seed]).toEqual([
			0.5, 1, 7,
		]);
	});

	it("hands out fresh instance ids, so two pastes never share state", () => {
		const look = lookOf.media(mediaClip());
		const a = applyLook.fx(fxClip(), look);
		const b = applyLook.fx(fxClip(), look);
		expect(a.effects[0].instanceId).not.toBe(b.effects[0].instanceId);
		expect(a.effects[0].instanceId).not.toBe(look.chain!.effects[0].instanceId);
	});
});

describe("copyLooks and pasteLooks", () => {
	it("pours the looks over the targets in time order, repeating a shorter copy", () => {
		const lane = {
			id: "l",
			clips: [
				fxClip({ start: 4, end: 5, effects: [effect("b")] }),
				fxClip({ start: 0, end: 1, effects: [effect("a")] }),
				fxClip({ start: 6, end: 7 }),
				fxClip({ start: 8, end: 9 }),
				fxClip({ start: 10, end: 11 }),
			],
		};
		const [b, a, ...targets] = lane.clips;
		expect(copyLooks([lane], [b.id, a.id], lookOf.fx)).toBeGreaterThan(0);
		const [next] = pasteLooks(
			[lane],
			targets.map((c) => c.id),
			applyLook.fx,
		);
		expect(next.clips.slice(2).map((c) => defIds(c)[0])).toEqual([
			"a",
			"b",
			"a",
		]);
	});

	it("copies nothing when no picked clip is found", () => {
		expect(copyLooks([{ clips: [fxClip()] }], ["gone"], lookOf.fx)).toBe(0);
	});
});

describe("pasteAction", () => {
	const lane = { clips: [fxClip()] };
	const copy = () => copyLooks([lane], [lane.clips[0].id], lookOf.fx);

	it("pastes whole clips with nothing picked anywhere", () => {
		const stamp = copy();
		expect(pasteAction([], new Set(), stamp, false)).toBe("clips");
		// Another lane kind's clips are picked: they take the look there.
		expect(pasteAction([], new Set(), stamp, true)).toBeNull();
	});

	it("gives picked clips the look, on any lane kind", () => {
		copy();
		expect(pasteAction(["x"], new Set(), 0, true)).toBe("look");
	});

	it("duplicates the copy when it is what's picked", () => {
		const stamp = copy();
		const ids = new Set([lane.clips[0].id]);
		expect(pasteAction([...ids], ids, stamp, true)).toBe("clips");
	});

	it("leaves it to a newer copy elsewhere", () => {
		const stamp = copy();
		markCopied();
		expect(lookClipboard.isLatest).toBe(false);
		expect(pasteAction(["x"], new Set(), stamp, true)).toBeNull();
		expect(pasteAction([], new Set(), stamp, false)).toBeNull();
	});
});
