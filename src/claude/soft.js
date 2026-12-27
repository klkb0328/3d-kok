// 화면 없이 그림 그리기: 삼각형 채우기, 색 입히기, PNG 쓰기, PNG와 JPEG 읽기
import zlib from 'node:zlib';
import jpeg from 'jpeg-js/lib/decoder.js';
import { rotFrom, dot, sub, add } from '../view.js';
import { GH, GLYPH } from './glyph.js';

// ───────── 그림 파일 ─────────
const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = b => {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
export function encodePNG({ w, h, d }, note = null) {
  // d: RGB. note: 어느 방향에서 그린 그림인지 적어 두면 나중에 그림의 자리만으로 모델의 자리를 찾는다
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    const o = y * (w * 3 + 1),
      i = y * w * 3;
    raw[o] = 1;
    for (let x = 0; x < w * 3; x++) raw[o + 1 + x] = d[i + x] - (x > 2 ? d[i + x - 3] : 0);
  }
  const chunk = (t, b) => {
    const o = Buffer.alloc(b.length + 12);
    o.writeUInt32BE(b.length, 0);
    o.write(t, 4, 'latin1');
    b.copy(o, 8);
    o.writeUInt32BE(crc(o.subarray(4, 8 + b.length)), 8 + b.length);
    return o;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  head[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head),
    ...(note ? [chunk('tEXt', Buffer.from('kok\0' + JSON.stringify(note), 'latin1'))] : []),
    chunk('IDAT', zlib.deflateSync(raw, { level: 6 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
export function pngNote(b) {
  if (b[0] !== 0x89) return null;
  for (let p = 8; p < b.length;) {
    const n = b.readUInt32BE(p),
      t = b.toString('latin1', p + 4, p + 8);
    if (t === 'tEXt' && b.toString('latin1', p + 8, p + 12) === 'kok\0') return JSON.parse(b.toString('latin1', p + 12, p + 8 + n));
    if (t === 'IDAT') return null;
    p += 12 + n;
  }
  return null;
}
function decodePNG(b) {
  let p = 8,
    W = 0,
    H = 0,
    bit = 8,
    ct = 6,
    inter = 0,
    pal = null,
    tr = null;
  const z = [];
  while (p < b.length) {
    const n = b.readUInt32BE(p),
      t = b.toString('latin1', p + 4, p + 8),
      c = b.subarray(p + 8, p + 8 + n);
    p += 12 + n;
    if (t === 'IHDR') {
      W = c.readUInt32BE(0);
      H = c.readUInt32BE(4);
      bit = c[8];
      ct = c[9];
      inter = c[12];
    } else if (t === 'PLTE') pal = c;
    else if (t === 'tRNS') tr = c;
    else if (t === 'IDAT') z.push(c);
    else if (t === 'IEND') break;
  }
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ct],
    bpp = Math.max(1, (ch * bit) >> 3),
    src = zlib.inflateSync(Buffer.concat(z)),
    o = new Uint8Array(W * H * 4);
  let at = 0;
  const pass = (x0, y0, dx, dy) => {
    const w = Math.ceil((W - x0) / dx),
      h = Math.ceil((H - y0) / dy);
    if (w <= 0 || h <= 0) return;
    const rb = Math.ceil((w * ch * bit) / 8);
    let prev = new Uint8Array(rb);
    for (let y = 0; y < h; y++) {
      const f = src[at++],
        r = src.subarray(at, at + rb);
      at += rb;
      for (let i = 0; i < rb; i++) {
        const a = i >= bpp ? r[i - bpp] : 0,
          u = prev[i],
          c = i >= bpp ? prev[i - bpp] : 0;
        if (f === 1) r[i] += a;
        else if (f === 2) r[i] += u;
        else if (f === 3) r[i] += (a + u) >> 1;
        else if (f === 4) {
          const q = a + u - c,
            pa = Math.abs(q - a),
            pb = Math.abs(q - u),
            pc = Math.abs(q - c);
          r[i] += pa <= pb && pa <= pc ? a : pb <= pc ? u : c;
        }
      }
      const get = k => (bit === 8 ? r[k] : bit === 16 ? r[k * 2] : (r[(k * bit) >> 3] >> (8 - bit - ((k * bit) & 7))) & ((1 << bit) - 1)),
        up = bit < 8 && ct === 0 ? 255 / ((1 << bit) - 1) : 1;
      for (let x = 0; x < w; x++) {
        const q = ((y0 + y * dy) * W + x0 + x * dx) * 4;
        if (ct === 3) {
          const k = get(x);
          o[q] = pal[k * 3];
          o[q + 1] = pal[k * 3 + 1];
          o[q + 2] = pal[k * 3 + 2];
          o[q + 3] = tr && k < tr.length ? tr[k] : 255;
        } else if (ch < 3) {
          const v = get(x * ch) * up;
          o[q] = o[q + 1] = o[q + 2] = v;
          o[q + 3] = ch === 2 ? get(x * 2 + 1) : 255;
        } else {
          o[q] = get(x * ch);
          o[q + 1] = get(x * ch + 1);
          o[q + 2] = get(x * ch + 2);
          o[q + 3] = ch === 4 ? get(x * 4 + 3) : 255;
        }
      }
      prev = r;
    }
  };
  if (inter)
    for (const a of [
      [0, 0, 8, 8],
      [4, 0, 8, 8],
      [0, 4, 4, 8],
      [2, 0, 4, 4],
      [0, 2, 2, 4],
      [1, 0, 2, 2],
      [0, 1, 1, 2],
    ])
      pass(...a);
  else pass(0, 0, 1, 1);
  return { width: W, height: H, data: o };
}
export function decodeImage(bytes) {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (b[0] === 0x89) return decodePNG(b);
  if (b[0] === 0xff && b[1] === 0xd8)
    return jpeg(b, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 4096, maxResolutionInMP: 400 });
  throw new Error('image');
}

// ───────── 보는 방향 ─────────
// 나란히 보는 카메라. 가까운 것과 먼 것이 같은 크기라 자리를 재기 쉽다. s: 1픽셀이 모델에서 얼마인지
export const view = (yaw, pitch, target, s, w, h) => ({ yaw, pitch, target, s, w, h, R: rotFrom(yaw, pitch) });
export const project = (v, P) => {
  const d = sub(P, v.target);
  return [v.w / 2 + dot(v.R[0], d) / v.s, v.h / 2 - dot(v.R[1], d) / v.s, dot(v.R[2], d)];
};
export const rayAt = (v, x, y, far) => ({
  o: add(add(add(v.target, v.R[0], (x - v.w / 2) * v.s), v.R[1], (v.h / 2 - y) * v.s), v.R[2], far),
  d: v.R[2].map(a => -a),
});

// ───────── 삼각형 채우기 ─────────
// P: 점 xyz(stride 칸마다), T: 삼각형. 점마다 어느 면이 보이는지(id)와 뒷면인지(back)를 남긴다
export function raster(v, P, T, { stride = 3, skip = null, buf = null, cull = null } = {}) {
  // cull: 뒤에서 보일 때 그리지 않을 면
  const { w, h, R, target: t, s } = v,
    nV = P.length / stride,
    n = w * h,
    X = buf?.X || new Float32Array(nV),
    Y = buf?.Y || new Float32Array(nV),
    Z = buf?.Z || new Float32Array(nV),
    id = buf?.id || new Int32Array(n),
    z = buf?.z || new Float32Array(n),
    back = buf?.back || new Uint8Array(n);
  id.fill(-1);
  z.fill(-Infinity);
  back.fill(0);
  const k = 1 / s,
    [a, b, c] = R,
    ax = a[0] * k,
    ay = a[1] * k,
    az = a[2] * k,
    bx = -b[0] * k,
    by = -b[1] * k,
    bz = -b[2] * k,
    cx = c[0],
    cy = c[1],
    cz = c[2],
    ox = w / 2 - (ax * t[0] + ay * t[1] + az * t[2]),
    oy = h / 2 - (bx * t[0] + by * t[1] + bz * t[2]);
  for (let i = 0, p = 0; i < nV; i++, p += stride) {
    const x = P[p],
      y = P[p + 1],
      q = P[p + 2];
    X[i] = ox + ax * x + ay * y + az * q;
    Y[i] = oy + bx * x + by * y + bz * q;
    Z[i] = cx * x + cy * y + cz * q;
  }
  for (let f = 0, nF = T.length / 3; f < nF; f++) {
    const i = T[f * 3],
      j = T[f * 3 + 1],
      l = T[f * 3 + 2],
      x0 = X[i],
      y0 = Y[i],
      x1 = X[j],
      y1 = Y[j],
      x2 = X[l],
      y2 = Y[l];
    let D = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (D === 0 || (cull && D > 0 && cull[f])) continue;
    let u0 = Math.ceil(Math.min(x0, x1, x2) - 0.5),
      u1 = Math.floor(Math.max(x0, x1, x2) - 0.5),
      v0 = Math.ceil(Math.min(y0, y1, y2) - 0.5),
      v1 = Math.floor(Math.max(y0, y1, y2) - 0.5);
    if (u0 < 0) u0 = 0;
    if (v0 < 0) v0 = 0;
    if (u1 >= w) u1 = w - 1;
    if (v1 >= h) v1 = h - 1;
    if (u0 > u1 || v0 > v1) continue;
    const bk = D > 0 ? 1 : 0,
      iD = 1 / D,
      z0 = Z[i],
      dz1 = Z[j] - z0,
      dz2 = Z[l] - z0,
      e1x = (y2 - y0) * iD,
      e1y = -(x2 - x0) * iD,
      e2x = -(y1 - y0) * iD,
      e2y = (x1 - x0) * iD; // 화면은 아래로 갈수록 y가 커서 앞면이 음수
    for (let y = v0; y <= v1; y++) {
      let px = u0 + 0.5 - x0;
      const py = y + 0.5 - y0;
      let g = px * e1x + py * e1y,
        q = px * e2x + py * e2y;
      for (let x = u0, o = y * w + u0; x <= u1; x++, o++, g += e1x, q += e2x) {
        if (g < 0 || q < 0 || g + q > 1) continue;
        const d = z0 + g * dz1 + q * dz2;
        if (d <= z[o]) continue;
        if (skip && skip(f, g, q)) continue;
        z[o] = d;
        id[o] = f;
        back[o] = bk;
      }
    }
  }
  return { id, z, back, X, Y, Z };
}

// ───────── 색 입히기 ─────────
const LIGHT = [
  [-0.35, 0.62, 0.7],
  [0.75, 0.25, 0.6],
].map(v => {
  const l = Math.hypot(...v);
  return v.map(a => a / l);
});
const octN = p => {
  let u = ((p & 4095) / 4095) * 2 - 1,
    v = (((p >>> 12) & 4095) / 4095) * 2 - 1;
  const z = 1 - Math.abs(u) - Math.abs(v);
  if (z < 0) {
    const a = (1 - Math.abs(v)) * (u >= 0 ? 1 : -1),
      b = (1 - Math.abs(u)) * (v >= 0 ? 1 : -1);
    u = a;
    v = b;
  }
  const l = Math.hypot(u, v, z) || 1;
  return [u / l, v / l, z / l];
};
export function sample(im, u, v) {
  u -= Math.floor(u);
  v -= Math.floor(v);
  const { width: W, height: H, data: d } = im,
    x = Math.min(W - 1, (u * W) | 0),
    y = Math.min(H - 1, (v * H) | 0),
    i = (y * W + x) * 4;
  return [d[i], d[i + 1], d[i + 2], d[i + 3]];
}
export const hole = M => {
  // 투명한 무늬를 뚫린 것으로 볼 삼각형만 골라 살핀다
  const cut = M.mats.map(m =>
    m.alpha === 'OPAQUE' || m.image < 0 || !M.images[m.image].px ? 0 : m.alpha === 'MASK' ? m.cutoff * 255 : 26,
  );
  if (!M.uv || !cut.some(Boolean)) return null;
  const by = M.prims.map(p => (p.material >= 0 && p.hasUV ? cut[p.material] : 0));
  return (f, g, q) => {
    const p = M.facePrim[M.src[f]],
      c = by[p];
    if (!c) return false;
    const m = M.mats[M.prims[p].material],
      a = M.tri[f * 3] * 2,
      b = M.tri[f * 3 + 1] * 2,
      e = M.tri[f * 3 + 2] * 2,
      r = 1 - g - q;
    return (
      sample(M.images[m.image].px, M.uv[a] * r + M.uv[b] * g + M.uv[e] * q, M.uv[a + 1] * r + M.uv[b + 1] * g + M.uv[e + 1] * q)[3] *
        m.color[3] <
      c
    );
  };
};
const skipOf = M => {
  const h = M._hole === undefined ? (M._hole = hole(M)) : M._hole,
    p = M._part;
  return !p ? h : h ? (f, g, q) => p(f) || h(f, g, q) : p;
}; // _part: 부위 하나만 그릴 때 뺄 면
export const CUT = [178, 208, 240],
  BACK = [214, 40, 190]; // 뒷면은 자주색으로 칠해서 구멍과 뒤집힌 면이 바로 보이게 한다
const cliff = (Z, p, d, T) => {
  const j = Z[p + d] - Z[p];
  return j > T && j > 3 * Math.abs(Z[p + 2 * d] - Z[p + d]) && j > 3 * Math.abs(Z[p] - Z[p - d]) ? j : 0;
}; // 앞에 있는 것이 뚝 끊기는 자리. 비스듬한 면은 아니다
export function draw(M, v, { tex = true, ss = 2, bg = [236, 239, 244], mark = null, solid = false, edge = false, flat = false } = {}) {
  // flat: 명암 없이 텍스처 색 그대로. mark: 면마다 칠할 색(또는 null). edge: 앞뒤로 떨어진 곳의 윤곽을 어둡게. 같은 색 위에 솟은 가시도 보이게
  const V = view(v.yaw, v.pitch, v.target, v.s / ss, v.w * ss, v.h * ss),
    F = (M._f32 ||= new Float32Array(M.vtx.buffer, M.vtx.byteOffset, M.vtx.length)),
    r = raster(V, F, M.tri, { stride: 4, skip: skipOf(M), cull: M._cull }),
    o = new Float32Array(v.w * v.h * 3),
    { tri, vtx, uv, col, mats, prims, facePrim, src } = M,
    k = 1 / (ss * ss),
    [A, B, C] = V.R,
    odd = [0, 0],
    tints = new Map();
  const [[l0, l1, l2], [l3, l4, l5]] = LIGHT.map(l => [0, 1, 2].map(i => A[i] * l[0] + B[i] * l[1] + C[i] * l[2]));
  let lf = -1,
    na,
    nb,
    nc,
    D = 1,
    x0 = 0,
    y0 = 0,
    e0 = 0,
    e1 = 0,
    e2 = 0,
    e3 = 0,
    mat = null,
    im = null,
    ia = 0,
    ib = 0,
    ic = 0,
    m = null,
    r0 = 196,
    r1 = 194,
    r2 = 190,
    two = false,
    bkc = BACK;
  const amb = tex && (col || mats.some(q => q.image >= 0)) ? 0.42 : 0.3 /* 텍스처가 있으면 조금 밝게. 어두운 색끼리도 갈라 보이게 */,
    b0 = bg[0] * k,
    b1 = bg[1] * k,
    b2 = bg[2] * k;
  const Z = r.z,
    eT = 5 * V.s,
    W2 = V.w,
    H2 = V.h;
  let cl = 0;
  for (let y = 0; y < V.h; y++)
    for (let x = 0; x < V.w; x++) {
      const p = y * V.w + x,
        f = r.id[p],
        q = (((y / ss) | 0) * v.w + ((x / ss) | 0)) * 3;
      if (f < 0) {
        o[q] += b0;
        o[q + 1] += b1;
        o[q + 2] += b2;
        continue;
      }
      if (f !== lf) {
        lf = f;
        ia = tri[f * 3];
        ib = tri[f * 3 + 1];
        ic = tri[f * 3 + 2];
        na = octN(vtx[ia * 4 + 3]);
        nb = octN(vtx[ib * 4 + 3]);
        nc = octN(vtx[ic * 4 + 3]);
        x0 = r.X[ia];
        y0 = r.Y[ia];
        const x1 = r.X[ib] - x0,
          y1 = r.Y[ib] - y0,
          x2 = r.X[ic] - x0,
          y2 = r.Y[ic] - y0;
        D = 1 / (x1 * y2 - x2 * y1);
        e0 = y2 * D;
        e1 = -x2 * D;
        e2 = -y1 * D;
        e3 = x1 * D;
        const pr = prims[facePrim[src[f]]];
        mat = pr.material >= 0 ? mats[pr.material] : null;
        im = tex && mat && mat.image >= 0 && pr.hasUV ? M.images[mat.image].px : null;
        two = !!(mat && mat.double);
        m = mark ? mark(f) : null;
        bkc = M._part && !(M._bare && M._bare(f)) ? CUT : BACK;
        if (tex && mat) {
          r0 = 255 * Math.pow(mat.color[0], 1 / 2.2);
          r1 = 255 * Math.pow(mat.color[1], 1 / 2.2);
          r2 = 255 * Math.pow(mat.color[2], 1 / 2.2);
        } else {
          r0 = 196;
          r1 = 194;
          r2 = 190;
        }
      }
      const px = x + 0.5 - x0,
        py = y + 0.5 - y0,
        g = px * e0 + py * e1,
        h = px * e2 + py * e3,
        a = 1 - g - h;
      let n0 = na[0] * a + nb[0] * g + nc[0] * h,
        n1 = na[1] * a + nb[1] * g + nc[1] * h,
        n2 = na[2] * a + nb[2] * g + nc[2] * h;
      const bk = r.back[p],
        l = (bk && two ? -1 : 1) / (Math.sqrt(n0 * n0 + n1 * n1 + n2 * n2) || 1);
      n0 *= l;
      n1 *= l;
      n2 *= l;
      let c0 = r0,
        c1 = r1,
        c2 = r2;
      if (im) {
        let s = uv[ia * 2] * a + uv[ib * 2] * g + uv[ic * 2] * h,
          t = uv[ia * 2 + 1] * a + uv[ib * 2 + 1] * g + uv[ic * 2 + 1] * h;
        s -= Math.floor(s);
        t -= Math.floor(t);
        const i = (Math.min(im.height - 1, (t * im.height) | 0) * im.width + Math.min(im.width - 1, (s * im.width) | 0)) * 4,
          d = im.data;
        c0 *= d[i] / 255;
        c1 *= d[i + 1] / 255;
        c2 *= d[i + 2] / 255;
      }
      if (tex && col) {
        c0 *= (col[ia * 4] * a + col[ib * 4] * g + col[ic * 4] * h) / 255;
        c1 *= (col[ia * 4 + 1] * a + col[ib * 4 + 1] * g + col[ic * 4 + 1] * h) / 255;
        c2 *= (col[ia * 4 + 2] * a + col[ib * 4 + 2] * g + col[ic * 4 + 2] * h) / 255;
      }
      if (bk && !two) {
        odd[bkc === CUT ? 1 : 0] += k;
        c0 = bkc[0];
        c1 = bkc[1];
        c2 = bkc[2];
        n0 = -n0;
        n1 = -n1;
        n2 = -n2;
      }
      if (m) {
        let e = tints.get(m);
        if (!e) tints.set(m, (e = { c: m, n: 0, at: [] }));
        if (e.n++ % 5 === 0) e.at.push([(x + 0.5) / ss, (y + 0.5) / ss]);
        const u = solid ? 0.6 : (x + y) % (8 * ss) < 4 * ss ? 0.72 : 0.34;
        /* 빗금. 모델에 묻은 얼룩과 헷갈리지 않게 */ c0 += (m[0] - c0) * u;
        c1 += (m[1] - c1) * u;
        c2 += (m[2] - c2) * u;
      }
      let s = flat ? 1 : amb + 0.5 * Math.max(0, n0 * l0 + n1 * l1 + n2 * l2) + 0.18 * Math.max(0, n0 * l3 + n1 * l4 + n2 * l5);
      if (bk && !two) s = 0.82 + 0.2 * s; /* 뒷면과 떼어 낸 자리는 아래 설명의 색과 같아 보이게 */
      else if (m && !flat && !solid) s = 0.5 + 0.55 * s;
      /* 칠한 곳은 그늘에서도 색이 보이게 */ if (
        edge &&
        x > 1 &&
        y > 1 &&
        x < W2 - 2 &&
        y < H2 - 2 &&
        (cl = Math.max(cliff(Z, p, 1, eT), cliff(Z, p, -1, eT), cliff(Z, p, W2, eT), cliff(Z, p, -W2, eT)))
      )
        s *= 1 - 0.5 * Math.min(1, (cl - eT) / (eT * 14));
      /* 조금 끊긴 곳은 옅게. 둥근 혹의 가장자리에 끊긴 금이 생기지 않게 */ const hi = Math.max(c0, c1, c2),
        dk = !flat && hi < 115 && !(bk && !two) && !m ? Math.min(1, (115 - hi) / 90) * (4 + 95 * Math.max(0, s - 0.3)) : 0; // 새까만 모델은 곱하기만으로는 굴곡이 안 보여서 옅은 윤기를 더한다
      if (dk) {
        c0 += dk / s;
        c1 += dk / s;
        c2 += dk / s;
      }
      o[q] += Math.min(255, c0 * s) * k;
      o[q + 1] += Math.min(255, c1 * s) * k;
      o[q + 2] += Math.min(255, c2 * s) * k;
    }
  return {
    w: v.w,
    h: v.h,
    odd,
    tints: solid ? [] : [...tints.values()].filter(q => q.n >= 8).sort((a, b) => a.c.slot - b.c.slot),
    d: new Uint8Array(new Uint8ClampedArray(o.length).map((_, i) => o[i] - 0.5).buffer),
  };
}

// ───────── 글자와 표시 ─────────
const FONT = {
  0: '0e11131519110e',
  1: '040c040404040e',
  2: '0e11010204081f',
  3: '1f02040201110e',
  4: '02060a121f0202',
  5: '1f101e0101110e',
  6: '0608101e11110e',
  7: '1f010204080808',
  8: '0e11110e11110e',
  9: '0e11110f01020c',
  ' ': '00000000000000',
}; // 자에 적는 작은 숫자
export const px = (im, x, y, c, a = 1) => {
  x |= 0;
  y |= 0;
  if (x < 0 || y < 0 || x >= im.w || y >= im.h) return;
  const i = (y * im.w + x) * 3;
  for (let k = 0; k < 3; k++) im.d[i + k] = im.d[i + k] * (1 - a) + c[k] * a;
};
const glyph = ch => {
    let g = GL[ch];
    if (!g) {
      const [w, d] = (GLYPH[ch] || GLYPH['?']).split(':');
      g = GL[ch] = { w: +w, W: +w + (w % 2), d };
    }
    return g;
  },
  GL = {};
export function text(im, s, x, y, k, c) {
  // k 1: 자의 작은 숫자, 2: 이름표와 번호
  if (k === 2) {
    for (const ch of String(s)) {
      const g = glyph(ch);
      for (let i = 0; i < g.d.length * 2; i++) {
        const v = (parseInt(g.d[i >> 1], 16) >> (i % 2 ? 0 : 2)) & 3;
        if (v) px(im, Math.round(x) + (i % g.W), Math.round(y) + Math.floor(i / g.W), c, v / 3);
      }
      x += g.w;
    }
    return;
  }
  for (const ch of String(s)) {
    const g = FONT[ch] || FONT[' '];
    for (let r = 0; r < 7; r++) {
      const b = parseInt(g.slice(r * 2, r * 2 + 2), 16);
      for (let q = 0; q < 5; q++) if ((b >> (4 - q)) & 1) px(im, x + q, y + r, c);
    }
    x += 6;
  }
}
const NOTES = [
  ['자주색은 면의 뒤쪽', im => (im.odd[0] >= 24 ? [BACK] : null)],
  ['하늘색은 떼어 낸 자리', im => (im.odd[1] >= 24 ? [CUT] : null)],
  ['번호 색 빗금은 칠한 곳', im => (im.tints.length ? [...new Map(im.tints.map(q => [q.c.join(), q.c])).values()] : null)],
  ['흐린 번호는 가려진 자리', im => (im.dim ? [] : null)],
];
export function rough(im, x, y, r = 20) {
  // 번호 머리가 덮을 자리에 또렷한 무늬(눈, 단추, 줄)가 얼마나 있는지 0~1. 바탕, 바탕과 닿은 가장자리, 부드러운 그늘은 0
  const g = im.d,
    [A, B, C] = g,
    W = im.w,
    at = (a, b) => {
      const k = (b * W + a) * 3;
      return Math.abs(g[k] - A) + Math.abs(g[k + 1] - B) + Math.abs(g[k + 2] - C) < 40 ? -1 : k;
    },
    off = (k, l) => Math.abs(g[k] - g[l]) + Math.abs(g[k + 1] - g[l + 1]) + Math.abs(g[k + 2] - g[l + 2]) > 36;
  let m = 0,
    e = 0;
  for (let j = -r; j <= r; j += 2)
    for (let i = -r; i <= r; i += 2) {
      const a = Math.round(x + i),
        b = Math.round(y + j);
      if (i * i + j * j > r * r || a < 0 || b < 0 || a + 2 >= W || b + 2 >= im.h) continue;
      m++;
      const k = at(a, b);
      if (k < 0) continue;
      const p = at(a + 2, b),
        q = at(a, b + 2);
      if (p >= 0 && q >= 0 && at(Math.min(W - 1, a + 5), b) >= 0 && at(Math.max(0, a - 3), b) >= 0 && (off(k, p) || off(k, q))) e++;
    }
  return m ? Math.min(1, (e / m) * 6) : 0;
}
export function noteBar(ims, w) {
  // 여러 칸에 나온 색의 설명을 그림 맨 아래 한 줄에 모은다. 칸 안에 두면 발을 덮는다
  const o = {
    ...blank(w, 38, [255, 255, 255]),
    odd: [0, 1].map(k => Math.max(...ims.map(m => m.odd[k]))),
    dim: ims.some(m => m.dim),
    tints: ims.flatMap(m => m.tints).sort((a, b) => a.c.slot - b.c.slot),
  };
  colorNote(o);
  return NOTES.some(([, on]) => on(o)) ? o : null;
}
export function colorNote(im) {
  // 그림에 나온 색과 표시가 무슨 뜻인지 아래에 적는다. 조금이라도 보이면 적는다
  let x = 10,
    y = im.h - 34;
  for (const [t, on] of NOTES) {
    const c = on(im);
    if (!c) continue;
    const a = c.length * 14,
      w = textW(t, 2) + 16 + a + (a ? 4 : 0);
    if (x > 10 && x + w > im.w - 6) {
      x = 10;
      y -= 28;
    }
    for (let j = 0; j < 24; j++) for (let i = 0; i < w; i++) px(im, x + i, y + j, [255, 255, 255]);
    c.forEach((q, k) => {
      for (let j = 0; j < 12; j++) for (let i = 0; i < 12; i++) px(im, x + 8 + k * 14 + i, y + 6 + j, q);
    });
    text(im, t, x + 8 + a + (a ? 4 : 0), y + 4, 2, [24, 30, 44]);
    x += w + 6;
  }
}
export const textW = (s, k) => (k === 2 ? [...String(s)].reduce((a, c) => a + glyph(c).w, 0) : String(s).length * 6 - 1);
const disc = (im, x, y, r, c, r0 = -1, on = null) => {
  for (let j = -Math.ceil(r + 1); j <= r + 1; j++)
    for (let i = -Math.ceil(r + 1); i <= r + 1; i++) {
      const d = Math.hypot(i, j),
        a = Math.min(1, Math.max(0, r + 0.5 - d)) * (r0 < 0 ? 1 : Math.min(1, Math.max(0, d - r0 + 0.5)));
      if (a > 0 && (!on || on(i, j))) px(im, x + i, y + j, c, a);
    }
};
export function ring(im, x, y, r, c, shut = false) {
  // shut: 가려진 자리라 점선으로, 한가운데 점 없이
  const dash = shut ? (i, j) => ((Math.atan2(j, i) / Math.PI + 1) * 6) % 1 < 0.6 : null;
  disc(im, x, y, r + 3, [255, 255, 255], r - 2.5, dash);
  disc(im, x, y, r + 1.5, c, r - 1, dash);
  if (shut) return;
  disc(im, x, y, 3.5, [255, 255, 255]);
  disc(im, x, y, 2.2, c);
}
export function frame(im, x, y, r, c, n = 24) {
  // 네 방향 눈금으로 자리를 가리킨다. 가운데를 비워 작은 흠을 덮지 않는다
  for (const [a, b] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ])
    for (const [e, w, q] of [
      [2, 3, [255, 255, 255]],
      [0, 1, c],
    ])
      for (let i = -e; i < n + e; i++) for (let k = -w; k <= w; k++) px(im, x + a * (r + i) + b * k, y + b * (r + i) + a * k, q);
}
export const HEAD = 14,
  LIFT = 26;
export function pins(im, l, wide) {
  // 선, 점, 머리 차례로 그려서 다른 번호의 선이 점을 덮지 않게 한다. a: 옆 번호와 겹치지 않게 기울인 각도. wide: 두 자리 번호가 있는 모델에서는 모두 같은 크기로
  const W = wide ? HEAD : 11,
    at = q => {
      const s = Math.sin(q.a),
        t = -Math.cos(q.a),
        L = q.lift || LIFT;
      return { s, t, L, hx: q.x + s * (L + 8), hy: q.y + t * (L + 8), up: Math.abs(t) > 0.7 };
    };
  for (const q of l) {
    const { s, t, L, up } = at(q);
    if (!q.dash)
      for (let i = 0; i < L; i += 0.5)
        for (const o of [-1, 2]) px(im, q.x + s * i + (up ? o : 0), q.y + t * i + (up ? 0 : o), [255, 255, 255], 0.9);
    for (let i = 0; i < L; i += 0.5)
      if (!q.dash || i % 6 < 3) {
        px(im, q.x + s * i, q.y + t * i, q.c);
        px(im, q.x + s * i + (up ? 1 : 0), q.y + t * i + (up ? 0 : 1), q.c);
      }
  }
  for (const q of l) {
    disc(im, q.x, q.y, 3, [255, 255, 255]);
    disc(im, q.x, q.y, 2, q.c);
  }
  for (const q of l) {
    const { hx, hy } = at(q);
    disc(im, hx, hy, W + 2, [255, 255, 255]);
    disc(im, hx, hy, W, q.dash ? q.c.map(v => v * 0.45 + 140) : q.c);
    text(im, q.n, hx - textW(q.n, 2) / 2 + 0.5, hy - 8, 2, [255, 255, 255]);
  }
}
export const blank = (w, h, c = [255, 255, 255]) => {
  const d = new Uint8Array(w * h * 3);
  for (let i = 0; i < d.length; i++) d[i] = c[i % 3];
  return { w, h, d };
};
export function paste(to, im, x, y) {
  for (let j = 0; j < im.h; j++) {
    const a = j * im.w * 3;
    if (y + j < 0 || y + j >= to.h) continue;
    to.d.set(im.d.subarray(a, a + Math.min(im.w, to.w - x) * 3), ((y + j) * to.w + x) * 3);
  }
  return to;
}
