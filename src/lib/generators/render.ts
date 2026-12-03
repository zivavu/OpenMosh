import { createProgram, getUniformLocations } from "../gl/utils";
import { drawAttractor } from "./attractor/render";
import { drawCutout } from "./cutout/render";
import { FRAG_FIELD } from "./field/shader";
import { FIELD_INDEX, type FieldSpec } from "./field/spec";
import { FRAG, FRAG_BLIT, VERT, VERT_BLIT } from "./gradient/shader";
import type { GradientSpec } from "./gradient/spec";
import { drawInk } from "./ink/render";
import type { GeneratedSpec } from "./types";

/** Longest side the supersampled buffer may reach. */
const MAX_HI = 6144;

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
export class ShaderSpecPass {
	#gl: WebGL2RenderingContext;
	#vao: WebGLVertexArrayObject;
	#gradient: { prog: WebGLProgram; u: Uniforms };
	#field: { prog: WebGLProgram; u: Uniforms };
	#blit: { prog: WebGLProgram; u: Uniforms };
	#hiTex: WebGLTexture | null = null;
	#hiFbo: WebGLFramebuffer | null = null;
	#hiW = 0;
	#hiH = 0;
	#maxTex: number;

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
		this.#ensureHi(hw, hh);

		// pass 1: field to hi-res buffer
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.#hiFbo);
		gl.viewport(0, 0, hw, hh);
		const blend = gl.isEnabled(gl.BLEND);
		gl.disable(gl.BLEND);
		if (spec.gen === "gradient") {
			const { prog, u } = this.#gradient;
			gl.useProgram(prog);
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
			gl.uniform2fv(u.uAnchor, motion?.anchor ?? [0, 0]);
			gl.uniform4fv(u.uPhases, motion?.phases ?? [0, 0, 0, 0]);
			gl.uniform4fv(u.uRadii, motion?.radii ?? [0, 0, 0, 0]);
			gl.uniform1f(u.uLinPhase, motion?.linPhase ?? 0);
			gl.uniform1f(u.uSeedBase, motion?.seedBase ?? spec.seed);
			gl.uniform1f(u.uCycles, spec.cycles);
			gl.uniform4fv(u.uParams, spec.params);
			gl.uniform1i(u.uField, FIELD_INDEX[spec.field]);
			gl.uniform1i(u.uDomain, spec.domain);
			gl.uniform1i(u.uStyle, spec.style ?? 0);
		}
		gl.drawArrays(gl.TRIANGLES, 0, 3);

		// mip chain = successive box downsamples; nothing to shrink at 1× or under.
		gl.bindTexture(gl.TEXTURE_2D, this.#hiTex);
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
		if (blend) gl.enable(gl.BLEND);
	}

	/** Frees the supersampled buffer; the programs stay for the next draw. */
	releaseTarget() {
		const gl = this.#gl;
		if (this.#hiTex) gl.deleteTexture(this.#hiTex);
		if (this.#hiFbo) gl.deleteFramebuffer(this.#hiFbo);
		this.#hiTex = null;
		this.#hiFbo = null;
		this.#hiW = 0;
		this.#hiH = 0;
	}

	dispose() {
		const gl = this.#gl;
		this.releaseTarget();
		gl.deleteVertexArray(this.#vao);
		for (const { prog } of [this.#gradient, this.#field, this.#blit])
			gl.deleteProgram(prog);
	}

	#ensureHi(w: number, h: number) {
		if (this.#hiTex && w === this.#hiW && h === this.#hiH) return;
		const gl = this.#gl;
		this.releaseTarget();
		this.#hiTex = gl.createTexture();
		gl.bindTexture(gl.TEXTURE_2D, this.#hiTex);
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
		this.#hiFbo = gl.createFramebuffer();
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.#hiFbo);
		gl.framebufferTexture2D(
			gl.FRAMEBUFFER,
			gl.COLOR_ATTACHMENT0,
			gl.TEXTURE_2D,
			this.#hiTex,
			0,
		);
		this.#hiW = w;
		this.#hiH = h;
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

function hex2rgb(hex: string): [number, number, number] {
	const v = parseInt(hex.slice(1), 16);
	return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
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
	spec.colors.forEach((hex, i) => gl.uniform3fv(u[`uC${i}`], hex2rgb(hex)));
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
