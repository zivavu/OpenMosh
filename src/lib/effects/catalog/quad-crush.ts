import {
	H,
	HASH_GLSL,
	HUE_ROTATE_GLSL,
	LUMA_GLSL,
	floats,
	formPasses,
} from "../../gl/shader-lib";
import type { EffectShaderDef } from "../../gl/shader-lib";
import type { EffectDefinition } from "../types";

export const definition: EffectDefinition = {
	id: "quad-crush",
	name: "Quad Crush",
	params: [
		{
			key: "amount",
			label: "Amount",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.5,
		},
		{
			key: "size",
			label: "Largest Block",
			type: "range",
			min: 40,
			max: 240,
			step: 4,
			defaultValue: 120,
		},
		{
			key: "corrupt",
			label: "Corruption",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.3,
		},
		{
			key: "grid",
			label: "Grid",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.35,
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

/** A video codec starved of bits: calm areas collapse into big flat blocks, while eyes,
 * mouth and edges keep splitting until they are sharp. Some blocks come out corrupted. */
export const shader: EffectShaderDef = {
	prePasses: formPasses(1.5),
	linearFilter: true,
	animated: true,
	fragment:
		H +
		LUMA_GLSL +
		HASH_GLSL +
		HUE_ROTATE_GLSL +
		`uniform sampler2D u_original;
uniform vec2 u_resolution;
uniform float u_amount;
uniform float u_size;
uniform float u_corrupt;
uniform float u_grid;
void main() {
  vec4 src = texture(u_original, v_uv);
  vec2 p = v_uv * u_resolution;
  float side = u_size;
  float tolerance = u_amount * 0.62;
  vec3 mean = src.rgb;
  vec2 cell = vec2(0.0);
  float settled = 0.0;
  for (int level = 0; level < 5; level++) {
    cell = floor(p / side);
    vec3 lo = vec3(1.0);
    vec3 hi = vec3(0.0);
    mean = vec3(0.0);
    for (int k = 0; k < 9; k++) {
      vec2 o = vec2(float(k % 3), float(k / 3)) / 3.0 + 1.0 / 6.0;
      vec3 c = texture(u_texture, min((cell + o) * side / u_resolution, 1.0)).rgb;
      lo = min(lo, c);
      hi = max(hi, c);
      mean += c / 9.0;
    }
    vec3 range = hi - lo;
    // Small blocks are let off more easily, or everything would split to the bottom.
    float strict = 0.55 + 0.45 * hash(cell + float(level) * 17.0);
    if (max(range.r, max(range.g, range.b)) < tolerance * strict) { settled = 1.0; break; }
    side *= 0.5;
  }
  if (settled < 0.5) { outColor = src; return; }

  float tick = floor(u_time);
  vec2 seed = cell + side * 3.1;
  vec2 q = fract(p / side);
  vec3 block = mean;
  float roll = hash(seed + tick * 0.37);
  // Mostly the big ones: corrupted crumbs read as confetti.
  if (roll < u_corrupt * 0.55 * smoothstep(4.0, 34.0, side)) {
    float kind = hash(seed * 1.7 + tick * 0.91);
    vec2 slope = vec2(luma(texture(u_texture, (cell + vec2(0.9, 0.5)) * side / u_resolution).rgb)
                    - luma(texture(u_texture, (cell + vec2(0.1, 0.5)) * side / u_resolution).rgb), 0.0);
    if (kind < 0.3) block = hueRotate(mean, 90.0 + 180.0 * hash(seed + 4.0)) * 1.15;
    else if (kind < 0.5) block = 1.0 - mean.gbr;
    else if (kind < 0.78) {
      // A leftover transform coefficient: one cosine wave where the detail should be.
      float n = 1.0 + floor(hash(seed + 9.0) * 7.0);
      float wave = cos(3.14159265 * n * (hash(seed + 2.0) < 0.5 ? q.x : q.y));
      block = mean + (wave * 0.32 + slope.x) * vec3(1.0, 0.75, 1.1);
    } else block = mean.brg * 1.1;
  }
  float edge = min(min(q.x, 1.0 - q.x), min(q.y, 1.0 - q.y)) * side;
  float rule = 1.0 - smoothstep(0.5, 1.3, edge);
  block = mix(block, block * 0.45 + (luma(mean) < 0.25 ? 0.18 : 0.0), rule * u_grid);
  outColor = vec4(clamp(block, 0.0, 1.0), src.a);
}`,
	setUniforms: floats("amount", "size", "corrupt", "grid"),
};
