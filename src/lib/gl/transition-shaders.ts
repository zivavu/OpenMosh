/**
 * Fragment shaders for scene transitions (the demo background) and media transitions.
 * Each blends the outgoing chain output (u_texture) into the incoming one (u_texture2)
 * along u_progress (0 to 1), preserving straight alpha in a single pass.
 * All randomness derives from (u_seed, u_progress), never u_time, so preview and export
 * match frame for frame; flicker randomness quantizes progress into ticks (floor(p * N)).
 *
 * u_direction (whip): 0=→ 1=← 2=↓ 3=↑ (in image space; v_uv.y=1 is the top).
 * u_density (shatter): 0=coarse 1=medium 2=fine.
 *
 * Scene buffers wrap MIRRORED_REPEAT and filter NEAREST, so samples past the edge mirror
 * rather than clamp, and multi-tap smears read as strobed ghosts instead of soft blur.
 */

const H = `#version 300 es
precision highp float;
uniform sampler2D u_texture;
uniform sampler2D u_texture2;
uniform float u_progress;
uniform float u_seed;
uniform int u_direction;
uniform int u_density;
uniform vec2 u_resolution;
in vec2 v_uv;
out vec4 outColor;
`;

/** Shared helpers. The easing curves matter as much as the effects: a symmetric
 * ramp reads as a fade, holding then running reads as a cut with intent. */
const LIB = `float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

/** Barely moves for the first quarter, so the rest lands hard. */
float hold(float p) { return smoothstep(0.24, 1.0, p); }

/** Arrives fast and settles, the shape of something thrown at the camera. */
float rush(float p) { float q = 1.0 - p; return 1.0 - q * q * q * q; }

/** One spike, peaking mid-blend. */
float spike(float p) { return sin(p * 3.14159265); }

vec4 split4(sampler2D t, vec2 uv, vec2 off) {
  vec4 mid = texture(t, uv);
  return vec4(
    texture(t, uv + off).r,
    mid.g,
    texture(t, uv - off).b,
    mid.a);
}

vec4 smear4(sampler2D t, vec2 uv, vec2 dir, float amt) {
  vec4 acc = vec4(0.0);
  for (int i = 0; i < 10; i++) {
    acc += texture(t, uv + dir * amt * (float(i) / 9.0 - 0.5));
  }
  return acc * 0.1;
}

vec2 axisOf(int d) {
  return d == 0 ? vec2(1.0, 0.0)
    : d == 1 ? vec2(-1.0, 0.0)
    : d == 2 ? vec2(0.0, -1.0)
    : vec2(0.0, 1.0);
}
`;

/** Part of the shared prefix rather than a local in main(): the e2e suite recovers
 * each body as whatever follows the prefix, and a SEED line there would read as
 * every transition using the seed. */
const SEED_GLSL = `#define SEED mod(u_seed, 997.0)
`;

export interface TransitionShaderDef {
	fragment: string;
}

/** Header, helpers and one body; `helpers` are the body's own functions. */
function frag(body: string, helpers = "") {
	return `${H}${LIB}${SEED_GLSL}${helpers}
void main() {
${body}
}`;
}

// Every one of these carries a motion component and a curve that snaps; the
// soft, purely dissolving blends were dropped rather than kept as filler.

/** Channel-split punch, now thrown sideways: bands shear apart while the whole
 * frame whips along the slip axis and pops in scale at the peak. */
