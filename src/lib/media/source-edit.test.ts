import { describe, expect, it } from "bun:test";
import {
	clampCrop,
	createSourceEdit,
	cropExtent,
	DEFAULT_CHROMA_KEY,
	DEFAULT_KEY_POINT,
	isFullCrop,
	isIdleSourceEdit,
	keyCoverage,
	keyframeAt,
	normalizeSourceEdit,
	normalizeSourceEdits,
	putKeyframe,
	removeKeyframe,
	sampleSourceEdit,
	wrapSourceTime,
	clampSpan,
	sourcePlayLength,
	sourceTimeAt,
	createKeyPoint,
} from "./source-edit";

const PNG = "data:image/png;base64,iVBORw0KGgo=";

describe("crop", () => {
	it("starts on the whole frame", () => {
		expect(isFullCrop(createSourceEdit().crop)).toBe(true);
	});

	it("keeps a saved rectangle inside the frame", () => {
		const e = normalizeSourceEdit({ crop: { x: 0.8, y: 0.9, w: 1, h: 1 } });
		// Clamped against its own origin: past the edge would sample outside the texture.
		expect(e.crop.x + e.crop.w).toBeCloseTo(1, 5);
		expect(e.crop.y + e.crop.h).toBeCloseTo(1, 5);
	});

	it("refuses a degenerate rectangle", () => {
		const e = normalizeSourceEdit({ crop: { x: 0.5, y: 0.5, w: 0, h: -3 } });
		expect(e.crop.w).toBeGreaterThan(0);
		expect(e.crop.h).toBeGreaterThan(0);
	});

	it("falls back to the whole frame on junk", () => {
		expect(isFullCrop(normalizeSourceEdit({ crop: "nope" }).crop)).toBe(true);
		expect(isFullCrop(normalizeSourceEdit({}).crop)).toBe(true);
	});
});

describe("mask", () => {
	it("keeps a data URL and drops anything else", () => {
		expect(normalizeSourceEdit({ mask: PNG }).mask).toBe(PNG);
		// An <img> handed a bare path fails asynchronously, long after the load reports it.
		expect(normalizeSourceEdit({ mask: "/masks/1.png" }).mask).toBeNull();
		expect(normalizeSourceEdit({ mask: 42 }).mask).toBeNull();
	});
});

describe("isIdleSourceEdit", () => {
	it("counts a crop or a mask as work worth storing", () => {
		expect(isIdleSourceEdit(createSourceEdit())).toBe(true);

		const cropped = createSourceEdit();
		cropped.crop = { x: 0.1, y: 0, w: 0.5, h: 1 };
		expect(isIdleSourceEdit(cropped)).toBe(false);

		const erased = createSourceEdit();
		erased.mask = PNG;
		expect(isIdleSourceEdit(erased)).toBe(false);
	});

	it("still counts a tuned but switched-off key", () => {
		const tuned = createSourceEdit();
		tuned.chromaKey = {
			...DEFAULT_CHROMA_KEY,
			points: [createKeyPoint({ range: 0.4 })],
		};
		expect(isIdleSourceEdit(tuned)).toBe(false);
	});
});

describe("normalizeSourceEdits", () => {
	it("keeps a cropped-only entry and drops untouched ones", () => {
		const map = normalizeSourceEdits({
			a: { crop: { x: 0.25, y: 0.25, w: 0.5, h: 0.5 } },
			b: {},
		});
		expect(Object.keys(map)).toEqual(["a"]);
		expect(map.a.crop.w).toBe(0.5);
	});
});

