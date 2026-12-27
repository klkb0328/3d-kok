// 색 얼룩 찾기: 둘레와 색이 뚜렷이 다른 작은 조각. 눈, 단추, 무늬처럼 일부러 다른 색은 짝이 있거나, 되풀이되거나, 가운데 있거나, 모양이 반듯한 것으로 가려낸다
import { sample } from './soft.js';

export const STAIN = {
  fine: 260000,
  group: 2.3, // 겉면에서 색을 뽑을 점의 수, 점 몇 개 너비를 한 칸으로 묶을지
  big: 0.03,
  least: 9, // 겉넓이의 이만큼보다 넓으면 얼룩이 아니라 무늬, 이 칸 수보다 작으면 안 본다
  apart: 20,
  dark: 15,
  clear: 28, // 둘레와 이만큼 다르면 다른 색(번진 색일 때 / 어두운 색끼리일 때 / 번진 색이 아닐 때)
  even: 0.62,
  home: 5, // 둘레가 한 색이어야 하는 몫, 둘레 색 구역이 얼룩보다 몇 배 넓어야 하는지
  reach: 0.11,
  max: 6, // 번져 온 색을 찾을 거리(대각선에 견줌), 많아도 이만큼만
};
const LAB = new Float32Array(256).map((_, i) => {
    const v = i / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }),
  cube = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