const RGBSLIP_FRAG = frag(`  float p = u_progress;
  float s = spike(p);
  float tick = floor(p * 20.0);
  float e = hold(p);
  // Scale pop plus a lateral whip, so the punch has somewhere to go. Both die out at
  // the ends, so the blend starts and lands on the clips as they are.
  float zoom = 1.0 + s * 0.14;
  vec2 uv = (v_uv - 0.5) / zoom + 0.5;
  uv.x += (e - 0.5) * 0.16 * s;
  float band = floor(v_uv.y * 14.0);
  float bd = hash12(vec2(band, SEED)) - 0.5;
  uv.x += sign(bd) * abs(bd) * 0.20 * s * s;
  uv.x += (hash12(vec2(floor(v_uv.y * 180.0), SEED + tick)) - 0.5) * 0.05 * s;
  uv.y = fract(uv.y + (hash12(vec2(tick, SEED + 9.0)) - 0.5) * 0.06 * s * s);
  vec2 off = vec2(s * 0.11, 0.0);
  float m = smoothstep(0.30, 0.70, p);
  vec4 col;
  if (m >= 0.9999) {
    col = split4(u_texture2, uv, off);
  } else {
    vec4 aCol = smear4(u_texture, uv + off * 0.5, vec2(1.0, 0.0), s * 0.05);
    aCol = mix(aCol, split4(u_texture, uv, off), 0.6);
    if (m <= 0.0001) {
      col = aCol;
    } else {
      col = mix(aCol, split4(u_texture2, uv, off), m);
    }
  }
  col.rgb *= 1.0 + (hash12(vec2(tick, SEED + 4.0)) - 0.5) * 0.35 * s;
  outColor = clamp(col, 0.0, 1.0);`);

/** The outgoing frame blows past the camera while the incoming one rushes up from
 * depth, both streaked along the radial axis. Channels arrive at different depths,
 * so the rush fringes. */
const SLAM_FRAG = frag(`  float p = u_progress;
  float e = rush(p);
  float s = spike(p);
  vec2 c = vec2(0.5);
  vec2 radial = v_uv - c;
  float m = smoothstep(0.32, 0.72, p);
  vec4 col;
  if (m <= 0.0001) {
    float scaleA = 1.0 + e * 0.95;
    col = smear4(u_texture, radial / scaleA + c, radial, e * 0.22);
  } else if (m >= 0.9999) {
    float scaleB = mix(0.42, 1.0, e);
    vec4 b = smear4(u_texture2, radial / scaleB + c, radial, (1.0 - e) * 0.26);
    float fringe = s * 0.035;
    b.r = mix(b.r, texture(u_texture2, radial / (scaleB * (1.0 - fringe)) + c).r, 0.6);
    b.b = mix(b.b, texture(u_texture2, radial / (scaleB * (1.0 + fringe)) + c).b, 0.6);
    col = b;
  } else {
    float scaleA = 1.0 + e * 0.95;
    float scaleB = mix(0.42, 1.0, e);
    vec4 a = smear4(u_texture, radial / scaleA + c, radial, e * 0.22);
    vec4 b = smear4(u_texture2, radial / scaleB + c, radial, (1.0 - e) * 0.26);
    float fringe = s * 0.035;
    b.r = mix(b.r, texture(u_texture2, radial / (scaleB * (1.0 - fringe)) + c).r, 0.6);
    b.b = mix(b.b, texture(u_texture2, radial / (scaleB * (1.0 + fringe)) + c).b, 0.6);
    col = mix(a, b, m);
  }
  // Impact flash, weighted to the centre where the incoming frame lands.
  col.rgb *= 1.0 + s * s * 0.5 * (1.0 - length(radial));
  col.rgb += s * s * 0.06;
  outColor = clamp(col, 0.0, 1.0);`);

/** A whip pan: the outgoing frame flies off one edge, the incoming one arrives
 * from the other, and the swap happens under the heaviest blur. */
const WHIP_FRAG = frag(`  float p = u_progress;
  float e = smoothstep(0.0, 1.0, p);
  float s = spike(p);
  vec2 axisVec = axisOf(u_direction);
  float blur = s * 0.30;
  vec2 co = axisVec * s * 0.05;
  // Hard swap at the peak, invisible because both sides are pure streak here.
  vec4 col;
  if (p < 0.5) {
    vec2 uvA = v_uv - axisVec * e * 1.25;
    vec4 a = smear4(u_texture, uvA, axisVec, blur);
    col = mix(a, split4(u_texture, uvA, co), s * 0.5);
  } else {
    vec2 uvB = v_uv - axisVec * (1.0 - e) * -1.25;
    vec4 b = smear4(u_texture2, uvB, axisVec, blur);
    col = mix(b, split4(u_texture2, uvB, co), s * 0.5);
  }
  col.rgb *= 1.0 + s * 0.30;
  col.rgb += (hash12(vec2(floor(p * 30.0), SEED)) - 0.5) * 0.05 * s;
  outColor = clamp(col, 0.0, 1.0);`);

