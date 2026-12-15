import { H, HASH1_GLSL, floats } from "../../gl/shader-lib";
import type { EffectShaderDef } from "../../gl/shader-lib";
import type { EffectDefinition } from "../types";

export const definition: EffectDefinition = {
	id: "shake",
	name: "Shake",
	params: [
		{
			key: "amount",
			label: "Amount",
			type: "range",
			min: 0,
			max: 50,
			step: 1,
			defaultValue: 10,
		},
		{
			key: "speed",
			label: "Speed",
			type: "range",
			min: 1,
			max: 60,
			step: 1,
			defaultValue: 20,
			curve: 5,
		},
	],
};

export const shader: EffectShaderDef = {
	fragment:
		H +
		HASH1_GLSL +
		`uniform float u_amount;
uniform vec2 u_resolution;
void main() {
  vec2 px = 1.0 / u_resolution;
  float t = floor(u_time);
  vec2 off = vec2(
    (hash1(t) - 0.5) * 2.0,
    (hash1(t + 7.0) - 0.5) * 2.0
  ) * u_amount * px;
  outColor = texture(u_texture, v_uv + off);
}`,
	animated: true,
	isNoop: (v) => (v.amount as number) <= 0.0001,
	setUniforms: floats("amount"),
};
