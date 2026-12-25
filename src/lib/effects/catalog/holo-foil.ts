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

const FOILS = ["shards", "silk", "dots"];

export const definition: EffectDefinition = {
	id: "holo-foil",
	name: "Holo Foil",
	params: [
		{
			key: "amount",
			label: "Amount",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.7,
			moshMin: 0.4,
		},
		{
			key: "foil",
			label: "Foil",
			type: "select",
			defaultValue: "shards",
			options: [
				{ label: "Cracked ice", value: "shards" },
				{ label: "Silk", value: "silk" },
				{ label: "Dots", value: "dots" },
			],
		},
		{
			key: "size",
			label: "Pattern Size",
			type: "range",
			min: 10,
			max: 160,
			step: 1,
			defaultValue: 64,
			moshMin: 30,
		},
		{
			key: "sparkle",
			label: "Sparkle",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.4,
		},
		{
			key: "pastel",
			label: "Pastel",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.35,
		},
		{
			key: "speed",
			label: "Tilt Speed",
			type: "range",
			min: 0,
			max: 3,
			step: 0.05,
			defaultValue: 0.6,
		},
	],
};

/** The foil on a rare trading card: a rainbow slides over the picture as the card tilts,
 * broken up by the pattern pressed into it, and it bends over the picture's own shapes. */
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
uniform float u_size;
uniform float u_sparkle;
uniform float u_pastel;
uniform int u_foil;
// Which shard of cracked ice a point is in, and how close it is to the crack.
vec3 ice(vec2 p) {
  vec2 c = floor(p);
  vec2 id = c;
  float first = 9.0;
  float second = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 n = c + vec2(float(x), float(y));
    vec2 d = n + vec2(hash(n), hash(n * 1.7 + 31.0)) - p;
    // A squarish distance gives long straight facets rather than round cells.
    float l = abs(d.x + d.y * 0.4) + abs(d.y - d.x * 0.4);
    if (l < first) { second = first; first = l; id = n; }
    else second = min(second, l);
  }
  return vec3(id, second - first);
}
void main() {
  vec4 src = texture(u_original, v_uv);
  vec2 p = v_uv * u_resolution;
  float form = luma(texture(u_texture, v_uv).rgb);
  vec2 tilt = vec2(sin(u_time * 0.7), cos(u_time * 0.53)) * 0.6;
  float phase = dot(p, vec2(0.0021, 0.0034)) + form * 1.1 + tilt.x + u_time * 0.05;
  float gleam = 1.0;
  if (u_foil == 0) {
    vec3 s = ice(p / u_size);
    vec2 face = vec2(hash(s.xy + 5.0), hash(s.xy * 2.3 + 17.0)) - 0.5;
    phase += face.x * 0.75 + dot(fract(p / u_size) - 0.5, face) * 0.7;
    gleam = 0.35 + 0.95 * pow(0.5 + 0.5 * cos(6.28318 * (dot(face, tilt) * 1.6 + face.y * 2.0 + p.y * 0.0016)), 2.0);
    gleam += (1.0 - smoothstep(0.0, 0.05, s.z)) * 0.45;
  } else if (u_foil == 1) {
    float weave = fbm(vec2(p.x + p.y * 0.35, (p.y - p.x * 0.35) * 0.16) / u_size * 2.6);
    phase += weave * 1.3;
    gleam = 0.3 + 1.2 * smoothstep(0.25, 0.75, weave);
  } else {
    vec2 q = p / (u_size * 0.36);
    q.x += mod(floor(q.y), 2.0) * 0.5;
    vec2 cell = floor(q);
    float r = length(fract(q) - 0.5);
    phase += hash(cell) * 0.35;
    gleam = 0.35 + 1.1 * (1.0 - smoothstep(0.30, 0.38, r)) * (0.45 + 0.55 * cos(6.28318 * (hash(cell + 9.0) + tilt.y)));
  }
  vec3 rainbow = 0.5 + 0.5 * cos(6.28318 * (phase + vec3(0.0, 0.33, 0.67)));
  rainbow = mix(rainbow, vec3(1.0), u_pastel * 0.55);
  float l = luma(src.rgb);
  // Foil shows where there is light to throw back, so the darks keep the drawing.
  float take = mix(0.22, 1.0, smoothstep(0.05, 0.75, l)) * gleam * u_amount;
  vec3 tinted = mix(src.rgb, rainbow * (0.25 + 0.95 * l), 0.72);
  vec3 col = mix(src.rgb, tinted, clamp(take, 0.0, 1.0));
  vec3 add = rainbow * max(gleam - 0.6, 0.0) * 0.42 * u_amount * (0.3 + 0.7 * l);
  col = 1.0 - (1.0 - clamp(col, 0.0, 1.0)) * (1.0 - clamp(add, 0.0, 1.0));

  vec2 speck = floor(p / 3.0);
  float glint = hash(speck + 0.5);
  float blink = pow(0.5 + 0.5 * sin(u_time * 2.6 + glint * 900.0), 6.0);
  col += (rainbow * 0.5 + 0.5) * step(1.0 - 0.05 * u_sparkle, glint) * blink * u_amount * (0.35 + l);
  outColor = vec4(clamp(col, 0.0, 1.0), src.a);
}`,
	setUniforms: (gl, l, v) => {
		setFloat(gl, l, "u_amount", v.amount as number);
		setFloat(gl, l, "u_size", v.size as number);
		setFloat(gl, l, "u_sparkle", v.sparkle as number);
		setFloat(gl, l, "u_pastel", v.pastel as number);
		setInt(gl, l, "u_foil", Math.max(0, FOILS.indexOf(v.foil as string)));
	},
};