/** The frame breaks into horizontal slabs that slide out in alternating
 * directions on staggered timing, uncovering the incoming frame beneath. */
const SHATTER_FRAG = frag(`  float p = u_progress;
  float e = hold(p);
  float rows = u_density == 0 ? 6.0 : (u_density == 1 ? 12.0 : 22.0);
  float row = floor(v_uv.y * rows);
  float dir = hash12(vec2(row, SEED)) < 0.5 ? -1.0 : 1.0;
  // Each slab leaves at its own moment, so the break reads as a collapse.
  float lead = hash12(vec2(row, SEED + 11.0)) * 0.38;
  float t = clamp((e - lead) / max(0.0001, 1.0 - lead), 0.0, 1.0);
  float shift = dir * t * t * 1.5;
  vec2 uvA = vec2(v_uv.x - shift, v_uv.y);
  if (abs(uvA.x - 0.5) < 0.5) {
    // Slabs judder as they go and drag their channels behind them.
    float jitter = (hash12(vec2(row, SEED + floor(p * 26.0))) - 0.5) * 0.02 * t;
    vec2 co = vec2(dir * t * 0.03, 0.0);
    vec4 a = split4(u_texture, uvA + vec2(0.0, jitter), co);
    a = mix(a, smear4(u_texture, uvA, vec2(dir, 0.0), t * 0.06), 0.4);
    outColor = vec4(clamp(a.rgb * (1.0 - t * 0.25), 0.0, 1.0), clamp(a.a, 0.0, 1.0));
    return;
  }
  // Freshly uncovered strips flash before settling, out by the time the slab is gone.
  float fresh = smoothstep(0.0, 0.18, t - 0.5) * (1.0 - smoothstep(0.8, 1.0, t));
  vec4 b = texture(u_texture2, v_uv);
  outColor = vec4(clamp(b.rgb * (1.0 + fresh * 0.15), 0.0, 1.0), clamp(b.a, 0.0, 1.0));`);

/** Exposure runs away: the frame clips to white, swings warm as it goes, and
 * falls back onto the incoming frame out of the glare. */
const BURN_FRAG = frag(`  float p = u_progress;
  float s = spike(p);
  float blow = pow(s, 1.5);
  vec2 c = vec2(0.5);
  // Light spreads as it clips, so the blowout blooms outward from centre.
  vec2 uv = (v_uv - c) / (1.0 + blow * 0.06) + c;
  vec4 col = p < 0.5
    ? smear4(u_texture, uv, v_uv - c, blow * 0.08)
    : smear4(u_texture2, uv, v_uv - c, blow * 0.08);
  col.rgb = col.rgb * (1.0 + blow * 5.5) + blow * 0.30;
  // Film burns warm before it goes: the blues clip out first.
  col.rgb *= vec3(1.0, 1.0 - blow * 0.05, 1.0 - blow * 0.16);
  float grain = hash12(floor(v_uv * u_resolution * 0.4) + SEED + floor(p * 30.0));
  col.rgb += (grain - 0.5) * 0.10 * blow;
  outColor = clamp(col, 0.0, 1.0);`);

const INK_HELPERS = `float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
    mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
    u.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * vnoise(p);
    p = p * 2.03 + 17.1;
    a *= 0.5;
  }
  return v;
}
/** Union that bridges blobs as they meet, the way wet ink pools merge. */
float smax(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return max(a, b) + h * h * k * 0.25;
}
`;

/** Ink spills onto the frame and spreads, its edge creeping through the grain,
 * with late drops and spatter merging in. What the ink covers is the incoming frame,
 * stained dark at the wet edge. Field values are distances: positive means inked. */
