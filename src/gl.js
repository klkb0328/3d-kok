// 그리기. 점 자료를 텍스처에 담아 두고 면 번호로 꺼내 그린다. 그래서 어떤 면이 찍혔는지 항상 정확히 안다.
const TW = 4096;
const VS = `#version 300 es
precision highp float; precision highp int; precision highp usampler2D;
uniform usampler2D tOrder, tIdx, tVtx; uniform sampler2D tUV, tCol; uniform bool uFlat;
uniform int uFirst; uniform mat4 uMVP; uniform mat3 uNrm; uniform bool uHasUV, uHasCol;
flat out uint vFace; flat out uint vPart; out vec3 vB; out vec3 vN; out vec2 vUV; out vec4 vCol; out vec3 vP; out float vS;
ivec2 at(int i){ return ivec2(i & ${TW - 1}, i >> 12); }
vec3 oct(uint u){ vec2 f = vec2(float(u & 4095u), float((u >> 12) & 4095u)) / 4095.0 * 2.0 - 1.0; vec3 n = vec3(f, 1.0 - abs(f.x) - abs(f.y)); float t = max(-n.z, 0.0); n.x += n.x >= 0.0 ? -t : t; n.y += n.y >= 0.0 ? -t : t; return normalize(n); }
void main(){
  int o = gl_VertexID, f = o / 3, c = o - f * 3;
  uint face = texelFetch(tOrder, at(f + uFirst), 0).r;
  uvec4 id = texelFetch(tIdx, at(int(face)), 0);
  int vi = int(c == 0 ? id.x : c == 1 ? id.y : id.z);
  uvec4 v = texelFetch(tVtx, at(vi), 0);
  vec3 p = uintBitsToFloat(v.xyz);
  vFace = face; vPart = id.w; vB = c == 0 ? vec3(1,0,0) : c == 1 ? vec3(0,1,0) : vec3(0,0,1);
  vN = uNrm * oct(v.w); vS = float(v.w >> 24) / 255.0; vP = uNrm * p;
  vUV = uHasUV ? texelFetch(tUV, at(vi), 0).rg : vec2(0); vCol = uHasCol ? texelFetch(tCol, at(vi), 0) : vec4(1);
  gl_Position = uMVP * vec4(p, 1.0);
}`;
const STATE = `
uniform highp usampler2D tIdx, tState;
ivec2 at(int i){ return ivec2(i & ${TW - 1}, i >> 12); }
void stateAt(uint face, vec3 b, out float hide, out int rid, out float w, out int pend, out float pw){
  uvec4 i = texelFetch(tIdx, at(int(face)), 0);
  uvec4 s0 = texelFetch(tState, at(int(i.x)), 0), s1 = texelFetch(tState, at(int(i.y)), 0), s2 = texelFetch(tState, at(int(i.z)), 0);
  hide = dot(b, vec3(s0.b, s1.b, s2.b)) / 255.0;
  vec3 g = vec3(s0.g, s1.g, s2.g) / 255.0 * b;
  float w0 = g.x + (s1.r == s0.r ? g.y : 0.0) + (s2.r == s0.r ? g.z : 0.0), w1 = g.y + (s0.r == s1.r ? g.x : 0.0) + (s2.r == s1.r ? g.z : 0.0), w2 = g.z + (s0.r == s2.r ? g.x : 0.0) + (s1.r == s2.r ? g.y : 0.0);
  rid = int(s0.r); w = w0; if (w1 > w) { w = w1; rid = int(s1.r); } if (w2 > w) { w = w2; rid = int(s2.r); }
  if (rid == 0) w = 0.0;
  pend = int(max(s0.a, max(s1.a, s2.a))); pw = dot(b, vec3(s0.a > 0u ? 1.0 : 0.0, s1.a > 0u ? 1.0 : 0.0, s2.a > 0u ? 1.0 : 0.0));
}`;
const PAINT = `
uniform sampler2D tPal; uniform int uSel, uOnly; uniform float uFill, uEdge; uniform bool uPeek;
vec3 paint(vec3 base, float w, int rid, float fw){
  if (rid == 0 || (uOnly != 0 && rid != uOnly)) return base;
  vec3 pc = texelFetch(tPal, ivec2(rid, 0), 0).rgb; float a = smoothstep(0.5 - fw, 0.5 + fw, w); if (a <= 0.0) return base;
  float l = dot(base, vec3(0.3, 0.59, 0.11)); bool on = rid == uSel; float per = 7.0 * uEdge, h = abs(fract((gl_FragCoord.x + gl_FragCoord.y) / per) - 0.5) * per; // 옅은 물감 위에 가는 빗금. 밑의 색과 섞여 얼룩처럼 보이지 않게
  vec3 fill = uFill > 0.0 ? mix(mix(base, mix(vec3(l), pc, 0.75) * (0.55 + 0.6 * l), on ? 0.34 : 0.24), pc, (1.0 - smoothstep(0.55 * uEdge, 1.25 * uEdge, h)) * (on ? 0.9 : 0.72)) : mix(base, pc, (1.0 - smoothstep(0.3 * uEdge, 0.7 * uEdge, abs(fract((gl_FragCoord.x + gl_FragCoord.y) / (17.0 * uEdge)) - 0.5) * 17.0 * uEdge)) * 0.68);
  if (uPeek && on) fill = base; // 고른 번호는 테두리만 남겨 밑의 흠이 보이게
  float d = (w - 0.5) / max(fw, 1e-4), e0 = 1.0 - smoothstep(1.6 * uEdge, 2.4 * uEdge, d), e1 = 1.0 - smoothstep(0.5 * uEdge, 1.0 * uEdge, d); if (on) return mix(base, mix(fill, d < 0.8 * uEdge ? vec3(0.1, 0.13, 0.19) : d < 2.1 * uEdge ? vec3(1) : pc, 1.0 - smoothstep(3.8 * uEdge, 4.6 * uEdge, d)), a); fill = mix(fill, pc, e0); fill = mix(fill, vec3(1), e1 * 0.55);
  return mix(base, fill, a);
}`;
const FS = `#version 300 es
precision highp float; precision highp int;
flat in uint vFace; flat in uint vPart; in vec3 vB; in vec3 vN; in vec2 vUV; in vec4 vCol; in vec3 vP; in float vS;
uniform sampler2D tBase, tNormal, tEmis; uniform vec4 uColor; uniform vec3 uEmis; uniform int uAlpha; uniform float uCut, uNS; uniform bool uTex, uNTex, uETex, uAnyHide, uBake, uDouble, uClay; uniform bool uCap, uFlat;
${STATE}${PAINT}
layout(location=0) out vec4 oC;
void main(){
  if (uCap) { if (uAnyHide) { float h, w0, p0; int r0, q0; stateAt(vFace, vB, h, r0, w0, q0, p0); if (h > 0.5) discard; } float s = 0.5 + 0.5 * normalize(vN).y; oC = vec4(vec3(0.66, 0.785, 0.92) + 0.05 * s, 1.0); return; } // 잘린 단면
  vec4 c = uFlat ? vCol : uColor * vCol; if (uTex && !uFlat) c *= texture(tBase, vUV);
  if (uAlpha == 1 && c.a < uCut) discard; if (uAlpha == 2 && c.a < 0.03) discard;
  float hide = 0.0, w = 0.0, pw = 0.0; int rid = 0, pend = 0;
  if (uAnyHide || uBake) stateAt(vFace, vB, hide, rid, w, pend, pw);
  if (uAnyHide && hide > 0.5) discard;
  vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
  if (uNTex && !uFlat) { vec3 dp1 = dFdx(vP), dp2 = dFdy(vP); vec2 d1 = dFdx(vUV), d2 = dFdy(vUV); vec3 a = cross(dp2, n), b = cross(n, dp1); vec3 T = a * d1.x + b * d2.x, B = a * d1.y + b * d2.y; float m = max(dot(T, T), dot(B, B)); if (m > 0.0) { float s = inversesqrt(m); vec3 q = texture(tNormal, vUV).xyz * 2.0 - 1.0; q.xy *= uNS; n = normalize(T * s * q.x - B * s * q.y + n * q.z); } }
  float key = max(0.0, dot(n, normalize(vec3(-0.35, 0.55, 0.76)))), fill = max(0.0, dot(n, normalize(vec3(0.7, -0.1, 0.5)))), up = n.y * 0.5 + 0.5, rim = pow(1.0 - max(0.0, n.z), 3.0);
  float cav = clamp((vS - 0.5) * 2.0, -1.0, 1.0);
  vec3 base = uClay ? c.rgb * vec3(0.785, 0.79, 0.80) : c.rgb; if (!uTex) base += 0.13 * (1.0 - smoothstep(0.04, 0.34, max(base.r, max(base.g, base.b)))); // 새까만 재질도 모양은 보이게
  float li = (uClay ? 0.34 : 0.50) + (uClay ? 0.58 : 0.46) * key + 0.12 * fill + 0.10 * up;
  li *= 1.0 + cav * (uClay ? (cav > 0.0 ? 0.35 : 0.75) : (cav > 0.0 ? 0.08 : 0.25)); if (uClay) li += 0.3 * exp(-li * 5.5); // 깊은 구석도 새까맣지 않게
  float lum = dot(base, vec3(0.3, 0.59, 0.11)), dk = 1.0 - smoothstep(0.08, 0.5, lum); // 어두운 색은 곱하기만으로는 굴곡이 안 보여서 옅은 윤기와 골짜기 그늘을 더한다
  vec3 col = base * li + rim * (0.05 + 0.06 * dk); float hs = max(0.0, dot(n, normalize(vec3(-0.35, 0.55, 1.76)))); col += dk * (0.13 * pow(hs, 14.0) + 0.05 * key + 0.05 * fill + 0.06 * min(cav, 0.0)); col = max(col, 0.0);
  float mx = max(col.r, max(col.g, col.b)); if (mx > 0.8) col *= (0.8 + 0.19 * (1.0 - exp((0.8 - mx) / 0.19))) / mx; // 흰색이 하얗게 날아가지 않게
  vec3 e = uEmis; if (uETex) e *= uFlat ? vec3(0) : texture(tEmis, vUV).rgb; col += e * 0.6;
  if (uBake) col = paint(col, w, rid, clamp(fwidth(w), 0.02, 0.35));
  oC = vec4(min(col, vec3(1)), uAlpha == 2 ? c.a : 1.0);
}`;
const FID = `#version 300 es
precision highp float; precision highp int;
flat in uint vFace; flat in uint vPart; in vec3 vB; in vec3 vN; in vec2 vUV; in vec4 vCol; in vec3 vP; in float vS;
uniform sampler2D tBase; uniform vec4 uColor; uniform int uAlpha; uniform float uCut; uniform bool uTex, uAnyHide; uniform uint uTile;
${STATE}
layout(location=0) out uint oI; layout(location=1) out uint oB;
void main(){
  if (uAlpha > 0) { float a = uColor.a * vCol.a; if (uTex) a *= texture(tBase, vUV).a; if (a < (uAlpha == 1 ? uCut : 0.15)) discard; }
  if (uAnyHide) { float h, w, pw; int r, p; stateAt(vFace, vB, h, r, w, p, pw); if (h > 0.5) discard; }
  oI = (vFace + 1u) | (uTile << 25); vec3 b = clamp(vB, 0.0, 1.0); oB = packUnorm2x16(b.xy);
}`;
// 뒷면까지 함께 적는다. 겉면이 늘 앞에 오고, 둘째 그림에는 겉면인지를 적는다
const FIDB = FID.replace('uniform uint uTile;', 'uniform uint uTile; uniform bool uTwo;').replace(
  'vec3 b = clamp(vB, 0.0, 1.0); oB = packUnorm2x16(b.xy);',
  'bool fr = gl_FrontFacing || uTwo; oB = fr ? 1u : 0u; gl_FragDepth = gl_FragCoord.z * 0.5 + (fr ? 0.0 : 0.5);',
);
// 앞뒤를 있는 그대로 잰다. 벽 너머로 비치는 것을 찾을 때 쓴다
const FIDT = FIDB.replace('gl_FragCoord.z * 0.5 + (fr ? 0.0 : 0.5)', 'gl_FragCoord.z + (fr ? 0.0 : 2e-5 + fwidth(gl_FragCoord.z))');
const VQ = `#version 300 es
out vec2 vQ; void main(){ vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0); vQ = p * 0.5 + 0.5; gl_Position = vec4(p, 0, 1); }`;
// 이미 그려 둔 그림 위에 칠, 부위 색, 강조만 얹는다. 삼각형이 아무리 많아도 화면 크기만큼만 일한다.
const FOV = `#version 300 es
precision highp float; precision highp int;
in vec2 vQ; uniform sampler2D tColor; uniform highp usampler2D tID, tBary; uniform sampler2D tPart; uniform bool uID; uniform float uTint; uniform int uHiPart; uniform bool uHi; uniform int uHiP; uniform uvec4 uHiSet[2]; uniform float uDim; uniform vec3 uHiCol; uniform highp usampler2D tIsl; uniform bool uUV; uniform int uIsl; uniform float uLine;
${STATE}${PAINT}
out vec4 oC;
uint islOf(uint q){ return texelFetch(tIsl, at(int(texelFetch(tIdx, at(int((q & 33554431u) - 1u)), 0).x)), 0).r; } // 텍스처에서 이어진 조각의 번호
bool cut(ivec2 p, uint me){ uint q = texelFetch(tID, p, 0).r; return q == 0u || islOf(q) != me; }
bool inSet(uint l){ return ((uHiSet[l >> 7][(l >> 5) & 3u] >> (l & 31u)) & 1u) == 1u; }
bool hiF(uint a){ return uHiP < 0 ? inSet((a >> 8) & 255u) : int(a & 255u) == (uHiP & 255) && (uHiP < 256 || inSet((a >> 8) & 255u)); }
bool hiAt(ivec2 p){ uint q = texelFetch(tID, p, 0).r; return q != 0u && hiF(texelFetch(tIdx, at(int((q & 33554431u) - 1u)), 0).w); }
void main(){
  vec4 c = texture(tColor, vQ); vec3 col = c.rgb;
  if (uID) {
    ivec2 sz = textureSize(tID, 0), p = min(ivec2(vQ * vec2(sz)), sz - 1); uint q = texelFetch(tID, p, 0).r;
    if (uUV && q == 0u && c.a > 0.5) col = mix(col, vec3(0.95, 0.957, 0.968), 0.8); // 모델이 안 쓰는 자리
    if (q != 0u) {
      if (uUV || uIsl >= 0) { uint me = islOf(q); if (int(me) == uIsl) { int e = max(2, int(uEdge * 3.0 + 0.5)); bool rim = cut(p + ivec2(e, 0), me) || cut(p + ivec2(0, e), me) || cut(p - ivec2(e, 0), me) || cut(p - ivec2(0, e), me); col = mix(col, vec3(0.941, 0.251, 0.169), rim ? 0.95 : 0.1); } if (uUV) { int e = max(1, int(uEdge + 0.5)); if (cut(p + ivec2(e, 0), me) || cut(p + ivec2(0, e), me) || cut(p - ivec2(e, 0), me) || cut(p - ivec2(0, e), me)) col = mix(col, vec3(0.1, 0.13, 0.19), uLine); } }
      uint face = (q & 33554431u) - 1u; vec2 bb = unpackUnorm2x16(texelFetch(tBary, p, 0).r); vec3 b = vec3(bb, max(0.0, 1.0 - bb.x - bb.y));
      float h, w, pw; int rid, pend; stateAt(face, b, h, rid, w, pend, pw);
      uint a = texelFetch(tIdx, at(int(face)), 0).w; int part = int(a & 255u);
      if (pend > 0 && pw > 0.5) part = pend - 1;
      if (uTint > 0.0) { vec3 pc = texelFetch(tPart, ivec2(part, 0), 0).rgb; float l = dot(col, vec3(0.3, 0.59, 0.11)); col = mix(col, pc * (0.35 + 0.8 * l), uTint); }
      if (uHiPart >= 0 && part != uHiPart) col = mix(col, vec3(dot(col, vec3(0.333))) * 0.5 + 0.42, uDim);
      if (uHi && hiF(a)) { col = mix(col, uHiCol, 0.45); if (!hiAt(p + ivec2(2, 0)) || !hiAt(p - ivec2(2, 0)) || !hiAt(p + ivec2(0, 2)) || !hiAt(p - ivec2(0, 2))) col = mix(uHiCol, vec3(1), 0.5); }
      if (uUV && h > 0.5) col = mix(col, vec3(0.82, 0.86, 0.91), 0.7);
      col = paint(col, w, rid, uUV ? 0.12 : clamp(fwidth(w), 0.02, 0.35));
    }
  }
  oC = vec4(col, uUV ? 1.0 : c.a);
}`;
// UV 도면: 면을 텍스처 자리에 그린다. uRect = 화면에서의 크기와 자리
const VUV = `#version 300 es
precision highp float; precision highp int; precision highp usampler2D;
uniform usampler2D tOrder, tIdx, tState; uniform sampler2D tUV; uniform int uFirst; uniform vec4 uRect; uniform bool uTop;
flat out uint vFace; out vec3 vB;
ivec2 at(int i){ return ivec2(i & ${TW - 1}, i >> 12); }
bool ink(uint i){ uvec4 s = texelFetch(tState, at(int(i)), 0); return s.r > 0u && s.g > 100u; }
void main(){ int o = gl_VertexID, f = o / 3, c = o - f * 3; uint face = texelFetch(tOrder, at(f + uFirst), 0).r; uvec4 id = texelFetch(tIdx, at(int(face)), 0);
  vec2 u0 = texelFetch(tUV, at(int(id.x)), 0).rg, u1 = texelFetch(tUV, at(int(id.y)), 0).rg, u2 = texelFetch(tUV, at(int(id.z)), 0).rg;
  vec2 u = (c == 0 ? u0 : c == 1 ? u1 : u2) - floor((u0 + u1 + u2) / 3.0); vFace = face; vB = c == 0 ? vec3(1,0,0) : c == 1 ? vec3(0,1,0) : vec3(0,0,1);
  gl_Position = vec4(vec2(u.x, 1.0 - u.y) * uRect.xy + uRect.zw, 0, 1); if (uTop && !(ink(id.x) || ink(id.y) || ink(id.z))) gl_Position = vec4(2, 2, 2, 1); }`;
