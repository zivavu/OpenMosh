/** A video's still background ("clean plate"): per pixel, the colour it shows most
 * often across the clip. What moves rarely holds one colour long enough to win. */

/** Long edge of a stored plate. It rides in the saved JSON as a data URL. */
export const PLATE_MAX = 512;
/** Frames the plate is built from, spread over the clip. */
export const PLATE_FRAMES = 40;
/** How close (0..255 RGB distance) two samples are to count as one colour. Wide enough
 * for compression grain, narrow enough to tell a dark subject from a dark wall. */
const SAME_COLOR = 30;

export function plateSize(w: number, h: number): { w: number; h: number } {
	const k = Math.min(1, PLATE_MAX / Math.max(w, h, 1));
	return {
		w: Math.max(1, Math.round(w * k)),
		h: Math.max(1, Math.round(h * k)),
	};
}

/** Where to sample a clip `duration` seconds long, from its first frame at `start`. */
export function plateTimes(start: number, duration: number): number[] {
	if (!(duration > 0)) return [start];
	const step = duration / PLATE_FRAMES;
	return Array.from(
		{ length: PLATE_FRAMES },
		(_, i) => start + (i + 0.5) * step,
	);
}

/** Rows y0..y1 of the plate, from same-sized RGBA frames, into `out` (RGBA). */
export function plateRows(
	frames: readonly Uint8ClampedArray[],
	w: number,
	y0: number,
	y1: number,
	out: Uint8ClampedArray,
) {
	const n = frames.length;
	const r = new Int32Array(n);
	const g = new Int32Array(n);
	const b = new Int32Array(n);
	const counts = new Int32Array(n);
	const near = SAME_COLOR * SAME_COLOR;
	for (let p = y0 * w; p < y1 * w; p++) {
		const i = p * 4;
		let minR = 255;
		let maxR = 0;
		let minG = 255;
		let maxG = 0;
		let minB = 255;
		let maxB = 0;
		let sumR = 0;
		let sumG = 0;
		let sumB = 0;
		for (let f = 0; f < n; f++) {
			const fr = frames[f];
			const rv = fr[i];
			const gv = fr[i + 1];
			const bv = fr[i + 2];
			r[f] = rv;
			g[f] = gv;
			b[f] = bv;
			if (rv < minR) minR = rv;
			if (rv > maxR) maxR = rv;
			if (gv < minG) minG = gv;
			if (gv > maxG) maxG = gv;
			if (bv < minB) minB = bv;
			if (bv > maxB) maxB = bv;
			sumR += rv;
			sumG += gv;
			sumB += bv;
			counts[f] = 1;
		}
		// Static pixel fast path: every pair lies within SAME_COLOR, so all n frames win together.
		const drSpan = maxR - minR;
		const dgSpan = maxG - minG;
		const dbSpan = maxB - minB;
		if (drSpan * drSpan + dgSpan * dgSpan + dbSpan * dbSpan < near) {
			out[i] = sumR / n;
			out[i + 1] = sumG / n;
			out[i + 2] = sumB / n;
			out[i + 3] = 255;
			continue;
		}
		// Distance is symmetric, so test each unordered pair once and count both sides.
		for (let f = 0; f < n; f++) {
			const rf = r[f];
			const gf = g[f];
			const bf = b[f];
			let cf = counts[f];
			for (let o = f + 1; o < n; o++) {
				const dr = rf - r[o];
				const d2r = dr * dr;
				if (d2r >= near) continue;
				const dg = gf - g[o];
				const d2rg = d2r + dg * dg;
				if (d2rg >= near) continue;
				const db = bf - b[o];
				if (d2rg + db * db < near) {
					cf++;
					counts[o]++;
				}
			}
			counts[f] = cf;
		}
		let best = 0;
		let bestCount = counts[0];
		for (let f = 1; f < n; f++) {
			if (counts[f] > bestCount) {
				bestCount = counts[f];
				best = f;
			}
		}
		// The winning colour's neighbours averaged, which also smooths out the grain.
		const rb = r[best];
		const gb = g[best];
		const bb = b[best];
		let sr = 0;
		let sg = 0;
		let sb = 0;
		let c = 0;
		for (let o = 0; o < n; o++) {
			const dr = rb - r[o];
			const dg = gb - g[o];
			const db = bb - b[o];
			if (dr * dr + dg * dg + db * db < near) {
				sr += r[o];
				sg += g[o];
				sb += b[o];
				c++;
			}
		}
		out[i] = sr / c;
		out[i + 1] = sg / c;
		out[i + 2] = sb / c;
		out[i + 3] = 255;
	}
}

