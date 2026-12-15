import { hexToVec3 } from "../color";

/** GLSL snippets and uniform setters the effect shaders share. */

export const H = `#version 300 es
precision highp float;
uniform sampler2D u_texture;
uniform float u_time;
in vec2 v_uv;
out vec4 outColor;
`;

/** Short side, in px, of the frame effects measure their pixel sizes in. */
export const EFFECT_FRAME_SHORT_SIDE = 720;

/** The frame effects size things in, their u_resolution: the render's aspect at a
 * fixed short side. A size in its pixels covers the same share of the picture at any
 * render size, so the preview and the full-size export match. */
export function effectFrameSize(
	width: number,
	height: number,
): [number, number] {
	const short = Math.min(width, height);
	if (short <= 0) return [Math.max(width, 1), Math.max(height, 1)];
	const k = EFFECT_FRAME_SHORT_SIDE / short;
	return [width * k, height * k];
}

export const BOUNCE_GLSL = `float bounce(float v) {
  v = mod(abs(v), 2.0);
  return v > 1.0 ? 2.0 - v : v;
}
`;

// Sine-free (Dave Hoskins): sin()-based hashes diverge between GPU SFU and driver
// constant-folding on D3D11, making frozen effects jump between frames.
export const HASH_GLSL = `float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
`;

export const HASH1_GLSL = `float hash1(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}
`;

export const NOISE_GLSL =
	HASH_GLSL +
	`float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  return vnoise(p) * 0.55 + vnoise(p * 2.13 + 5.0) * 0.3
       + vnoise(p * 4.41 + 9.0) * 0.15;
}
`;

/** Hue/sat/value conversion, shared by the effects that reason in HSV. */
export const HSV_GLSL = `vec3 rgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0/3.0, 2.0/3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  return vec3(abs(q.z + (q.w - q.y) / (6.0*d + 1e-10)), d / (q.x + 1e-10), q.x);
}

vec3 hsv2rgb(vec3 c) {
  vec4 K = vec4(1.0, 2.0/3.0, 1.0/3.0, 3.0);
  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}
`;

export const HUE_ROTATE_GLSL = `vec3 hueRotate(vec3 c, float angle) {
  float rad = angle * 3.14159265 / 180.0;
  float cosA = cos(rad);
  float sinA = sin(rad);
  vec3 k = vec3(0.57735026919);
  return c * cosA + cross(k, c) * sinA + k * dot(k, c) * (1.0 - cosA);
}
`;

export interface PrePassDef {
	fragment: string;
	/** Use LINEAR texture filtering for this pass (smoother sampling). */
	linearFilter?: boolean;
	/** Keep this pass's output as private full-res history and hand it back as
	 * u_feedback next frame, so an effect can carry state apart from the main pass's own feedback. */
	feedback?: boolean;
	/** Halve the input down a mip pyramid, then run this fragment once per level on
	 * the way back up: u_texture is the coarser result (sample it with upsampleTent),
	 * u_level this level's downsample, u_texel the coarser level's texel size. */
	pyramid?: boolean;
	/** Skip this pre-pass for the current frame's values (leaving the chain input untouched). */
	skip?: (values: Record<string, number | string>) => boolean;
}

/** 13-tap downsample for mip pyramids (the Call of Duty bloom filter): wide enough
 * that halving doesn't alias, so bright pixels don't flicker as they move. */
export const PYRAMID_DOWN_FRAG =
	H +
	`uniform vec2 u_texel;
void main() {
  vec2 t = u_texel;
  vec3 a = texture(u_texture, v_uv + t * vec2(-2.0, -2.0)).rgb;
  vec3 b = texture(u_texture, v_uv + t * vec2( 0.0, -2.0)).rgb;
  vec3 c = texture(u_texture, v_uv + t * vec2( 2.0, -2.0)).rgb;
  vec3 d = texture(u_texture, v_uv + t * vec2(-2.0,  0.0)).rgb;
  vec3 e = texture(u_texture, v_uv).rgb;
  vec3 f = texture(u_texture, v_uv + t * vec2( 2.0,  0.0)).rgb;
  vec3 g = texture(u_texture, v_uv + t * vec2(-2.0,  2.0)).rgb;
  vec3 h = texture(u_texture, v_uv + t * vec2( 0.0,  2.0)).rgb;
  vec3 i = texture(u_texture, v_uv + t * vec2( 2.0,  2.0)).rgb;
  vec3 j = texture(u_texture, v_uv + t * vec2(-1.0, -1.0)).rgb;
  vec3 k = texture(u_texture, v_uv + t * vec2( 1.0, -1.0)).rgb;
  vec3 l = texture(u_texture, v_uv + t * vec2(-1.0,  1.0)).rgb;
  vec3 m = texture(u_texture, v_uv + t * vec2( 1.0,  1.0)).rgb;
  vec3 sum = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625
    + (j + k + l + m) * 0.125;
  outColor = vec4(sum, 1.0);
}`;

