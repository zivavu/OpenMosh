import { describe, expect, it } from "bun:test";
import {
	buildPlate,
	PLATE_FRAMES,
	PLATE_MAX,
	plateDab,
	plateSize,
	plateTimes,
	strokeTarget,
} from "./still-plate";

const W = 16;
const H = 8;

function frame(
	bg: [number, number, number],
	paint?: (x: number, y: number) => [number, number, number] | null,
) {
	const px = new Uint8ClampedArray(W * H * 4);
	for (let y = 0; y < H; y++) {
		for (let x = 0; x < W; x++) {
			const c = paint?.(x, y) ?? bg;
			px.set([...c, 255], (y * W + x) * 4);
		}
	}
	return px;
}

const at = (px: Uint8ClampedArray, x: number, y: number) =>
	Array.from(px.subarray((y * W + x) * 4, (y * W + x) * 4 + 3));

describe("plateSize", () => {
	it("keeps small media at its own size and fits large media", () => {
		expect(plateSize(220, 165)).toEqual({ w: 220, h: 165 });
		expect(plateSize(1920, 1080)).toEqual({ w: PLATE_MAX, h: 288 });
	});
});

describe("plateTimes", () => {
	it("spreads its samples across the clip", () => {
		const t = plateTimes(1, 4);
		expect(t).toHaveLength(PLATE_FRAMES);
		expect(t[0]).toBeGreaterThan(1);
		expect(t[t.length - 1]).toBeLessThan(5);
	});
});

describe("buildPlate", () => {
	const wall: [number, number, number] = [40, 120, 60];

	it("takes a moving subject out", async () => {
		const frames = Array.from({ length: 10 }, (_, i) =>
			frame(wall, (x) => (x === i ? [250, 20, 20] : null)),
		);
		const plate = await buildPlate(frames, W, H);
		for (let x = 0; x < W; x++) expect(at(plate, x, 3)).toEqual(wall);
	});

	it("finds the background behind a subject that covers it most of the time, in changing colours", async () => {
		// Six of ten frames cover the pixel, but never in one colour long enough to win.
		const colors: [number, number, number][] = [
			[250, 20, 20],
			[20, 20, 250],
			[250, 250, 20],
		];
		const frames = Array.from({ length: 10 }, (_, i) =>
			frame(wall, () => (i < 6 ? colors[i % 3] : null)),
		);
		const plate = await buildPlate(frames, W, H);
		expect(at(plate, 5, 5)).toEqual(wall);
	});

	it("averages out grain on the background", async () => {
		const frames = [0, 6, -6, 3, -3].map((d) =>
			frame([wall[0] + d, wall[1] + d, wall[2] + d]),
		);
		const plate = await buildPlate(frames, W, H);
		expect(at(plate, 0, 0)).toEqual(wall);
	});
});

describe("plateDab", () => {
	it("paints the frame in under the brush and leaves the rest", () => {
		const base = frame([0, 0, 0]);
		const plate = base.slice();
		const shot = frame([200, 100, 50]);
		const cover = new Float32Array(W * H);
		plateDab(
			plate,
			base,
			strokeTarget("remove", base, shot),
			cover,
			W,
			H,
			4,
			4,
			2,
			0,
		);
		expect(at(plate, 4, 4)).toEqual([200, 100, 50]);
		expect(at(plate, 12, 4)).toEqual([0, 0, 0]);
	});

	it("doesn't build up where soft dabs overlap", () => {
		const base = frame([0, 0, 0]);
		const plate = base.slice();
		const shot = frame([200, 200, 200]);
		const cover = new Float32Array(W * H);
		plateDab(plate, base, shot, cover, W, H, 8, 4, 4, 1);
		const once = at(plate, 10, 4)[0];
		plateDab(plate, base, shot, cover, W, H, 8, 4, 4, 1);
		expect(at(plate, 10, 4)[0]).toBe(once);
		expect(once).toBeGreaterThan(0);
		expect(once).toBeLessThan(200);
	});

	it("clears the plate under a Keep stroke, keeping its colour", () => {
		const base = frame([10, 20, 30]);
		const plate = base.slice();
		const cover = new Float32Array(W * H);
		const target = strokeTarget("keep", base, frame([200, 200, 200]));
		plateDab(plate, base, target, cover, W, H, 4, 4, 2, 0);
		const i = (4 * W + 4) * 4;
		expect(Array.from(plate.subarray(i, i + 4))).toEqual([10, 20, 30, 0]);
		expect(plate[(4 * W + 12) * 4 + 3]).toBe(255);
	});
});
