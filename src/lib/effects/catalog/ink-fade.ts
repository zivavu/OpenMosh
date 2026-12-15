import {
	BLUR_H_FRAG,
	GLOW_VBLUR_FRAG,
	H,
	NOISE_GLSL,
	setColor,
	setFloat,
} from "../../gl/shader-lib";
import type { EffectShaderDef } from "../../gl/shader-lib";
import type { EffectDefinition } from "../types";

export const definition: EffectDefinition = {
	id: "ink-fade",
	name: "Ink Fade",
	hint: "Fades the picture out from its edges along a ragged ink line. Tone and Color pick which parts give way first.",
	moshable: false,
	neverRolled: true,
	rateParam: "flow",
	restsAtZeroRate: true,
	params: [
		{
			key: "amount",
			label: "Amount",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.35,
		},
		{
			key: "softness",
			label: "Softness",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.35,
		},
		{
			key: "reach",
			label: "Reach",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.3,
		},
		{
			key: "tone",
			label: "Tone",
			type: "range",
			min: -1,
			max: 1,
			step: 0.01,
			defaultValue: -0.5,
		},
		{
			key: "color",
			label: "Color",
			type: "color",
			defaultValue: "#000000",
		},
		{
			key: "colorPull",
			label: "Color pull",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0,
		},
		{
			key: "detail",
			label: "Detail",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.5,
		},
		{
			key: "grain",
			label: "Grain",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.5,
		},
		{
			key: "stain",
			label: "Stain",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.3,
		},
		{
			key: "flow",
			label: "Flow",
			type: "range",
			min: 0,
			max: 2,
			step: 0.01,
			defaultValue: 0,
		},
	],
};

/** The picture blurred into regions, so the fade follows areas rather than pixel noise. */
const REGIONS = [
	{ fragment: H + BLUR_H_FRAG, linearFilter: true },
	{ fragment: H + GLOW_VBLUR_FRAG, linearFilter: true },
];

export const shader: EffectShaderDef = {
	prePasses: REGIONS,
	animated: true,
	isNoop: (v) => (v.amount as number) <= 0.0001,
	fragment:
		H +
		NOISE_GLSL +
		`uniform sampler2D u_original;
uniform vec2 u_resolution;
uniform float u_mediaFill;
uniform float u_amount;
uniform float u_softness;
uniform float u_reach;
uniform float u_tone;
uniform vec3 u_color;
uniform float u_colorPull;
uniform float u_grain;
uniform float u_stain;
void main() {
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  vec2 P = vec2(v_uv.x * aspect, v_uv.y);
  float t = u_time * 0.15;
  vec2 q = P * 2.2;
  vec2 warp = vec2(fbm(q + vec2(t, 0.0)), fbm(q + 31.7 - vec2(0.0, t))) - 0.5;

  // 0 in the middle, 1 at the media's sides (not the bleed margin's), past 1 in the corners.
  vec2 d = abs(v_uv + warp * 0.08 * u_grain - 0.5) * 2.0 / u_mediaFill;
  vec2 d2 = d * d;
  vec2 d6 = d2 * d2 * d2;
  float edge = pow(d6.x + d6.y, 1.0 / 6.0);

  vec3 region = texture(u_texture, v_uv).rgb;
  float lum = dot(region, vec3(0.299, 0.587, 0.114));
  float near = 1.0 - smoothstep(0.08, 0.55, distance(region, u_color));
  // Positive gives way sooner: dark parts for a negative tone, bright for a positive one.
  float content = u_tone * (lum * 2.0 - 1.0) + u_colorPull * near * 1.5;
  // The picture always steers the ink near the edges; Reach lets it steer deep inside.
  float steer = mix(smoothstep(0.3, 1.0, edge), 1.0, u_reach);
  float ragged = (fbm(P * 9.0 + t * 0.6) - 0.5) * 0.18 + (vnoise(P * 40.0) - 0.5) * 0.04;
  float score = edge + content * 0.6 * steer + ragged * u_grain;

  float threshold = mix(1.5, -0.8, u_amount);
  float width = mix(1.5 / u_resolution.y, 0.6, u_softness * u_softness);
  float cover = smoothstep(threshold - width, threshold, score);
  // The ends of the slider are exact: none of it at 0, all of it at 1.
  cover *= smoothstep(0.0, 0.04, u_amount);
  cover = max(cover, smoothstep(0.96, 1.0, u_amount));

  // A wet rim on the side that stays, darkened toward the picture's own colour.
  float rim = exp(-max(threshold - score, 0.0) / 0.04) * (1.0 - cover);
  vec4 c = texture(u_original, v_uv + warp * rim * 0.015 * u_grain);
  vec3 col = c.rgb;
  float rimStain = rim * u_stain;
  if (rimStain > 0.0001) {
    vec3 ink = mix(vec3(0.02, 0.02, 0.035), region * 0.2, 0.6);
    float paper = 0.7 + 0.3 * vnoise(P * 120.0);
    col = mix(col, ink, clamp(rimStain * 0.9 * paper, 0.0, 0.9));
  }
  outColor = vec4(col, c.a * (1.0 - cover));
}`,
	setUniforms: (gl, l, v) => {
		setFloat(gl, l, "u_radius", 14 - 12 * (v.detail as number));
		setFloat(gl, l, "u_amount", v.amount as number);
		setFloat(gl, l, "u_softness", v.softness as number);
		setFloat(gl, l, "u_reach", v.reach as number);
		setFloat(gl, l, "u_tone", v.tone as number);
		setColor(gl, l, "u_color", v.color as string);
		setFloat(gl, l, "u_colorPull", v.colorPull as number);
		setFloat(gl, l, "u_grain", v.grain as number);
		setFloat(gl, l, "u_stain", v.stain as number);
	},
};
