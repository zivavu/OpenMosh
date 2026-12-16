/** A still image's background, guessed from its edges. With one frame there is no
 * motion to go by, so the border stands in for it: the colours along it that belong
 * together seed the background, which grows inward only while it stays close to a
 * smooth guess, and whatever it can't reach (the subject) is filled in from around
 * it. The plate stays smooth, never the image itself, so the cut's Range decides
 * how close to the background a pixel has to be to go. */

import { ALWAYS_KEEP } from "./still-plate";

/** RGB distance (0..255) between the three pixels either side of a border pixel
 * that splits the border into runs. */
const JUMP = 16;
/** A run of the border this long, as a share of it, is background whatever its colour. */
const LONG_RUN = 0.25;
/** A shorter run is background when its average lies this close to the background
 * somewhere along the border, averaged over a few pixels there. */
const RUN_NEAR = 16;
/** Shorter runs are the pixels an edge splits off, too few to judge by colour. */
const MIN_RUN = 4;
/** Furthest (RGB) a smoothed pixel may lie from the guess behind it and still be
 * background. Tight: a subject coloured like its backdrop must not be taken for it. */
const BOUND = 16;
/** Largest change (RGB) between smoothed neighbours the background grows across.
 * A backdrop's gradient and grain stay well under it; the blurred edge of a subject
 * doesn't, so round after round can't creep into it. */
const STEP = 5;
/** Box blur radius taken off the image first, so grain doesn't need a loose BOUND. */
const BLUR = 2;
/** Below this alpha a pixel is already gone and says nothing about the background. */
const OPAQUE = 128;
/** Grow, refill the guess from what grew, grow again, until it stops spreading: each
 * round follows a gradual change in the backdrop a little further in. */
const MAX_ROUNDS = 16;

/** The plate (RGBA, `w`×`h`) for an image's RGBA pixels at that size. */
export function edgePlate(
	px: Uint8ClampedArray,
	w: number,
	h: number,
): Uint8ClampedArray<ArrayBuffer> {
	const n = w * h;
	const out = new Uint8ClampedArray(n * 4);
	const seeds = borderSeeds(px, w, h);
	if (!seeds.some((s) => s)) {
		// Nothing opaque on the border: nothing to cut until a brush says so.
		for (let i = 3; i < out.length; i += 4) out[i] = ALWAYS_KEEP;
		return out;
	}
	const smooth = blur(px, w, h);
	smoothSeeds(px, w, h, seeds, smooth);
	let known = seeds;
	let count = 0;
	for (let round = 0; round < MAX_ROUNDS; round++) {
		const guess = fill(smooth, shrink(known, w, h, BLUR + 1), w, h);
		known = grow(smooth, w, h, seeds, guess);
		const grown = known.reduce((sum, k) => sum + k, 0);
		if (grown <= count) break;
		count = grown;
	}
	const plate = fill(smooth, known, w, h);
	for (let p = 0; p < n; p++) {
		out[p * 4] = plate[p * 3];
		out[p * 4 + 1] = plate[p * 3 + 1];
		out[p * 4 + 2] = plate[p * 3 + 2];
		out[p * 4 + 3] = 255;
	}
	return out;
}

/** Pixel indices around the border, clockwise from the top left, each once. */
function borderRing(w: number, h: number): Int32Array {
	if (w <= 0 || h <= 0) return new Int32Array(0);
	if (h === 1) return Int32Array.from({ length: w }, (_, x) => x);
	if (w === 1) return Int32Array.from({ length: h }, (_, y) => y * w);
	const ring = new Int32Array(2 * (w + h) - 4);
	let k = 0;
	for (let x = 0; x < w; x++) ring[k++] = x;
	for (let y = 1; y < h; y++) ring[k++] = y * w + w - 1;
	for (let x = w - 2; x >= 0; x--) ring[k++] = (h - 1) * w + x;
	for (let y = h - 2; y > 0; y--) ring[k++] = y * w;
	return ring;
}

/** Which pixels seed the background: the border, split into runs wherever its colour
 * jumps, keeping the longest run, any long one, and those coloured like them. A
 * subject standing on an edge is a short run of its own colour, and is left out. */
