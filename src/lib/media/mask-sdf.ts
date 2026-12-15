/** Erase masks as signed distance fields, so two painted shapes have an honest
 * in-between. Cross-fading the masks reads as ghosting. */

/** How far from the edge the field still carries a gradient, in mask pixels. Beyond
 * this it saturates and two shapes further apart shrink out and grow in. */
export const MASK_SDF_RANGE = 128;

/** Squared 1-D distance transform (Felzenszwalb & Huttenlocher): the lower envelope
 * of parabolas rooted at each cell. `v` and `z` are caller-provided scratch buffers. */
function edt1d(
	f: Float32Array,
	n: number,
	out: Float32Array,
	v: Int32Array,
	z: Float32Array,
): void {
	// v: parabola roots in the envelope; z: where consecutive ones intersect.
	let k = 0;
	v[0] = 0;
	z[0] = -Infinity;
	z[1] = Infinity;
	for (let q = 1; q < n; q++) {
		const fq = f[q] + q * q;
		let vk = v[k];
		let s = (fq - (f[vk] + vk * vk)) / (2 * (q - vk));
		while (s <= z[k]) {
			k--;
			vk = v[k];
			s = (fq - (f[vk] + vk * vk)) / (2 * (q - vk));
		}
		k++;
		v[k] = q;
		z[k] = s;
		z[k + 1] = Infinity;
	}
	k = 0;
	for (let q = 0; q < n; q++) {
		while (z[k + 1] < q) k++;
		const vk = v[k];
		const d = q - vk;
		out[q] = d * d + f[vk];
	}
}

interface EdtScratch {
	col: Float32Array;
	colOut: Float32Array;
	rowOut: Float32Array;
	v: Int32Array;
	z: Float32Array;
}

/** Squared euclidean distance to the nearest cell where `inside` is true. */
function edt2d(
	inside: Uint8Array,
	w: number,
	h: number,
	want: 0 | 1,
	scratch: EdtScratch,
): Float32Array {
	const INF = 1e10;
	const grid = new Float32Array(w * h);
	for (let i = 0; i < grid.length; i++) {
		grid[i] = inside[i] === want ? 0 : INF;
	}
	const { col, colOut, rowOut, v, z } = scratch;
	for (let x = 0; x < w; x++) {
		let hasZero = false;
		let hasInf = false;
		for (let y = 0, idx = x; y < h; y++, idx += w) {
			const val = grid[idx];
			col[y] = val;
			if (val === 0) hasZero = true;
			else hasInf = true;
		}
		if (!hasZero || !hasInf) continue;
		edt1d(col, h, colOut, v, z);
		for (let y = 0, idx = x; y < h; y++, idx += w) grid[idx] = colOut[y];
	}
	for (let y = 0; y < h; y++) {
		const base = y * w;
		const row = grid.subarray(base, base + w);
		let allZero = true;
		let allInf = true;
		for (let x = 0; x < w; x++) {
			const val = row[x];
			if (val !== 0) allZero = false;
			if (val < INF) allInf = false;
			if (!allZero && !allInf) break;
		}
		if (allZero || allInf) continue;
		edt1d(row, w, rowOut, v, z);
		grid.set(rowOut, base);
	}
	return grid;
}

/** A painted mask with its distance field packed alongside it. In: RGBA where red
 * is coverage (255 keeps, 0 erases). Out: red still coverage, alpha the signed distance. */
/** Middle of a mask's erased region, or null when it erases nothing. */
export type MaskCentre = { x: number; y: number } | null;

export interface MaskField {
	/** RGBA: coverage in red, encoded signed distance in alpha. */
	data: Uint8ClampedArray;
	/** Middle of the erased region, normalized to the mask. Two shapes that do not
	 * overlap must be brought onto each other before their boundaries can be interpolated. */
	centre: MaskCentre;
}

export function maskToSdf(
	rgba: Uint8ClampedArray,
	w: number,
	h: number,
): MaskField {
	const n = w * h;
	const inside = new Uint8Array(n);
	// Erased is "inside the shape": that is the region whose boundary moves.
	for (let i = 0; i < n; i++) inside[i] = rgba[i * 4] < 128 ? 1 : 0;

	const maxDim = Math.max(w, h);
	const scratch: EdtScratch = {
		col: new Float32Array(h),
		colOut: new Float32Array(h),
		rowOut: new Float32Array(w),
		v: new Int32Array(maxDim),
		z: new Float32Array(maxDim + 1),
	};
	const toInside = edt2d(inside, w, h, 1, scratch);
	const toOutside = edt2d(inside, w, h, 0, scratch);

	let sx = 0;
	let sy = 0;
	let count = 0;
	const invRange = 1 / (2 * MASK_SDF_RANGE);
	const out = new Uint8ClampedArray(n * 4);
	for (let y = 0, i = 0; y < h; y++) {
		for (let x = 0; x < w; x++, i++) {
			const isIn = inside[i];
			if (isIn) {
				sx += x;
				sy += y;
				count++;
			}
			// Positive outside the erased shape (kept), negative within it. Both legs measure
			// to the *other* region, so the contour lands between the two pixels.
			const d = isIn ? -Math.sqrt(toOutside[i]) : Math.sqrt(toInside[i]);
			const enc = 0.5 + d * invRange;
			const o = i * 4;
			const cov = rgba[o];
			out[o] = cov;
			out[o + 1] = cov;
			out[o + 2] = cov;
			out[o + 3] = enc <= 0 ? 0 : enc >= 1 ? 255 : Math.round(enc * 255);
		}
	}
	return {
		data: out,
		centre: count > 0 ? { x: sx / count / w, y: sy / count / h } : null,
	};
}

/** How far the second shape's middle sits from the first's, in mask uv. What the
 * morph slides along. */
export function maskShift(
	a: MaskCentre,
	b: MaskCentre,
): { x: number; y: number } {
	if (!a || !b) return { x: 0, y: 0 };
	return { x: b.x - a.x, y: b.y - a.y };
}

/** Coverage back out of an encoded distance, matching the shader's reconstruction
 * so the dialog's preview agrees with the canvas. */
const SOFT = 6;

export function sdfCoverage(enc: number): number {
	const d = (enc - 0.5) * 2 * MASK_SDF_RANGE;
	return Math.min(1, Math.max(0, d / SOFT + 0.5));
}

export const MASK_SDF_SOFT = SOFT;