const INK_FRAG = frag(
	`  float p = u_progress;
  if (p <= 0.0) { outColor = texture(u_texture, v_uv); return; }
  if (p >= 1.0) { outColor = texture(u_texture2, v_uv); return; }
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  vec2 P = vec2(v_uv.x * aspect, v_uv.y);
  vec2 off = vec2(hash12(vec2(SEED, 1.0)), hash12(vec2(SEED, 2.0))) * 100.0;

  vec2 q = P * 2.2 + off;
  vec2 warp = vec2(fbm(q + p * 0.5), fbm(q + 31.7 - p * 0.5)) - 0.5;
  vec2 W = P + warp * 0.35;
  float edge = (fbm(W * 9.0 + off) - 0.5) * 0.12;
  float flow = hash12(vec2(SEED, 3.0)) * 6.2831853;
  float cf = cos(flow);
  float sf = sin(flow);
  vec2 rotP = vec2(cf * P.x - sf * P.y, sf * P.x + cf * P.y);
  edge += (vnoise(rotP * vec2(46.0, 5.0) + off) - 0.5) * 0.03;

  // Sized to the farthest corner past the worst warp, so the spill always covers the frame.
  vec2 c0 = vec2(mix(0.15, 0.85, hash12(vec2(SEED, 4.0))) * aspect,
    mix(0.15, 0.85, hash12(vec2(SEED, 5.0))));
  float R = length(vec2(max(c0.x, aspect - c0.x), max(c0.y, 1.0 - c0.y)));
  float stretch = 1.0 + hash12(vec2(SEED, 6.0)) * 0.7;
  vec2 dW = W - c0;
  vec2 local = vec2((cf * dW.x + sf * dW.y) / stretch, -sf * dW.x + cf * dW.y);
  float grow = 1.0 - pow(1.0 - p, 1.8);
  float field = mix(-0.35, R + 0.45, grow) - length(local) + edge;

  for (int i = 0; i < 3; i++) {
    float fi = float(i) * 7.0 + 10.0;
    vec2 ci = vec2(hash12(vec2(SEED, fi)) * aspect, hash12(vec2(SEED, fi + 1.0)));
    float delay = 0.05 + hash12(vec2(SEED, fi + 2.0)) * 0.4;
    float size = 0.12 + hash12(vec2(SEED, fi + 3.0)) * 0.33;
    float g = clamp((p - delay) / (1.0 - delay), 0.0, 1.0);
    float ri = mix(-0.3, size, 1.0 - (1.0 - g) * (1.0 - g));
    field = smax(field, ri - length(W - ci) + edge, 0.08);
  }

  // Spatter thrown from the impact, thinning out with distance from it.
  float cells = 16.0;
  vec2 cell = floor(P * cells);
  float hs = hash12(cell + off);
  vec2 cc = (cell + 0.5) / cells;
  if (hs < 0.4 * exp(-length(cc - c0) * 2.5)) {
    vec2 jitter = vec2(hash12(cell + off + 3.0), hash12(cell + off + 5.0)) - 0.5;
    vec2 sc = (cell + 0.5 + jitter * 0.4) / cells;
    float appear = 0.02 + hash12(cell + off + 7.0) * 0.2;
    float sg = clamp((p - appear) / 0.25, 0.0, 1.0);
    float sr = (0.08 + hash12(cell + off + 9.0) * 0.16) / cells;
    field = max(field, sr * sqrt(sg) - length(P - sc) + edge * 0.06 - 0.005);
  }

  float px = 1.0 / max(u_resolution.y, 1.0);
  float inked = smoothstep(-1.5 * px, 1.5 * px, field);
  float wet = smoothstep(0.0, 0.08, p) * (1.0 - smoothstep(0.65, 1.0, p));
  float inside = max(field, 0.0);
  float rim = exp(-inside / 0.035);
  float wash = exp(-inside / 0.25);
  float halo = exp(-max(-field, 0.0) / 0.02) * (1.0 - inked);

  vec4 a = inked < 0.9999 ? texture(u_texture, v_uv - warp * halo * 0.012 * wet) : vec4(0.0);
  vec4 b = inked > 0.0001 ? texture(u_texture2, v_uv + warp * rim * 0.02 * wet) : vec4(0.0);
  vec3 col = mix(a.rgb * (1.0 - halo * 0.35 * wet), b.rgb, inked);
  float alpha = mix(a.a, b.a, inked);
  float stainAmt = wet * inked * clamp(rim * 0.9 + wash * 0.3, 0.0, 0.92);
  if (stainAmt > 0.0001) {
    float grain = 0.7 + 0.3 * vnoise(P * 120.0 + off);
    vec3 ink = mix(vec3(0.02, 0.02, 0.035), vec3(0.07, 0.03, 0.09), hash12(vec2(SEED, 8.0)));
    col = mix(col, ink, stainAmt * grain);
  }
  outColor = vec4(clamp(col, 0.0, 1.0), clamp(alpha, 0.0, 1.0));`,
	INK_HELPERS,
);

