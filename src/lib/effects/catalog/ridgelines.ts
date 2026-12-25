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

const INKS = ["white", "picture", "heat", "ice"];

export const definition: EffectDefinition = {
	id: "ridgelines",
	name: "Ridgelines",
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
			key: "ink",
			label: "Ink",
			type: "select",
			defaultValue: "white",
			options: [
				{ label: "White", value: "white" },
				{ label: "Picture", value: "picture" },
				{ label: "Heat", value: "heat" },
				{ label: "Ice", value: "ice" },
			],
		},
		{
			key: "spacing",
			label: "Row Spacing",
			type: "range",
			min: 5,
			max: 30,
			step: 0.5,
			defaultValue: 9,
			moshMax: 16,
		},
		{
			key: "height",
			label: "Height",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.55,
			moshMin: 0.25,
		},
		{
			key: "width",
			label: "Line Width",
			type: "range",
			min: 0.5,
			max: 4,
			step: 0.1,
			defaultValue: 1.3,
			moshMax: 2.5,
		},
		{
			key: "fill",
			label: "Picture Fill",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.12,
			moshMax: 0.5,
		},
		{
			key: "signal",
			label: "Signal",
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
			defaultValue: 0.8,
		},
	],
};

/** The pulsar plot: each row of the picture is a trace that climbs with its brightness and
 * hides the traces behind it. */
export const shader: EffectShaderDef = {
	prePasses: formPasses(2.6),
	linearFilter: true,
	animated: true,
	fragment:
		H +
		LUMA_GLSL +
		NOISE_GLSL +
		`uniform sampler2D u_original;
uniform vec2 u_resolution;
uniform float u_amount;
uniform float u_spacing;
uniform float u_height;
uniform float u_width;
uniform float u_fill;
uniform float u_signal;
uniform int u_ink;
const int ROWS = 9;
float reach() { return u_spacing * mix(0.0, 7.0, u_height); }
float climb(float x, float row) {
  float h = luma(texture(u_texture, vec2(x, (row + 0.5) * u_spacing) / u_resolution).rgb);
  return h * h * (1.6 - 0.6 * h);
}
float trace(float x, float row, float h) {
  float buzz = vnoise(vec2(x * 0.16 + u_time * 5.0, row * 7.3)) - 0.5;
  return (row + 0.5) * u_spacing - reach() * clamp(h + buzz * u_signal * (0.12 + 0.35 * h), 0.0, 1.0);
}
void main() {
  vec4 src = texture(u_original, v_uv);
  vec2 p = v_uv * u_resolution;
  float front = floor((p.y + reach()) / u_spacing + 0.5);
  float line = 0.0;
  float at = p.y;
  float under = 0.0;
  // From the nearest row back: the first trace above this pixel hides everything behind it.
  for (int i = 0; i < ROWS; i++) {
    float row = front - float(i);
    float h = climb(p.x, row);
    float y = trace(p.x, row, h);
    float slope = (h - climb(p.x + 1.0, row)) * reach();
    float d = (p.y - y) / sqrt(1.0 + slope * slope);
    float aa = max(u_resolution.y * abs(dFdy(v_uv.y)), 0.6);
    line = max(line, (1.0 - under) * (1.0 - smoothstep(u_width * 0.5, u_width * 0.5 + aa, abs(d))));
    if (d > 0.0) { at = (row + 0.5) * u_spacing; under = 1.0; break; }
  }
  vec3 lit = texture(u_texture, vec2(p.x, at) / u_resolution).rgb;
  float h = luma(lit);
  vec3 ink = vec3(0.96, 0.97, 1.0) * (0.35 + 0.75 * smoothstep(0.02, 0.5, h));
  if (u_ink == 1) ink = clamp(lit / max(max(lit.r, max(lit.g, lit.b)), 0.08), 0.0, 1.0) * (0.35 + 0.8 * smoothstep(0.0, 0.6, h));
  else if (u_ink == 2) {
    ink = mix(vec3(0.42, 0.0, 0.42), vec3(1.0, 0.16, 0.22), smoothstep(0.08, 0.38, h));
    ink = mix(ink, vec3(1.0, 0.86, 0.36), smoothstep(0.38, 0.8, h));
  } else if (u_ink == 3) {
    ink = mix(vec3(0.10, 0.16, 0.62), vec3(0.10, 0.78, 0.92), smoothstep(0.08, 0.42, h));
    ink = mix(ink, vec3(0.93, 1.0, 0.97), smoothstep(0.42, 0.85, h));
  }
  vec3 plot = mix(vec3(0.012, 0.012, 0.02) + src.rgb * u_fill, ink, line);
  outColor = vec4(mix(src.rgb, plot, u_amount), src.a);
}`,
	setUniforms: (gl, l, v) => {
		setFloat(gl, l, "u_amount", v.amount as number);
		setFloat(gl, l, "u_spacing", v.spacing as number);
		setFloat(gl, l, "u_height", v.height as number);
		setFloat(gl, l, "u_width", v.width as number);
		setFloat(gl, l, "u_fill", v.fill as number);
		setFloat(gl, l, "u_signal", v.signal as number);
		setInt(gl, l, "u_ink", Math.max(0, INKS.indexOf(v.ink as string)));
	},
};
