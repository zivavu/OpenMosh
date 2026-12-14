/** Ported from alGrad's studio: a domain-warped fbm / vortex field lit by its
 * own creases, mapped through a five-stop ramp, with an optional blob mask. */

export const VERT = `#version 300 es
const vec2 v[3] = vec2[3](vec2(-1.,-1.),vec2(3.,-1.),vec2(-1.,3.));
void main(){ gl_Position = vec4(v[gl_VertexID],0.,1.); }`;

/** The vortex field scatter mode walks through, shared with the pass that bakes it. */
const SCATTER_FIELD = `float hash21(vec2 p){
  p=fract(p*vec2(123.34,345.45)); p+=dot(p,p+34.345); return fract(p.x*p.y);
}

// Sum the swirl velocity of every nearby vortex at grid-space point g. Each
// vortex is an angular field under a compact C² bump, keeping the field seamless.
vec2 scatterVel(vec2 g, float sd){
  vec2 vel=vec2(0.0);
  vec2 gi=floor(g);
  for(int dy=-2;dy<=2;dy++) for(int dx=-2;dx<=2;dx++){
    vec2 cell=gi+vec2(float(dx),float(dy));
    vec2 jit=vec2(hash21(cell*1.7 +sd),
                  hash21(cell*2.3 +vec2(sd,sd+7.0)))*2.0-1.0;
    vec2 c=cell+0.5+0.42*jit;
    float sgn=hash21(cell*3.1+sd+2.9)<0.5?1.0:-1.0;
    float str=1.0+(hash21(cell*5.3+sd+0.7)-0.5)*1.56;
    float R2=mix(4.0,2.4,hash21(cell*7.7+sd+4.1));
    vec2 d=g-c; float r2=dot(d,d);
    float w=max(1.0-r2/R2,0.0); w=w*w*w;
    vel+=vec2(-d.y,d.x)*sgn*str*w/(r2+0.35);
  }
  return vel;
}`;

