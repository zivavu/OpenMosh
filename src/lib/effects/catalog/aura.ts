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

const PALETTES = ["acid", "ember", "lagoon", "candy", "ultraviolet"];

export const definition: EffectDefinition = {
	id: "aura",
	name: "Aura",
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
			key: "palette",
			label: "Palette",
			type: "select",
			defaultValue: "acid",
			options: [
				{ label: "Acid", value: "acid" },
				{ label: "Ember", value: "ember" },
				{ label: "Lagoon", value: "lagoon" },
				{ label: "Candy", value: "candy" },
				{ label: "Ultraviolet", value: "ultraviolet" },
			],
		},
		{
			key: "detail",
			label: "Detail",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.6,
			moshMin: 0.3,
		},
		{
			key: "cycle",
			label: "Color Turns",
			type: "range",
			min: 0.5,
			max: 3,
			step: 0.05,
			defaultValue: 1,
			moshMax: 2,
		},
		{
			key: "drift",
			label: "Drift",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.35,
		},
		{
			key: "grain",
			label: "Grain",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.4,
		},
		{
			key: "speed",
			label: "Speed",
			type: "range",
			min: 0,
			max: 3,
			step: 0.05,
			defaultValue: 0.5,
		},
	],
};

/** An aura photograph: big soft shapes glow in a five-stop gradient with airbrushed grain,
 * and the sharp picture is pressed back in as light and shade. */
export const shader: EffectShaderDef = {
	prePasses: formPasses(13),
	linearFilter: true,
	animated: true,
	fragment:
		H +
		LUMA_GLSL +
		NOISE_GLSL +
		`uniform sampler2D u_original;
uniform vec2 u_resolution;
uniform float u_amount;
uniform float u_detail;
uniform float u_cycle;
uniform float u_drift;
uniform float u_grain;
uniform int u_palette;
const vec3 STOPS[25] = vec3[25](
  vec3(0.05, 0.02, 0.22), vec3(0.42, 0.05, 0.85), vec3(1.00, 0.18, 0.42), vec3(1.00, 0.72, 0.10), vec3(0.86, 1.00, 0.42),
  vec3(0.07, 0.01, 0.05), vec3(0.48, 0.02, 0.10), vec3(0.96, 0.22, 0.05), vec3(1.00, 0.60, 0.22), vec3(1.00, 0.93, 0.76),
  vec3(0.01, 0.05, 0.16), vec3(0.00, 0.26, 0.52), vec3(0.00, 0.68, 0.66), vec3(0.55, 0.96, 0.62), vec3(0.97, 1.00, 0.84),
  vec3(0.20, 0.10, 0.52), vec3(0.58, 0.34, 0.96), vec3(1.00, 0.48, 0.74), vec3(1.00, 0.74, 0.62), vec3(0.98, 0.97, 0.86),
  vec3(0.02, 0.00, 0.10), vec3(0.16, 0.05, 0.62), vec3(0.24, 0.32, 1.00), vec3(0.80, 0.40, 1.00), vec3(1.00, 0.86, 1.00)
);
vec3 ramp(float x) {
  // There and back past the last stop, so extra turns never jump.
  x = abs(mod(x + 1.0, 2.0) - 1.0) * 4.0;
  int i = int(min(floor(x), 3.0));
  float f = x - float(i);
  return mix(STOPS[u_palette * 5 + i], STOPS[u_palette * 5 + i + 1], f * f * (3.0 - 2.0 * f));
}
void main() {
  vec4 src = texture(u_original, v_uv);
  vec2 p = v_uv * u_resolution;
  float soft = luma(texture(u_texture, v_uv).rgb);
  float haze = fbm(p / 260.0 + vec2(u_time * 0.12, -u_time * 0.08)) - 0.5;
  float speck = hash(floor(p * 1.1) + 0.5) - 0.5;
  float x = clamp((soft - 0.08) * 1.25, 0.0, 1.0) * u_cycle + haze * u_drift + speck * u_grain * 0.22;
  vec3 glow = ramp(max(x, 0.0));
  float press = (luma(src.rgb) + 0.05) / (soft + 0.05);
  glow = clamp(glow * mix(1.0, clamp(press, 0.12, 1.55), u_detail), 0.0, 1.0);
  outColor = vec4(mix(src.rgb, glow, u_amount), src.a);
}`,
	setUniforms: (gl, l, v) => {
		setFloat(gl, l, "u_amount", v.amount as number);
		setFloat(gl, l, "u_detail", v.detail as number);
		setFloat(gl, l, "u_cycle", v.cycle as number);
		setFloat(gl, l, "u_drift", v.drift as number);
		setFloat(gl, l, "u_grain", v.grain as number);
		setInt(
			gl,
			l,
			"u_palette",
			Math.max(0, PALETTES.indexOf(v.palette as string)),
		);
	},
};
