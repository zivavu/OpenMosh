import {
	H,
	LUMA_GLSL,
	formPasses,
	setFloat,
	setInt,
} from "../../gl/shader-lib";
import type { EffectShaderDef } from "../../gl/shader-lib";
import type { EffectDefinition } from "../types";

const COLORS = ["acid", "dusk", "split", "mono"];

export const definition: EffectDefinition = {
	id: "moire",
	name: "Moiré",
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
			key: "colors",
			label: "Colors",
			type: "select",
			defaultValue: "acid",
			options: [
				{ label: "Acid", value: "acid" },
				{ label: "Dusk", value: "dusk" },
				{ label: "RGB", value: "split" },
				{ label: "Mono", value: "mono" },
			],
		},
		{
			key: "spacing",
			label: "Line Spacing",
			type: "range",
			min: 3,
			max: 24,
			step: 0.5,
			defaultValue: 8,
			moshMin: 5,
			moshMax: 14,
		},
		{
			key: "bend",
			label: "Bend",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.5,
			moshMin: 0.2,
		},
		{
			key: "spread",
			label: "Color Spread",
			type: "range",
			min: 0,
			max: 60,
			step: 0.5,
			defaultValue: 9,
			moshMax: 30,
		},
		{
			key: "angle",
			label: "Angle",
			type: "range",
			min: 0,
			max: 180,
			step: 1,
			defaultValue: 90,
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

/** Three sheets of ruled light, one per colour channel, each pushed out of step by the
 * picture. Where they cross at slightly different angles they beat against each other. */
export const shader: EffectShaderDef = {
	prePasses: formPasses(4),
	linearFilter: true,
	animated: true,
	fragment:
		H +
		LUMA_GLSL +
		`uniform sampler2D u_original;
uniform vec2 u_resolution;
uniform float u_amount;
uniform float u_spacing;
uniform float u_bend;
uniform float u_spread;
uniform float u_angle;
uniform int u_colors;
const vec3 BEAMS[12] = vec3[12](
  vec3(1.00, 0.04, 0.46), vec3(0.72, 1.00, 0.02), vec3(0.02, 0.30, 0.95),
  vec3(1.00, 0.36, 0.06), vec3(0.80, 0.04, 0.52), vec3(0.10, 0.28, 0.95),
  vec3(1.00, 0.10, 0.16), vec3(0.08, 0.95, 0.28), vec3(0.12, 0.22, 1.00),
  vec3(0.36, 0.36, 0.38), vec3(0.36, 0.36, 0.38), vec3(0.36, 0.36, 0.38)
);
float sheet(vec2 p, float angle, float push, float lit) {
  float a = radians(angle);
  float s = dot(p, vec2(cos(a), sin(a))) / u_spacing + push;
  float d = abs(fract(s) - 0.5) * 2.0;
  float aa = clamp(fwidth(s) * 1.5, 0.02, 1.0);
  float w = mix(0.03, 0.66, lit);
  return smoothstep(1.0 - w - aa, 1.0 - w + aa, d);
}
void main() {
  vec4 src = texture(u_original, v_uv);
  vec2 p = (v_uv - 0.5) * u_resolution;
  vec3 form = texture(u_texture, v_uv).rgb;
  vec3 crisp = clamp(src.rgb + (src.rgb - form) * 0.8, 0.0, 1.0);
  vec3 lit = smoothstep(vec3(0.03), vec3(0.97), crisp);
  // Each sheet bends by its own measure, so the colours part and meet as the tone changes.
  vec3 push = (form * 0.5 + luma(form) * 0.5) * vec3(0.72, 1.0, 1.3) * u_bend * 90.0 / u_spacing;
  float t = u_time * 0.4;
  vec3 light = vec3(
    sheet(p, u_angle - u_spread, push.r + t, lit.r),
    sheet(p, u_angle, push.g + 0.333, lit.g),
    sheet(p, u_angle + u_spread, push.b + 0.667 - t, lit.b));
  vec3 col = light.r * BEAMS[u_colors * 3] + light.g * BEAMS[u_colors * 3 + 1] + light.b * BEAMS[u_colors * 3 + 2];
  col = clamp(col * (0.6 + 0.7 * luma(src.rgb)), 0.0, 1.0);
  outColor = vec4(mix(src.rgb, col, u_amount), src.a);
}`,
	setUniforms: (gl, l, v) => {
		setFloat(gl, l, "u_amount", v.amount as number);
		setFloat(gl, l, "u_spacing", v.spacing as number);
		setFloat(gl, l, "u_bend", v.bend as number);
		setFloat(gl, l, "u_spread", v.spread as number);
		setFloat(gl, l, "u_angle", v.angle as number);
		setInt(gl, l, "u_colors", Math.max(0, COLORS.indexOf(v.colors as string)));
	},
};
