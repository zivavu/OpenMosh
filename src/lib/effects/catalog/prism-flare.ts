import { H, HASH_GLSL, LUMA_GLSL, floats } from "../../gl/shader-lib";
import type { EffectShaderDef } from "../../gl/shader-lib";
import type { EffectDefinition } from "../types";

export const definition: EffectDefinition = {
	id: "prism-flare",
	name: "Prism Flare",
	params: [
		{
			key: "amount",
			label: "Amount",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.6,
		},
		{
			key: "length",
			label: "Length",
			type: "range",
			min: 20,
			max: 500,
			step: 5,
			defaultValue: 220,
			moshMin: 80,
		},
		{
			key: "cutoff",
			label: "Cutoff",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.6,
			moshMin: 0.45,
			moshMax: 0.85,
		},
		{
			key: "angle",
			label: "Angle",
			type: "range",
			min: 0,
			max: 180,
			step: 1,
			defaultValue: 24,
		},
		{
			key: "rays",
			label: "Cross Rays",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.35,
		},
	],
};

const STREAKS = `uniform vec2 u_resolution;
uniform float u_length;
uniform float u_angle;
uniform float u_rays;
const int TAPS = 14;
// Red leaves the light first and violet last, as a wedge of glass bends them.
vec3 spectrum(float t) {
  return clamp(vec3(1.6 - abs(t - 0.12) * 5.0 + smoothstep(0.82, 1.0, t) * 0.7,
                    1.45 - abs(t - 0.42) * 4.6,
                    1.55 - abs(t - 0.76) * 4.4), 0.0, 1.0);
}
vec3 streak(vec2 dir, float reach, float jitter) {
  vec3 sum = vec3(0.0);
  vec2 stride = dir * reach / float(TAPS) / u_resolution;
  for (int i = 0; i < TAPS; i++) {
    float t = (float(i) + jitter) / float(TAPS);
    vec3 tint = spectrum(t) * (1.0 - t) * (1.0 - t * 0.4);
    vec2 off = stride * (float(i) + jitter);
    sum += (texture(u_texture, v_uv - off).rgb + texture(u_texture, v_uv + off).rgb) * tint;
  }
  return sum / float(TAPS);
}
void main() {
  float a = radians(u_angle);
  vec2 dir = vec2(cos(a), -sin(a));
  float jitter = hash(floor(v_uv * u_resolution));
  vec3 flare = streak(dir, u_length, jitter) * 9.0;
  if (u_rays > 0.0) flare += streak(vec2(-dir.y, dir.x), u_length * 0.6, jitter) * 7.0 * u_rays;
  outColor = vec4(flare, 1.0);
}`;

/** A prism held to the lens: every highlight throws a streak that splits into a spectrum
 * as it travels, with a fainter one crossing it. */
export const shader: EffectShaderDef = {
	prePasses: [
		{
			linearFilter: true,
			fragment:
				H +
				LUMA_GLSL +
				`uniform vec2 u_resolution;
uniform float u_cutoff;
void main() {
  vec2 s = 2.5 / u_resolution;
  vec3 c = texture(u_texture, v_uv).rgb * 0.36;
  c += (texture(u_texture, v_uv + s).rgb + texture(u_texture, v_uv - s).rgb
      + texture(u_texture, v_uv + vec2(s.x, -s.y)).rgb + texture(u_texture, v_uv - vec2(s.x, -s.y)).rgb) * 0.16;
  float l = max(luma(c), max(c.r, max(c.g, c.b)) * 0.85);
  // Only what outshines its surroundings, or a bright cheek would fog the whole frame.
  vec2 w = 20.0 / u_resolution;
  float around = (luma(texture(u_texture, v_uv + vec2(w.x, 0.0)).rgb) + luma(texture(u_texture, v_uv - vec2(w.x, 0.0)).rgb)
    + luma(texture(u_texture, v_uv + vec2(0.0, w.y)).rgb) + luma(texture(u_texture, v_uv - vec2(0.0, w.y)).rgb)) * 0.25;
  float over = smoothstep(u_cutoff * 0.8, u_cutoff * 0.8 + 0.3, l) * smoothstep(0.03, 0.22, l - around);
  outColor = vec4(c * over, over);
}`,
		},
		{ fragment: H + HASH_GLSL + STREAKS, linearFilter: true },
	],
	linearFilter: true,
	fragment:
		H +
		`uniform sampler2D u_original;
uniform float u_amount;
void main() {
  vec4 src = texture(u_original, v_uv);
  vec3 flare = texture(u_texture, v_uv).rgb;
  flare = 1.0 - exp(-flare * u_amount * 2.2);
  outColor = vec4(1.0 - (1.0 - src.rgb) * (1.0 - flare), src.a);
}`,
	setUniforms: floats("amount", "length", "cutoff", "angle", "rays"),
};