describe("keyframes", () => {
	const at = (t: number, x: number) => ({ t, v: { x, y: 0, w: 0.5, h: 0.5 } });

	it("holds flat before the first key and after the last", () => {
		const e = createSourceEdit();
		e.anim = { crop: [at(1, 0.2), at(3, 0.4)] };
		expect(sampleSourceEdit(e, 0).crop.x).toBeCloseTo(0.2, 5);
		expect(sampleSourceEdit(e, 99).crop.x).toBeCloseTo(0.4, 5);
	});

	it("interpolates between two keys", () => {
		const e = createSourceEdit();
		e.anim = { crop: [at(1, 0.2), at(3, 0.4)] };
		expect(sampleSourceEdit(e, 2).crop.x).toBeCloseTo(0.3, 5);
	});

	it("leaves a still edit exactly as it is", () => {
		const e = createSourceEdit();
		expect(sampleSourceEdit(e, 5)).toBe(e);
	});

	it("keeps the key's on/off state out of the interpolation", () => {
		const e = createSourceEdit();
		e.chromaKey.enabled = true;
		e.anim = {
			key: [
				{ t: 0, v: { points: [createKeyPoint({ range: 0.1 })] } },
				{ t: 2, v: { points: [createKeyPoint({ range: 0.3 })] } },
			],
		};
		const mid = sampleSourceEdit(e, 1);
		expect(mid.chromaKey.points[0].range).toBeCloseTo(0.2, 5);
		expect(mid.chromaKey.enabled).toBe(true);
	});

	it("moves the mask rather than repainting it", () => {
		const e = createSourceEdit();
		e.mask = PNG;
		e.anim = {
			mask: [
				{ t: 0, v: { x: 0, y: 0, scale: 1 } },
				{ t: 2, v: { x: 0.4, y: 0.2, scale: 2 } },
			],
		};
		const mid = sampleSourceEdit(e, 1);
		expect(mid.mask).toBe(PNG);
		expect(mid.maskTransform).toEqual({ x: 0.2, y: 0.1, scale: 1.5 });
	});

	it("keeps an interpolated rectangle inside the frame", () => {
		const e = createSourceEdit();
		e.anim = {
			crop: [
				{ t: 0, v: { x: 0, y: 0, w: 1, h: 1 } },
				{ t: 2, v: { x: 0.9, y: 0.9, w: 1, h: 1 } },
			],
		};
		const mid = sampleSourceEdit(e, 1);
		expect(mid.crop.x + mid.crop.w).toBeLessThanOrEqual(1.0001);
		expect(mid.crop.y + mid.crop.h).toBeLessThanOrEqual(1.0001);
	});

	it("replaces the key already at a time and stays sorted", () => {
		let keys = putKeyframe<number>(undefined, 2, 20);
		keys = putKeyframe(keys, 1, 10);
		keys = putKeyframe(keys, 2, 99);
		expect(keys.map((k) => k.t)).toEqual([1, 2]);
		expect(keys.map((k) => k.v)).toEqual([10, 99]);
		expect(keyframeAt(keys, 2)?.v).toBe(99);
		expect(removeKeyframe(keys, 2)).toHaveLength(1);
	});

	it("sizes the crop buffer from the widest key, not the current one", () => {
		const e = createSourceEdit();
		e.anim = { crop: [at(0, 0), { t: 2, v: { x: 0, y: 0, w: 0.8, h: 0.9 } }] };
		expect(cropExtent(e)).toEqual({ w: 0.8, h: 0.9 });
	});

	it("counts a keyed edit as worth storing, and restores its tracks", () => {
		const e = createSourceEdit();
		e.anim = { crop: [at(1, 0.2)] };
		expect(isIdleSourceEdit(e)).toBe(false);

		const back = normalizeSourceEdit(JSON.parse(JSON.stringify(e)));
		expect(back.anim?.crop).toHaveLength(1);
		expect(back.anim?.crop?.[0].t).toBe(1);
	});

	it("drops junk keys and sorts what is left", () => {
		const back = normalizeSourceEdit({
			anim: {
				crop: [
					{ t: 3, v: { x: 0.3, y: 0, w: 0.5, h: 0.5 } },
					{ t: "nope", v: {} },
					{ t: 1, v: { x: 0.1, y: 0, w: 0.5, h: 0.5 } },
				],
				key: [],
			},
		});
		expect(back.anim?.crop?.map((k) => k.t)).toEqual([1, 3]);
		// An empty track is no track at all.
		expect(back.anim?.key).toBeUndefined();
	});
});

