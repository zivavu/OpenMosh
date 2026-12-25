import { clockParams } from "../clock-params";
import { H, HASH_GLSL, LUMA_GLSL, setFloat, setInt } from "../../gl/shader-lib";
import type { EffectShaderDef } from "../../gl/shader-lib";
import type { EffectDefinition } from "../types";

const PALETTES = ["riot", "gallery", "night", "citrus"];

export const definition: EffectDefinition = {
	id: "patchwork",
	name: "Patchwork",
	params: [
		{
			key: "amount",
			label: "Amount",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.65,
		},
		{
			key: "palette",
			label: "Palette",
			type: "select",
			defaultValue: "riot",
			options: [
				{ label: "Riot", value: "riot" },
				{ label: "Gallery", value: "gallery" },
				{ label: "Night", value: "night" },
				{ label: "Citrus", value: "citrus" },
			],
		},
		{
			key: "cuts",
			label: "Cuts",
			type: "range",
			min: 1,
			max: 7,
			step: 1,
			defaultValue: 5,
			moshMin: 3,
		},
		{
			key: "gap",
			label: "Gap",
			type: "range",
			min: 0,
			max: 12,
			step: 0.5,
			defaultValue: 0,
			moshMax: 5,
		},
		{
			key: "seed",
			label: "Layout",
			type: "range",
			min: 0,
			max: 50,
			step: 1,
			defaultValue: 7,
		},
		...clockParams(
			"Cut Rate",
			{ min: 0, max: 12, step: 0.1, defaultValue: 0.5, moshMax: 3 },
			"cut",
		),
	],
};

/** A poster pasted up from prints of the same picture: it is cut into rectangles and each
 * one gets its own treatment, but nothing moves, so the face lines up across the seams. */
export const shader: EffectShaderDef = {
	animated: true,
	fragment:
		H +
		LUMA_GLSL +
		HASH_GLSL +
		`uniform vec2 u_resolution;
uniform float u_amount;
uniform float u_cuts;
uniform float u_gap;
uniform float u_seed;
uniform int u_palette;
// Dark, two accents and light, per palette.
const vec3 INKS[16] = vec3[16](
  vec3(0.09, 0.03, 0.20), vec3(1.00, 0.20, 0.36), vec3(0.13, 0.42, 1.00), vec3(1.00, 0.93, 0.80),
  vec3(0.08, 0.08, 0.09), vec3(0.90, 0.16, 0.12), vec3(0.97, 0.74, 0.12), vec3(0.95, 0.93, 0.88),
  vec3(0.02, 0.02, 0.09), vec3(0.42, 0.16, 1.00), vec3(0.05, 0.86, 0.78), vec3(0.88, 0.92, 1.00),
  vec3(0.04, 0.16, 0.13), vec3(1.00, 0.45, 0.08), vec3(0.72, 0.92, 0.10), vec3(1.00, 0.97, 0.84)
);
vec3 ink(int i) { return INKS[u_palette * 4 + i]; }
float dots(vec2 p, float size, float tone) {
  vec2 q = mat2(0.7071, 0.7071, -0.7071, 0.7071) * p / size;
  float r = length(fract(q) - 0.5);
  float aa = max(fwidth(q.x), 0.02);
  float want = sqrt(clamp(1.0 - tone, 0.0, 1.0)) * 0.74;
  return 1.0 - smoothstep(want - aa, want + aa, r);
}
void main() {
  vec4 src = texture(u_texture, v_uv);
  vec2 p = v_uv * u_resolution;
  float tick = floor(u_time);
  vec2 lo = vec2(0.0);
  vec2 hi = u_resolution;
  vec2 id = vec2(u_seed + 1.0, 3.0);
  for (int i = 0; i < 7; i++) {
    if (float(i) >= u_cuts) break;
    vec2 span = hi - lo;
    // One cut in the tree moves per tick, so a few patches reshuffle and the rest hold.
    float turn = floor((tick + hash(id * 1.3) * 5.0) / 5.0);
    float roll = hash(id + turn * 0.71);
    if (i > 2 && roll < 0.16) break;
    float at = mix(0.28, 0.72, hash(id * 2.1 + turn * 1.7));
    bool tall = span.y * mix(0.75, 1.3, hash(id * 3.7)) > span.x;
    float cut = tall ? lo.y + span.y * at : lo.x + span.x * at;
    bool past = (tall ? p.y : p.x) > cut;
    if (tall) { if (past) lo.y = cut; else hi.y = cut; }
    else { if (past) lo.x = cut; else hi.x = cut; }
    id = vec2(hash(id + (past ? 11.3 : 5.9)) * 91.0, id.y + (past ? 2.0 : 1.0) * float(i + 1));
  }
  vec2 inset = min(p - lo, hi - p);
  float turn = floor((tick + hash(id * 1.9) * 3.0) / 3.0);
  float pick = hash(id * 4.3 + turn * 2.9);
  float kind = floor(hash(id * 5.1 + turn * 1.1) * 8.0);
  float l = luma(src.rgb);
  float punch = smoothstep(0.08, 0.9, l);
  int accent = hash(id * 7.7 + turn) < 0.5 ? 1 : 2;
  vec3 c = src.rgb;
  if (pick < u_amount) {
    if (kind < 1.0) c = mix(ink(accent), ink(3), smoothstep(0.32, 0.36, l));
    else if (kind < 2.0) c = 1.0 - src.rgb;
    else if (kind < 3.0) c = mix(ink(3), ink(accent), dots(p, 9.0, punch));
    else if (kind < 4.0) c = mix(ink(0), ink(accent), punch) + ink(3) * smoothstep(0.7, 1.0, punch) * 0.5;
    else if (kind < 5.0) c = mix(ink(accent), ink(0), dots(p, 5.0, punch));
    else if (kind < 6.0) {
      float s = fract(p.y / 6.0);
      c = mix(ink(0), ink(3), step(abs(s - 0.5) * 2.0, punch));
    } else if (kind < 7.0) c = mix(ink(1), ink(2), punch) * (0.35 + 0.9 * punch);
    else c = vec3(punch * punch);
  }
  float seam = min(inset.x, inset.y);
  c = mix(ink(3), c, u_gap <= 0.0 ? 1.0 : smoothstep(u_gap * 0.5 - 0.5, u_gap * 0.5 + 0.5, seam));
  outColor = vec4(clamp(c, 0.0, 1.0), src.a);
}`,
	setUniforms: (gl, l, v) => {
		setFloat(gl, l, "u_amount", v.amount as number);
		setFloat(gl, l, "u_cuts", v.cuts as number);
		setFloat(gl, l, "u_gap", v.gap as number);
		setFloat(gl, l, "u_seed", v.seed as number);
		setInt(
			gl,
			l,
			"u_palette",
			Math.max(0, PALETTES.indexOf(v.palette as string)),
		);
	},
};
