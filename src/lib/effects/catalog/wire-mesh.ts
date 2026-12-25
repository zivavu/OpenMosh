import { H, HASH_GLSL, LUMA_GLSL, setFloat, setInt } from "../../gl/shader-lib";
import type { EffectShaderDef } from "../../gl/shader-lib";
import type { EffectDefinition } from "../types";

const GLOWS = ["ice", "lime", "ember", "picture"];

export const definition: EffectDefinition = {
	id: "wire-mesh",
	name: "Wire Mesh",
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
			key: "wire",
			label: "Wire",
			type: "select",
			defaultValue: "ice",
			options: [
				{ label: "Ice", value: "ice" },
				{ label: "Lime", value: "lime" },
				{ label: "Ember", value: "ember" },
				{ label: "Picture", value: "picture" },
			],
		},
		{
			key: "size",
			label: "Mesh Size",
			type: "range",
			min: 14,
			max: 120,
			step: 1,
			defaultValue: 30,
			moshMin: 22,
			moshMax: 60,
		},
		{
			key: "facets",
			label: "Facets",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.8,
		},
		{
			key: "lines",
			label: "Lines",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.45,
		},
		{
			key: "dark",
			label: "Darken",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 0.5,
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

const KNOT = `vec2 knot(vec2 c) {
  vec2 h = vec2(hash(c + 1.3), hash(c * 1.9 + 23.0));
  // Slow breathing, small enough that no triangle ever folds over.
  vec2 sway = vec2(sin(u_time + h.x * 6.28318), cos(u_time * 0.8 + h.y * 6.28318)) * 0.07;
  return c + (h - 0.5) * 0.62 + sway;
}
`;

/** Which triangle of the net each spot is in, as cell * 2 + half. Half size is enough: a
 * pixel off, it only shows under a wire. */
const FIND = `uniform vec2 u_resolution;
uniform float u_size;
${KNOT}float turn(vec2 a, vec2 b, vec2 p) { return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x); }
bool inside(vec2 p, vec2 a, vec2 b, vec2 c) {
  float x = turn(a, b, p), y = turn(b, c, p), z = turn(c, a, p);
  return (x >= 0.0 && y >= 0.0 && z >= 0.0) || (x <= 0.0 && y <= 0.0 && z <= 0.0);
}
void main() {
  vec2 p = v_uv * u_resolution / u_size;
  vec2 c = floor(p);
  vec2 net[16];
  for (int i = 0; i < 16; i++) net[i] = knot(c + vec2(float(i & 3), float(i >> 2)) - 1.0);
  int id = 8;
  for (int i = 0; i < 9; i++) {
    // The spot's own cell first: most of the time the search ends there.
    int k = (i + 4) % 9;
    ivec2 g = ivec2(k % 3, k / 3);
    int at = g.y * 4 + g.x;
    vec2 a = net[at], b = net[at + 1], d = net[at + 4], e = net[at + 5];
    bool leans = hash(c + vec2(g) + 6.7) < 0.5;
    if (inside(p, a, b, leans ? d : e)) { id = k * 2; break; }
    if (inside(p, leans ? b : a, e, d)) { id = k * 2 + 1; break; }
  }
  outColor = vec4(float(id) / 32.0, 0.0, 0.0, 1.0);
}`;

/** A face-scan mesh: a wobbly net of triangles, each filled with the colour under its
 * middle, its wires lit by a band that sweeps down the picture. */
export const shader: EffectShaderDef = {
	prePasses: [{ fragment: H + HASH_GLSL + FIND }],
	animated: true,
	fragment:
		H +
		LUMA_GLSL +
		HASH_GLSL +
		`uniform sampler2D u_original;
uniform vec2 u_resolution;
uniform float u_amount;
uniform float u_size;
uniform float u_facets;
uniform float u_lines;
uniform float u_dark;
uniform int u_wire;
${KNOT}float toEdge(vec2 p, vec2 a, vec2 b) {
  vec2 e = b - a;
  return length(p - a - e * clamp(dot(p - a, e) / dot(e, e), 0.0, 1.0));
}
vec3 shade(vec2 at) { return texture(u_original, clamp(at * u_size / u_resolution, 0.0, 1.0)).rgb; }
void main() {
  vec4 src = texture(u_original, v_uv);
  vec2 p = v_uv * u_resolution / u_size;
  vec2 c = floor(p);
  int id = int(texelFetch(u_texture, ivec2(v_uv * vec2(textureSize(u_texture, 0))), 0).r * 32.0 + 0.5);
  ivec2 g = ivec2((id >> 1) % 3, (id >> 1) / 3);
  vec2 o = c + vec2(g) - 1.0;
  bool second = (id & 1) == 1;
  bool leans = hash(o + 7.7) < 0.5;
  vec2 A = knot(o + (second && leans ? vec2(1.0, 0.0) : vec2(0.0)));
  vec2 B = knot(o + (second ? vec2(1.0) : vec2(1.0, 0.0)));
  vec2 C = knot(o + (!second && !leans ? vec2(1.0) : vec2(0.0, 1.0)));
  vec2 mid = (A + B + C) / 3.0;
  // Facets give way where their corners disagree, so eyes and mouth stay a picture.
  vec3 ca = shade(mix(mid, A, 0.6));
  vec3 cb = shade(mix(mid, B, 0.6));
  vec3 cc = shade(mix(mid, C, 0.6));
  vec3 fill = (shade(mid) + ca + cb + cc) * 0.25;
  float busy = smoothstep(0.1, 0.5, length(ca - cb) + length(cb - cc) + length(cc - ca));
  // Each facet tilts its own way and catches the light a little differently.
  fill *= 0.86 + 0.28 * hash(floor(mid * 13.0));
  vec3 base = mix(src.rgb, fill, u_facets * (1.0 - busy * 0.8)) * (1.0 - u_dark * 0.85);

  float near = min(toEdge(p, A, B), min(toEdge(p, B, C), toEdge(p, C, A))) * u_size;
  float knots = min(length(p - A), min(length(p - B), length(p - C))) * u_size;
  float l = luma(fill);
  float sweep = fract(v_uv.y * 0.9 - u_time * 0.22);
  float band = pow(smoothstep(0.8, 1.0, sweep), 2.0);
  vec3 glow = mix(vec3(0.16, 0.50, 1.0), vec3(0.72, 1.0, 1.0), smoothstep(0.1, 0.8, l));
  if (u_wire == 1) glow = mix(vec3(0.10, 0.62, 0.20), vec3(0.82, 1.0, 0.30), smoothstep(0.1, 0.8, l));
  else if (u_wire == 2) glow = mix(vec3(0.86, 0.10, 0.16), vec3(1.0, 0.80, 0.36), smoothstep(0.1, 0.8, l));
  else if (u_wire == 3) glow = clamp(fill / max(max(fill.r, max(fill.g, fill.b)), 0.1) * 1.1, 0.0, 1.0);
  float line = (1.0 - smoothstep(0.4, 1.3, near)) + exp(-near / 2.6) * (0.16 + 0.5 * band);
  float bead = 1.0 - smoothstep(1.7, 2.8, knots);
  float power = u_lines * (1.0 - busy * 0.45) * (0.35 + 0.65 * smoothstep(0.02, 0.6, l) + band * 0.6);
  vec3 col = base + glow * line * power;
  col = mix(col, mix(glow, vec3(1.0), 0.6), clamp(bead * power * 1.2, 0.0, 1.0));
  outColor = vec4(mix(src.rgb, clamp(col, 0.0, 1.0), u_amount), src.a);
}`,
	setUniforms: (gl, l, v) => {
		setFloat(gl, l, "u_amount", v.amount as number);
		setFloat(gl, l, "u_size", v.size as number);
		setFloat(gl, l, "u_facets", v.facets as number);
		setFloat(gl, l, "u_lines", v.lines as number);
		setFloat(gl, l, "u_dark", v.dark as number);
		setInt(gl, l, "u_wire", Math.max(0, GLOWS.indexOf(v.wire as string)));
	},
};