describe("sourceTimeAt with a span", () => {
	const edit = { ...createSourceEdit(), span: { start: 2, end: 5 } };

	it("starts at the in-point and walks from it", () => {
		expect(sourceTimeAt(edit, 1, 3)).toBeCloseTo(4, 10);
	});

	it("lifts an in-point before the span up to its start", () => {
		expect(sourceTimeAt(edit, 0, 0)).toBeCloseTo(2, 10);
		expect(sourceTimeAt(edit, 1, 0)).toBeCloseTo(3, 10);
	});

	it("loops inside the span rather than the file", () => {
		// 3s long: 4s in from its start lands 1s in on the second pass.
		expect(sourceTimeAt(edit, 4, 0)).toBeCloseTo(3, 10);
		expect(sourceTimeAt(edit, 3, 0)).toBeCloseTo(2, 10);
	});

	it("walks the span at the edit's speed", () => {
		expect(sourceTimeAt({ ...edit, speed: 2 }, 1, 0)).toBeCloseTo(4, 10);
		expect(sourceTimeAt({ ...edit, speed: 2 }, 2, 0)).toBeCloseTo(3, 10);
	});

	it("runs on unbounded without one", () => {
		expect(sourceTimeAt(createSourceEdit(), 14, 0)).toBe(14);
	});

	it("takes the span's length, at speed, to play through once", () => {
		expect(sourcePlayLength(edit, 10)).toBeCloseTo(3, 10);
		expect(sourcePlayLength({ ...edit, speed: 2 }, 10)).toBeCloseTo(1.5, 10);
		expect(sourcePlayLength(undefined, 10)).toBe(10);
	});
});

describe("clampSpan", () => {
	it("is null when nothing is cut off", () => {
		expect(clampSpan({ start: 0, end: 10 }, 10)).toBeNull();
		expect(clampSpan({ start: -1, end: 12 }, 10)).toBeNull();
	});

	it("keeps the edges in order and inside the file", () => {
		expect(clampSpan({ start: 4, end: 3 }, 10)).toEqual({ start: 4, end: 4.1 });
		expect(clampSpan({ start: 2, end: 12 }, 10)).toEqual({ start: 2, end: 10 });
	});

	it("survives a restore round trip", () => {
		const e = normalizeSourceEdit({ span: { start: 1, end: 2 } });
		expect(e.span).toEqual({ start: 1, end: 2 });
		expect(
			normalizeSourceEdit({ span: { start: "1", end: 2 } }).span,
		).toBeUndefined();
		expect(isIdleSourceEdit(e)).toBe(false);
	});
});

describe("wrapSourceTime", () => {
	it("leaves a time inside the media alone", () => {
		expect(wrapSourceTime(2.5, 6)).toBe(2.5);
	});

	it("wraps a looped clip back into the media, as the sampler does", () => {
		// A 6s video under a 20s segment: at 14s the sampler shows second 2, so the edit
		// has to be sampled there too. Unwrapped it sat past the last key on later loops.
		expect(wrapSourceTime(14, 6)).toBeCloseTo(2, 10);
	});

	it("has no instants to wrap into without a duration", () => {
		expect(wrapSourceTime(14, 0)).toBe(14);
		expect(wrapSourceTime(-3, 0)).toBe(0);
	});

	it("keeps a keyed mask moving on every loop", () => {
		const edit = {
			...createSourceEdit(),
			mask: PNG,
			anim: {
				mask: [
					{ t: 0, v: { x: 0, y: 0, scale: 1 } },
					{ t: 4, v: { x: 0.4, y: 0, scale: 1 } },
				],
			},
		};
		const at = (t: number) =>
			sampleSourceEdit(edit, wrapSourceTime(t, 6)).maskTransform?.x;
		expect(at(2)).toBeCloseTo(0.2, 10);
		// Second time around the clip, not stuck on the last key.
		expect(at(8)).toBeCloseTo(0.2, 10);
	});
});

