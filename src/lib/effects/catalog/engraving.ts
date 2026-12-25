import {
	H,
	LUMA_GLSL,
	formPasses,
	setFloat,
	setInt,
} from "../../gl/shader-lib";
import type { EffectShaderDef } from "../../gl/shader-lib";
import type { EffectDefinition } from "../types";

const INKS = ["etching", "banknote", "blueprint", "neon", "picture"];

export const definition: EffectDefinition = {
	id: "engraving",
	name: "Engraving",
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
			defaultValue: "etching",
			options: [
				{ label: "Etching", value: "etching" },
				{ label: "Banknote", value: "banknote" },
				{ label: "Blueprint", value: "blueprint" },
				{ label: "Neon", value: "neon" },
				{ label: "Picture", value: "picture" },
			],
		},
		{
			key: "spacing",
			label: "Line Spacing",
			type: "range",
			min: 4,
			max: 20,
			step: 0.5,
			defaultValue: 7,
			moshMax: 12,
		},
		{
			key: "wrap",
			label: "Wrap",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.5,
		},
		{
			key: "angle",
			label: "Angle",
			type: "range",
			min: 0,
			max: 180,
			step: 1,
			defaultValue: 28,
		},
		{
			key: "hatch",
			label: "Cross-hatch",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.6,
		},
	],
};

/** Copperplate: ruled lines swell with the darkness under them and ride up and down the
 * picture's soft shapes, so they curve around a cheek the way an engraver's burin does. */
export const shader: EffectShaderDef = {
	prePasses: formPasses(6.5),
	linearFilter: true,
	fragment:
		H +
		LUMA_GLSL +
		`uniform sampler2D u_original;
uniform vec2 u_resolution;
uniform float u_amount;
uniform float u_spacing;
uniform float u_wrap;
uniform float u_angle;
uniform float u_hatch;
uniform int u_ink;
float ruled(vec2 p, float angle, float bend, float weight) {
  float s = dot(p, vec2(-sin(angle), cos(angle))) / u_spacing + bend;
  float d = abs(fract(s) - 0.5) * 2.0;
  float aa = clamp(fwidth(s) * 1.6, 0.02, 1.0);
  return weight <= 0.0 ? 0.0 : smoothstep(1.0 - weight - aa, 1.0 - weight + aa, d);
}
void main() {
  vec4 src = texture(u_original, v_uv);
  vec2 p = v_uv * u_resolution;
  float form = luma(texture(u_texture, v_uv).rgb);
  // Local contrast pushed up, so lashes and lips survive being drawn in lines.
  float tone = clamp(luma(src.rgb) + (luma(src.rgb) - form) * 0.9, 0.0, 1.0);
  float dark = 1.0 - smoothstep(0.04, 0.94, tone);
  float bend = form * u_wrap * 90.0 / u_spacing;
  float a = radians(u_angle);
  float lines = ruled(p, a, bend, dark * 0.95);
  float deep = smoothstep(0.45, 0.95, dark) * u_hatch;
  lines = max(lines, ruled(p, a + 1.15, -bend * 0.6, deep * 0.75));

  vec3 paper = vec3(0.945, 0.915, 0.85);
  vec3 ink = vec3(0.09, 0.075, 0.08);
  if (u_ink == 1) { paper = vec3(0.86, 0.90, 0.80); ink = vec3(0.03, 0.24, 0.19); }
  else if (u_ink == 2) { paper = vec3(0.80, 0.90, 1.0); ink = vec3(0.03, 0.13, 0.42); }
  else if (u_ink == 3) {
    // Light drawn on black: the lines swell with brightness instead.
    float lit = ruled(p, a, bend, smoothstep(0.08, 1.0, tone) * 0.8);
    lit = max(lit, ruled(p, a + 1.15, -bend * 0.6, smoothstep(0.6, 1.0, tone) * u_hatch * 0.5));
    vec3 beam = mix(vec3(0.20, 0.25, 1.0), vec3(1.0, 0.16, 0.62), smoothstep(0.1, 0.5, form));
    beam = mix(beam, vec3(0.45, 1.0, 0.95), smoothstep(0.5, 0.85, form));
    paper = vec3(0.025, 0.01, 0.06) + beam * 0.1 * tone;
    ink = beam;
    lines = lit;
  } else if (u_ink == 4) {
    paper = mix(vec3(0.97, 0.95, 0.91), src.rgb, 0.22);
    ink = src.rgb * src.rgb * 0.75;
  }
  outColor = vec4(mix(src.rgb, mix(paper, ink, lines), u_amount), src.a);
}`,
	setUniforms: (gl, l, v) => {
		setFloat(gl, l, "u_amount", v.amount as number);
		setFloat(gl, l, "u_spacing", v.spacing as number);
		setFloat(gl, l, "u_wrap", v.wrap as number);
		setFloat(gl, l, "u_angle", v.angle as number);
		setFloat(gl, l, "u_hatch", v.hatch as number);
		setInt(gl, l, "u_ink", Math.max(0, INKS.indexOf(v.ink as string)));
	},
};