// Two ports from gl-transitions (MIT, via the Vidvox ISF-Files lab set). Both work
// in a y-up space with the motion along +x, so direction handling is one map and its inverse.

/** Maps screen uv (y down) into the transition's y-up, rightward space. */
const ORIENT_GLSL = `vec2 toSpace(vec2 s) {
  return u_direction == 1 ? vec2(1.0 - s.x, 1.0 - s.y)
    : u_direction == 2 ? vec2(s.y, 1.0 - s.x)
    : u_direction == 3 ? vec2(1.0 - s.y, s.x)
    : vec2(s.x, 1.0 - s.y);
}
vec2 toScreen(vec2 c) {
  return u_direction == 1 ? vec2(1.0 - c.x, 1.0 - c.y)
    : u_direction == 2 ? vec2(1.0 - c.y, c.x)
    : u_direction == 3 ? vec2(c.y, 1.0 - c.x)
    : vec2(c.x, 1.0 - c.y);
}
vec4 fromColor(vec2 c) { return texture(u_texture, toScreen(c)); }
vec4 toColor(vec2 c) { return texture(u_texture2, toScreen(c)); }
`;

/** Eke Péter's crosswarp: a front sweeps across, and on either side of it the
 * outgoing frame collapses to the centre while the incoming one grows out. */
const CROSSWARP_FRAG = frag(
	`  vec2 p = toSpace(v_uv);
  // The front finishes at x=0 first, so it travels along +x like the cube.
  float x = smoothstep(0.0, 1.0, u_progress * 2.0 - p.x);
  if (x <= 0.0001) { outColor = fromColor(p); return; }
  if (x >= 0.9999) { outColor = toColor(p); return; }
  vec4 a = fromColor((p - 0.5) * (1.0 - x) + 0.5);
  vec4 b = toColor((p - 0.5) * x + 0.5);
  outColor = mix(a, b, x);`,
	ORIENT_GLSL,
);

/** rectalogic's cross zoom: both frames zoom-blur towards a centre that drifts across
 * the frame while dissolving into each other. Deliberately directionless: the blur and
 * drift are radially symmetric, so a direction transform would cancel out. */
const CROSSZOOM_HELPERS = `/** The original's exponential in-out dissolve: reluctant off both ends. */
float dissolveCurve(float p) {
  if (p <= 0.0) return 0.0;
  if (p >= 1.0) return 1.0;
  p *= 2.0;
  return p < 1.0
    ? 0.5 * pow(2.0, 10.0 * (p - 1.0))
    : 1.0 - 0.5 * pow(2.0, -10.0 * (p - 1.0));
}
`;