export const FRAG = `#version 300 es
precision highp float;
out vec4 outColor;

uniform vec2  uRes;
uniform vec2  uOffset;
uniform float uSeed;
uniform float uScale;
uniform float uWarp;
uniform vec3  uLightDir;
uniform float uLight;
uniform float uContrast;
uniform float uInvGamma;
uniform float uGrain;
uniform float uFlip;
uniform float uSpread;
uniform float uThresh;
uniform float uSoft;
uniform vec3  uC0,uC1,uC2,uC3,uC4;
uniform int   uMode;
/** Live layers only: 0 draws the still. */
uniform float uPhase;
/* Live layers only: scatter reads its vortex field from a texture baked for the
   frame (uVelBaked 1) instead of summing it at every step of every pixel. */
uniform int   uVelBaked;
uniform sampler2D uVel;
uniform vec2  uVelOrigin;
uniform vec2  uVelSpan;

${SCATTER_FIELD}
float vnoise(vec2 p){
  vec2 i=floor(p),f=fract(p),u=f*f*(3.-2.*f);
  float a=hash21(i),b=hash21(i+vec2(1,0)),c=hash21(i+vec2(0,1)),d=hash21(i+vec2(1,1));
  return mix(mix(a,b,u.x),mix(c,d,u.x),u.y);
}
float fbm(vec2 p){
  float v=0.,a=0.6; mat2 m=mat2(1.4,1.,-1.,1.4);
  for(int i=0;i<3;i++){v+=a*vnoise(p);p=m*p;a*=0.5;} return v;
}

float modeScatter(vec2 p){
  const float gs=0.30;
  float sd=uSeed*0.07+1.3;
  vec2 bend=vec2(fbm(p*0.5+sd+uPhase*0.3),fbm(p*0.5+vec2(5.7,1.9)+sd-uPhase*0.2))-0.5;
  vec2 g=(p+bend*1.4)*gs;
  float step=uWarp*0.017;
  for(int it=0;it<7;it++){
    vec2 vel=uVelBaked==1 ? texture(uVel,(g-uVelOrigin)/uVelSpan).xy : scatterVel(g,sd);
    g+=vel*step;
  }
  return fbm((g/gs)*0.8 + uSeed*0.1 + uPhase*0.15);
}

vec2 flowQ(vec2 p){
  return vec2(fbm(p+uSeed+uPhase*0.1),fbm(p+vec2(5.2,1.3)+uSeed-uPhase*0.08));
}
vec2 flowR(vec2 p, vec2 q){
  return vec2(fbm(p+uWarp*q+vec2(1.7,9.2)+uPhase*0.3),fbm(p+uWarp*q+vec2(8.3,2.8)-uPhase*0.25));
}


vec3 palette(float t){
  t=clamp(t,0.,1.);
  if(t<0.25) return mix(uC0,uC1,t/0.25);
  if(t<0.50) return mix(uC1,uC2,(t-0.25)/0.25);
  if(t<0.75) return mix(uC2,uC3,(t-0.50)/0.25);
  return            mix(uC3,uC4,(t-0.75)/0.25);
}

void main(){
  vec2 fc = uFlip > 0.5 ? vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) : gl_FragCoord.xy;
  vec2 c=(fc-0.5*uRes)/uRes.y;
  vec2 p=c*uScale+uOffset;

  float spine=1.-smoothstep(0.,uSpread,abs(c.x));
  float vfade=1.-smoothstep(0.40,0.52,abs(c.y));
  float vf=mix(0.55,1.,vfade);
  // fbm >= 0, so when spine alone clears uThresh+uSoft the mask is identically 1.
  bool needBlob=spine*0.7*vf < uThresh+uSoft;
  vec2 r=(uMode==0 || needBlob) ? flowR(p,flowQ(p)) : vec2(0.0);
  float h = uMode==0 ? fbm(p+uWarp*r) : modeScatter(p);

  vec2 g=vec2(dFdx(h), (uFlip > 0.5 ? -dFdy(h) : dFdy(h)))*uRes.y;
  vec3 n=normalize(vec3(-g*uLight,1.));
  float lam=dot(n,uLightDir)*0.5+0.5;

  float v=h*0.60+lam*0.62;
  v=(v-0.5)*uContrast+0.5;
  v=pow(clamp(v,0.,1.),uInvGamma);

  float mask=needBlob
    ? smoothstep(uThresh-uSoft,uThresh+uSoft,(fbm(p*0.45+r*0.5+uSeed*1.7)*0.6+spine*0.7)*vf)
    : 1.0;

  vec3 col = max(palette(v)*mask,0.);
  if (uGrain > 0.0) {
    col = max(col + (hash21(gl_FragCoord.xy)-0.5)*(uGrain*0.02), 0.);
  }
  outColor=vec4(col,1.);
}`;

/** Bakes scatter's vortex field over a window of grid space, for a live layer. */
export const FRAG_SCATTER_VEL = `#version 300 es
precision highp float;
out vec4 outColor;
uniform float uSeed;
uniform vec2  uOrigin;
uniform vec2  uSpan;
uniform vec2  uSize;

${SCATTER_FIELD}

void main(){
  vec2 g=uOrigin+gl_FragCoord.xy/uSize*uSpan;
  outColor=vec4(scatterVel(g,uSeed*0.07+1.3),0.0,1.0);
}`;

/** Supersample resolve via mip LOD, with grain added at output resolution. */
export const VERT_BLIT = `#version 300 es
out vec2 vUv;
const vec2 v[3]=vec2[3](vec2(-1.,-1.),vec2(3.,-1.),vec2(-1.,3.));
void main(){ vec2 p=v[gl_VertexID]; vUv=p*0.5+0.5; gl_Position=vec4(p,0.,1.); }`;

export const FRAG_BLIT = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uTex;
uniform float uLod;
uniform float uGrain;
/** 1 when drawing into a texture that's read like an uploaded image, top row first. */
uniform float uFlip;
float hash21(vec2 p){ p=fract(p*vec2(123.34,345.45)); p+=dot(p,p+34.345); return fract(p.x*p.y); }
void main(){
  vec2 uv=uFlip>0.5 ? vec2(vUv.x,1.0-vUv.y) : vUv;
  vec3 c=textureLod(uTex,uv,uLod).rgb;
  c+=(hash21(gl_FragCoord.xy)-0.5)*(uGrain*0.02);
  o=vec4(max(c,0.),1.);
}`;
