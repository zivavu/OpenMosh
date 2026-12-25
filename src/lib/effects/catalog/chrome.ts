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

const METALS = ["silver", "gold", "oil", "rose"];

export const definition: EffectDefinition = {
	id: "chrome",
	name: "Liquid Chrome",
	params: [
		{
			key: "amount",
			label: "Amount",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.9,
			moshMin: 0.4,
		},
		{
			key: "metal",
			label: "Metal",
			type: "select",
			defaultValue: "silver",
			options: [
				{ label: "Silver", value: "silver" },
				{ label: "Gold", value: "gold" },
				{ label: "Oil slick", value: "oil" },
				{ label: "Rose", value: "rose" },
			],
		},
		{
			key: "relief",
			label: "Relief",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.5,
			moshMin: 0.2,
		},
		{
			key: "bands",
			label: "Reflections",
			type: "range",
			min: 0.5,
			max: 5,
			step: 0.1,
			defaultValue: 1.8,
			moshMax: 3.5,
		},
		{
			key: "ripple",
			label: "Ripple",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.25,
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

/** The picture's soft shapes taken as a height map and polished: a studio is reflected in
 * them, and the fine detail is laid back on top so eyes and mouth stay put. */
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
uniform float u_relief;
uniform float u_bands;
uniform float u_ripple;
uniform int u_metal;
float tone(vec2 uv) { return luma(texture(u_texture, uv).rgb); }
// One turn of a studio: dark floor, a rise to the softbox, a hard horizon, a dim ceiling.
float studio(float x) {
  x = fract(x);
  float rise = pow(smoothstep(0.0, 0.46, x), 1.7);
  float ceiling = mix(0.05, 0.75, smoothstep(0.52, 0.93, x)) * (1.0 - smoothstep(0.93, 1.0, x));
  return mix(rise, ceiling, smoothstep(0.47, 0.53, x));
}
void main() {
  vec4 src = texture(u_original, v_uv);
  vec2 px = 3.0 / u_resolution;
  float h = tone(v_uv);
  vec2 slope = vec2(tone(v_uv + vec2(px.x, 0.0)) - tone(v_uv - vec2(px.x, 0.0)),
                    tone(v_uv + vec2(0.0, px.y)) - tone(v_uv - vec2(0.0, px.y)));
  vec2 q = v_uv * u_resolution / 170.0;
  vec2 drift = vec2(u_time * 0.21, -u_time * 0.13);
  float w = vnoise(q + drift);
  vec2 swell = vec2(vnoise(q + drift + vec2(0.35, 0.0)) - w, vnoise(q + drift + vec2(0.0, 0.35)) - w);

  vec3 n = normalize(vec3(-slope * mix(2.0, 22.0, u_relief) - swell * u_ripple * 1.6, 1.0));
  vec2 r = 2.0 * n.z * n.xy;
  float x = h * u_bands + r.y * 0.42 + r.x * 0.2 + w * u_ripple * 0.5 + u_time * 0.04;
  float shine = studio(x);
  float rim = 1.0 - n.z;

  vec3 metal;
  if (u_metal == 1) {
    metal = mix(vec3(0.10, 0.03, 0.0), vec3(0.86, 0.50, 0.10), smoothstep(0.0, 0.55, shine));
    metal = mix(metal, vec3(1.0, 0.95, 0.74), smoothstep(0.5, 1.0, shine));
  } else if (u_metal == 2) {
    vec3 film = 0.5 + 0.5 * cos(6.28318 * (x * 0.55 + rim * 1.4 + vec3(0.0, 0.33, 0.62)));
    metal = mix(film * 0.55, mix(film, vec3(1.0), 0.45), shine) * (0.12 + 1.05 * shine);
  } else if (u_metal == 3) {
    metal = mix(vec3(0.10, 0.0, 0.09), vec3(0.93, 0.32, 0.52), smoothstep(0.0, 0.6, shine));
    metal = mix(metal, vec3(1.0, 0.92, 0.90), smoothstep(0.5, 1.0, shine));
  } else {
    metal = mix(vec3(0.02, 0.03, 0.06), vec3(0.58, 0.66, 0.78), smoothstep(0.0, 0.6, shine));
    metal = mix(metal, vec3(1.0), smoothstep(0.45, 1.0, shine));
  }
  float detail = clamp((luma(src.rgb) + 0.06) / (h + 0.06), 0.25, 1.7);
  metal = clamp(metal * mix(1.0, detail, 0.85), 0.0, 1.0);
  outColor = vec4(mix(src.rgb, metal, u_amount), src.a);
}`,
	setUniforms: (gl, l, v) => {
		setFloat(gl, l, "u_amount", v.amount as number);
		setFloat(gl, l, "u_relief", v.relief as number);
		setFloat(gl, l, "u_bands", v.bands as number);
		setFloat(gl, l, "u_ripple", v.ripple as number);
		setInt(gl, l, "u_metal", Math.max(0, METALS.indexOf(v.metal as string)));
	},
};
