import { OKLAB_GLSL } from "../color-key";
import { STILL_CLEAN_MAX, type StillCut } from "../media/source-edit";
import { compileKeyProgram, ReachFill, type KeyProgram } from "./key-pass";

/** Texture unit CHROMA_KEY_GLSL reads the still cut's matte from. */
const MATTE_UNIT = 6;
/** Distances are stored ×4 in 8 bits: past 0.25 a pixel is plainly not background. */
const DIST_SCALE = 4;
/** Most frame texels averaged per plate texel along each axis. */
const MAX_TAPS = 4;

/** OKLab distance from the plate, per plate texel. The frame is averaged over the
 * texel's footprint, as the plate was when it was drawn down. */
const DIST_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_texture;
uniform sampler2D u_plate;
uniform vec2 u_taps;
in vec2 v_uv;
out vec4 outColor;
${OKLAB_GLSL}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec2 size = vec2(textureSize(u_plate, 0));
  vec3 sum = vec3(0.0);
  for (int y = 0; y < ${MAX_TAPS}; y++) {
    if (float(y) >= u_taps.y) break;
    for (int x = 0; x < ${MAX_TAPS}; x++) {
      if (float(x) >= u_taps.x) break;
      vec2 o = (vec2(float(x), float(y)) + 0.5) / u_taps;
      sum += texture(u_texture, (vec2(p) + o) / size).rgb;
    }
  }
  vec3 f = sum / (u_taps.x * u_taps.y);
  vec4 b = texelFetch(u_plate, p, 0);
  // A clear plate marks a spot to always keep (a Keep stroke with nothing behind it).
  float d = mix(1.0, distance(oklab(f), oklab(b.rgb)) * ${DIST_SCALE.toFixed(1)}, b.a);
  outColor = vec4(d, 0.0, 0.0, 1.0);
}`;

/** How much of each texel is background, from the median distance of its 3x3
 * neighbours: lone grainy pixels neither cut nor survive, and unlike an average it
 * doesn't spread the subject's edge a texel into the background. */
const BG_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_texture;
uniform vec2 u_tune;
out vec4 outColor;
#define SORT(a, b) { float t = min(a, b); b = max(a, b); a = t; }
float at(ivec2 p, ivec2 hi) {
  return texelFetch(u_texture, clamp(p, ivec2(0), hi), 0).r;
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  ivec2 hi = textureSize(u_texture, 0) - 1;
  float v0 = at(p + ivec2(-1, -1), hi);
  float v1 = at(p + ivec2(0, -1), hi);
  float v2 = at(p + ivec2(1, -1), hi);
  float v3 = at(p + ivec2(-1, 0), hi);
  float v4 = at(p, hi);
  float v5 = at(p + ivec2(1, 0), hi);
  float v6 = at(p + ivec2(-1, 1), hi);
  float v7 = at(p + ivec2(0, 1), hi);
  float v8 = at(p + ivec2(1, 1), hi);
  // Median of nine (Devillard's network): leaves it in v4.
  SORT(v1, v2) SORT(v4, v5) SORT(v7, v8) SORT(v0, v1) SORT(v3, v4) SORT(v6, v7)
  SORT(v1, v2) SORT(v4, v5) SORT(v7, v8) SORT(v0, v3) SORT(v5, v8) SORT(v4, v7)
  SORT(v3, v6) SORT(v1, v4) SORT(v2, v5) SORT(v4, v7) SORT(v4, v2) SORT(v6, v4)
  SORT(v4, v2)
  float d = v4 / ${DIST_SCALE.toFixed(1)};
  float bg = 1.0 - smoothstep(u_tune.x, u_tune.x + max(u_tune.y, 1e-4), d);
  outColor = vec4(bg, 0.0, 0.0, 1.0);
}`;

/** Background touching the frame's edge seeds the fill. */
const SEED_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_texture;
uniform vec2 u_reachSize;
in vec2 v_uv;
out vec4 outColor;
void main() {
  float pass = step(0.5, texture(u_texture, v_uv).r);
  vec2 px = gl_FragCoord.xy;
  float edge = px.x < 1.0 || px.y < 1.0 || px.x > u_reachSize.x - 1.0
    || px.y > u_reachSize.y - 1.0 ? 1.0 : 0.0;
  outColor = vec4(pass, pass * edge, 0.0, 1.0);
}`;

/** The background, kept to where the fill reached. The fill is coarse, so it is
 * grown by a texel; the background test still decides each pixel. */
const JOIN_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_texture;
uniform sampler2D u_reach;
uniform float u_connected;
in vec2 v_uv;
out vec4 outColor;
void main() {
  float bg = texture(u_texture, v_uv).r;
  if (u_connected > 0.5) {
    vec2 t = 1.0 / vec2(textureSize(u_reach, 0));
    float r = texture(u_reach, v_uv).g;
    r = max(r, texture(u_reach, v_uv + vec2(t.x, t.y)).g);
    r = max(r, texture(u_reach, v_uv + vec2(-t.x, t.y)).g);
    r = max(r, texture(u_reach, v_uv + vec2(t.x, -t.y)).g);
    r = max(r, texture(u_reach, v_uv + vec2(-t.x, -t.y)).g);
    bg *= r;
  }
  outColor = vec4(bg, 0.0, 0.0, 1.0);
}`;