export const toLab = (r, g, b) => {
  const R = LAB[Math.max(0, Math.min(255, r | 0))],
    G = LAB[Math.max(0, Math.min(255, g | 0))],
    B = LAB[Math.max(0, Math.min(255, b | 0))],
    x = cube((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047),
    y = cube(0.2126 * R + 0.7152 * G + 0.0722 * B),
    z = cube((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};
export const colorName = ([L, a, b]) => {
  // 사람이 부르는 색 이름
  const c = Math.hypot(a, b),
    h = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  if (c < 7 || (L < 24 && c < 14)) return L < 25 ? '검은색' : L < 45 ? '짙은 회색' : L < 75 ? '회색' : L < 90 ? '밝은 회색' : '흰색';
  if (L > 88 && c < 16) return '흰색';
  if (h < 20 || h >= 345) return L > 65 ? '분홍색' : '붉은색';
  if (h < 48) return L < 40 ? '갈색' : c < 42 ? (L > 60 ? '살구색' : '갈색') : L > 62 ? '주황색' : '붉은색';
  if (h < 80) return L < 55 ? '갈색' : c < 45 ? (L > 72 ? '살구색' : '황토색') : '주황색';
  if (h < 105) return L < 45 ? '짙은 갈색' : c < 30 ? '베이지색' : '노란색';
  if (h < 165) return L < 35 ? '짙은 초록색' : '초록색';
  if (h < 225) return '청록색';
  if (h < 312) return L < 24 ? '남색' : L > 70 ? '하늘색' : '파란색';
  return L > 70 ? '분홍색' : '보라색';
};
const dE = (A, i, B, j) => Math.hypot(A[i] - B[j], A[i + 1] - B[j + 1], A[i + 2] - B[j + 2]),
  hue = (a, b) => Math.hypot((a[0] - b[0]) * 0.6, a[1] - b[1], a[2] - b[2]); // hue: 밝기만 다른 것은 그늘일 수 있어 덜 친다

// vis(f): 원래 삼각형 f가 밖에서 보이는지. comp: 원래 삼각형마다 이어진 조각 번호. part: 면마다 부위 번호
export function stains(M, { vis, comp, part, D }) {
  const debug = globalThis.kokStain;
  const { tri, uv, col, mats, prims, facePrim, src, nF } = M,
    F = (M._f32 ||= new Float32Array(M.vtx.buffer, M.vtx.byteOffset, M.vtx.length));
  if (!mats.some(m => m.image >= 0 && M.images[m.image].px)) return [];
  // 1. 겉면에 고르게 점을 뿌려 색을 읽는다
  const area = new Float32Array(nF),
    nrm = new Float32Array(nF * 3);
  let tot = 0;
  for (let f = 0; f < nF; f++) {
    const a = tri[f * 3] * 4,
      b = tri[f * 3 + 1] * 4,
      c = tri[f * 3 + 2] * 4,
      ux = F[b] - F[a],
      uy = F[b + 1] - F[a + 1],
      uz = F[b + 2] - F[a + 2],
      vx = F[c] - F[a],
      vy = F[c + 1] - F[a + 1],
      vz = F[c + 2] - F[a + 2],
      x = uy * vz - uz * vy,
      y = uz * vx - ux * vz,
      z = ux * vy - uy * vx,
      l = Math.hypot(x, y, z);
    if (!l || !vis(src[f])) continue;
    area[f] = l / 2;
    tot += l / 2;
    nrm[f * 3] = x / l;
    nrm[f * 3 + 1] = y / l;
    nrm[f * 3 + 2] = z / l;
  }
  if (!tot) return [];
  const hf = Math.sqrt(tot / STAIN.fine),
    h = hf * STAIN.group,
    cells = new Map(),
    nodes = [];
  let carry = 0.5,
    seq = 0;
  const lo = M.bb.min,
    key = (x, y, z, s, k) => ((x * 4099 + y) * 4099 + z) * 6 + s + k * 4.13e11;
  for (let f = 0; f < nF; f++) {
    if (!area[f]) continue;
    carry += area[f] / (hf * hf);
    const p = prims[facePrim[src[f]]],
      m = p.material >= 0 ? mats[p.material] : null,
      im = m && m.image >= 0 && p.hasUV ? M.images[m.image].px : null;
    if (!im && !col) {
      carry -= Math.floor(carry);
      continue;
    }
    const ia = tri[f * 3],
      ib = tri[f * 3 + 1],
      ic = tri[f * 3 + 2],
      n0 = nrm[f * 3],
      n1 = nrm[f * 3 + 1],
      n2 = nrm[f * 3 + 2],
      an = Math.abs(n0) > Math.abs(n1) ? (Math.abs(n0) > Math.abs(n2) ? 0 : 2) : Math.abs(n1) > Math.abs(n2) ? 1 : 2,
      side = an * 2 + ([n0, n1, n2][an] > 0 ? 1 : 0),
      cp = (comp ? comp[src[f]] * 256 : 0) + (part ? part[f] : 0),
      base = m ? m.color : [1, 1, 1, 1],
      b0 = Math.pow(base[0], 1 / 2.2),
      b1 = Math.pow(base[1], 1 / 2.2),
      b2 = Math.pow(base[2], 1 / 2.2);
    for (; carry >= 1; carry--) {
      seq++;
      let g = (seq * 0.7548776662) % 1,
        q = (seq * 0.5698402909) % 1;
      if (g + q > 1) {
        g = 1 - g;
        q = 1 - q;
      }
      const a = 1 - g - q,
        x = F[ia * 4] * a + F[ib * 4] * g + F[ic * 4] * q,
        y = F[ia * 4 + 1] * a + F[ib * 4 + 1] * g + F[ic * 4 + 1] * q,
        z = F[ia * 4 + 2] * a + F[ib * 4 + 2] * g + F[ic * 4 + 2] * q;
      let r = 255,
        u = 255,
        v = 255;
      if (im) {
        const c = sample(
          im,
          uv[ia * 2] * a + uv[ib * 2] * g + uv[ic * 2] * q,
          uv[ia * 2 + 1] * a + uv[ib * 2 + 1] * g + uv[ic * 2 + 1] * q,
        );
        if (c[3] < 128 && m.alpha !== 'OPAQUE') continue;
        r = c[0];
        u = c[1];
        v = c[2];
      }
      if (col) {
        r *= (col[ia * 4] * a + col[ib * 4] * g + col[ic * 4] * q) / 255;
        u *= (col[ia * 4 + 1] * a + col[ib * 4 + 1] * g + col[ic * 4 + 1] * q) / 255;
        v *= (col[ia * 4 + 2] * a + col[ib * 4 + 2] * g + col[ic * 4 + 2] * q) / 255;
      }
      const l = toLab(r * b0, u * b1, v * b2),
        k = key(Math.floor((x - lo[0]) / h), Math.floor((y - lo[1]) / h), Math.floor((z - lo[2]) / h), side, cp);
      let o = cells.get(k);
      if (!o) {
        o = { i: nodes.length, n: 0, p: [0, 0, 0], l: [], m: [0, 0, 0], f: new Set(), c: cp };
        cells.set(k, o);
        nodes.push(o);
      }
      o.n++;
      o.p[0] += x;
      o.p[1] += y;
      o.p[2] += z;
      o.m[0] += n0;
      o.m[1] += n1;
      o.m[2] += n2;
      o.l.push(l);
      o.f.add(f);
    }
  }
  // 2. 칸마다 가운데 색을 고르고, 붙어 있는 칸끼리 잇는다
  const N = nodes.length,
    P = new Float32Array(N * 3),
    C = new Float32Array(N * 3),
    Q = new Float32Array(N * 3),
    W = new Float32Array(N),
    mid = l => {
      l.sort((a, b) => a - b);
      return l[l.length >> 1];
    };
  if (N < 200) return [];
  nodes.forEach((o, i) => {
    const ln = Math.hypot(...o.m) || 1;
    for (let k = 0; k < 3; k++) {
      P[i * 3 + k] = o.p[k] / o.n;
      Q[i * 3 + k] = o.m[k] / ln;
      C[i * 3 + k] = mid(o.l.map(v => v[k]));
    }
    W[i] = o.n;
    o.l = null;
  });
  const grid = new Map(),
    gk = (x, y, z) => (x * 4099 + y) * 4099 + z,
    cell = i => [0, 1, 2].map(k => Math.floor((P[i * 3 + k] - lo[k]) / (h * 1.6)));
  for (let i = 0; i < N; i++) {
    const k = gk(...cell(i));
    grid.has(k) ? grid.get(k).push(i) : grid.set(k, [i]);
  }
  const adj = nodes.map(() => []),
    R2 = (h * 1.6) ** 2;
  for (let i = 0; i < N; i++) {
    const c = cell(i);
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (let d = -1; d <= 1; d++)
          for (const j of grid.get(gk(c[0] + a, c[1] + b, c[2] + d)) || []) {
            if (j <= i || nodes[i].c !== nodes[j].c) continue;
            const x = P[j * 3] - P[i * 3],
              y = P[j * 3 + 1] - P[i * 3 + 1],
              z = P[j * 3 + 2] - P[i * 3 + 2],
              l = x * x + y * y + z * z;
            if ((Q[j * 3] - Q[i * 3]) * x + (Q[j * 3 + 1] - Q[i * 3 + 1]) * y + (Q[j * 3 + 2] - Q[i * 3 + 2]) * z < -0.4 * Math.sqrt(l))
              continue;
            /* 오목하게 꺾인 자리에서는 끊는다. 소매가 옷에 닿아 있어도 소매 색과 옷에 묻은 얼룩이 한 구역이 되지 않게 */ if (
              l > R2 ||
              Q[i * 3] * Q[j * 3] + Q[i * 3 + 1] * Q[j * 3 + 1] + Q[i * 3 + 2] * Q[j * 3 + 2] < 0.2
            )
              continue;
            const t = Math.max(
              Math.abs(x * Q[i * 3] + y * Q[i * 3 + 1] + z * Q[i * 3 + 2]),
              Math.abs(x * Q[j * 3] + y * Q[j * 3 + 1] + z * Q[j * 3 + 2]),
            );
            if (t * t > l * 0.5 && l > h * h * 0.2) continue;
            adj[i].push(j);
            adj[j].push(i);
          }
  }
  // 3. 자잘한 결은 지우고 색의 경계는 남긴다
  let S = C.slice();
  for (let r = 0; r < 4; r++) {
    const T = S.slice();
    for (let i = 0; i < N; i++) {
      let w = 1,
        a = S[i * 3],
        b = S[i * 3 + 1],
        c = S[i * 3 + 2];
      for (const j of adj[i]) {
        const e = dE(S, i * 3, S, j * 3),
          k = Math.exp((-e * e) / 90);
        w += k;
        a += S[j * 3] * k;
        b += S[j * 3 + 1] * k;
        c += S[j * 3 + 2] * k;
      }
      T[i * 3] = a / w;
      T[i * 3 + 1] = b / w;
      T[i * 3 + 2] = c / w;
    }
    S = T;
  }
  // 4. 비슷한 색끼리 구역으로 묶는다. 서서히 변하는 색은 한 구역으로, 뚝 끊기는 색은 다른 구역으로
  const up = Int32Array.from({ length: N }, (_, i) => i),
    size = Float64Array.from(W),
    inn = new Float32Array(N),
    root = i => {
      while (up[i] !== i) i = up[i] = up[up[i]];
      return i;
    },
    E = [];
  for (let i = 0; i < N; i++) for (const j of adj[i]) if (j > i) E.push([dE(S, i * 3, S, j * 3), i, j]);
  E.sort((a, b) => a[0] - b[0]);
  for (const [e, i, j] of E) {
    const a = root(i),
      b = root(j);
    if (a === b) continue;
    if (e <= Math.min(inn[a] + 110 / size[a], inn[b] + 110 / size[b]) && e < 3.4) {
      up[b] = a;
      size[a] += size[b];
      inn[a] = Math.max(e, inn[a], inn[b]);
    }
  }
  for (let r = 0; r < 6; r++) {
    const mean = new Map();
    for (let i = 0; i < N; i++) {
      const k = root(i);
      let o = mean.get(k);
      if (!o) mean.set(k, (o = [0, 0, 0, 0]));
      for (let q = 0; q < 3; q++) o[q] += S[i * 3 + q] * W[i];
      o[3] += W[i];
    }
    for (const o of mean.values()) for (let q = 0; q < 3; q++) o[q] /= o[3];
    const pair = new Map();
    for (const [e, i, j] of E) {
      const a = root(i),
        b = root(j);
      if (a === b) continue;
      const k = a < b ? a * N + b : b * N + a;
      let o = pair.get(k);
      if (!o) pair.set(k, (o = [a, b, 0, 0]));
      o[2] += e;
      o[3]++;
    }
    let any = 0;
    for (const [a, b, e, n] of [...pair.values()].sort(
      (p, q) => dE(mean.get(p[0]), 0, mean.get(p[1]), 0) - dE(mean.get(q[0]), 0, mean.get(q[1]), 0),
    )) {
      const ra = root(a),
        rb = root(b);
      if (ra === rb) continue;
      const A = mean.get(ra),
        B = mean.get(rb),
        d = dE(A, 0, B, 0),
        tiny = Math.min(A[3], B[3]) < 12;
      if (d < 8 || (e / n < 2.2 && d < 13) || (tiny && d < 13)) {
        up[rb] = ra;
        any++;
        for (let q = 0; q < 3; q++) A[q] = (A[q] * A[3] + B[q] * B[3]) / (A[3] + B[3]);
        A[3] += B[3];
      }
    } // 합칠 때마다 평균을 새로 낸다. 경계의 섞인 색을 징검다리로 두 색이 이어지지 않게
    if (!any) break;
  }
  const reg = new Map();
  for (let i = 0; i < N; i++) {
    const k = root(i);
    reg.has(k) ? reg.get(k).l.push(i) : reg.set(k, { k, l: [i] });
  }
  let all = 0;
  for (const o of reg.values()) {
    o.w = 0;
    o.c = [0, 0, 0];
    o.p = [0, 0, 0];
    for (const i of o.l) {
      o.w += W[i];
      for (let q = 0; q < 3; q++) {
        o.c[q] += C[i * 3 + q] * W[i];
        o.p[q] += P[i * 3 + q] * W[i];
      }
    }
    for (let q = 0; q < 3; q++) {
      o.c[q] /= o.w;
      o.p[q] /= o.w;
    }
    all += o.w;
  }
  // 5. 작은 구역마다 둘레를 본다
  const L = [];
  for (const o of reg.values()) {
    if (o.l.length < STAIN.least || o.w > all * STAIN.big) continue;
    const inR = new Set(o.l),
      seen = new Set(o.l),
      step = [];
    let front = o.l,
      edge = 0,
      sharp = [];
    for (let r = 0; r < 5; r++) {
      const nx = [];
      for (const i of front)
        for (const j of adj[i]) {
          if (!r && !inR.has(j)) {
            edge++;
            sharp.push(dE(S, i * 3, S, j * 3));
          }
          if (!seen.has(j)) {
            seen.add(j);
            nx.push(j);
            if (r) step.push(j);
          }
        }
      front = nx;
    }
    if (step.length < 8) continue;
    const by = new Map();
    for (const i of step) {
      const k = root(i);
      by.set(k, (by.get(k) || 0) + 1);
    }
    const [hk, hn] = [...by].sort((a, b) => b[1] - a[1])[0],
      ring = [0, 1, 2].map(q => mid(step.map(i => S[i * 3 + q]))),
      like = step.filter(i => dE(S, i * 3, ring, 0) < 13).length / step.length,
      sh = sharp.sort((a, b) => a - b)[sharp.length >> 1] || 0,
      d =
        o.c[0] > ring[0] + 12 && sh > 18
          ? dE(o.c, 0, ring, 0)
          : hue(o.c, ring); /* 그늘은 어두워지기만 한다. 뚝 끊기며 밝은 것은 밝기도 색 차이로 친다 */
    let core = 0;
    for (const i of o.l) if (adj[i].length > 4 && adj[i].every(j => inR.has(j))) core++;
    const ex = [0, 0, 0];
    let far = 0;
    for (const i of o.l) {
      const r = Math.hypot(...[0, 1, 2].map(q => P[i * 3 + q] - o.p[q]));
      if (r > far) far = r;
    }
    Object.assign(o, {
      ring,
      like,
      d,
      home: reg.get(hk),
      homeShare: hn / step.length,
      sharp: sharp[sharp.length >> 1] || 0,
      core,
      far,
      A: o.w * hf * hf,
      step,
    });
    o.round = o.A / (Math.PI * (far + h * 0.5) ** 2);
    L.push(o);
  }
  const out = [],
    why = (o, s) => {
      o.why = s;
    };
  const homes = o => o.home.w / o.w;
  const near = (p, r, fn) => {
    const s = h * 1.6,
      a = [0, 1, 2].map(k => Math.floor((p[k] - r - lo[k]) / s)),
      b = [0, 1, 2].map(k => Math.floor((p[k] + r - lo[k]) / s));
    for (let x = a[0]; x <= b[0]; x++)
      for (let y = a[1]; y <= b[1]; y++) for (let z = a[2]; z <= b[2]; z++) for (const i of grid.get(gk(x, y, z)) || []) fn(i);
  };
  const sym = [0, 2].map(ax => {
      let n = 0,
        y = 0;
      for (let i = 0; i < N; i += 17) {
        const p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
        p[ax] = 2 * M.bb.center[ax] - p[ax];
        let ok = 0;
        near(p, D * 0.012, j => {
          if (!ok && dE(S, j * 3, S, i * 3) < 14 && Math.hypot(P[j * 3] - p[0], P[j * 3 + 1] - p[1], P[j * 3 + 2] - p[2]) < D * 0.012)
            ok = 1;
        });
        n++;
        y += ok;
      }
      return y / n;
    }),
    lr = sym[0] >= sym[1] ? 0 : 2,
    axes = Math.abs(sym[0] - sym[1]) < 0.12 ? [lr, 2 - lr] : [lr]; // 좌우로 맞는 축. 옆을 보고 선 모델도 있어서 재서 고른다
  for (const o of L) {
    if (o.d < (Math.max(o.c[0], o.ring[0]) < 38 ? STAIN.dark : STAIN.apart)) {
      why(o, '색 차이 작음');
      continue;
    }
    if (o.like < STAIN.even) {
      why(o, '둘레가 여러 색');
      continue;
    }
    if (homes(o) < STAIN.home) {
      why(o, '둘레도 작은 구역');
      continue;
    }
    if (o.sharp < o.d * 0.18) {
      why(o, '서서히 변함');
      continue;
    }
    if (o.core < Math.max(2, o.l.length * 0.08)) {
      why(o, '가는 선');
      continue;
    }
    // 짝: 비슷한 색과 크기의 조각이 비슷한 바탕 위에 또 있나. 거울 자리가 같은 색이거나 스스로 좌우가 맞으면 일부러 한 것
    const kin = L.filter(
      q =>
        q !== o &&
        q.w / o.w > 0.74 &&
        q.w / o.w < 1.35 &&
        q.far / o.far > 0.85 &&
        q.far / o.far < 1.18 &&
        Math.abs(q.round - o.round) < 0.12 &&
        dE(q.c, 0, o.c, 0) < 12 &&
        dE(q.ring, 0, o.ring, 0) < 14,
    );
    /* 크기와 모양까지 닮아야 짝. 얼룩끼리는 색이 같아도 모양이 제각각이다 */ let mir = 0,
      own = 0;
    for (const ax of axes) {
      let mi = 0,
        me = 0;
      for (const i of o.l) {
        const p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
        p[ax] = 2 * M.bb.center[ax] - p[ax];
        let b = 1e9,
          bj = -1;
        near(p, h * 2.2, j => {
          const e = Math.hypot(P[j * 3] - p[0], P[j * 3 + 1] - p[1], P[j * 3 + 2] - p[2]) + dE(S, j * 3, o.c, 0) * h * 0.08;
          if (e < b) {
            b = e;
            bj = j;
          }
        });
        if (bj >= 0 && dE(S, bj * 3, o.c, 0) < Math.min(14, o.d * 0.6)) {
          const q = reg.get(root(bj));
          if (q === o) {
            if (ax === lr) me++;
          } else if (q.w / o.w > 0.25 && q.w / o.w < 4) mi++;
        }
      }
      mir = Math.max(mir, mi);
      own = Math.max(own, mi + me);
    }
    o.mir = mir / o.l.length;
    o.own = own / o.l.length;
    const twin = L.some(
      q =>
        q !== o &&
        q.w / o.w > 0.3 &&
        q.w / o.w < 3.3 &&
        dE(q.c, 0, o.c, 0) < 18 &&
        dE(q.ring, 0, o.ring, 0) < 18 &&
        axes.some(ax => {
          const p = [...o.p];
          p[ax] = 2 * M.bb.center[ax] - p[ax];
          return Math.hypot(q.p[0] - p[0], q.p[1] - p[1], q.p[2] - p[2]) < D * 0.06 + o.far;
        }),
    );
    /* 눈처럼 크기가 조금 달라도 거울 자리에 있는 짝 */ o.kin = kin.length;
    o.many = L.filter(
      q => q !== o && q.home === o.home && dE(q.c, 0, o.c, 0) < 14 && q.d > STAIN.dark,
    ).length; /* 같은 바탕 위의 같은 색 조각은 크기가 달라도 무늬 */
    // 번져 온 색: 가까이에 더 넓은 같은 색이 있나
    const R = D * STAIN.reach,
      cnt = new Map();
    near(o.p, R + o.far, j => {
      const k = root(j);
      if (k === o.k || dE(S, j * 3, o.c, 0) > 11) return;
      let ok = false;
      if (Math.hypot(P[j * 3] - o.p[0], P[j * 3 + 1] - o.p[1], P[j * 3 + 2] - o.p[2]) < R + o.far * 0.5) ok = true;
      if (ok) cnt.set(k, (cnt.get(k) || 0) + 1);
    });
    const from = [...cnt].filter(([k, n]) => reg.get(k).w > o.w * 1.3 && n > 6).sort((a, b) => b[1] - a[1])[0];
    o.from = from ? reg.get(from[0]) : null;
    if (o.mir > 0.45 || o.own > 0.75 || twin) {
      why(o, '좌우 짝');
      continue;
    }
    if (o.far * 2 > D * 0.2) {
      why(o, '너무 큼');
      continue;
    }
    if (o.many >= 6) {
      why(o, '되풀이 무늬');
      continue;
    }
    if (o.round < 0.1) {
      why(o, '긴 줄');
      continue;
    }
    if (o.kin >= 2) {
      why(o, '같은 무늬 ' + o.kin);
      continue;
    }
    if (!o.from && o.d < STAIN.clear) {
      why(o, '번진 색 아님');
      continue;
    }
    if (o.round > 0.65 && o.l.length > 14) {
      why(o, '반듯한 동그라미');
      continue;
    }
    o.score = ((o.d * Math.sqrt(o.A)) / D) * (o.from ? 2 : 1);
    out.push(o);
  }
  out.sort((a, b) => b.score - a.score);
  if (debug) debug({ sym, L, out, N, h, all, reg, P, S, C, adj, Q });
  return out.slice(0, STAIN.max).map(o => {
    const fs = new Map();
    for (const i of o.l) for (const f of nodes[i].f) fs.set(src[f], 1);
    let b = null,
      bd = 1e9;
    for (const i of o.l) {
      const e = Math.hypot(P[i * 3] - o.p[0], P[i * 3 + 1] - o.p[1], P[i * 3 + 2] - o.p[2]);
      if (e < bd) {
        bd = e;
        b = i;
      }
    }
    return {
      c: [P[b * 3], P[b * 3 + 1], P[b * 3 + 2]],
      n: [Q[b * 3], Q[b * 3 + 1], Q[b * 3 + 2]],
      pts: o.l.map(i => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]),
      size: o.far * 2,
      area: o.A,
      share: o.w / all,
      color: colorName(o.c),
      base: colorName(o.ring),
      from: o.from ? o.from.p : null,
      d: o.d,
      like: o.like,
      round: o.round,
      score: o.score,
      step: h,
      part: part ? nodes[b].c % 256 : -1,
      faces: [...fs.keys()],
    };
  });
}