const CROSSZOOM_FRAG = frag(
	`  // The zoom centre drifts across the middle half of the frame, so the pull travels instead of pulsing in place.
  vec2 center = vec2(0.25 + u_progress * 0.5, 0.5);
  float dissolve = dissolveCurve(u_progress);
  // Mirrored sinusoidal loop: the blur breathes in and back out, peaking at 0.4 strength.
  float str = (1.0 - cos(u_progress * 6.2831853)) * 0.2;
  if (str <= 0.0001) {
    outColor = dissolve <= 0.0001 ? texture(u_texture, v_uv)
      : dissolve >= 0.9999 ? texture(u_texture2, v_uv)
      : mix(texture(u_texture, v_uv), texture(u_texture2, v_uv), dissolve);
    return;
  }
  vec2 toCenter = center - v_uv;
  // Dithered taps hide the banding a short zoom-blur loop would show.
  float offset = hash12(v_uv * u_resolution);
  vec4 col = vec4(0.0);
  float total = 0.0;
  if (dissolve <= 0.0001) {
    for (int i = 0; i < 24; i++) {
      float percent = (float(i) + offset) / 24.0;
      float weight = 4.0 * (percent - percent * percent);
      col += texture(u_texture, v_uv + toCenter * percent * str) * weight;
      total += weight;
    }
  } else if (dissolve >= 0.9999) {
    for (int i = 0; i < 24; i++) {
      float percent = (float(i) + offset) / 24.0;
      float weight = 4.0 * (percent - percent * percent);
      col += texture(u_texture2, v_uv + toCenter * percent * str) * weight;
      total += weight;
    }
  } else {
    for (int i = 0; i < 24; i++) {
      float percent = (float(i) + offset) / 24.0;
      float weight = 4.0 * (percent - percent * percent);
      vec2 uv = v_uv + toCenter * percent * str;
      col += mix(texture(u_texture, uv), texture(u_texture2, uv), dissolve) * weight;
      total += weight;
    }
  }
  outColor = col / total;`,
	CROSSZOOM_HELPERS,
);

/** gre's cube: the two frames are faces of a box turning past the camera,
 * pulled back a little mid-turn and reflected off the floor beneath. */
const CUBE_HELPERS = `${ORIENT_GLSL}
const float REFLECTION = 0.4;
const float PERSP = 0.7;
const float UNZOOM = 0.3;
const float FLOATING = 3.0;

vec2 project(vec2 p) {
  return p * vec2(1.0, -1.2) + vec2(0.0, -FLOATING / 100.0);
}
bool inBounds(vec2 p) {
  return all(lessThan(vec2(0.0), p)) && all(lessThan(p, vec2(1.0)));
}
vec4 bgColor(vec2 pfr, vec2 pto) {
  vec4 c = vec4(0.0);
  pfr = project(pfr);
  if (inBounds(pfr)) c += fromColor(pfr) * REFLECTION * (1.0 - pfr.y);
  pto = project(pto);
  if (inBounds(pto)) c += toColor(pto) * REFLECTION * (1.0 - pto.y);
  return clamp(c, 0.0, 1.0);
}
vec2 xskew(vec2 p, float persp, float center) {
  float x = mix(p.x, 1.0 - p.x, center);
  return (vec2(x, (p.y - 0.5 * (1.0 - persp) * x) / (1.0 + (persp - 1.0) * x))
      - vec2(0.5 - distance(center, 0.5), 0.0))
    * vec2(0.5 / distance(center, 0.5) * (center < 0.5 ? 1.0 : -1.0), 1.0)
    + vec2(center < 0.5 ? 0.0 : 1.0, 0.0);
}
`;

const CUBE_FRAG = frag(
	`  float progress = u_progress;
  vec2 op = toSpace(v_uv);
  float uz = UNZOOM * 2.0 * (0.5 - distance(0.5, progress));
  vec2 p = -uz * 0.5 + (1.0 + uz) * op;
  vec2 fromP = xskew(
    (p - vec2(progress, 0.0)) / vec2(1.0 - progress, 1.0),
    1.0 - mix(progress, 0.0, PERSP),
    0.0);
  vec2 toP = xskew(
    p / vec2(progress, 1.0),
    mix(pow(progress, 2.0), 1.0, PERSP),
    1.0);
  outColor = inBounds(fromP) ? fromColor(fromP)
    : inBounds(toP) ? toColor(toP)
    : bgColor(fromP, toP);`,
	CUBE_HELPERS,
);

export const TRANSITION_SHADERS: Record<string, TransitionShaderDef> = {
	rgbslip: { fragment: RGBSLIP_FRAG },
	slam: { fragment: SLAM_FRAG },
	whip: { fragment: WHIP_FRAG },
	shatter: { fragment: SHATTER_FRAG },
	burn: { fragment: BURN_FRAG },
	ink: { fragment: INK_FRAG },
	crosswarp: { fragment: CROSSWARP_FRAG },
	crosszoom: { fragment: CROSSZOOM_FRAG },
	cube: { fragment: CUBE_FRAG },
};