describe("keyed erase masks", () => {
	const PNG_B = "data:image/png;base64,AAAAAA==";
	const edit = {
		...createSourceEdit(),
		mask: PNG,
		anim: {
			mask: [
				{ t: 0, v: { x: 0, y: 0, scale: 1, mask: PNG } },
				{ t: 4, v: { x: 0.4, y: 0, scale: 1, mask: PNG_B } },
			],
		},
	};

	it("holds each key's shape until the next one", () => {
		// Not a cross-fade: halfway between keys the first shape still stands whole.
		expect(sampleSourceEdit(edit, 0).mask).toBe(PNG);
		expect(sampleSourceEdit(edit, 2).mask).toBe(PNG);
		expect(sampleSourceEdit(edit, 3.99).mask).toBe(PNG);
		expect(sampleSourceEdit(edit, 4).mask).toBe(PNG_B);
		expect(sampleSourceEdit(edit, 9).mask).toBe(PNG_B);
	});

	it("still blends where the shape sits", () => {
		expect(sampleSourceEdit(edit, 2).maskTransform?.x).toBeCloseTo(0.2, 10);
	});

	it("lets a key erase nothing", () => {
		const off = {
			...createSourceEdit(),
			mask: PNG,
			anim: { mask: [{ t: 2, v: { x: 0, y: 0, scale: 1, mask: null } }] },
		};
		expect(sampleSourceEdit(off, 3).mask).toBeNull();
	});

	it("leaves the stored shape standing for a key that carries none", () => {
		const moved = {
			...createSourceEdit(),
			mask: PNG,
			anim: { mask: [{ t: 0, v: { x: 0.2, y: 0, scale: 1 } }] },
		};
		expect(sampleSourceEdit(moved, 1).mask).toBe(PNG);
	});

	it("keeps a keyed shape across a save", () => {
		const back = normalizeSourceEdit(edit);
		expect(back.anim?.mask?.[1].v.mask).toBe(PNG_B);
		expect(back.anim?.mask?.[0].v.x).toBe(0);
	});
});

describe("keyCoverage", () => {
	const greyPoint = createKeyPoint({
		range: 0.02,
		softness: 0.02,
		color: { r: 0.5, g: 0.5, b: 0.5 },
	});
	const greenPoint = createKeyPoint({ color: { r: 0, g: 1, b: 0 } });
	const grey = { points: [greyPoint] };
	const green = { points: [greenPoint] };

	it("cuts the key colour itself", () => {
		expect(keyCoverage(0.5, 0.5, 0.5, grey)).toBe(0);
		expect(keyCoverage(0, 1, 0, green)).toBe(0);
	});

	it("keeps white and black under a tight grey key", () => {
		expect(keyCoverage(1, 1, 1, grey)).toBe(1);
		expect(keyCoverage(0, 0, 0, grey)).toBe(1);
	});

	it("keeps colours far from the key", () => {
		expect(keyCoverage(1, 0, 0, green)).toBe(1);
		expect(keyCoverage(0.5, 0.5, 0.8, grey)).toBe(1);
	});

	it("cuts a pixel matching any of its points", () => {
		const both = { points: [greenPoint, greyPoint] };
		expect(keyCoverage(0, 1, 0, both)).toBe(0);
		expect(keyCoverage(0.5, 0.5, 0.5, both)).toBe(0);
		expect(keyCoverage(1, 0, 0, both)).toBe(1);
	});

	it("tests each point against its own tolerances", () => {
		const wide = { points: [{ ...greyPoint, range: 0.2 }] };
		expect(keyCoverage(0.5, 0.5, 0.8, grey)).toBe(1);
		expect(keyCoverage(0.5, 0.5, 0.8, wide)).toBe(0);
	});

	it("leaves a point that's off out of the cut", () => {
		const off = { points: [{ ...greenPoint, on: false }] };
		expect(keyCoverage(0, 1, 0, off)).toBe(1);
	});

	it("leaves a connected point's colour alone outside its reach", () => {
		const local = { points: [{ ...greenPoint, connected: true }] };
		expect(keyCoverage(0, 1, 0, local, true)).toBe(0);
		expect(keyCoverage(0, 1, 0, local, false)).toBe(1);
	});
});