export const UPSAMPLE_TENT_GLSL = `vec3 upsampleTent(sampler2D t, vec2 uv, vec2 texel) {
  vec3 s = texture(t, uv).rgb * 4.0;
  s += (texture(t, uv + vec2(-texel.x, 0.0)).rgb + texture(t, uv + vec2(texel.x, 0.0)).rgb
    + texture(t, uv + vec2(0.0, -texel.y)).rgb + texture(t, uv + vec2(0.0, texel.y)).rgb) * 2.0;
  s += texture(t, uv - texel).rgb + texture(t, uv + texel).rgb
    + texture(t, uv + vec2(-texel.x, texel.y)).rgb + texture(t, uv + vec2(texel.x, -texel.y)).rgb;
  return s / 16.0;
}
`;

export interface EffectShaderDef {
	fragment: string;
	/** Pre-passes rendered before the main fragment (for multi-pass effects like bloom). */
	prePasses?: PrePassDef[];
	/** Sample the chain input with LINEAR filtering for the main pass (smooth warps like swirl). */
	linearFilter?: boolean;
	/** Allocate this effect's u_feedback history as half-float instead of RGBA8:
	 * simulations whose per-frame deltas fall below 8-bit quantization stall into
	 * flat blobs otherwise. */
	hdrFeedback?: boolean;
	/** This shader paints its own background over the whole frame (halftone's
	 * paper), so it can't preserve transparency. On a text layer it fills the frame. */
	opaqueOutput?: boolean;
	animated?: boolean;
	/** When true for the current values, skip the entire effect (pre-passes and main pass). */
	isNoop?: (values: Record<string, number | string>) => boolean;
	setUniforms: (
		gl: WebGL2RenderingContext,
		locs: Record<string, WebGLUniformLocation>,
		values: Record<string, number | string>,
	) => void;
}

export function setFloat(
	gl: WebGL2RenderingContext,
	locs: Record<string, WebGLUniformLocation>,
	name: string,
	value: number,
) {
	if (locs[name]) gl.uniform1f(locs[name], value);
}

export function setInt(
	gl: WebGL2RenderingContext,
	locs: Record<string, WebGLUniformLocation>,
	name: string,
	value: number,
) {
	if (locs[name]) gl.uniform1i(locs[name], value);
}

/** Parsed colors, keyed by the hex string. setUniforms runs every frame, so
 * without this each frame paid a regex, a parseInt and two array allocations per color. */
const colorVecs = new Map<string, Float32Array>();

export function colorVec(hex: string): Float32Array {
	let vec = colorVecs.get(hex);
	if (!vec) {
		vec = new Float32Array(hexToVec3(hex));
		// Dragging a color picker mints a key per step; don't grow forever.
		if (colorVecs.size > 256) colorVecs.clear();
		colorVecs.set(hex, vec);
	}
	return vec;
}

export function setColor(
	gl: WebGL2RenderingContext,
	locs: Record<string, WebGLUniformLocation>,
	name: string,
	hex: string,
) {
	if (locs[name]) gl.uniform3fv(locs[name], colorVec(hex));
}

/** Create a setUniforms that maps each key to a float uniform named u_{key}. */
export function floats(...keys: string[]): EffectShaderDef["setUniforms"] {
	return (gl, l, v) => {
		for (const key of keys) setFloat(gl, l, `u_${key}`, v[key] as number);
	};
}

/** Paired bilinear Gaussian offsets (fraction of spread) and normalized weights for
 * R=16, sigma=0.4*spread (17 taps total vs 33, zero runtime exp()). */
const GAUSS17_GLSL = `const float G_W0 = 0.0881774;
const float G_OFF[8] = float[8](
  0.0926061, 0.2160862, 0.3395789, 0.4630911,
  0.5866293, 0.7101997, 0.8338077, 0.9574584
);
const float G_W[8] = float[8](
  0.1660242, 0.1304472, 0.0845090, 0.0451403,
  0.0198794, 0.0072177, 0.0021604, 0.0005331
);
`;

/** Plain horizontal Gaussian (no threshold), Blur effect pass 1. */
export const BLUR_H_FRAG = `uniform float u_radius;
uniform vec2 u_resolution;
${GAUSS17_GLSL}void main() {
  if (u_radius <= 0.001) { outColor = texture(u_texture, v_uv); return; }
  // Pixel size from the effect frame, so blur width ignores pre-pass downsampling.
  float spreadX = (u_radius * 3.0) / u_resolution.x;
  vec4 sum = texture(u_texture, v_uv) * G_W0;
  for (int i = 0; i < 8; i++) {
    vec2 off = vec2(G_OFF[i] * spreadX, 0.0);
    sum += (texture(u_texture, v_uv + off) + texture(u_texture, v_uv - off)) * G_W[i];
  }
  outColor = sum;
}`;

export const GLOW_VBLUR_FRAG = `uniform float u_radius;
uniform vec2 u_resolution;
${GAUSS17_GLSL}void main() {
  if (u_radius <= 0.001) { outColor = texture(u_texture, v_uv); return; }
  float spreadY = (u_radius * 3.0) / u_resolution.y;
  vec4 bloom = texture(u_texture, v_uv) * G_W0;
  for (int i = 0; i < 8; i++) {
    vec2 off = vec2(0.0, G_OFF[i] * spreadY);
    bloom += (texture(u_texture, v_uv + off) + texture(u_texture, v_uv - off)) * G_W[i];
  }
  outColor = bloom;
}`;
