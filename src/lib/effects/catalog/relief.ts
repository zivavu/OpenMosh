import { H, floats } from "../../gl/shader-lib";
import type { EffectShaderDef } from "../../gl/shader-lib";
import type { EffectDefinition } from "../types";

export const definition: EffectDefinition = {
	id: "relief",
	name: "Relief",
	params: [
		{
			key: "amount",
			label: "Depth",
			type: "range",
			min: 0,
			max: 0.8,
			step: 0.005,
			defaultValue: 0.35,
		},
		{
			key: "angle",
			label: "Angle",
			type: "range",
			min: 0,
			max: 360,
			step: 1,
			defaultValue: 30,
		},
	],
};

export const shader: EffectShaderDef = {
	fragment:
		H +
		`uniform float u_amount;
uniform float u_angle;

void main() {
  if (u_amount <= 0.0001) { outColor = texture(u_texture, v_uv); return; }
  vec3 lum = vec3(0.299, 0.587, 0.114);
  float rad = u_angle * 3.14159265 / 180.0;
  vec2 dir = vec2(cos(rad), sin(rad));

  // Two-stage parallax occlusion mapping: 16 coarse steps + 4 fine refinement
  // steps gives the same 1/64 height resolution at a third the texture fetches.
  const int COARSE = 16;
  const int FINE = 4;
  vec2  coarseStepUV = dir * u_amount / float(COARSE);
  float coarseStepH  = 1.0 / float(COARSE);

  vec2  pos       = v_uv;
  float rayH      = 1.0;
  vec2  prevPos   = v_uv;
  float prevSurfH = dot(texture(u_texture, v_uv).rgb, lum);
  vec2  hitPos    = v_uv;

  for (int i = 0; i < COARSE; i++) {
    float surfH = i == 0 ? prevSurfH : dot(texture(u_texture, pos).rgb, lum);
    if (surfH >= rayH) {
      if (i == 0) {
        hitPos = v_uv;
        break;
      }
      // Refine within [prevPos, pos] at 1/64 step granularity.
      vec2 fineStepUV = coarseStepUV / float(FINE);
      float fineStepH = coarseStepH / float(FINE);
      vec2 fPrevPos = prevPos;
      float fPrevSurfH = prevSurfH;
      vec2 fPos = prevPos + fineStepUV;
      float fRayH = (rayH + coarseStepH) - fineStepH;
      hitPos = pos;
      for (int j = 1; j <= FINE; j++) {
        float fSurfH = j == FINE ? surfH : dot(texture(u_texture, fPos).rgb, lum);
        if (fSurfH >= fRayH) {
          float fPrevRayH = fRayH + fineStepH;
          float t = (fPrevRayH - fPrevSurfH) / max((fSurfH - fPrevSurfH) - (fRayH - fPrevRayH), 0.0001);
          hitPos = mix(fPrevPos, fPos, clamp(t, 0.0, 1.0));
          break;
        }
        fPrevPos = fPos;
        fPrevSurfH = fSurfH;
        fPos += fineStepUV;
        fRayH -= fineStepH;
      }
      break;
    }
    prevPos   = pos;
    prevSurfH = surfH;
    pos  += coarseStepUV;
    rayH -= coarseStepH;
  }

  outColor = texture(u_texture, hitPos);
}`,
	setUniforms: floats("amount", "angle"),
};
