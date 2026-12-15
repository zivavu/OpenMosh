/** 0 = hard edge, 1 = fading from the centre. */
export const DEFAULT_BRUSH_SOFTNESS = 0.4;

type DabStamp = { canvas: HTMLCanvasElement; pad: number };
const DAB_CACHE_MAX = 16;
const dabCache = new Map<string, DabStamp>();

function getDabStamp(r: number, on: boolean, s: number): DabStamp | null {
	if (typeof document === "undefined") return null;
	const qR = Math.max(1, Math.round(r * 2) / 2);
	const qS = Math.round(s * 100);
	const key = `${qR}|${qS}|${on ? 1 : 0}`;
	const hit = dabCache.get(key);
	if (hit) {
		dabCache.delete(key);
		dabCache.set(key, hit);
		return hit;
	}
	const pad = Math.ceil(qR) + 1;
	const c = document.createElement("canvas");
	c.width = pad * 2;
	c.height = pad * 2;
	const g = c.getContext("2d");
	if (!g) return null;
	const qs = qS / 100;
	const core = 1 - qs;
	const k = 2 + 6 * qs * qs;
	const rim = Math.exp(-k);
	const grad = g.createRadialGradient(pad, pad, 0, pad, pad, qR);
	const grey = (f: number) => {
		const v = Math.round(255 * (on ? f : 1 - f));
		return `rgb(${v},${v},${v})`;
	};
	grad.addColorStop(0, grey(1));
	const STOPS = 16;
	for (let i = 0; i <= STOPS; i++) {
		const t = i / STOPS;
		const f = (Math.exp(-k * t * t) - rim) / (1 - rim);
		grad.addColorStop(core + qs * t, grey(f));
	}
	g.fillStyle = grad;
	g.beginPath();
	g.arc(pad, pad, qR, 0, Math.PI * 2);
	g.fill();
	const stamp: DabStamp = { canvas: c, pad };
	if (dabCache.size >= DAB_CACHE_MAX) {
		const oldest = dabCache.keys().next();
		if (!oldest.done) dabCache.delete(oldest.value);
	}
	dabCache.set(key, stamp);
	return stamp;
}

/** One brush dab on an opaque mask canvas. It keeps the brighter of itself and what's
 * there (the darker when erasing), so overlaps don't build up and a stroke's edge is
 * as soft as one dab at any speed. Softness widens the fade and eases it out. */
export function maskDab(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	radius: number,
	on: boolean,
	softness: number,
) {
	const r = Math.max(radius, 1);
	const s = Math.min(Math.max(softness, 0), 1);
	const stamp = getDabStamp(r, on, s);
	if (stamp) {
		const prevOp = ctx.globalCompositeOperation;
		ctx.globalCompositeOperation = on ? "lighten" : "darken";
		ctx.drawImage(stamp.canvas, x - stamp.pad, y - stamp.pad);
		ctx.globalCompositeOperation = prevOp;
		return;
	}
	const core = 1 - s;
	// A Gaussian cut to reach 0 at the rim; steeper the softer the brush.
	const k = 2 + 6 * s * s;
	const rim = Math.exp(-k);
	const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
	const grey = (f: number) => {
		const v = Math.round(255 * (on ? f : 1 - f));
		return `rgb(${v},${v},${v})`;
	};
	grad.addColorStop(0, grey(1));
	const STOPS = 16;
	for (let i = 0; i <= STOPS; i++) {
		const t = i / STOPS;
		const f = (Math.exp(-k * t * t) - rim) / (1 - rim);
		grad.addColorStop(core + s * t, grey(f));
	}
	ctx.save();
	ctx.globalCompositeOperation = on ? "lighten" : "darken";
	ctx.fillStyle = grad;
	ctx.beginPath();
	ctx.arc(x, y, r, 0, Math.PI * 2);
	ctx.fill();
	ctx.restore();
}

/** Lays a stroke's dabs evenly along the pointer's path, so it looks the same at
 * any speed. Make one per stroke. */
export function createStroke(
	dab: (x: number, y: number, radius: number) => void,
) {
	let last: { x: number; y: number } | null = null;
	let sinceDab = 0;
	return (x: number, y: number, radius: number) => {
		const gap = Math.max(1, radius / 8);
		if (!last) {
			dab(x, y, radius);
		} else {
			const len = Math.hypot(x - last.x, y - last.y);
			let d = gap - sinceDab;
			for (; d <= len; d += gap) {
				const t = d / len;
				dab(last.x + (x - last.x) * t, last.y + (y - last.y) * t, radius);
			}
			sinceDab = len - (d - gap);
		}
		last = { x, y };
	};
}
