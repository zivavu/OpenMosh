import { drawAttractor } from "./attractor/render";
import { drawCutout } from "./cutout/render";
import { drawInk } from "./ink/render";
import { embedSpec } from "./png-meta";
import {
	isShaderSpec,
	ShaderSpecPass,
	type ShaderMotion,
	type ShaderSpec,
} from "./shader-pass";
import type { GeneratedSpec } from "./types";

export { isShaderSpec, ShaderSpecPass, type ShaderMotion, type ShaderSpec };

interface Ctx {
	canvas: OffscreenCanvas;
	gl: WebGL2RenderingContext;
	shaders: ShaderSpecPass;
}

/** One hidden context shared by every render; it is tiny and stays warm. */
let ctx: Ctx | null = null;

function getCtx(): Ctx {
	// A GPU reset loses the context for good; the next render starts a fresh one.
	if (ctx && !ctx.gl.isContextLost()) return ctx;
	const canvas = new OffscreenCanvas(1, 1);
	const gl = canvas.getContext("webgl2", {
		antialias: false,
		preserveDrawingBuffer: true,
		premultipliedAlpha: false,
	});
	if (!gl) throw new Error("WebGL2 unavailable for the image generators");
	ctx = { canvas, gl, shaders: new ShaderSpecPass(gl) };
	return ctx;
}

/** Draw the spec onto the shared canvas at w×h, supersampled `aa`× (capped by the GPU). */
function drawSpec(
	spec: GeneratedSpec,
	w: number,
	h: number,
	aa = 3,
): OffscreenCanvas {
	const c = getCtx();
	const { gl } = c;
	if (c.canvas.width !== w || c.canvas.height !== h) {
		c.canvas.width = w;
		c.canvas.height = h;
	}
	if (isShaderSpec(spec)) {
		c.shaders.draw(spec, w, h, null, aa);
		return c.canvas;
	}
	// These run their own passes and antialias on their own terms.
	gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	gl.viewport(0, 0, w, h);
	if (spec.gen === "cutout") drawCutout(gl, spec, w, h);
	else if (spec.gen === "attractor") drawAttractor(gl, spec, w, h);
	else drawInk(gl, spec, w, h);
	return c.canvas;
}

/** Render any spec to an encoded blob. PNG keeps the ramps clean; JPEG is for
 * throwaway re-renders where encode time matters more. */
export function renderSpec(
	spec: GeneratedSpec,
	width: number,
	height: number,
	type: "image/png" | "image/jpeg" = "image/png",
	aa = 3,
): Promise<Blob> {
	let canvas = drawSpec(spec, width, height, aa);
	// Lost mid-draw, the picture is blank: draw it again on a fresh context.
	if (ctx?.gl.isContextLost()) canvas = drawSpec(spec, width, height, aa);
	if (ctx?.gl.isContextLost()) {
		throw new Error("The graphics card reset while drawing a generated image");
	}
	return canvas.convertToBlob(
		type === "image/jpeg" ? { type, quality: 0.95 } : { type },
	);
}

/** A PNG carrying its own spec, which the app reads back as a generated image. */
export async function renderPng(
	spec: GeneratedSpec,
	width: number,
	height: number,
): Promise<Blob> {
	return embedSpec(await renderSpec(spec, width, height, "image/png"), spec);
}
