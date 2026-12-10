import { describe, expect, it } from "bun:test";
import { createEffectInstance, getDefinition } from "../effects";
import { setParamKey } from "../effects/param-keys";
import { timelineHasKeys } from "./has-keys";

function chain(keyed: boolean) {
	const e = createEffectInstance(getDefinition("posterize")!);
	return [keyed ? setParamKey(e, "levels", 1, 4) : e];
}

describe("timelineHasKeys", () => {
	it("is false for unkeyed clips and layers", () => {
		expect(
			timelineHasKeys(
				[{ clips: [{ effects: chain(false) }] }],
				[{ clips: [{ effects: chain(false) }] }],
			),
		).toBe(false);
	});

	it("finds a key in a media clip's chain or another lane's", () => {
		expect(timelineHasKeys([{ clips: [{ effects: chain(true) }] }], [])).toBe(
			true,
		);
		expect(timelineHasKeys([], [{ clips: [{ effects: chain(true) }] }])).toBe(
			true,
		);
	});

	it("finds a layer's placement key", () => {
		expect(
			timelineHasKeys([{ clips: [], keys: { x: [{ t: 2, v: 0 }] } }], []),
		).toBe(true);
	});
});
