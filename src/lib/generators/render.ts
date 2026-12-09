import { createProgram, getUniformLocations } from "../gl/utils";
import { drawAttractor } from "./attractor/render";
import { drawCutout } from "./cutout/render";
import { FRAG_FIELD } from "./field/shader";
import { FIELD_INDEX, type FieldSpec } from "./field/spec";
import {
	FRAG,
	FRAG_BLIT,
	FRAG_SCATTER_VEL,
	VERT,
	VERT_BLIT,
} from "./gradient/shader";
import type { GradientSpec } from "./gradient/spec";
import { drawInk } from "./ink/render";
import { embedSpec } from "./png-meta";
import type { GeneratedSpec } from "./types";

/** Longest side the supersampled buffer may reach. */
const MAX_HI = 6144;

/** Texels per vortex cell in a live scatter's baked field: plenty for a field that
 * smooth, read back bilinearly. */
const VEL_DENSITY = 16;
/** Room baked past what a frame needs, so a drifting view reuses one bake a while. */
const VEL_SLACK = 0.25;
const VEL_MAX_SIDE = 1024;
/** Scatter's grid against pattern space, as in the shader. */
const SCATTER_GRID = 0.3;
/** How far its walk can carry a point, per unit of step, past the view it starts in. */
const VEL_REACH = 7 * 5;

type Uniforms = Record<string, WebGLUniformLocation>;

/** The specs one fragment shader draws, which a live layer can redraw every frame. */
export type ShaderSpec = GradientSpec | FieldSpec;

/** A live layer's motion on top of its spec; absent, the still. */
export interface ShaderMotion {
	/** Gradient's evolution. */
	phase: number;
	/** The view's centre, where plasma and rings frequencies scale from. */
	anchor: [number, number];
	/** Per wave (plasma) or per centre (rings), built up frame by frame. */
	phases: [number, number, number, number];
	radii: [number, number, number, number];
	linPhase: number;
	/** The seed a live layer started from; rings slide their centres away from it. */
	seedBase: number;
}

export function isShaderSpec(spec: GeneratedSpec): spec is ShaderSpec {
	return spec.gen === "gradient" || spec.gen === "field";
}

/** Draws gradient and field specs supersampled on any WebGL2 context: the hidden
 * one stills render on, or the editor's renderer for a live layer. */
const ZERO2 = new Float32Array([0, 0]);
const ZERO4 = new Float32Array([0, 0, 0, 0]);
const MAX_HI_TARGETS = 2;

interface HiTarget {
	tex: WebGLTexture;
	fbo: WebGLFramebuffer;
	w: number;
	h: number;
}