const FUV = `#version 300 es
precision highp float; precision highp int; flat in uint vFace; in vec3 vB; uniform uint uTile;
layout(location=0) out uint oI; layout(location=1) out uint oB; void main(){ oI = (vFace + 1u) | (uTile << 25); oB = packUnorm2x16(clamp(vB, 0.0, 1.0).xy); }`;
const VPIC = `#version 300 es
uniform vec4 uRect; out vec2 vQ; void main(){ vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1); vQ = vec2(p.x, 1.0 - p.y); gl_Position = vec4(p * uRect.xy + uRect.zw, 0, 1); }`;
const FPIC = `#version 300 es
precision highp float; in vec2 vQ; uniform sampler2D tM; uniform vec4 uCol; out vec4 oC; void main(){ oC = vec4(texture(tM, vQ).rgb * uCol.rgb, 1); }`;
const FCUT = `#version 300 es
precision highp float; in vec2 vQ; uniform sampler2D tM; out vec4 oC; void main(){ vec4 c = texture(tM, vQ); if (c.a < 0.5) discard; oC = vec4(c.rgb, 1); }`;
// 텍스처 자리에 그리는 흑백 그림
const VMASK = `#version 300 es
precision highp float; precision highp int; precision highp usampler2D;
uniform usampler2D tOrder, tIdx, tVtx; uniform sampler2D tUV; uniform int uFirst; uniform vec2 uOff; uniform vec4 uWin;
flat out uint vFace; out vec3 vB;
ivec2 at(int i){ return ivec2(i & ${TW - 1}, i >> 12); }
void main(){ int o = gl_VertexID, f = o / 3, c = o - f * 3; uint face = texelFetch(tOrder, at(f + uFirst), 0).r; uvec4 id = texelFetch(tIdx, at(int(face)), 0);
  int i0 = int(id.x); vec2 u0 = texelFetch(tUV, at(int(id.x)), 0).rg, u1 = texelFetch(tUV, at(int(id.y)), 0).rg, u2 = texelFetch(tUV, at(int(id.z)), 0).rg;
  vec2 fl = floor((u0 + u1 + u2) / 3.0); vec2 u = (c == 0 ? u0 : c == 1 ? u1 : u2) - fl + uOff; u = (u - uWin.xy) / uWin.zw;
  vFace = face; vB = c == 0 ? vec3(1,0,0) : c == 1 ? vec3(0,1,0) : vec3(0,0,1); gl_Position = vec4(u * 2.0 - 1.0, 0, 1); }`;
