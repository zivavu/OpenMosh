import { H, floats } from "../../gl/shader-lib";
import type { EffectShaderDef } from "../../gl/shader-lib";
import type { EffectDefinition } from "../types";

export const definition: EffectDefinition = {
	id: "smear",
	name: "Smear",
	params: [
		{
			key: "amount",
			label: "Amount",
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
			max: 360,
			step: 1,
			defaultValue: 0,
		},
		{
			key: "trail",
			label: "Trail",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0,
		},
	],
};

export const shader: EffectShaderDef = {
	fragment:
		H +
		`uniform float u_amount;
uniform float u_angle;
uniform float u_trail;

const int TRAIL_STEPS = 8;

vec4 at(vec2 p) {
  vec2 b = mod(abs(p), 2.0);
  return texture(u_texture, min(b, 2.0 - b));
}

void main() {
  vec4 orig = texture(u_texture, v_uv);
  if (abs(u_amount) <= 0.0001) { outColor = orig; return; }
  // Each pixel is pushed by its own red/green, read as a vector, so content flows
  // with its colour. One lookup keeps the result crisp.
  float rad = u_angle * (3.14159265 / 180.0);
  float ca = cos(rad);
  float sa = sin(rad);
  vec2 push = mat2(ca, -sa, sa, ca) * (orig.rg - 0.5) * (u_amount * 0.2);
  if (dot(push, push) < 1e-8) { outColor = orig; return; }
  vec4 moved = at(v_uv + push);
  if (u_trail <= 0.0) {
    outColor = moved;
    return;
  }
  // Trail ghosts the path the pixel was pushed along; endpoints reuse orig & moved.
  vec4 path = orig + moved;
  vec2 stepUv = push * (1.0 / float(TRAIL_STEPS - 1));
  vec2 p = v_uv;
  for (int i = 1; i < TRAIL_STEPS - 1; i++) {
    p += stepUv;
    path += at(p);
  }
  outColor = mix(moved, path * (1.0 / float(TRAIL_STEPS)), u_trail);
}`,
	isNoop: (v) => Math.abs(v.amount as number) <= 0.0001,
	setUniforms: floats("amount", "angle", "trail"),
};