function yieldMacrotask(): Promise<void> {
	if (typeof MessageChannel !== "undefined") {
		return new Promise((resolve) => {
			const { port1, port2 } = new MessageChannel();
			port1.onmessage = () => {
				port1.close();
				port2.close();
				resolve();
			};
			port2.postMessage(0);
		});
	}
	return new Promise((r) => setTimeout(r, 0));
}

/** The whole plate, time-sliced so the page stays responsive. */
export async function buildPlate(
	frames: readonly Uint8ClampedArray[],
	w: number,
	h: number,
	signal?: AbortSignal,
	onProgress?: (done: number) => void,
): Promise<Uint8ClampedArray<ArrayBuffer>> {
	const out = new Uint8ClampedArray(w * h * 4);
	if (frames.length === 0) return out;
	const rows = Math.max(1, Math.floor(20000 / w));
	let sliceStart = performance.now();
	for (let y = 0; y < h; y += rows) {
		if (signal?.aborted) throw signal.reason;
		plateRows(frames, w, y, Math.min(h, y + rows), out);
		onProgress?.(Math.min(1, (y + rows) / h));
		if (y + rows < h && performance.now() - sliceStart >= 12) {
			await yieldMacrotask();
			sliceStart = performance.now();
		}
	}
	return out;
}

/** The plate's alpha where a Keep stroke went: the cut never takes those pixels. */
export const ALWAYS_KEEP = 0;

/** What a stroke paints into the plate. Remove: the frame on screen, so what shows
 * there now counts as background. Keep: the plate gone clear, so nothing there is
 * ever cut. */
export function strokeTarget(
	mode: "remove" | "keep",
	base: Uint8ClampedArray,
	frame: Uint8ClampedArray,
): Uint8ClampedArray {
	if (mode === "remove") return frame;
	const out = base.slice();
	for (let i = 3; i < out.length; i += 4) out[i] = ALWAYS_KEEP;
	return out;
}

/** One dab of a plate repair, in plate pixels: `target` (from strokeTarget) goes
 * over `base` (the plate as the stroke began). `cover` holds the stroke so far and
 * keeps the higher of it and the dab, so overlapping dabs don't build up and the
 * edge stays as soft as one dab. */
export function plateDab(
	plate: Uint8ClampedArray,
	base: Uint8ClampedArray,
	target: Uint8ClampedArray,
	cover: Float32Array,
	w: number,
	h: number,
	cx: number,
	cy: number,
	radius: number,
	softness: number,
) {
	const r = Math.max(radius, 0.5);
	const r2 = r * r;
	const inner = r * (1 - Math.min(1, Math.max(0, softness)));
	const inner2 = inner * inner;
	const invFeather = 1 / Math.max(r - inner, 1e-6);
	const x0 = Math.max(0, Math.floor(cx - r));
	const x1 = Math.min(w - 1, Math.ceil(cx + r));
	const y0 = Math.max(0, Math.floor(cy - r));
	const y1 = Math.min(h - 1, Math.ceil(cy + r));
	for (let y = y0; y <= y1; y++) {
		const dy = y + 0.5 - cy;
		const dy2 = dy * dy;
		const row = y * w;
		for (let x = x0; x <= x1; x++) {
			const dx = x + 0.5 - cx;
			const d2 = dx * dx + dy2;
			if (d2 >= r2) continue;
			const k = d2 <= inner2 ? 1 : (r - Math.sqrt(d2)) * invFeather;
			const p = row + x;
			if (k <= cover[p]) continue;
			cover[p] = k;
			const i = p * 4;
			plate[i] = base[i] + (target[i] - base[i]) * k;
			plate[i + 1] = base[i + 1] + (target[i + 1] - base[i + 1]) * k;
			plate[i + 2] = base[i + 2] + (target[i + 2] - base[i + 2]) * k;
			plate[i + 3] = base[i + 3] + (target[i + 3] - base[i + 3]) * k;
		}
	}
}