const FMASK = `#version 300 es
precision highp float; precision highp int; flat in uint vFace; in vec3 vB; uniform int uOnly;
${STATE}
out vec4 oC; void main(){ float h, w, pw; int r, p; stateAt(vFace, vB, h, r, w, p, pw); if (r == 0 || w < 0.5 || (uOnly > 0 && r != uOnly)) discard; oC = vec4(1); }`;
const FALL = `#version 300 es
precision highp float; out vec4 oC; void main(){ oC = vec4(1); }`;
const FDILATE = `#version 300 es
precision highp float; uniform sampler2D tM, tOcc; uniform bool uAll; out vec4 oC; void main(){ ivec2 p = ivec2(gl_FragCoord.xy), s = textureSize(tM, 0) - 1; float m = texelFetch(tM, p, 0).r; if (m > 0.5 || !uAll && texelFetch(tOcc, p, 0).r > 0.5) { oC = vec4(vec3(m), 1); return; } for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) m = max(m, texelFetch(tM, clamp(p + ivec2(x, y), ivec2(0), s), 0).r); oC = vec4(vec3(m), 1); }`;

export class Renderer {
  constructor(canvas) {
    const gl = (this.gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: true,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    }));
    if (!gl) throw new Error('nowebgl');
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    this.gpu = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    this.soft = /swiftshader|llvmpipe|basic render|software/i.test(this.gpu);
    this.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.samples = this.soft ? 0 : Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    this.aniso = aniso;
    this.P = {
      color: this.prog(VS, FS),
      id: this.prog(VS, FID),
      over: this.prog(VQ, FOV),
      mask: this.prog(VMASK, FMASK),
      all: this.prog(VMASK, FALL),
      dil: this.prog(VQ, FDILATE),
      uv: this.prog(VUV, FUV),
      pic: this.prog(VPIC, FPIC),
      cut: this.prog(VPIC, FCUT),
      idb: this.prog(VS, FIDB),
      idt: this.prog(VS, FIDT),
    };
    this.vao = gl.createVertexArray();
    this.white = this.tex2d(1, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    this.pal = this.tex2d(256, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(1024));
    this.partPal = this.tex2d(256, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(1024));
    this.mat = [];
    this.M = null;
    this.anyHide = false;
    this.sel = -1;
  }
  prog(vs, fs) {
    const gl = this.gl,
      p = gl.createProgram();
    for (const [t, s] of [
      [gl.VERTEX_SHADER, vs],
      [gl.FRAGMENT_SHADER, fs],
    ]) {
      const o = gl.createShader(t);
      gl.shaderSource(o, s);
      gl.compileShader(o);
      if (!gl.getShaderParameter(o, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error('shader ' + gl.getShaderInfoLog(o));
      gl.attachShader(p, o);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error('link ' + gl.getProgramInfoLog(p));
    const u = {},
      n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    let unit = 0;
    gl.useProgram(p);
    for (let i = 0; i < n; i++) {
      const a = gl.getActiveUniform(p, i),
        l = gl.getUniformLocation(p, a.name);
      u[a.name] = l;
      if (a.type === gl.SAMPLER_2D || a.type === gl.UNSIGNED_INT_SAMPLER_2D) {
        gl.uniform1i(l, unit);
        u['$' + a.name] = unit++;
      }
    }
    return { p, u };
  }
  tex2d(w, h, inf, f, t, data, filter) {
    const gl = this.gl,
      x = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, x);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, inf, w, h, 0, f, t, data || null);
    const q = filter || gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, q);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, q);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return x;
  }
  dataTex(arr, comp, inf, f, t) {
    // 1차원 자료를 4096칸 너비로 접어 올린다
    const n = arr.length / comp,
      h = Math.max(1, Math.ceil(n / TW));
    if (h > this.maxTex) throw new Error('toobig');
    const x = this.tex2d(TW, h, inf, f, t, null),
      gl = this.gl,
      full = Math.floor(n / TW);
    if (full) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TW, full, f, t, arr.subarray(0, full * TW * comp));
    const rest = n - full * TW;
    if (rest) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, full, rest, 1, f, t, arr.subarray(full * TW * comp));
    return x;
  }
  bind(P, name, tex) {
    const gl = this.gl,
      u = P.u['$' + name];
    if (u === undefined) return;
    gl.activeTexture(gl.TEXTURE0 + u);
    gl.bindTexture(gl.TEXTURE_2D, tex);
  }
  dispose() {
    const gl = this.gl;
    for (const k of ['tIdx', 'tVtx', 'tUV', 'tCol', 'tFlat', 'tState', 'tOrder', 'tIsl'])
      if (this[k]) {
        gl.deleteTexture(this[k]);
        this[k] = null;
      }
    for (const t of this.mat) for (const k of ['base', 'normal', 'emis']) if (t[k]) gl.deleteTexture(t[k]);
    this.mat = [];
    for (const t of this.imgTex || []) if (t) gl.deleteTexture(t);
    this.imgTex = [];
  }

  setModel(M) {
    const gl = this.gl;
    this.dispose();
    this.M = M;
    this.tVtx = this.dataTex(M.vtx, 4, gl.RGBA32UI, gl.RGBA_INTEGER, gl.UNSIGNED_INT);
    this.tUV = M.uv ? this.dataTex(M.uv, 2, gl.RG32F, gl.RG, gl.FLOAT) : null;
    this.tCol = M.col ? this.dataTex(M.col, 4, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE) : null;
    this.tFlat = M.vcol ? this.dataTex(M.vcol, 4, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE) : null;
    this.state = new Uint8Array(Math.ceil(M.nV / TW) * TW * 4);
    this.tState = this.dataTex(this.state, 4, gl.RGBA8UI, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE);
    this.dirtyRows = new Set();
    const nL = M.lod ? M.lod.tri.length / 3 : 0;
    this.nAll = M.nF + nL;
    if (this.nAll >= 33554430) throw new Error('toobig');
    this.idx = new Uint32Array(this.nAll * 4);
    for (let f = 0; f < M.nF; f++) {
      this.idx[f * 4] = M.tri[f * 3];
      this.idx[f * 4 + 1] = M.tri[f * 3 + 1];
      this.idx[f * 4 + 2] = M.tri[f * 3 + 2];
    }
    for (let f = 0; f < nL; f++) {
      const o = (M.nF + f) * 4;
      this.idx[o] = M.lod.tri[f * 3];
      this.idx[o + 1] = M.lod.tri[f * 3 + 1];
      this.idx[o + 2] = M.lod.tri[f * 3 + 2];
    }
    this.tIdx = this.dataTex(this.idx, 4, gl.RGBA32UI, gl.RGBA_INTEGER, gl.UNSIGNED_INT);
    this.imgTex = M.images.map((im, i) => (im.bmp ? this.imageTex(im, i) : null));
    const wrap = w => (w === 33071 ? gl.CLAMP_TO_EDGE : w === 33648 ? gl.MIRRORED_REPEAT : gl.REPEAT);
    this.mat = M.mats.map(m => ({ m, wrapS: wrap(m.wrapS), wrapT: wrap(m.wrapT) }));
    this.clay = !M.images.some(i => i.bmp) && !M.col && M.mats.every(m => Math.min(...m.color.slice(0, 3)) > 0.75);
    this.samp = gl.createSampler();
    this.sampCache = new Map();
  }
  imageTex(im) {
    const gl = this.gl,
      x = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, x);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, im.bmp);
    gl.generateMipmap(gl.TEXTURE_2D);
    if (this.aniso && !this.soft) gl.texParameterf(gl.TEXTURE_2D, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    return x;
  }
  sampler(s, t) {
    const k = s + ',' + t;
    let o = this.sampCache.get(k);
    if (!o) {
      const gl = this.gl;
      o = gl.createSampler();
      gl.samplerParameteri(o, gl.TEXTURE_WRAP_S, s);
      gl.samplerParameteri(o, gl.TEXTURE_WRAP_T, t);
      gl.samplerParameteri(o, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.samplerParameteri(o, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      if (this.aniso && !this.soft) gl.samplerParameterf(o, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
      this.sampCache.set(k, o);
    }
    return o;
  }

  // 면마다 부위와 덩어리 번호 -> 부위별로 이어 그릴 수 있게 순서를 만든다
  setParts(faceP, k, faceLump) {
    const gl = this.gl,
      M = this.M,
      n = this.nAll,
      nm = Math.max(1, M.mats.length + 1);
    const matOf = f => {
      const s = f < M.nF ? f : M.lod.src[f - M.nF];
      return M.prims[M.facePrim[M.src[s]]].material + 1;
    };
    const key = new Uint32Array(n),
      cnt = new Uint32Array(2 * k * nm + 1);
    for (let f = 0; f < n; f++) {
      const s = f < M.nF ? f : M.lod.src[f - M.nF],
        q = (f < M.nF ? 0 : k * nm) + faceP[s] * nm + matOf(f);
      key[f] = q;
      cnt[q + 1]++;
      this.idx[f * 4 + 3] = faceP[s] | (faceLump[s] << 8);
    }
    for (let i = 0; i < 2 * k * nm; i++) cnt[i + 1] += cnt[i];
    const mk = b =>
      Array.from({ length: k }, (_, p) => {
        const d = [];
        for (let m = 0; m < nm; m++) {
          const q = b + p * nm + m,
            c = cnt[q + 1] - cnt[q];
          if (c) d.push({ mat: m - 1, first: cnt[q], count: c });
        }
        return d;
      });
    this.full = mk(0);
    this.lod = M.lod ? mk(k * nm) : this.full;
    this.k = k;
    const cur = cnt.slice(),
      order = new Uint32Array(n);
    for (let f = 0; f < n; f++) order[cur[key[f]]++] = f;
    if (this.tOrder) gl.deleteTexture(this.tOrder);
    this.tOrder = this.dataTex(order, 1, gl.R32UI, gl.RED_INTEGER, gl.UNSIGNED_INT);
    this.order = order;
    gl.bindTexture(gl.TEXTURE_2D, this.tIdx);
    const h = Math.floor(n / TW);
    if (h) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TW, h, gl.RGBA_INTEGER, gl.UNSIGNED_INT, this.idx.subarray(0, h * TW * 4));
    if (n - h * TW)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, h, n - h * TW, 1, gl.RGBA_INTEGER, gl.UNSIGNED_INT, this.idx.subarray(h * TW * 4));
  }
  setPalette(which, cols) {
    const d = new Uint8Array(1024);
    cols.forEach((c, i) => {
      if (i < 256 && c) {
        d[i * 4] = c[0];
        d[i * 4 + 1] = c[1];
        d[i * 4 + 2] = c[2];
        d[i * 4 + 3] = 255;
      }
    });
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, which === 'part' ? this.partPal : this.pal);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, d);
  }
  // 점 상태: r=번호칸, g=칠 정도, b=숨김 정도, a=부위 미리 보기
  touch(v) {
    this.dirtyRows.add(v >> 12);
  }
  flush() {
    if (!this.dirtyRows.size) return;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.tState);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const rows = [...this.dirtyRows].sort((a, b) => a - b);
    this.dirtyRows.clear();
    for (let i = 0; i < rows.length;) {
      let j = i;
      while (j + 1 < rows.length && rows[j + 1] - rows[j] <= 2) j++;
      const a = rows[i],
        b = rows[j] + 1;
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, a, TW, b - a, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, this.state.subarray(a * TW * 4, b * TW * 4));
      i = j + 1;
    }
  }

  target(w, h) {
    return { w, h, free: null };
  }
  ensure(t, w, h, samples = this.samples) {
    const gl = this.gl;
    if (t.w === w && t.h === h && t.fb) return;
    this.freeTarget(t);
    t.w = w;
    t.h = h;
    t.color = this.tex2d(w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.LINEAR);
    t.fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.color, 0);
    if (samples) {
      t.ms = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.ms);
      t.rc = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, t.rc);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, t.rc);
      t.rd = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, t.rd);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, t.rd);
    }
    t.id = this.tex2d(w, h, gl.R32UI, gl.RED_INTEGER, gl.UNSIGNED_INT, null);
    t.bary = this.tex2d(w, h, gl.R32UI, gl.RED_INTEGER, gl.UNSIGNED_INT, null);
    t.idfb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.idfb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.id, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, t.bary, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    t.d2 = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, t.d2);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, t.d2);
    if (!samples) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, t.d2);
    }
    t.hasID = false;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  freeTarget(t) {
    const gl = this.gl;
    for (const k of ['color', 'id', 'bary']) if (t[k]) gl.deleteTexture(t[k]);
    for (const k of ['fb', 'ms', 'idfb']) if (t[k]) gl.deleteFramebuffer(t[k]);
    for (const k of ['rc', 'rd', 'd2']) if (t[k]) gl.deleteRenderbuffer(t[k]);
    for (const k of ['color', 'id', 'bary', 'fb', 'ms', 'idfb', 'rc', 'rd', 'd2']) t[k] = null;
  }

  // views: [{ mvp, nrm, parts: null|[부위...], tile, clip }]
  draw(P, views, lod, idPass, cap, both) {
    // both: 뒷면도 그린다
    const gl = this.gl,
      M = this.M,
      u = P.u;
    gl.bindVertexArray(this.vao);
    this.bind(P, 'tOrder', this.tOrder);
    this.bind(P, 'tIdx', this.tIdx);
    this.bind(P, 'tVtx', this.tVtx);
    this.bind(P, 'tState', this.tState);
    this.bind(P, 'tPal', this.pal);
    this.bind(P, 'tUV', this.tUV || this.white);
    const flat = lod && !idPass && !!this.tFlat;
    this.bind(P, 'tCol', flat ? this.tFlat : this.tCol || this.white); // 가벼운 모양은 텍스처 조각을 넘나들어 금이 가 보인다. 점 색으로 칠한다
    gl.uniform1i(u.uHasUV, this.tUV ? 1 : 0);
    gl.uniform1i(u.uHasCol, flat || this.tCol ? 1 : 0);
    if (u.uFlat) gl.uniform1i(u.uFlat, flat ? 1 : 0);
    gl.uniform1i(u.uAnyHide, this.anyHide ? 1 : 0);
    if (u.uClay) gl.uniform1i(u.uClay, this.clay ? 1 : 0);
    const set = lod ? this.lod : this.full,
      byMat = new Map();
    for (const v of views) {
      gl.uniformMatrix4fv(u.uMVP, false, v.mvp);
      gl.uniformMatrix3fv(u.uNrm, false, v.nrm);
      if (idPass && u.uTile) gl.uniform1ui(u.uTile, v.tile || 0);
      if (v.sc) {
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(...v.sc);
      }
      byMat.clear();
      const ps = v.parts || set.map((_, i) => i);
      for (const p of ps)
        for (const d of set[p] || []) {
          let l = byMat.get(d.mat);
          if (!l) byMat.set(d.mat, (l = []));
          const e = l[l.length - 1];
          if (e && e[0] + e[1] === d.first) e[1] += d.count;
          else l.push([d.first, d.count]);
        }
      for (const [mi, l] of byMat) {
        if (cap && mi >= 0 && this.mat[mi].m.double) continue;
        this.useMat(P, mi, idPass);
        if (cap) gl.cullFace(gl.FRONT);
        if (both) {
          gl.disable(gl.CULL_FACE);
          gl.uniform1i(u.uTwo, mi >= 0 && this.mat[mi].m.double ? 1 : 0);
        }
        for (const [a, c] of l) {
          gl.uniform1i(u.uFirst, a);
          gl.drawArrays(gl.TRIANGLES, 0, c * 3);
        }
      }
      if (v.sc) gl.disable(gl.SCISSOR_TEST);
    }
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.disable(gl.CULL_FACE);
    for (const n of ['tBase', 'tNormal', 'tEmis']) if (u['$' + n] !== undefined) gl.bindSampler(u['$' + n], null);
  }
  useMat(P, i, idPass) {
    const gl = this.gl,
      u = P.u,
      o = i >= 0 ? this.mat[i] : null,
      m = o
        ? o.m
        : {
            color: [1, 1, 1, 1],
            alpha: 'OPAQUE',
            cutoff: 0.5,
            double: false,
            emissive: [0, 0, 0],
            image: -1,
            normal: -1,
            emissiveImage: -1,
          };
    const T = (n, img) => {
      const t = img >= 0 && this.imgTex[img],
        k = u['$' + n];
      if (k === undefined) return false;
      this.bind(P, n, t || this.white);
      gl.bindSampler(k, t ? this.sampler(o.wrapS, o.wrapT) : null);
      return !!t;
    };
    gl.uniform4fv(
      u.uColor,
      m.color.map((v, k) => (k < 3 ? Math.pow(v, 1 / 2.2) : v)),
    );
    gl.uniform1i(u.uTex, T('tBase', m.image) ? 1 : 0);
    gl.uniform1i(u.uAlpha, m.alpha === 'MASK' ? 1 : m.alpha === 'BLEND' ? 2 : 0);
    gl.uniform1f(u.uCut, m.cutoff);
    if (!idPass) {
      gl.uniform1i(u.uNTex, T('tNormal', m.normal) ? 1 : 0);
      gl.uniform1f(u.uNS, m.normalScale || 1);
      gl.uniform1i(u.uETex, T('tEmis', m.emissiveImage) ? 1 : 0);
      gl.uniform3fv(
        u.uEmis,
        m.emissive.map(v => Math.pow(v, 1 / 2.2)),
      );
      if (m.alpha === 'BLEND' && this.samples) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      else gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    }
    if (m.double) gl.disable(gl.CULL_FACE);
    else {
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
    }
  }
  setCut(m, k = 'tCut') {
    const gl = this.gl;
    if (this[k]) gl.deleteTexture(this[k]);
    this[k] = m && m.px ? this.tex2d(m.w, m.h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, m.px) : null;
  } // 떼어 낸 자리와 구멍. 모델 밑에 깐다
  color(
    t,
    views,
    { lod = false, bake = false, bg = [0, 0, 0, 0], cap = false, fill = 1, edge = 1, only = 0, under = null, cut = this.tCut } = {},
  ) {
    const gl = this.gl,
      P = this.P.color;
    this.flush();
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.ms || t.fb);
    gl.viewport(0, 0, t.w, t.h);
    gl.clearColor(...bg);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.BLEND);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(P.p);
    gl.uniform1i(P.u.uBake, bake ? 1 : 0);
    gl.uniform1i(P.u.uSel, this.sel);
    gl.uniform1i(P.u.uPeek, this.peek ? 1 : 0);
    gl.uniform1f(P.u.uFill, fill);
    gl.uniform1f(P.u.uEdge, edge);
    gl.uniform1i(P.u.uOnly, only);
    if (cap) {
      gl.uniform1i(P.u.uCap, 1);
      gl.disable(gl.DEPTH_TEST);
      this.draw(P, views, lod || bake, false, true);
      gl.enable(gl.DEPTH_TEST);
    }
    if (under && cut) {
      const C = this.P.cut;
      gl.useProgram(C.p);
      gl.bindVertexArray(this.vao);
      gl.disable(gl.DEPTH_TEST);
      this.bind(C, 'tM', cut);
      gl.bindSampler(C.u.$tM, null);
      gl.uniform4fv(C.u.uRect, under);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.enable(gl.DEPTH_TEST);
      gl.useProgram(P.p);
    }
    if (cap) this.walls(P, views, lod, false);
    gl.uniform1i(P.u.uCap, 0);
    this.draw(P, views, lod, false);
    if (t.ms) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, t.ms);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, t.fb);
      gl.blitFramebuffer(0, 0, t.w, t.h, 0, 0, t.w, t.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    t.hasID = false;
  }
  walls(P, views, lod, idPass) {
    // 부위를 떼어 낸 자리로 들여다보이는 안쪽 벽. 색은 이미 하늘색으로 깔려 있으니 깊이만 적어, 벽 너머의 것이 비치지 않게 한다
    const l = views.filter(v => v.wall);
    if (!l.length) return;
    const gl = this.gl;
    gl.colorMask(false, false, false, false);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1, 4);
    this.draw(P, l, lod, idPass, true);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.colorMask(true, true, true, true);
  }
  ids(t, views, lod = false, both = false) {
    const gl = this.gl,
      P = both === 2 ? this.P.idt : both ? this.P.idb : this.P.id;
    this.flush();
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.idfb);
    gl.viewport(0, 0, t.w, t.h);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.BLEND);
    gl.clearBufferuiv(gl.COLOR, 0, new Uint32Array(4));
    gl.clearBufferuiv(gl.COLOR, 1, new Uint32Array(4));
    gl.clearBufferfv(gl.DEPTH, 0, new Float32Array([1]));
    gl.useProgram(P.p);
    if (!both) this.walls(P, views, lod, true);
    this.draw(P, views, lod, true, false, both);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    t.hasID = true;
  }
  setIslands(isl) {
    const gl = this.gl;
    if (this.tIsl) gl.deleteTexture(this.tIsl);
    this.tIsl = this.dataTex(isl, 1, gl.R32UI, gl.RED_INTEGER, gl.UNSIGNED_INT);
  }
  // UV 도면. views: [{ rect, image, mats, tile }]. pick이면 면 번호까지 적는다
  uvPage(t, views, bg, pick, over) {
    const gl = this.gl,
      A = this.P.pic,
      B = this.P.uv;
    this.flush();
    gl.bindVertexArray(this.vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
    gl.viewport(0, 0, t.w, t.h);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.clearColor(bg[0], bg[1], bg[2], 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(A.p);
    for (const v of views) {
      const x = v.image >= 0 && this.imgTex[v.image];
      this.bind(A, 'tM', x || this.white);
      gl.bindSampler(A.u.$tM, x ? this.sampler(gl.CLAMP_TO_EDGE, gl.CLAMP_TO_EDGE) : null);
      gl.uniform4fv(A.u.uCol, x ? [1, 1, 1, 1] : [0.86, 0.87, 0.88, 1]);
      gl.uniform4fv(A.u.uRect, v.rect);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.bindSampler(A.u.$tM, null);
    t.hasID = false;
    if (pick) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.idfb);
      gl.clearBufferuiv(gl.COLOR, 0, new Uint32Array(4));
      gl.clearBufferuiv(gl.COLOR, 1, new Uint32Array(4));
      gl.useProgram(B.p);
      this.bind(B, 'tOrder', this.tOrder);
      this.bind(B, 'tIdx', this.tIdx);
      this.bind(B, 'tUV', this.tUV);
      this.bind(B, 'tState', this.tState);
      gl.enable(gl.SCISSOR_TEST);
      for (const v of views) {
        const [a, b, c, d] = v.rect,
          x0 = Math.max(0, Math.round(((c + 1) / 2) * t.w)),
          x1 = Math.min(t.w, Math.round(((c + a + 1) / 2) * t.w)),
          y0 = Math.max(0, Math.round(((d + 1) / 2) * t.h)),
          y1 = Math.min(t.h, Math.round(((d + b + 1) / 2) * t.h));
        if (x1 <= x0 || y1 <= y0) continue;
        gl.scissor(x0, y0, x1 - x0, y1 - y0);
        gl.uniform4fv(B.u.uRect, v.rect);
        gl.uniform1ui(B.u.uTile, v.tile);
        for (const top of over ? [0, 1] : [0]) {
          gl.uniform1i(B.u.uTop, top);
          for (const l of this.full)
            for (const q of l)
              if (v.mats.has(q.mat)) {
                gl.uniform1i(B.u.uFirst, q.first);
                gl.drawArrays(gl.TRIANGLES, 0, q.count * 3);
              }
        }
      } // 여러 면이 겹친 자리에서는 칠한 면이 위로 오게 한 번 더
      gl.disable(gl.SCISSOR_TEST);
      t.hasID = true;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  readIDs(t, at = 0) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.idfb);
    gl.readBuffer(gl.COLOR_ATTACHMENT0 + at);
    gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
    if (this.readFmt === undefined)
      this.readFmt =
        gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_FORMAT) === gl.RED_INTEGER &&
        gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE) === gl.UNSIGNED_INT;
    let out;
    if (this.readFmt) {
      out = new Uint32Array(t.w * t.h);
      gl.readPixels(0, 0, t.w, t.h, gl.RED_INTEGER, gl.UNSIGNED_INT, out);
    } else {
      const r = new Uint32Array(t.w * t.h * 4);
      gl.readPixels(0, 0, t.w, t.h, gl.RGBA_INTEGER, gl.UNSIGNED_INT, r);
      out = new Uint32Array(t.w * t.h);
      for (let i = 0; i < out.length; i++) out[i] = r[i * 4];
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return out;
  }
  // 화면(또는 fb)에 얹어 내보내기. rect = [x, y(아래부터), w, h]
  show(t, fb, rect, o = {}) {
    const gl = this.gl,
      P = this.P.over,
      u = P.u;
    this.flush();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.viewport(...rect);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(...rect);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    if (o.blend) {
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    } else gl.disable(gl.BLEND);
    gl.useProgram(P.p);
    gl.bindVertexArray(this.vao);
    this.bind(P, 'tColor', t.color);
    this.bind(P, 'tID', t.id);
    this.bind(P, 'tBary', t.bary);
    this.bind(P, 'tIdx', this.tIdx);
    this.bind(P, 'tState', this.tState);
    this.bind(P, 'tPal', this.pal);
    this.bind(P, 'tPart', this.partPal);
    this.bind(P, 'tIsl', this.tIsl || t.id);
    gl.uniform1i(u.uUV, o.uv ? 1 : 0);
    gl.uniform1i(u.uIsl, this.tIsl ? (o.isl ?? -1) : -1);
    gl.uniform1f(u.uLine, o.line || 0);
    gl.uniform1i(u.uID, t.hasID && !o.plain ? 1 : 0);
    gl.uniform1f(u.uTint, o.tint || 0);
    gl.uniform1i(u.uHiPart, o.hiPart ?? -1);
    gl.uniform1i(u.uHi, o.hi ? 1 : 0);
    gl.uniform1i(u.uHiP, o.hiP ?? -1);
    gl.uniform4uiv(u['uHiSet[0]'], o.hi || new Uint32Array(8));
    gl.uniform1f(u.uFill, 1);
    gl.uniform1f(u.uEdge, o.edge || 1);
    gl.uniform1f(u.uDim, o.dim ?? 0.6);
    gl.uniform3fv(u.uHiCol, o.hiCol || [1, 0.45, 0.2]);
    gl.uniform1i(u.uSel, this.sel);
    gl.uniform1i(u.uPeek, this.peek ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  pixel(t, x, y) {
    const gl = this.gl,
      b = new Uint8Array(4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
    gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, b);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return [b[0], b[1], b[2]];
  } // 칠을 얹기 전 색
  finish() {
    const gl = this.gl,
      b = new Uint8Array(4);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, b);
  }

  // 칠한 자리를 원래 텍스처 위치에 흰색으로. only=0이면 전부. 칠이 닿은 면만 골라 그리고, 큰 그림은 조각내어 그린다.
  dropOcc() {
    for (const c of this.occ ? this.occ.map.values() : []) this.gl.deleteTexture(c);
    this.occ = null;
  }
  // 이 텍스처를 쓰는 모든 면이 차지한 자리. 조각마다 한 번만 그려 두고 번호마다 다시 쓴다 (전에는 번호마다 다시 그려서 큰 모델에서 오래 걸렸다)
  occAt(image, W, H, tx, ty, T, pad, matList, zb) {
    const gl = this.gl,
      P = this.P.all,
      M = this.M,
      id = [image, W, H].join(),
      key = tx + ',' + ty;
    if (!this.occ || this.occ.M !== M || this.occ.id !== id) {
      this.dropOcc();
      this.occ = { M, id, map: new Map() };
    }
    const O = this.occ;
    if (O.map.has(key)) return O.map.get(key);
    if (!O.box) {
      const n = M.nF,
        uv = M.uv,
        B = (O.box = new Float32Array(n * 4)),
        F = (O.faces = new Uint32Array(n));
      let m = 0;
      const good = M.prims.map(p => p.hasUV && matList.has(p.material));
      for (let f = 0; f < n; f++) {
        if (!good[M.facePrim[M.src[f]]]) continue;
        const i = M.tri[f * 3] * 2,
          j = M.tri[f * 3 + 1] * 2,
          k = M.tri[f * 3 + 2] * 2,
          fu = Math.floor((uv[i] + uv[j] + uv[k]) / 3),
          fv = Math.floor((uv[i + 1] + uv[j + 1] + uv[k + 1]) / 3);
        B[m * 4] = Math.min(uv[i], uv[j], uv[k]) - fu;
        B[m * 4 + 1] = Math.min(uv[i + 1], uv[j + 1], uv[k + 1]) - fv;
        B[m * 4 + 2] = Math.max(uv[i], uv[j], uv[k]) - fu;
        B[m * 4 + 3] = Math.max(uv[i + 1], uv[j + 1], uv[k + 1]) - fv;
        F[m++] = f;
      }
      O.n = m;
    }
    const x0 = (tx - pad) / W,
      y0 = (ty - pad) / H,
      x1 = x0 + T / W,
      y1 = y0 + T / H,
      c = this.tex2d(T, T, gl.R8, gl.RED, gl.UNSIGNED_BYTE, null),
      fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, c, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, zb);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(P.p);
    gl.uniform1i(P.u.uFirst, 0);
    gl.uniform4f(P.u.uWin, x0, y0, T / W, T / H);
    const L = new Uint32Array(O.n),
      B = O.box;
    for (const ox of [0, -1, 1])
      for (const oy of [0, -1, 1]) {
        let m = 0;
        for (let q = 0; q < O.n; q++)
          if (B[q * 4] + ox < x1 && B[q * 4 + 2] + ox > x0 && B[q * 4 + 1] + oy < y1 && B[q * 4 + 3] + oy > y0) L[m++] = O.faces[q];
        if (!m) continue;
        const t = this.dataTex(L.subarray(0, m), 1, gl.R32UI, gl.RED_INTEGER, gl.UNSIGNED_INT);
        for (const [n, x] of [
          ['tOrder', t],
          ['tIdx', this.tIdx],
          ['tVtx', this.tVtx],
          ['tUV', this.tUV],
          ['tState', this.tState],
        ])
          this.bind(P, n, x);
        gl.uniform2f(P.u.uOff, ox, oy);
        gl.drawArrays(gl.TRIANGLES, 0, m * 3);
        gl.deleteTexture(t);
      }
    gl.deleteFramebuffer(fb);
    if (O.map.size > 24) {
      const k = O.map.keys().next().value;
      gl.deleteTexture(O.map.get(k));
      O.map.delete(k);
    }
    O.map.set(key, c);
    return c;
  }
  mask(image, W, H, only, matList) {
    const gl = this.gl,
      P = this.P.mask,
      T = Math.min(2048, this.maxTex),
      out = new Uint8Array(W * H),
      M = this.M,
      S = this.state,
      uv = M.uv,
      list = [],
      b = [Infinity, Infinity, -Infinity, -Infinity];
    this.flush();
    for (let f = 0; f < M.nF; f++) {
      const i = M.tri[f * 3],
        j = M.tri[f * 3 + 1],
        k = M.tri[f * 3 + 2],
        x = S[i * 4],
        y = S[j * 4],
        z = S[k * 4];
      if (!(only ? x === only || y === only || z === only : x || y || z)) continue;
      const p = M.prims[M.facePrim[M.src[f]]];
      if (!p.hasUV || !matList.has(p.material)) continue;
      list.push(f);
      const fu = Math.floor((uv[i * 2] + uv[j * 2] + uv[k * 2]) / 3),
        fv = Math.floor((uv[i * 2 + 1] + uv[j * 2 + 1] + uv[k * 2 + 1]) / 3);
      for (const v of [i, j, k]) {
        const u = uv[v * 2] - fu,
          w = uv[v * 2 + 1] - fv;
        if (u < b[0]) b[0] = u;
        if (w < b[1]) b[1] = w;
        if (u > b[2]) b[2] = u;
        if (w > b[3]) b[3] = w;
      }
    }
    if (!list.length) return out;
    const order = this.dataTex(Uint32Array.from(list), 1, gl.R32UI, gl.RED_INTEGER, gl.UNSIGNED_INT),
      offs = [];
    for (const ox of [0, -1, 1])
      for (const oy of [0, -1, 1]) if (b[0] + ox < 1 && b[2] + ox > 0 && b[1] + oy < 1 && b[3] + oy > 0) offs.push([ox, oy]);
    const mk = () => {
      const c = this.tex2d(T, T, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null),
        f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, c, 0);
      return { c, f };
    };
    const A = mk(),
      B = mk(),
      px = new Uint8Array(T * T * 4),
      pad = 4,
      step = T - pad * 2,
      zb = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, zb);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, T, T);
    gl.bindFramebuffer(gl.FRAMEBUFFER, A.f);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, zb); // 깊이는 한 번 칠한 칸을 다시 칠하지 않으려고 쓴다 (되풀이 무늬는 면이 수백 겹으로 겹친다)
    for (let ty = 0; ty < H; ty += step)
      for (let tx = 0; tx < W; tx += step) {
        const x0 = (tx - pad) / W,
          x1 = (tx + step + pad) / W,
          y0 = (ty - pad) / H,
          y1 = (ty + step + pad) / H,
          use = offs.filter(([ox, oy]) => b[0] + ox < x1 && b[2] + ox > x0 && b[1] + oy < y1 && b[3] + oy > y0);
        if (!use.length) continue;
        gl.bindFramebuffer(gl.FRAMEBUFFER, A.f);
        gl.viewport(0, 0, T, T);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LESS);
        gl.disable(gl.CULL_FACE);
        gl.disable(gl.BLEND);
        const sw = Math.min(T, W - tx + pad * 2),
          sh = Math.min(T, H - ty + pad * 2);
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(0, 0, sw, sh); // 텍스처가 작으면 그 자리만
        gl.useProgram(P.p);
        gl.bindVertexArray(this.vao);
        this.bind(P, 'tOrder', order);
        this.bind(P, 'tIdx', this.tIdx);
        this.bind(P, 'tVtx', this.tVtx);
        this.bind(P, 'tUV', this.tUV);
        this.bind(P, 'tState', this.tState);
        gl.uniform1i(P.u.uOnly, only);
        gl.uniform1i(P.u.uFirst, 0);
        gl.uniform4f(P.u.uWin, (tx - pad) / W, (ty - pad) / H, T / W, T / H);
        for (const [ox, oy] of use) {
          gl.uniform2f(P.u.uOff, ox, oy);
          gl.drawArrays(gl.TRIANGLES, 0, list.length * 3);
        }
        const occ = this.occAt(image, W, H, tx, ty, T, pad, matList, zb);
        gl.disable(gl.DEPTH_TEST);
        let s = A,
          q = B;
        const D = this.P.dil;
        gl.useProgram(D.p);
        this.bind(D, 'tOcc', occ);
        for (let i = 0; i < pad; i++) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, q.f);
          gl.uniform1i(D.u.uAll, i ? 0 : 1);
          this.bind(D, 'tM', s.c); // 처음 한 번은 칠 안의 바늘구멍까지 메운다
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          [s, q] = [q, s];
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, s.f);
        gl.disable(gl.SCISSOR_TEST);
        gl.readPixels(0, 0, sw, sh, gl.RGBA, gl.UNSIGNED_BYTE, px);
        const w = Math.min(step, W - tx),
          h = Math.min(step, H - ty);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[(ty + y) * W + tx + x] = px[((y + pad) * sw + x + pad) * 4];
      }
    gl.deleteRenderbuffer(zb);
    gl.deleteTexture(order);
    for (const o of [A, B]) {
      gl.deleteTexture(o.c);
      gl.deleteFramebuffer(o.f);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return out; // glTF의 v는 위에서 아래로 가므로 그대로 위부터의 줄이다
  }
}
