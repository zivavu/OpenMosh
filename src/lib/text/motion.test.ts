import { describe, expect, it } from "bun:test";
import {
	STILL_MOTION,
	TEXT_MOTION_ID,
	textMotionEffect,
	textMotionOf,
	withTextMotion,
} from "./motion";
import type { EffectInstance } from "../effects/types";

const pixelate: EffectInstance = {
	instanceId: "p",
	defId: "pixelate",
	enabled: true,
	locked: false,
	expanded: false,
	values: { size: 10 },
};

describe("withTextMotion", () => {
	it("puts a locked, still motion up front until one is stored", () => {
		const shown = withTextMotion([pixelate], "c1");
		expect(shown.map((e) => e.defId)).toEqual([TEXT_MOTION_ID, "pixelate"]);
		expect(shown[0].locked).toBe(true);
		expect(textMotionOf(shown)).toEqual(STILL_MOTION);
		// The same id every time, so the panel's row doesn't rebuild.
		expect(withTextMotion([pixelate], "c1")[0].instanceId).toBe(
			shown[0].instanceId,
		);
	});

	it("hands a chain that has one back as it is, and drops a second", () => {
		const own = textMotionEffect("m");
		const chain = [pixelate, own];
		expect(withTextMotion(chain, "c1")).toBe(chain);
		const doubled = withTextMotion(
			[own, pixelate, textMotionEffect("m2")],
			"c1",
		);
		expect(doubled.map((e) => e.instanceId)).toEqual(["m", "p"]);
	});
});

describe("textMotionOf", () => {
	it("reads the motion's values, with opacity held to 0..1", () => {
		const own = textMotionEffect("m");
		own.values = { moveX: 0.25, moveY: -0.1, scale: 2, rotate: 45, opacity: 3 };
		expect(textMotionOf([pixelate, own])).toEqual({
			dx: 0.25,
			dy: -0.1,
			scale: 2,
			rotation: 45,
			opacity: 1,
		});
	});

	it("is still when the motion is switched off or missing", () => {
		const off = { ...textMotionEffect("m"), enabled: false };
		off.values = { ...off.values, moveX: 0.5 };
		expect(textMotionOf([off])).toEqual(STILL_MOTION);
		expect(textMotionOf([pixelate])).toEqual(STILL_MOTION);
	});
});