/** One texel of a min or max filter, over a cross or a square. Alternating the two
 * over several passes grows an octagon, close enough to round that a clean-up
 * leaves no square corners. */
const MORPH_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_texture;
uniform float u_square;
uniform float u_grow;
out vec4 outColor;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  ivec2 hi = textureSize(u_texture, 0) - 1;
  float v = texelFetch(u_texture, p, 0).r;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      if (x != 0 && y != 0 && u_square < 0.5) continue;
      float a = texelFetch(u_texture, clamp(p + ivec2(x, y), ivec2(0), hi), 0).r;
      v = u_grow > 0.5 ? max(v, a) : min(v, a);
    }
  }
  outColor = vec4(v, 0.0, 0.0, 1.0);
}`;

interface Target {
	tex: WebGLTexture;
	fbo: WebGLFramebuffer;
}

/**
 * The still background cut on the GPU: each frame is compared with the clip's
 * plate at the plate's own size, and the result (r = background, 1 = cut) is read
 * by CHROMA_KEY_GLSL. Leaves the framebuffer, viewport and program changed.
 */
export class PlateMatte {
	#gl: WebGL2RenderingContext;
	#fill: ReachFill;
	#failed = false;
	#progs: {
		dist: KeyProgram;
		bg: KeyProgram;
		join: KeyProgram;
		morph: KeyProgram;
	} | null = null;
	#targets: [Target, Target] | null = null;
	#w = 0;
	#h = 0;
	#blank: WebGLTexture | null = null;

	constructor(gl: WebGL2RenderingContext) {
		this.#gl = gl;
		this.#fill = new ReachFill(gl, SEED_FRAG);
	}

	/** The matte for `frame` against `plate`, or null when the cut is off. */
	run(
		frame: WebGLTexture,
		frameW: number,
		frameH: number,
		plate: WebGLTexture,
		plateW: number,
		plateH: number,
		cut: StillCut,
	): WebGLTexture | null {
		if (!cut.enabled || plateW <= 0 || plateH <= 0) return null;
		const progs = this.#ensure(plateW, plateH);
		const targets = this.#targets;
		if (!progs || !targets) return null;
		const gl = this.#gl;
		gl.viewport(0, 0, plateW, plateH);
		gl.activeTexture(gl.TEXTURE0);

		const dist = progs.dist;
		this.#use(dist, targets[0]);
		gl.bindTexture(gl.TEXTURE_2D, frame);
		gl.uniform1i(dist.uniforms["u_texture"], 0);
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, plate);
		gl.uniform1i(dist.uniforms["u_plate"], 1);
		gl.uniform2f(
			dist.uniforms["u_taps"],
			Math.min(MAX_TAPS, Math.max(1, Math.round(frameW / plateW))),
			Math.min(MAX_TAPS, Math.max(1, Math.round(frameH / plateH))),
		);
		gl.drawArrays(gl.TRIANGLES, 0, 6);

		gl.activeTexture(gl.TEXTURE0);
		const bg = progs.bg;
		this.#use(bg, targets[1]);
		gl.bindTexture(gl.TEXTURE_2D, targets[0].tex);
		if (bg.uniforms["u_texture"]) gl.uniform1i(bg.uniforms["u_texture"], 0);
		gl.uniform2f(bg.uniforms["u_tune"], cut.range, cut.softness);
		gl.drawArrays(gl.TRIANGLES, 0, 6);

		const reach = cut.connected
			? this.#fill.run(targets[1].tex, plateW, plateH, () => {})
			: null;

		let startAt = 1;
		if (reach) {
			const join = progs.join;
			gl.viewport(0, 0, plateW, plateH);
			this.#use(join, targets[0]);
			gl.activeTexture(gl.TEXTURE1);
			gl.bindTexture(gl.TEXTURE_2D, reach);
			if (join.uniforms["u_reach"]) gl.uniform1i(join.uniforms["u_reach"], 1);
			gl.uniform1f(join.uniforms["u_connected"], 1);
			gl.activeTexture(gl.TEXTURE0);
			gl.bindTexture(gl.TEXTURE_2D, targets[1].tex);
			if (join.uniforms["u_texture"])
				gl.uniform1i(join.uniforms["u_texture"], 0);
			gl.drawArrays(gl.TRIANGLES, 0, 6);
			startAt = 0;
		}

		const r = Math.min(
			STILL_CLEAN_MAX,
			Math.max(0, Math.round(cut.clean ?? 0)),
		);
		if (r > 0) {
			// Closing the cut takes out specks the subject left behind; opening it then
			// fills small holes in the subject. Each ends where it began elsewhere.
			let at = startAt;
			for (const grow of [true, false, false, true]) {
				for (let i = 0; i < r; i++) {
					at = this.#morph(progs.morph, targets, at, i % 2 === 1, grow);
				}
			}
			return targets[at].tex;
		}
		return targets[startAt].tex;
	}

	/** One morph pass from targets[at] into the other; returns where it landed. */
	#morph(
		prog: KeyProgram,
		targets: [Target, Target],
		at: number,
		square: boolean,
		grow: boolean,
	): number {
		const gl = this.#gl;
		const to = 1 - at;
		this.#use(prog, targets[to]);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, targets[at].tex);
		const u = prog.uniforms;
		if (u["u_texture"]) gl.uniform1i(u["u_texture"], 0);
		gl.uniform1f(u["u_square"], square ? 1 : 0);
		gl.uniform1f(u["u_grow"], grow ? 1 : 0);
		gl.drawArrays(gl.TRIANGLES, 0, 6);
		return to;
	}

	/** Hands `matte` (from run) to a program built on CHROMA_KEY_GLSL. Always binds
	 * something: a sampler left on whatever its unit held can be the draw's target. */
	bind(prog: KeyProgram, matte: WebGLTexture | null) {
		const gl = this.#gl;
		const u = prog.uniforms;
		if (u["u_hasStill"]) gl.uniform1f(u["u_hasStill"], matte ? 1 : 0);
		if (!u["u_stillMatte"]) return;
		gl.activeTexture(gl.TEXTURE0 + MATTE_UNIT);
		gl.bindTexture(gl.TEXTURE_2D, matte ?? this.#blankTexture());
		gl.uniform1i(u["u_stillMatte"], MATTE_UNIT);
		gl.activeTexture(gl.TEXTURE0);
	}

	#use(prog: KeyProgram, target: Target) {
		const gl = this.#gl;
		gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
		gl.useProgram(prog.program);
		if (prog.uniforms["u_flipY"]) gl.uniform1f(prog.uniforms["u_flipY"], 1);
	}

	#ensure(w: number, h: number) {
		if (this.#failed) return null;
		const gl = this.#gl;
		try {
			this.#progs ??= {
				dist: compileKeyProgram(gl, DIST_FRAG),
				bg: compileKeyProgram(gl, BG_FRAG),
				join: compileKeyProgram(gl, JOIN_FRAG),
				morph: compileKeyProgram(gl, MORPH_FRAG),
			};
			if (!this.#targets) {
				this.#targets = [this.#target(w, h), this.#target(w, h)];
			} else if (this.#w !== w || this.#h !== h) {
				for (const t of this.#targets) this.#allocate(t.tex, w, h);
			}
			this.#w = w;
			this.#h = h;
		} catch (err) {
			console.warn("Still background cut unavailable:", err);
			this.#failed = true;
			return null;
		}
		return this.#progs;
	}

	#target(w: number, h: number): Target {
		const gl = this.#gl;
		const tex = gl.createTexture()!;
		gl.bindTexture(gl.TEXTURE_2D, tex);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		this.#allocate(tex, w, h);
		const fbo = gl.createFramebuffer();
		if (!fbo) throw new Error("no framebuffer");
		gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
		gl.framebufferTexture2D(
			gl.FRAMEBUFFER,
			gl.COLOR_ATTACHMENT0,
			gl.TEXTURE_2D,
			tex,
			0,
		);
		if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
			throw new Error("still matte target incomplete");
		}
		return { tex, fbo };
	}

	#allocate(tex: WebGLTexture, w: number, h: number) {
		const gl = this.#gl;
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
	}

	#blankTexture(): WebGLTexture {
		if (this.#blank) return this.#blank;
		const gl = this.#gl;
		const tex = gl.createTexture()!;
		gl.bindTexture(gl.TEXTURE_2D, tex);
		gl.texImage2D(
			gl.TEXTURE_2D,
			0,
			gl.RGBA,
			1,
			1,
			0,
			gl.RGBA,
			gl.UNSIGNED_BYTE,
			new Uint8Array([0, 0, 0, 255]),
		);
		this.#blank = tex;
		return tex;
	}

	dispose() {
		const gl = this.#gl;
		this.#fill.dispose();
		if (this.#progs) {
			for (const p of Object.values(this.#progs)) gl.deleteProgram(p.program);
		}
		for (const t of this.#targets ?? []) {
			gl.deleteTexture(t.tex);
			gl.deleteFramebuffer(t.fbo);
		}
		if (this.#blank) gl.deleteTexture(this.#blank);
		this.#progs = null;
		this.#targets = null;
		this.#blank = null;
	}
}
