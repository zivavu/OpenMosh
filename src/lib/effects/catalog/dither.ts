import {
	H,
	LUMA_GLSL,
	NOISE_GLSL,
	formPasses,
	setFloat,
	setInt,
} from "../../gl/shader-lib";
import type { EffectShaderDef } from "../../gl/shader-lib";
import type { EffectDefinition } from "../types";

const PALETTES = ["ink", "handheld", "sunset", "terminal", "vapor", "picture"];
const PATTERNS = ["bayer", "grain", "lines", "diamond"];

export const definition: EffectDefinition = {
	id: "dither",
	name: "Dither",
	params: [
		{
			key: "amount",
			label: "Amount",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 1,
			moshMin: 0.4,
		},
		{
			key: "palette",
			label: "Palette",
			type: "select",
			defaultValue: "vapor",
			options: [
				{ label: "Ink", value: "ink" },
				{ label: "Handheld", value: "handheld" },
				{ label: "Sunset", value: "sunset" },
				{ label: "Terminal", value: "terminal" },
				{ label: "Vapor", value: "vapor" },
				{ label: "Picture", value: "picture" },
			],
		},
		{
			key: "pattern",
			label: "Pattern",
			type: "select",
			defaultValue: "bayer",
			options: [
				{ label: "Bayer", value: "bayer" },
				{ label: "Grain", value: "grain" },
				{ label: "Lines", value: "lines" },
				{ label: "Diamond", value: "diamond" },
			],
		},
		{
			key: "size",
			label: "Pixel Size",
			type: "range",
			min: 1,
			max: 12,
			step: 0.5,
			defaultValue: 3,
			moshMin: 2,
			moshMax: 6,
		},
		{
			key: "contrast",
			label: "Contrast",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.45,
		},
		{
			key: "corrupt",
			label: "Bad Sectors",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.2,
		},
		{
			key: "speed",
			label: "Speed",
			type: "range",
			min: 0,
			max: 8,
			step: 0.1,
			defaultValue: 2,
		},
	],
};

/** Four colours and a threshold pattern, with the features sharpened first so a face
 * still reads. Bad sectors come out in chunkier pixels or with the palette flipped. */
export const shader: EffectShaderDef = {
	prePasses: formPasses(5),
	linearFilter: true,
	animated: true,
	fragment:
		H +
		LUMA_GLSL +
		NOISE_GLSL +
		`uniform sampler2D u_original;
uniform vec2 u_resolution;
uniform float u_amount;
uniform float u_size;
uniform float u_contrast;
uniform float u_corrupt;
uniform int u_palette;
uniform int u_pattern;
const vec3 INKS[20] = vec3[20](
  vec3(0.07, 0.07, 0.10), vec3(0.07, 0.07, 0.10), vec3(0.94, 0.92, 0.86), vec3(0.94, 0.92, 0.86),
  vec3(0.06, 0.15, 0.10), vec3(0.19, 0.38, 0.22), vec3(0.54, 0.67, 0.16), vec3(0.80, 0.88, 0.42),
  vec3(0.13, 0.04, 0.24), vec3(0.72, 0.10, 0.36), vec3(1.00, 0.48, 0.24), vec3(1.00, 0.91, 0.64),
  vec3(0.01, 0.04, 0.02), vec3(0.02, 0.26, 0.10), vec3(0.12, 0.82, 0.34), vec3(0.84, 1.00, 0.82),
  vec3(0.08, 0.05, 0.26), vec3(0.46, 0.18, 0.86), vec3(1.00, 0.42, 0.76), vec3(0.62, 1.00, 0.96)
);
float bayer(ivec2 c) {
  int x = c.x & 7;
  int y = c.y & 7;
  int a = x ^ y;
  int r = ((a & 1) << 5) | ((y & 1) << 4) | ((a & 2) << 2) | ((y & 2) << 1) | ((a & 4) >> 1) | ((y & 4) >> 2);
  return (float(r) + 0.5) / 64.0;
}
float threshold(vec2 c) {
  if (u_pattern == 1) {
    // Neighbours taken off a white hash leave something close to blue noise.
    float n = hash(c) * 4.0 - hash(c + vec2(1.0, 0.0)) - hash(c - vec2(1.0, 0.0)) - hash(c + vec2(0.0, 1.0)) - hash(c - vec2(0.0, 1.0));
    return clamp(n * 0.21 + 0.5, 0.02, 0.98);
  }
  if (u_pattern == 2) return (mod(c.y, 4.0) + 0.5) / 4.0 * 0.86 + 0.07 + (mod(c.x, 2.0) - 0.5) * 0.12;
  if (u_pattern == 3) {
    vec2 d = abs(mod(c, 6.0) - 2.5);
    return clamp((d.x + d.y) / 5.0 * 0.9 + 0.05, 0.0, 1.0);
  }
  return bayer(ivec2(c));
}
void main() {
  vec4 src = texture(u_original, v_uv);
  vec2 p = v_uv * u_resolution;
  float tick = floor(u_time);
  vec2 sector = floor(p / vec2(96.0, 24.0));
  // Whole runs of a track go bad together, not single blocks.
  float bad = step(1.0 - u_corrupt * 0.6, vnoise(vec2(sector.x * 0.45 + tick * 3.7, sector.y * 11.3 + tick)));
  float kind = hash(vec2(sector.y, tick + 5.0));
  float size = u_size * (bad > 0.5 && kind < 0.6 ? 3.0 : 1.0);
  vec2 c = floor(p / size);
  vec2 at = (c + 0.5) * size / u_resolution;
  vec3 col = texture(u_original, at).rgb;
  float form = luma(texture(u_texture, at).rgb);
  float tone = luma(col);
  float crisp = tone + (tone - form) * 1.4;
  crisp = clamp((crisp - 0.5) * (1.0 + u_contrast * 1.4) + 0.5, 0.0, 1.0);
  float t = threshold(c);
  vec3 ink;
  if (u_palette == 5) {
    vec3 lift = clamp(((col + (crisp - tone)) - 0.5) * (1.0 + u_contrast) + 0.5, 0.0, 1.0);
    ink = floor(lift * 2.0 + t) / 2.0;
    if (bad > 0.5 && kind >= 0.6) ink = ink.brg;
  } else {
    int i = int(clamp(floor(crisp * 3.0 + t), 0.0, 3.0));
    if (u_palette == 0) i = crisp > t ? 3 : 0;
    if (bad > 0.5 && kind >= 0.6) i = 3 - i;
    ink = INKS[u_palette * 4 + i];
  }
  outColor = vec4(mix(src.rgb, ink, u_amount), src.a);
}`,
	setUniforms: (gl, l, v) => {
		setFloat(gl, l, "u_amount", v.amount as number);
		setFloat(gl, l, "u_size", v.size as number);
		setFloat(gl, l, "u_contrast", v.contrast as number);
		setFloat(gl, l, "u_corrupt", v.corrupt as number);
		setInt(
			gl,
			l,
			"u_palette",
			Math.max(0, PALETTES.indexOf(v.palette as string)),
		);
		setInt(
			gl,
			l,
			"u_pattern",
			Math.max(0, PATTERNS.indexOf(v.pattern as string)),
		);
	},
};