export function borderSeeds(
	px: Uint8ClampedArray,
	w: number,
	h: number,
): Uint8Array {
	const seeds = new Uint8Array(w * h);
	const ring = borderRing(w, h);
	const len = ring.length;
	if (len === 0) return seeds;
	const opaque = (i: number) => px[ring[i] * 4 + 3] >= OPAQUE;
	const channel = (i: number, c: number) =>
		px[ring[((i % len) + len) % len] * 4 + c];

	// A run ends where the border is clear, or where three pixels' average differs
	// from the next three's.
	const breaks: boolean[] = new Array(len).fill(false);
	for (let i = 0; i < len; i++) {
		if (!opaque(i) || !opaque((i + 1) % len)) {
			breaks[i] = true;
			continue;
		}
		let d2 = 0;
		for (let c = 0; c < 3; c++) {
			const before = channel(i - 2, c) + channel(i - 1, c) + channel(i, c);
			const after = channel(i + 1, c) + channel(i + 2, c) + channel(i + 3, c);
			const d = (before - after) / 3;
			d2 += d * d;
		}
		breaks[i] = d2 > JUMP * JUMP;
	}

	// Walk from just past a break so no run wraps around; with none, it is all one run.
	const first = breaks.indexOf(true);
	const runs: number[][] = [];
	let run: number[] = [];
	for (let k = 0; k < len; k++) {
		const i = (first + 1 + k) % len;
		if (opaque(i)) run.push(i);
		if (breaks[i] || k === len - 1) {
			if (run.length > 0) runs.push(run);
			run = [];
		}
	}
	if (runs.length === 0) return seeds;

	runs.sort((a, b) => b.length - a.length);
	const accepted = runs.filter((r, i) => i === 0 || r.length >= len * LONG_RUN);
	const mean = (r: number[]) => {
		const m = [0, 0, 0];
		for (const i of r) for (let c = 0; c < 3; c++) m[c] += channel(i, c);
		return m.map((v) => v / r.length);
	};
	const bgColors = accepted.flatMap((r) =>
		r.map((_, k) => mean(r.slice(Math.max(0, k - 2), k + 3))),
	);
	for (const r of runs) {
		if (accepted.includes(r) || r.length < MIN_RUN) continue;
		const m = mean(r);
		const near = bgColors.some(
			(o) =>
				(m[0] - o[0]) ** 2 + (m[1] - o[1]) ** 2 + (m[2] - o[2]) ** 2 <
				RUN_NEAR * RUN_NEAR,
		);
		if (near) accepted.push(r);
	}
	for (const r of accepted) for (const i of r) seeds[ring[i]] = 1;
	return seeds;
}

/** The background grown from `seeds` across small steps, over pixels close to
 * `guess` (RGB per pixel). */
function grow(
	px: Uint8ClampedArray,
	w: number,
	h: number,
	seeds: Uint8Array,
	guess: Float32Array,
): Uint8Array {
	const n = w * h;
	const reached = new Uint8Array(n);
	const queue = new Int32Array(n);
	let head = 0;
	let tail = 0;
	for (let p = 0; p < n; p++) {
		if (seeds[p]) {
			reached[p] = 1;
			queue[tail++] = p;
		}
	}
	const bound2 = BOUND * BOUND;
	const step2 = STEP * STEP;
	const visit = (from: number, to: number) => {
		if (reached[to]) return;
		const t = to * 4;
		if (px[t + 3] < OPAQUE) return;
		const f = from * 4;
		const sr = px[t] - px[f];
		const sg = px[t + 1] - px[f + 1];
		const sb = px[t + 2] - px[f + 2];
		if (sr * sr + sg * sg + sb * sb >= step2) return;
		const g = to * 3;
		const br = px[t] - guess[g];
		const bg = px[t + 1] - guess[g + 1];
		const bb = px[t + 2] - guess[g + 2];
		if (br * br + bg * bg + bb * bb >= bound2) return;
		reached[to] = 1;
		queue[tail++] = to;
	};
	while (head < tail) {
		const p = queue[head++];
		const x = p % w;
		if (x > 0) visit(p, p - 1);
		if (x < w - 1) visit(p, p + 1);
		if (p >= w) visit(p, p - w);
		if (p < n - w) visit(p, p + w);
	}
	return reached;
}

/** `known` with everything within `r` pixels of an unknown one dropped: the blur has
 * mixed some subject into those. Past the image's edge counts as known. Falls back
 * to `known` when nothing would be left. */
function shrink(
	known: Uint8Array,
	w: number,
	h: number,
	r: number,
): Uint8Array {
	const across = new Uint8Array(w * h);
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			let all = 1;
			for (let d = -r; d <= r && all; d++) {
				const sx = x + d;
				if (sx >= 0 && sx < w && !known[y * w + sx]) all = 0;
			}
			across[y * w + x] = all;
		}
	}
	const out = new Uint8Array(w * h);
	let any = false;
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			let all = 1;
			for (let d = -r; d <= r && all; d++) {
				const sy = y + d;
				if (sy >= 0 && sy < h && !across[sy * w + x]) all = 0;
			}
			out[y * w + x] = all;
			if (all) any = true;
		}
	}
	return any ? out : known;
}

/** The image with its colour box-blurred by BLUR, edges clamped; alpha as it was. */
function blur(px: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
	const across = new Float32Array(w * h * 3);
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			for (let c = 0; c < 3; c++) {
				let sum = 0;
				for (let d = -BLUR; d <= BLUR; d++) {
					const sx = Math.min(w - 1, Math.max(0, x + d));
					sum += px[(y * w + sx) * 4 + c];
				}
				across[(y * w + x) * 3 + c] = sum;
			}
		}
	}
	const out = new Uint8ClampedArray(px);
	const taps = (2 * BLUR + 1) ** 2;
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			for (let c = 0; c < 3; c++) {
				let sum = 0;
				for (let d = -BLUR; d <= BLUR; d++) {
					const sy = Math.min(h - 1, Math.max(0, y + d));
					sum += across[(sy * w + x) * 3 + c];
				}
				out[(y * w + x) * 4 + c] = sum / taps;
			}
		}
	}
	return out;
}

