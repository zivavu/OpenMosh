import { H, floats } from "../../gl/shader-lib";
import type { EffectShaderDef } from "../../gl/shader-lib";
import type { EffectDefinition } from "../types";

export const definition: EffectDefinition = {
	id: "radial-blur",
	name: "Radial Blur",
	params: [
		{
			key: "strength",
			label: "Strength",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.4,
		},
	],
};

export const shader: EffectShaderDef = {
	fragment:
		H +
		`uniform float u_strength;
void main() {
  if (u_strength <= 0.0001) { outColor = texture(u_texture, v_uv); return; }
  vec2 stepUv = (0.5 - v_uv) * (u_strength * (0.25 / 11.0));
  vec2 uv = v_uv;
  vec4 col = vec4(0.0);
  float w = 1.0;
  const float DW = 0.5 / 11.0;
  for (int i = 0; i < 12; i++) {
    col += texture(u_texture, uv) * w;
    uv += stepUv;
    w -= DW;
  }
  // sum_{i=0..11}(1 - 0.5*i/11) = 9.0
  outColor = col * (1.0 / 9.0);
}`,
	isNoop: (v) => (v.strength as number) <= 0.0001,
	setUniforms: floats("strength"),
};