export class ShaderSpecPass {
	#gl: WebGL2RenderingContext;
	#vao: WebGLVertexArrayObject;
	#gradient: { prog: WebGLProgram; u: Uniforms };
	#field: { prog: WebGLProgram; u: Uniforms };
	#blit: { prog: WebGLProgram; u: Uniforms };
	#hiTargets = new Map<string, HiTarget>();
	#maxTex: number;
	/** Scatter's baked vortex field, for live layers on a GPU that renders to half floats. */
	#canBake: boolean;
	#velProg: { prog: WebGLProgram; u: Uniforms } | null = null;
	#velTex: WebGLTexture | null = null;
	#velFbo: WebGLFramebuffer | null = null;
	#velW = 0;
	#velH = 0;
	/** What the baked field holds, so a frame inside it reuses it. */
	#velHeld: {
		seed: number;
		origin: [number, number];
		span: [number, number];
	} | null = null;

	constructor(gl: WebGL2RenderingContext) {
		this.#gl = gl;
		const link = (fs: string, vs = VERT) => {
			const prog = createProgram(gl, vs, fs);
			return { prog, u: getUniformLocations(gl, prog) };
		};
		this.#vao = gl.createVertexArray()!;
		this.#gradient = link(FRAG);
		this.#field = link(FRAG_FIELD);
		this.#blit = link(FRAG_BLIT, VERT_BLIT);
		this.#maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
		this.#canBake = !!gl.getExtension("EXT_color_buffer_float");
	}

	/** Draw into `target` (null: the canvas) at w×h, supersampled `aa`× as far as
	 * the GPU allows. `motion` moves a live layer. Leaves the VAO unbound. */
	draw(
		spec: ShaderSpec,
		w: number,
		h: number,
		target: WebGLFramebuffer | null,
		aa = 3,
		motion?: ShaderMotion,
	) {
		const gl = this.#gl;
		gl.bindVertexArray(this.#vao);
		gl.activeTexture(gl.TEXTURE0);
		const maxHi = Math.min(MAX_HI, this.#maxTex);
		let ss = aa;
		const maxSide = Math.max(w, h);
		if (ss > 1 && maxSide * ss > maxHi) ss = Math.max(maxHi / maxSide, 1);
		// Under 1× is a lighter live preview: drawn small, then scaled up below.
		const hw = Math.max(1, Math.round(w * ss));
		const hh = Math.max(1, Math.round(h * ss));
		const hi = this.#ensureHi(hw, hh);
		gl.disable(gl.BLEND);
		// A live scatter walks a field baked once for the frame; a still sums it exactly.
		const baked =
			motion && spec.gen === "gradient" && spec.mode === 1
				? this.#bakeVelocity(spec, w, h)
				: null;

		// pass 1: field to hi-res buffer
		gl.bindFramebuffer(gl.FRAMEBUFFER, hi.fbo);
		gl.viewport(0, 0, hw, hh);
		if (spec.gen === "gradient") {
			const { prog, u } = this.#gradient;
			gl.useProgram(prog);
			gl.uniform1i(u.uVelBaked, baked ? 1 : 0);
			gl.uniform1i(u.uVel, 1);
			gl.activeTexture(gl.TEXTURE1);
			gl.bindTexture(gl.TEXTURE_2D, baked ? this.#velTex : null);
			gl.activeTexture(gl.TEXTURE0);
			if (baked) {
				gl.uniform2fv(u.uVelOrigin, baked.origin);
				gl.uniform2fv(u.uVelSpan, baked.span);
			}
			setCommon(gl, u, spec, hw, hh);
			gl.uniform1f(u.uPhase, motion?.phase ?? 0);
			gl.uniform1f(u.uWarp, spec.warp);
			gl.uniform1f(u.uSpread, spec.spread);
			gl.uniform1f(u.uThresh, spec.thresh);
			gl.uniform1f(u.uSoft, spec.soft);
			gl.uniform1i(u.uMode, spec.mode);
		} else {
			const { prog, u } = this.#field;
			gl.useProgram(prog);
			setCommon(gl, u, spec, hw, hh);
			gl.uniform2fv(u.uAnchor, motion?.anchor ?? ZERO2);
			gl.uniform4fv(u.uPhases, motion?.phases ?? ZERO4);
			gl.uniform4fv(u.uRadii, motion?.radii ?? ZERO4);
			gl.uniform1f(u.uLinPhase, motion?.linPhase ?? 0);
			gl.uniform1f(u.uSeedBase, motion?.seedBase ?? spec.seed);
			gl.uniform1f(u.uCycles, spec.cycles);
			gl.uniform4fv(u.uParams, spec.params);
			gl.uniform1i(u.uField, FIELD_INDEX[spec.field]);
			gl.uniform1i(u.uDomain, spec.domain);
			gl.uniform1i(u.uStyle, spec.style ?? 0);
		}
		gl.drawArrays(gl.TRIANGLES, 0, 3);
		if (baked) {
			gl.activeTexture(gl.TEXTURE1);
			gl.bindTexture(gl.TEXTURE_2D, null);
			gl.activeTexture(gl.TEXTURE0);
		}

		// mip chain = successive box downsamples; nothing to shrink at 1× or under.
		gl.bindTexture(gl.TEXTURE_2D, hi.tex);
		if (ss > 1) gl.generateMipmap(gl.TEXTURE_2D);
		gl.texParameteri(
			gl.TEXTURE_2D,
			gl.TEXTURE_MIN_FILTER,
			ss > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR,
		);

		// pass 2: resolve + grain to the target
		const { prog, u } = this.#blit;
		gl.useProgram(prog);
		gl.bindFramebuffer(gl.FRAMEBUFFER, target);
		gl.viewport(0, 0, w, h);
		gl.uniform1i(u.uTex, 0);
		gl.uniform1f(u.uLod, Math.max(0, Math.log2(hw / w)));
		gl.uniform1f(u.uGrain, spec.grain);
		// A live layer lands in a texture read top row first, like an upload.
		gl.uniform1f(u.uFlip, motion ? 1 : 0);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
		gl.bindVertexArray(null);
	}

	/** Frees the supersampled buffers and the baked field; the programs stay. */
	releaseTarget() {
		const gl = this.#gl;
		for (const t of this.#hiTargets.values()) {
			gl.deleteTexture(t.tex);
			gl.deleteFramebuffer(t.fbo);
		}
		this.#hiTargets.clear();
		if (this.#velTex) gl.deleteTexture(this.#velTex);
		if (this.#velFbo) gl.deleteFramebuffer(this.#velFbo);
		this.#velTex = null;
		this.#velFbo = null;
		this.#velW = 0;
		this.#velH = 0;
		this.#velHeld = null;
	}

	dispose() {
		const gl = this.#gl;
		this.releaseTarget();
		gl.deleteVertexArray(this.#vao);
		for (const p of [this.#gradient, this.#field, this.#blit, this.#velProg])
			if (p) gl.deleteProgram(p.prog);
	}

	/** Scatter's vortex field over the part of grid space this frame can reach: the
	 * view, the bend, and as far as the walk can carry a point. Null where the GPU
	 * can't render half floats, and the shader sums it exactly instead. */
	#bakeVelocity(
		spec: GradientSpec,
		w: number,
		h: number,
	): { origin: [number, number]; span: [number, number] } | null {
		if (!this.#canBake) return null;
		const gl = this.#gl;
		try {
			this.#velProg ??= (() => {
				const prog = createProgram(gl, VERT, FRAG_SCATTER_VEL);
				return { prog, u: getUniformLocations(gl, prog) };
			})();
		} catch {
			this.#canBake = false;
			return null;
		}
		// The shader's bend moves a point up to 0.7 before the walk starts.
		const halfX = 0.5 * (w / h) * spec.scale + 0.7;
		const halfY = 0.5 * spec.scale + 0.7;
		const margin = 0.75 + spec.warp * 0.017 * VEL_REACH;
		const need = {
			x0: (spec.offset[0] - halfX) * SCATTER_GRID - margin,
			y0: (spec.offset[1] - halfY) * SCATTER_GRID - margin,
			x1: (spec.offset[0] + halfX) * SCATTER_GRID + margin,
			y1: (spec.offset[1] + halfY) * SCATTER_GRID + margin,
		};
		const held = this.#velHeld;
		if (
			held &&
			held.seed === spec.seed &&
			need.x0 >= held.origin[0] &&
			need.y0 >= held.origin[1] &&
			need.x1 <= held.origin[0] + held.span[0] &&
			need.y1 <= held.origin[1] + held.span[1]
		) {
			return held;
		}
		const padX = (need.x1 - need.x0) * VEL_SLACK;
		const padY = (need.y1 - need.y0) * VEL_SLACK;
		const origin: [number, number] = [need.x0 - padX, need.y0 - padY];
		const span: [number, number] = [
			need.x1 - need.x0 + 2 * padX,
			need.y1 - need.y0 + 2 * padY,
		];
		const side = (n: number) =>
			Math.max(8, Math.min(VEL_MAX_SIDE, Math.ceil(n * VEL_DENSITY)));
		this.#velHeld = null;
		if (!this.#ensureVel(side(span[0]), side(span[1]))) return null;
		const { prog, u } = this.#velProg;
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.#velFbo);
		gl.viewport(0, 0, this.#velW, this.#velH);
		gl.useProgram(prog);
		gl.uniform1f(u.uSeed, spec.seed);
		gl.uniform2fv(u.uOrigin, origin);
		gl.uniform2fv(u.uSpan, span);
		gl.uniform2f(u.uSize, this.#velW, this.#velH);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
		this.#velHeld = { seed: spec.seed, origin, span };
		return this.#velHeld;
	}

	#ensureVel(w: number, h: number): boolean {
		if (this.#velTex && w === this.#velW && h === this.#velH) return true;
		const gl = this.#gl;
		if (this.#velTex) gl.deleteTexture(this.#velTex);
		if (this.#velFbo) gl.deleteFramebuffer(this.#velFbo);
		this.#velTex = gl.createTexture();
		gl.bindTexture(gl.TEXTURE_2D, this.#velTex);
		gl.texImage2D(
			gl.TEXTURE_2D,
			0,
			gl.RGBA16F,
			w,
			h,
			0,
			gl.RGBA,
			gl.HALF_FLOAT,
			null,
		);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		this.#velFbo = gl.createFramebuffer();
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.#velFbo);
		gl.framebufferTexture2D(
			gl.FRAMEBUFFER,
			gl.COLOR_ATTACHMENT0,
			gl.TEXTURE_2D,
			this.#velTex,
			0,
		);
		this.#velW = w;
		this.#velH = h;
		if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
			this.#canBake = false;
			return false;
		}
		return true;
	}

	#ensureHi(w: number, h: number): HiTarget {
		const key = `${w}x${h}`;
		const hit = this.#hiTargets.get(key);
		if (hit) {
			// Refresh LRU order.
			this.#hiTargets.delete(key);
			this.#hiTargets.set(key, hit);
			return hit;
		}
		const gl = this.#gl;
		while (this.#hiTargets.size >= MAX_HI_TARGETS) {
			const oldestKey = this.#hiTargets.keys().next().value!;
			const oldest = this.#hiTargets.get(oldestKey)!;
			gl.deleteTexture(oldest.tex);
			gl.deleteFramebuffer(oldest.fbo);
			this.#hiTargets.delete(oldestKey);
		}
		const tex = gl.createTexture()!;
		gl.bindTexture(gl.TEXTURE_2D, tex);
		gl.texImage2D(
			gl.TEXTURE_2D,
			0,
			gl.RGBA,
			w,
			h,
			0,
			gl.RGBA,
			gl.UNSIGNED_BYTE,
			null,
		);
		gl.texParameteri(
			gl.TEXTURE_2D,
			gl.TEXTURE_MIN_FILTER,
			gl.LINEAR_MIPMAP_LINEAR,
		);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		const fbo = gl.createFramebuffer()!;
		gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
		gl.framebufferTexture2D(
			gl.FRAMEBUFFER,
			gl.COLOR_ATTACHMENT0,
			gl.TEXTURE_2D,
			tex,
			0,
		);
		const entry: HiTarget = { tex, fbo, w, h };
		this.#hiTargets.set(key, entry);
		return entry;
	}
}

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

/** Uniforms the supersampled fields share: placement, lighting, finish, ramp. */
function setCommon(
	gl: WebGL2RenderingContext,
	u: Uniforms,
	spec: ShaderSpec,
	w: number,
	h: number,
) {
	gl.uniform2f(u.uRes, w, h);
	gl.uniform2f(u.uOffset, spec.offset[0], spec.offset[1]);
	gl.uniform1f(u.uSeed, spec.seed);
	gl.uniform1f(u.uScale, spec.scale);
	gl.uniform1f(u.uAngle, spec.angle);
	gl.uniform1f(u.uLight, spec.light);
	gl.uniform1f(u.uContrast, spec.contrast);
	gl.uniform1f(u.uGamma, spec.gamma);
	for (let i = 0; i < spec.colors.length; i++) {
		const v = parseInt(spec.colors[i].slice(1), 16);
		gl.uniform3f(
			u[`uC${i}`],
			((v >> 16) & 255) / 255,
			((v >> 8) & 255) / 255,
			(v & 255) / 255,
		);
	}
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
