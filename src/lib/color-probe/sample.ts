import { rgbToHex } from "../color";

interface Box {
	left: number;
	top: number;
	width: number;
	height: number;
}

export interface PixelRect {
	x: number;
	y: number;
	w: number;
	h: number;
}

/** The canvas pixels under one CSS pixel at (x, y), or null off the canvas. */
export function pixelsUnder(
	box: Box,
	canvasW: number,
	canvasH: number,
	x: number,
	y: number,
): PixelRect | null {
	if (box.width <= 0 || box.height <= 0 || canvasW <= 0 || canvasH <= 0)
		return null;
	const fx = (x - box.left) / box.width;
	const fy = (y - box.top) / box.height;
	if (fx < 0 || fx >= 1 || fy < 0 || fy >= 1) return null;
	const w = Math.max(1, Math.round(canvasW / box.width));
	const h = Math.max(1, Math.round(canvasH / box.height));
	const px = Math.min(canvasW - w, Math.max(0, Math.floor(fx * canvasW)));
	const py = Math.min(canvasH - h, Math.max(0, Math.floor(fy * canvasH)));
	return { x: px, y: py, w: Math.min(w, canvasW), h: Math.min(h, canvasH) };
}

/** Alpha-weighted mean of straight-alpha RGBA as hex; null where it's all clear. */
export function averageHex(rgba: ArrayLike<number>): string | null {
	let r = 0;
	let g = 0;
	let b = 0;
	let a = 0;
	for (let i = 0; i + 3 < rgba.length; i += 4) {
		const w = rgba[i + 3];
		r += rgba[i] * w;
		g += rgba[i + 1] * w;
		b += rgba[i + 2] * w;
		a += w;
	}
	return a > 0 ? rgbToHex({ r: r / a, g: g / a, b: b / a }) : null;
}

let scratch: CanvasRenderingContext2D | null = null;

/** The colour shown on a canvas at a client point. A WebGL canvas needs
 * `preserveDrawingBuffer`, or it reads blank between frames. */
export function sampleCanvas(
	canvas: HTMLCanvasElement,
	x: number,
	y: number,
): string | null {
	const at = pixelsUnder(
		canvas.getBoundingClientRect(),
		canvas.width,
		canvas.height,
		x,
		y,
	);
	if (!at) return null;
	scratch ??= document
		.createElement("canvas")
		.getContext("2d", { willReadFrequently: true });
	if (!scratch) return null;
	const c = scratch.canvas;
	if (c.width < at.w || c.height < at.h) {
		c.width = Math.max(c.width, at.w);
		c.height = Math.max(c.height, at.h);
	}
	scratch.clearRect(0, 0, at.w, at.h);
	scratch.drawImage(canvas, at.x, at.y, at.w, at.h, 0, 0, at.w, at.h);
	return averageHex(scratch.getImageData(0, 0, at.w, at.h).data);
}