/** Border seeds blurred along the border over other seeds only, in `smooth`: a
 * plain blur would mix in a subject standing on the edge beside them. */
function smoothSeeds(
	px: Uint8ClampedArray,
	w: number,
	h: number,
	seeds: Uint8Array,
	smooth: Uint8ClampedArray,
) {
	const ring = borderRing(w, h);
	const len = ring.length;
	const reach = Math.min(2 * BLUR, Math.floor((len - 1) / 2));
	for (let i = 0; i < len; i++) {
		const p = ring[i];
		if (!seeds[p]) continue;
		let r = 0;
		let g = 0;
		let b = 0;
		let count = 0;
		for (let d = -reach; d <= reach; d++) {
			const q = ring[(((i + d) % len) + len) % len];
			if (!seeds[q]) continue;
			r += px[q * 4];
			g += px[q * 4 + 1];
			b += px[q * 4 + 2];
			count++;
		}
		smooth[p * 4] = r / count;
		smooth[p * 4 + 1] = g / count;
		smooth[p * 4 + 2] = b / count;
	}
}

/** RGB per pixel: the image where `known`, and elsewhere a smooth fill from the
 * known pixels around it (push-pull: averaged down a pyramid, then blended back up). */
function fill(
	px: Uint8ClampedArray,
	known: Uint8Array,
	w: number,
	h: number,
): Float32Array {
	const levels: { c: Float32Array; k: Float32Array; w: number; h: number }[] =
		[];
	const base = { c: new Float32Array(w * h * 3), k: new Float32Array(w * h) };
	for (let p = 0; p < w * h; p++) {
		if (!known[p]) continue;
		base.k[p] = 1;
		base.c[p * 3] = px[p * 4];
		base.c[p * 3 + 1] = px[p * 4 + 1];
		base.c[p * 3 + 2] = px[p * 4 + 2];
	}
	levels.push({ ...base, w, h });

	while (levels.at(-1)!.w > 1 || levels.at(-1)!.h > 1) {
		const f = levels.at(-1)!;
		const cw = Math.ceil(f.w / 2);
		const ch = Math.ceil(f.h / 2);
		const c = new Float32Array(cw * ch * 3);
		const k = new Float32Array(cw * ch);
		for (let y = 0; y < ch; y++) {
			for (let x = 0; x < cw; x++) {
				let sum = 0;
				let r = 0;
				let g = 0;
				let b = 0;
				for (let dy = 0; dy < 2; dy++) {
					const fy = 2 * y + dy;
					if (fy >= f.h) continue;
					for (let dx = 0; dx < 2; dx++) {
						const fx = 2 * x + dx;
						if (fx >= f.w) continue;
						const q = fy * f.w + fx;
						const kq = f.k[q];
						sum += kq;
						r += f.c[q * 3] * kq;
						g += f.c[q * 3 + 1] * kq;
						b += f.c[q * 3 + 2] * kq;
					}
				}
				const p = y * cw + x;
				if (sum > 0) {
					c[p * 3] = r / sum;
					c[p * 3 + 1] = g / sum;
					c[p * 3 + 2] = b / sum;
				}
				k[p] = Math.min(1, sum);
			}
		}
		levels.push({ c, k, w: cw, h: ch });
	}

	for (let l = levels.length - 2; l >= 0; l--) {
		const f = levels[l];
		const co = levels[l + 1];
		for (let y = 0; y < f.h; y++) {
			const v = Math.min(Math.max((y + 0.5) / 2 - 0.5, 0), co.h - 1);
			const y0 = Math.floor(v);
			const y1 = Math.min(y0 + 1, co.h - 1);
			const ty = v - y0;
			for (let x = 0; x < f.w; x++) {
				const p = y * f.w + x;
				const kp = f.k[p];
				if (kp >= 1) continue;
				const u = Math.min(Math.max((x + 0.5) / 2 - 0.5, 0), co.w - 1);
				const x0 = Math.floor(u);
				const x1 = Math.min(x0 + 1, co.w - 1);
				const tx = u - x0;
				for (let c = 0; c < 3; c++) {
					const a = co.c[(y0 * co.w + x0) * 3 + c];
					const b = co.c[(y0 * co.w + x1) * 3 + c];
					const d = co.c[(y1 * co.w + x0) * 3 + c];
					const e = co.c[(y1 * co.w + x1) * 3 + c];
					const up = (a + (b - a) * tx) * (1 - ty) + (d + (e - d) * tx) * ty;
					f.c[p * 3 + c] = f.c[p * 3 + c] * kp + up * (1 - kp);
				}
			}
		}
	}
	return levels[0].c;
}
