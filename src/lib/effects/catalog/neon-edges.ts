import { H, floats } from "../../gl/shader-lib";
import type { EffectShaderDef } from "../../gl/shader-lib";
import type { EffectDefinition } from "../types";

export const definition: EffectDefinition = {
	id: "neon-edges",
	name: "Neon Edges",
	params: [
		{
			key: "strength",
			label: "Strength",
			type: "range",
			min: 0.1,
			max: 5.0,
			step: 0.1,
			defaultValue: 1.5,
		},
		{
			key: "glow",
			label: "Glow",
			type: "range",
			min: 0.0,
			max: 3.0,
			step: 0.05,
			defaultValue: 1.0,
		},
		{
			key: "bg",
			label: "Background",
			type: "range",
			min: 0.0,
			max: 1.0,
			step: 0.01,
			defaultValue: 0.05,
		},
	],
};

const PURE_HUE_GLSL = `vec3 pureHue(vec3 c) {
  float hi = max(c.r, max(c.g, c.b));
  float lo = min(c.r, min(c.g, c.b));
  float d = hi - lo;
  return d > 1e-5 ? (c - lo) / d : vec3(1.0, 0.0, 0.0);
}
`;

export const shader: EffectShaderDef = {
	prePasses: [
		{
			skip: (v) => (v.glow as number) <= 0.001,
			linearFilter: true,
			fragment:
				H +
				PURE_HUE_GLSL +
				`uniform vec2 u_resolution;
void main() {
  vec2 px = max(1.0 / u_resolution, 1.0 / vec2(textureSize(u_texture, 0))) * 3.0;
  vec3 acc = vec3(0.0);
  for (int x = -2; x <= 2; x++) {
    acc += pureHue(texture(u_texture, v_uv + vec2(float(x) * px.x, 0.0)).rgb);
  }
  outColor = vec4(acc * 0.2, 1.0);
}`,
		},
		{
			skip: (v) => (v.glow as number) <= 0.001,
			linearFilter: true,
			fragment:
				H +
				`uniform vec2 u_resolution;
void main() {
  vec2 px = max(1.0 / u_resolution, 1.0 / vec2(textureSize(u_texture, 0))) * 3.0;
  vec3 acc = vec3(0.0);
  for (int y = -2; y <= 2; y++) {
    acc += texture(u_texture, v_uv + vec2(0.0, float(y) * px.y)).rgb;
  }
  outColor = vec4(acc * 0.2, 1.0);
}`,
		},
	],
	fragment:
		H +
		PURE_HUE_GLSL +
		`uniform float u_strength;
uniform float u_glow;
uniform float u_bg;
uniform sampler2D u_original;
uniform vec2 u_resolution;
void main() {
  vec2 px = max(1.0 / u_resolution, 1.0 / vec2(textureSize(u_original, 0)));
  vec4 orig = texture(u_original, v_uv);

  // Sobel on luminance; linearFilter averages 2x2 taps in hardware.
  vec3 luma = vec3(0.299, 0.587, 0.114);
  vec2 S = px * 1.5;
  float tl = dot(texture(u_original, v_uv + vec2(-S.x, -S.y)).rgb, luma);
  float tm = dot(texture(u_original, v_uv + vec2( 0.0, -S.y)).rgb, luma);
  float tr = dot(texture(u_original, v_uv + vec2( S.x, -S.y)).rgb, luma);
  float ml = dot(texture(u_original, v_uv + vec2(-S.x,  0.0)).rgb, luma);
  float mr = dot(texture(u_original, v_uv + vec2( S.x,  0.0)).rgb, luma);
  float bl = dot(texture(u_original, v_uv + vec2(-S.x,  S.y)).rgb, luma);
  float bm = dot(texture(u_original, v_uv + vec2( 0.0,  S.y)).rgb, luma);
  float br = dot(texture(u_original, v_uv + vec2( S.x,  S.y)).rgb, luma);
  float gx = -tl - 2.0*ml - bl + tr + 2.0*mr + br;
  float gy = -tl - 2.0*tm - tr + bl + 2.0*bm + br;
  float edge = clamp(sqrt(gx*gx + gy*gy) * u_strength, 0.0, 1.0);

  vec3 neon = pureHue(orig.rgb);
  vec3 glowAccum = (u_glow > 0.001 && edge > 0.0001) ? texture(u_texture, v_uv).rgb : vec3(0.0);
  vec3 bg = orig.rgb * u_bg * (1.0 - edge);

  vec3 result = neon * edge + glowAccum * sqrt(edge) * u_glow * 0.4 + bg;
  outColor = vec4(clamp(result, 0.0, 1.0), orig.a);
}`,
	linearFilter: true,
	setUniforms: floats("strength", "glow", "bg"),
};
