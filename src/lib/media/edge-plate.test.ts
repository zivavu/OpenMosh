import { describe, expect, it } from "bun:test";
import { borderSeeds, edgePlate } from "./edge-plate";
import { ALWAYS_KEEP } from "./still-plate";

type RGB = [number, number, number];
type RGBA = [number, number, number, number];

function image(
	w: number,
	h: number,
	paint: (x: number, y: number) => RGB | RGBA,
): Uint8ClampedArray {
	const px = new Uint8ClampedArray(w * h * 4);
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const c = paint(x, y);
			px.set(c.length === 3 ? [...c, 255] : c, (y * w + x) * 4);
		}
	}
	return px;
}

const at = (px: Uint8ClampedArray, w: number, x: number, y: number) =>
	Array.from(px.subarray((y * w + x) * 4, (y * w + x) * 4 + 4));

function expectNear(got: number[], want: number[], tol: number) {
	for (let c = 0; c < want.length; c++) {
		expect(Math.abs(got[c] - want[c])).toBeLessThanOrEqual(tol);
	}
}

const inBox = (
	x: number,
	y: number,
	x0: number,
	y0: number,
	x1: number,
	y1: number,
) => x >= x0 && x < x1 && y >= y0 && y < y1;

describe("edgePlate", () => {
	it("sees the plain colour around a subject behind it", () => {
		const w = 40;
		const h = 30;
		const px = image(w, h, (x, y) =>
			inBox(x, y, 12, 8, 28, 22) ? [200, 20, 20] : [240, 240, 240],
		);
		const plate = edgePlate(px, w, h);
		expect(at(plate, w, 20, 15)).toEqual([240, 240, 240, 255]);
		expect(at(plate, w, 2, 2)).toEqual([240, 240, 240, 255]);
	});

	it("follows a gradient behind the subject", () => {
		const w = 40;
		const h = 40;
		const shade = (y: number): RGB => [60 + y * 4, 80 + y * 3, 120];
		const px = image(w, h, (x, y) =>
			(x - 20) ** 2 + (y - 20) ** 2 < 64 ? [10, 10, 10] : shade(y),
		);
		const plate = edgePlate(px, w, h);
		expectNear(at(plate, w, 20, 20), [...shade(20), 255], 12);
		expect(at(plate, w, 3, 30)).toEqual([...shade(30), 255]);
	});

	it("leaves a subject standing on the bottom edge out of the background", () => {
		const w = 60;
		const h = 40;
		const px = image(w, h, (x, y) =>
			inBox(x, y, 22, 15, 38, h) ? [30, 60, 200] : [128, 128, 128],
		);
		const seeds = borderSeeds(px, w, h);
		expect(seeds[(h - 1) * w + 30]).toBe(0);
		expect(seeds[(h - 1) * w + 5]).toBe(1);
		const plate = edgePlate(px, w, h);
		expectNear(at(plate, w, 30, h - 1), [128, 128, 128, 255], 4);
		expectNear(at(plate, w, 30, 25), [128, 128, 128, 255], 4);
	});

	it("doesn't take a subject close to its backdrop's colour for it", () => {
		const w = 60;
		const h = 60;
		const bg: RGB = [205, 185, 155];
		const subject: RGB = [190, 166, 134];
		let seed = 7;
		const grain = () => ((seed = (seed * 16807) % 2147483647) % 15) - 7;
		const px = image(w, h, (x, y) => {
			const c = inBox(x, y, 15, 15, 45, 60) ? subject : bg;
			const n = grain();
			return [c[0] + n, c[1] + n, c[2] + n];
		});
		const [r, g, b] = at(edgePlate(px, w, h), w, 30, 40);
		const fromBg = Math.hypot(r - bg[0], g - bg[1], b - bg[2]);
		const fromSubject = Math.hypot(
			r - subject[0],
			g - subject[1],
			b - subject[2],
		);
		expect(fromBg).toBeLessThan(10);
		expect(fromSubject).toBeGreaterThan(2 * fromBg);
	});

	it("keeps both halves of a wall and floor", () => {
		const w = 40;
		const h = 40;
		const bg = (y: number): RGB => (y < 24 ? [220, 210, 200] : [90, 70, 60]);
		const px = image(w, h, (x, y) =>
			inBox(x, y, 14, 14, 26, 30) ? [20, 160, 40] : bg(y),
		);
		const plate = edgePlate(px, w, h);
		expect(at(plate, w, 2, 35)).toEqual([...bg(35), 255]);
		expect(at(plate, w, 2, 5)).toEqual([...bg(5), 255]);
		// Inside the subject the two blend, but nowhere near its own colour.
		const [r, g, b] = at(plate, w, 20, 22);
		expect(Math.hypot(r - 20, g - 160, b - 40)).toBeGreaterThan(100);
	});

	it("cuts nothing from an image that is already cut out", () => {
		const w = 20;
		const h = 20;
		const px = image(w, h, (x, y) =>
			inBox(x, y, 5, 5, 15, 15) ? [0, 0, 0, 255] : [0, 0, 0, 0],
		);
		const plate = edgePlate(px, w, h);
		for (let i = 3; i < plate.length; i += 4)
			expect(plate[i]).toBe(ALWAYS_KEEP);
	});

	it("handles images a pixel wide or tall", () => {
		for (const [w, h] of [
			[1, 1],
			[1, 7],
			[9, 1],
			[2, 2],
		]) {
			const px = image(w, h, () => [50, 60, 70]);
			const plate = edgePlate(px, w, h);
			expect(plate.length).toBe(w * h * 4);
			expect(at(plate, w, 0, 0)).toEqual([50, 60, 70, 255]);
		}
	});

	it("gets through a full-size noisy plate quickly", () => {
		const w = 512;
		const h = 384;
		let seed = 1;
		const rand = () =>
			((seed = (seed * 16807) % 2147483647) / 2147483647) * 255;
		const px = image(w, h, () => [rand(), rand(), rand()]);
		const t = performance.now();
		edgePlate(px, w, h);
		expect(performance.now() - t).toBeLessThan(2000);
	});
});
