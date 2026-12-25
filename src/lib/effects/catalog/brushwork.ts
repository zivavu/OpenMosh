import { H, LUMA_GLSL, NOISE_GLSL, floats } from "../../gl/shader-lib";
import type { PrePassDef } from "../../gl/shader-lib";
import type { EffectShaderDef } from "../../gl/shader-lib";
import type { EffectDefinition } from "../types";

export const definition: EffectDefinition = {
	id: "brushwork",
	name: "Brushwork",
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
			key: "length",
			label: "Stroke Length",
			type: "range",
			min: 4,
			max: 48,
			step: 1,
			defaultValue: 26,
			moshMin: 12,
		},
		{
			key: "bristle",
			label: "Bristles",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.55,
		},
		{
			key: "vivid",
			label: "Vivid",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.45,
		},
		{
			key: "hue",
			label: "Hue Drift",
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
			max: 3,
			step: 0.05,
			defaultValue: 0.6,
		},
	],
};

/** How the picture's edges run at each spot, as a structure tensor packed into 0..1. */
const TENSOR = `uniform vec2 u_resolution;
void main() {
  vec2 s = 1.5 / u_resolution;
  vec3 l = texture(u_texture, v_uv - vec2(s.x, 0.0)).rgb;
  vec3 r = texture(u_texture, v_uv + vec2(s.x, 0.0)).rgb;
  vec3 t = texture(u_texture, v_uv - vec2(0.0, s.y)).rgb;
  vec3 b = texture(u_texture, v_uv + vec2(0.0, s.y)).rgb;
  vec3 gx = r - l;
  vec3 gy = b - t;
  // Square-rooted scale, so faint skin gradients survive 8 bits where there is no half float.
  vec3 j = vec3(dot(gx, gx), dot(gy, gy), dot(gx, gy));
  float m = max(j.x + j.y, 1e-6);
  outColor = vec4(j.xy / m * sqrt(m) * 0.5, j.z / m * sqrt(m) * 0.5 + 0.5, 1.0);
}`;

const spread = (axis: "x" | "y"): PrePassDef => ({
	linearFilter: true,
	fragment:
		H +
		NOISE_GLSL +
		`uniform vec2 u_resolution;
uniform float u_length;
void main() {
  vec4 sum = vec4(0.0);
  float total = 0.0;
  for (int i = -4; i <= 4; i++) {
    float w = exp(-float(i * i) / 6.5);
    vec2 at = v_uv;
    at.${axis} += float(i) * 3.6 / u_resolution.${axis};
    sum += texture(u_texture, at) * w;
    total += w;
  }
  // Coarser bristles on longer strokes: finer than a stride they break into beads.
  vec2 comb = u_resolution * min(0.55, 1.05 / (u_length / 8.0));
  outColor = vec4(sum.xyz / total, ${axis === "y" ? "vnoise(v_uv * comb)" : "1.0"});
}`,
});

/** Paint combed along the picture's own contours: each pixel averages the colours up and
 * down the stroke it lies on, and bristles catch the light across it. */
export const shader: EffectShaderDef = {
	prePasses: [
		{ fragment: H + TENSOR, linearFilter: true },
		spread("x"),
		spread("y"),
	],
	linearFilter: true,
	animated: true,
	fragment:
		H +
		LUMA_GLSL +
		`uniform sampler2D u_original;
uniform vec2 u_resolution;
uniform float u_amount;
uniform float u_length;
uniform float u_bristle;
uniform float u_vivid;
uniform float u_hue;
const int STEPS = 8;
// The stroke's direction out of a field sample: the tensor's minor axis, by half angles.
vec2 along(vec3 field) {
  vec3 j = field - vec3(0.0, 0.0, 0.5);
  // Where nothing pulls, strokes fall into a loose diagonal instead of spinning.
  j += vec3(0.004, 0.004, 0.0035);
  vec2 twice = normalize(vec2(j.x - j.y, 2.0 * j.z) + 1e-7);
  return vec2(twice.y < 0.0 ? 1.0 : -1.0, 1.0) * sqrt(max(0.5 + 0.5 * vec2(-twice.x, twice.x), 0.0));
}
void main() {
  vec4 src = texture(u_original, v_uv);
  vec2 px = 1.0 / u_resolution;
  float stride = u_length / float(STEPS);
  vec4 field = texture(u_texture, v_uv);
  vec2 start = along(field.xyz);
  vec3 paint = src.rgb;
  float hair = field.w;
  float total = 1.0;
  for (int side = 0; side < 2; side++) {
    vec2 dir = side == 0 ? start : -start;
    vec2 at = v_uv;
    for (int i = 1; i <= STEPS; i++) {
      at += dir * stride * px;
      float w = 1.0 - float(i) / float(STEPS + 1) * 0.75;
      paint += texture(u_original, at).rgb * w;
      vec4 here = texture(u_texture, at);
      hair += here.w * w;
      total += w;
      vec2 next = along(here.xyz);
      dir = dot(next, dir) < 0.0 ? -next : next;
    }
  }
  paint /= total;
  hair = clamp((hair / total - 0.5) * 3.2, -1.0, 1.0);

  float body = luma(paint);
  float turn = (hair * 0.5 + body * 1.4 + u_time * 0.12) * 6.28318;
  vec3 drift = vec3(cos(turn), cos(turn - 2.094), cos(turn + 2.094));
  paint = body + (paint - body) * (1.0 + u_vivid * 1.9);
  paint += drift * u_hue * 0.42 * (0.35 + body);
  paint = mix(paint, smoothstep(0.0, 1.0, paint), u_vivid);
  paint *= 1.0 + hair * u_bristle * 0.75;
  paint += pow(max(hair, 0.0), 3.0) * u_bristle * 0.3 * body;
  outColor = vec4(mix(src.rgb, clamp(paint, 0.0, 1.0), u_amount), src.a);
}`,
	setUniforms: floats("amount", "length", "bristle", "vivid", "hue"),
};