describe("key points", () => {
	it("reads a single-colour key from before points", () => {
		const e = normalizeSourceEdit({
			chromaKey: { enabled: true, color: { r: 0, g: 0, b: 1 } },
		});
		expect(e.chromaKey.points).toHaveLength(1);
		expect(e.chromaKey.points[0].color).toEqual({ r: 0, g: 0, b: 1 });
		expect(e.chromaKey.points[0].connected).toBe(false);
	});

	it("resets tolerances saved before the OKLab key", () => {
		const e = normalizeSourceEdit({
			chromaKey: {
				threshold: 0.05,
				points: [
					{ color: { r: 1, g: 0, b: 0 }, threshold: 0.4, lumaRange: 0.2 },
					{ range: 0.3, softness: 0.1 },
				],
			},
		});
		const [old, kept] = e.chromaKey.points;
		expect(old.range).toBe(DEFAULT_KEY_POINT.range);
		expect(old.softness).toBe(DEFAULT_KEY_POINT.softness);
		expect(old).not.toHaveProperty("threshold");
		expect([kept.range, kept.softness]).toEqual([0.3, 0.1]);
	});

	it("reads a point saved before the switch existed as on", () => {
		const e = normalizeSourceEdit({
			chromaKey: { points: [{ color: { r: 1, g: 0, b: 0 } }, { on: false }] },
		});
		expect(e.chromaKey.points.map((p) => p.on)).toEqual([true, false]);
	});

	it("counts an added point as a change", () => {
		const e = createSourceEdit();
		e.chromaKey.points.push(createKeyPoint({ x: 0.1 }));
		expect(isIdleSourceEdit(e)).toBe(false);
	});

	it("moves points between keys with the same count", () => {
		const e = createSourceEdit();
		e.chromaKey.enabled = true;
		e.anim = {
			key: [
				{
					t: 0,
					v: { ...DEFAULT_CHROMA_KEY, points: [createKeyPoint({ x: 0 })] },
				},
				{
					t: 2,
					v: { ...DEFAULT_CHROMA_KEY, points: [createKeyPoint({ x: 1 })] },
				},
			],
		};
		expect(sampleSourceEdit(e, 1).chromaKey.points[0].x).toBeCloseTo(0.5, 5);
	});
});

describe("clampCrop", () => {
	it("keeps a rectangle against the far edge at its minimum size", () => {
		const c = clampCrop({ x: 0.995, y: 1, w: 0.01, h: 0.5 });
		expect(c.w).toBeCloseTo(0.01);
		expect(c.h).toBeCloseTo(0.01);
		expect(c.x + c.w).toBeCloseTo(1);
		expect(c.y + c.h).toBeCloseTo(1);
	});
});

describe("still cut", () => {
	const still = {
		enabled: true,
		plate: PNG,
		range: 0.1,
		softness: 0.02,
		connected: false,
		clean: 3,
	};

	it("is stored only once it has been used", () => {
		expect(normalizeSourceEdit({}).still).toBeUndefined();
		expect(isIdleSourceEdit(normalizeSourceEdit({ still }))).toBe(false);
		expect(
			isIdleSourceEdit(
				normalizeSourceEdit({
					still: { ...still, enabled: false, plate: null },
				}),
			),
		).toBe(true);
	});

	it("keeps its settings through a save", () => {
		expect(normalizeSourceEdit({ still }).still).toEqual(still);
	});

	it("is off without a plate to compare with, and clamps its tolerances", () => {
		const s = normalizeSourceEdit({
			still: { enabled: true, plate: "blob:x", range: 9, softness: -1 },
		}).still!;
		expect(s.enabled).toBe(false);
		expect(s.plate).toBeNull();
		expect(s.range).toBeLessThanOrEqual(0.3);
		expect(s.softness).toBe(0);
		expect(s.connected).toBe(true);
		expect(s.clean).toBe(2);
	});

	it("rides through a sampled edit when other tracks are keyed", () => {
		let edit = { ...createSourceEdit(), still };
		edit = {
			...edit,
			anim: {
				crop: [
					{ t: 0, v: { x: 0, y: 0, w: 1, h: 1 } },
					{ t: 1, v: { x: 0, y: 0, w: 0.5, h: 0.5 } },
				],
			},
		};
		expect(sampleSourceEdit(edit, 0.5).still).toEqual(still);
	});
});
