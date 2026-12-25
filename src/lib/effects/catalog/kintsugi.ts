import {
	H,
	LUMA_GLSL,
	NOISE_GLSL,
	setFloat,
	setInt,
} from "../../gl/shader-lib";
import type { EffectShaderDef } from "../../gl/shader-lib";
import type { EffectDefinition } from "../types";

const METALS = ["gold", "silver", "lava", "neon"];

export const definition: EffectDefinition = {
	id: "kintsugi",
	name: "Kintsugi",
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
			key: "metal",
			label: "Seams",
			type: "select",
			defaultValue: "gold",
			options: [
				{ label: "Gold", value: "gold" },
				{ label: "Silver", value: "silver" },
				{ label: "Lava", value: "lava" },
				{ label: "Neon", value: "neon" },
			],
		},
		{
			key: "size",
			label: "Shard Size",
			type: "range",
			min: 60,
			max: 500,
			step: 5,
			defaultValue: 210,
			moshMin: 120,
			moshMax: 340,
		},
		{
			key: "width",
			label: "Seam Width",
			type: "range",
			min: 1,
			max: 16,
			step: 0.5,
			defaultValue: 5,
			moshMax: 9,
		},
		{
			key: "hairlines",
			label: "Hairlines",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.45,
		},
		{
			key: "glaze",
			label: "Glaze",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.55,
		},
		{
			key: "seed",
			label: "Break",
			type: "range",
			min: 0,
			max: 50,
			step: 1,
			defaultValue: 4,
		},
		{
			key: "speed",
			label: "Shimmer",
			type: "range",
			min: 0,
			max: 3,
			step: 0.05,
			defaultValue: 0.6,
		},
	],
};

/** The break, worked out at half size since it's all smooth: distance to the nearest crack
 * in shards, a shade per shard, the hairline web and where hairlines may run. */
const CRACKS = `uniform vec2 u_resolution;
uniform float u_size;
uniform float u_seed;
vec2 site(vec2 c) {
  vec3 h = fract(vec3(c.xyx + u_seed * 7.1) * vec3(0.1031, 0.1030, 0.0973));
  h += dot(h, h.yzx + 33.33);
  return c + 0.12 + 0.76 * fract((h.xx + h.yz) * h.zy);
}
// Distance to the nearest crack in cells, and which shard this is.
vec3 shatter(vec2 p) {
  vec2 c = floor(p);
  vec2 home = c;
  vec2 best = vec2(9.0);
  float d = 99.0;
  for (int i = 0; i < 9; i++) {
    vec2 at = c + vec2(float(i % 3), float(i / 3)) - 1.0;
    vec2 to = site(at) - p;
    float l = dot(to, to);
    if (l < d) { d = l; best = to; home = at; }
  }
  float edge = 9.0;
  for (int i = 0; i < 25; i++) {
    vec2 to = site(home + vec2(float(i % 5), float(i / 5)) - 2.0) - p;
    vec2 gap = to - best;
    if (dot(gap, gap) > 1e-4) edge = min(edge, dot(0.5 * (to + best), normalize(gap)));
  }
  return vec3(edge, home);
}
void main() {
  vec2 p = v_uv * u_resolution;
  vec2 jag = vec2(fbm(p / 46.0 + u_seed), fbm(p / 46.0 + 57.0 + u_seed)) - 0.5;
  vec2 q = p / u_size + jag * 0.34 + jag.yx * 0.1;
  vec3 crack = shatter(q);
  float web = abs(vnoise(q * 5.5 + 13.0) - vnoise(q * 5.5 + 71.0));
  float near = smoothstep(0.42, 0.0, crack.x + (vnoise(q * 1.6 + 5.0) - 0.5) * 0.5);
  outColor = vec4(crack.x, hash(crack.yz + 3.0), web, near);
}`;

/** Broken porcelain mended with metal: the picture is glazed like china, cracked into
 * shards, and the cracks are filled with a raised, lit seam. */
export const shader: EffectShaderDef = {
	prePasses: [{ fragment: H + NOISE_GLSL + CRACKS }],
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
uniform float u_width;
uniform float u_hairlines;
uniform float u_glaze;
uniform int u_metal;
void main() {
  vec4 src = texture(u_original, v_uv);
  vec2 p = v_uv * u_resolution;
  vec4 crack = texture(u_texture, v_uv);
  float d = crack.x * u_size;
  float reach = u_width * 0.5 * (0.55 + 0.9 * vnoise(p / 34.0 + 9.0));

  // Glaze: chalky whites, cool shadows, each shard fired a little differently.
  float l = luma(src.rgb);
  float shard = crack.y - 0.5;
  vec3 china = mix(vec3(0.10, 0.13, 0.22), vec3(0.98, 0.965, 0.93), smoothstep(0.02, 0.88, l));
  china = mix(china, src.rgb, 0.38);
  vec3 col = mix(src.rgb, china, u_glaze) * (1.0 + shard * 0.22);
  // Broken edges fall away into shadow next to the seam.
  col *= 1.0 - 0.45 * exp(-max(d - reach, 0.0) / 5.0);

  float hair = (1.0 - smoothstep(0.012, 0.035, crack.z)) * crack.w * u_hairlines;

  float t = clamp(d / max(reach, 0.01), 0.0, 1.0);
  float seam = 1.0 - smoothstep(reach - 0.6, reach + 0.6, d);
  float dome = sqrt(max(1.0 - t * t, 0.0));
  float grit = vnoise(p / 5.0) * 0.5 + vnoise(p / 19.0) * 0.5;
  float glint = pow(0.5 + 0.5 * sin(p.x * 0.021 + p.y * 0.034 + grit * 5.0 + u_time * 1.6), 5.0);
  float lit = clamp(dome * 0.62 + grit * 0.38 + glint * 0.55, 0.0, 1.5);
  vec3 low = vec3(0.34, 0.16, 0.02);
  vec3 mid = vec3(0.93, 0.62, 0.16);
  vec3 top = vec3(1.0, 0.95, 0.72);
  if (u_metal == 1) { low = vec3(0.16, 0.18, 0.23); mid = vec3(0.68, 0.72, 0.79); top = vec3(1.0); }
  else if (u_metal == 2) { low = vec3(0.45, 0.02, 0.0); mid = vec3(1.0, 0.30, 0.02); top = vec3(1.0, 0.92, 0.45); }
  else if (u_metal == 3) { low = vec3(0.35, 0.0, 0.55); mid = vec3(1.0, 0.10, 0.70); top = vec3(0.75, 1.0, 1.0); }
  vec3 metal = mix(low, mid, smoothstep(0.1, 0.65, lit));
  metal = mix(metal, top, smoothstep(0.65, 1.2, lit));
  // Hot seams spill light onto the shards.
  if (u_metal >= 2) col += mid * exp(-max(d - reach, 0.0) / (u_width * 2.2)) * 0.6;
  col = mix(col, u_metal >= 2 ? mid : mid * 0.72, hair);
  col = mix(col, metal, seam);
  outColor = vec4(mix(src.rgb, clamp(col, 0.0, 1.0), u_amount), src.a);
}`,
	setUniforms: (gl, l, v) => {
		setFloat(gl, l, "u_amount", v.amount as number);
		setFloat(gl, l, "u_size", v.size as number);
		setFloat(gl, l, "u_width", v.width as number);
		setFloat(gl, l, "u_hairlines", v.hairlines as number);
		setFloat(gl, l, "u_glaze", v.glaze as number);
		setFloat(gl, l, "u_seed", v.seed as number);
		setInt(gl, l, "u_metal", Math.max(0, METALS.indexOf(v.metal as string)));
	},
};
