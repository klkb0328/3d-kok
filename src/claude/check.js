// 재서 아는 흠 찾기: 구멍, 뒤집힌 면, 떠 있는 조각, 겹친 면, 튀어나온 점, 좌우 다름, UV
// 원칙: 밖에서 보이는 것만 센다. 일부러 그랬을 수 있으면 '의심'으로 둔다.
import { weld } from '../mesh.js';
import { dot, sub, add, mul, norm, cross, len, clamp, rotFrom, dirToYawPitch } from '../view.js';
import { dirsFor, unturn } from '../place.js';
import { raster, view, hole, sample } from './soft.js';
import { stains } from './stain.js';

export const LIMIT = {
  // 크기는 모두 모델 대각선에 견준 값
  dirs: 72,
  px: 720, // 바깥 몇 방향에서, 몇 픽셀로 훑을지
  holeSure: 0.015,
  sheet: 0.25, // 구멍 넓이가 그 조각 겉넓이의 이만큼까지면 확실, 이보다 넓으면 한 겹 면으로 본다
  gap: 0.004,
  bit: 0.03,
  big: 0.35, // 이만큼 떨어지면 떠 있음, 이보다 작으면 부스러기, 이보다 크면 따로 놓인 물체
  layer: 2.2e-4,
  layerSure: 4e-5, // 두 면 사이가 이보다 가까우면 겹친 면
  spike: 1.5,
  spikeSure: 2.6, // 튀어나온 높이를 둘레 반지름으로 나눈 값
  same: 0.8,
  differ: 0.011, // 좌우가 이만큼 같아야 대칭 모델로 보고, 이보다 벌어지면 다른 곳
  max: 40,
};
const L = LIMIT,
  pct = v => {
    v *= 100;
    return (v >= 10 ? v.toFixed(0) : v >= 1 ? v.toFixed(1) : v.toFixed(2)) + '%';
  };

class Join {
  constructor(n) {
    this.p = new Int32Array(n);
    for (let i = 0; i < n; i++) this.p[i] = i;
  }
  root(i) {
    const p = this.p;
    while (p[i] !== i) i = p[i] = p[p[i]];
    return i;
  }
  join(a, b) {
    a = this.root(a);
    b = this.root(b);
    if (a !== b) this.p[b] = a;
  }
}

// ───────── 이어짐 ─────────
function topology(g, diag) {
  const nF = g.tri.length / 3,
    P = g.pos,
    nV = P.length / 3;
  let map = weld(P, diag).map;
  const T = new Uint32Array(nF * 3),
    dead = new Uint8Array(nF);
  let T0 = null;
  const build = () => {
    for (let i = 0; i < nF * 3; i++) T[i] = map[g.tri[i]];
    dead.fill(0);
    for (let f = 0; f < nF; f++) {
      const a = T[f * 3],
        b = T[f * 3 + 1],
        c = T[f * 3 + 2];
      if (a === b || b === c || c === a) dead[f] = 1;
    }
    let n = 0;
    for (let i = 0; i < nV; i++) if (map[i] >= n) n = map[i] + 1;
    // 똑같은 삼각형이 두 번 든 것
    const twin = new Int32Array(nF).fill(-1),
      st0 = new Uint32Array(n + 1),
      low = f => Math.min(T[f * 3], T[f * 3 + 1], T[f * 3 + 2]);
    for (let f = 0; f < nF; f++) if (!dead[f]) st0[low(f) + 1]++;
    for (let i = 0; i < n; i++) st0[i + 1] += st0[i];
    const c0 = st0.slice(),
      l0 = new Uint32Array(st0[n]);
    for (let f = 0; f < nF; f++) if (!dead[f]) l0[c0[low(f)]++] = f;
    const turn = f => {
      let a = T[f * 3],
        b = T[f * 3 + 1],
        c = T[f * 3 + 2];
      if (b < a && b < c) [a, b, c] = [b, c, a];
      else if (c < a && c < b) [a, b, c] = [c, a, b];
      return [b, c];
    };
    for (let v = 0; v < n; v++) {
      const e = st0[v + 1],
        s = st0[v];
      if (e - s < 2) continue;
      const q = new Map();
      for (let k = s; k < e; k++) {
        const f = l0[k],
          [b, c] = turn(f),
          key = b * 4294967 + c,
          o = q.get(key);
        if (o === undefined) q.set(key, f);
        else if (T[o * 3] !== undefined) {
          const [b2, c2] = turn(o);
          if (b2 === b && c2 === c) {
            twin[f] = o;
            dead[f] = 2;
          }
        }
      }
    }
    // 변마다 어느 면들이 쓰는지
    const st = new Uint32Array(n + 1),
      nx = i => (i % 3 === 2 ? i - 2 : i + 1);
    for (let f = 0; f < nF; f++) if (!dead[f]) for (let k = 0; k < 3; k++) st[Math.min(T[f * 3 + k], T[f * 3 + ((k + 1) % 3)]) + 1]++;
    for (let i = 0; i < n; i++) st[i + 1] += st[i];
    const cur = st.slice(),
      he = new Uint32Array(st[n]),
      hi = new Uint32Array(st[n]);
    for (let f = 0; f < nF; f++)
      if (!dead[f])
        for (let k = 0; k < 3; k++) {
          const a = T[f * 3 + k],
            b = T[f * 3 + ((k + 1) % 3)],
            q = cur[Math.min(a, b)]++;
          he[q] = f * 3 + k;
          hi[q] = Math.max(a, b);
        }
    const mate = new Int32Array(nF * 3).fill(-1),
      odd = new Uint8Array(nF * 3);
    let many = 0; // mate: 맞닿은 변. -1 끝, -2 셋 이상. odd: 도는 방향이 어긋남
    for (let v = 0; v < n; v++) {
      const s = st[v],
        e = st[v + 1];
      for (let i = s + 1; i < e; i++) {
        const a = hi[i],
          b = he[i];
        let j = i - 1;
        while (j >= s && hi[j] > a) {
          hi[j + 1] = hi[j];
          he[j + 1] = he[j];
          j--;
        }
        hi[j + 1] = a;
        he[j + 1] = b;
      }
      for (let i = s; i < e;) {
        let j = i + 1;
        while (j < e && hi[j] === hi[i]) j++;
        if (j - i === 2) {
          const a = he[i],
            b = he[i + 1];
          mate[a] = b;
          mate[b] = a;
          if (T[a] === T[b]) odd[a] = odd[b] = 1;
        } else if (j - i > 2) {
          many++;
          for (let k = i; k < j; k++) mate[he[k]] = -2;
        }
        i = j;
      }
    }
    return { n, twin, mate, odd, many, nx };
  };
  let r = build(); // 끝에 있는 점끼리 아주 가까우면 붙은 것으로 보고 다시 만든다. 계산하다 생긴 아주 작은 어긋남을 구멍으로 보지 않게
  const E = diag * 1.2e-5,
    cell = new Map(),
    on = new Uint8Array(r.n),
    at = new Float64Array(r.n * 3);
  let ends = [];
  for (let i = 0; i < nF * 3; i++)
    if (!dead[(i / 3) | 0] && r.mate[i] === -1)
      for (const j of [i, r.nx(i)]) {
        const v = T[j];
        if (!on[v]) {
          on[v] = 1;
          ends.push(v);
          const o = g.tri[j] * 3;
          at[v * 3] = P[o];
          at[v * 3 + 1] = P[o + 1];
          at[v * 3 + 2] = P[o + 2];
        }
      }
  if (ends.length && ends.length < 3e6) {
    const J = new Map(),
      root = v => {
        while (J.has(v)) v = J.get(v);
        return v;
      },
      key = (x, y, z) => (x * 73856093) ^ (y * 19349663) ^ (z * 83492791);
    let any = false;
    for (const v of ends) {
      const q = [0, 1, 2].map(k => Math.floor(at[v * 3 + k] / E));
      for (let a = -1; a <= 1; a++)
        for (let b = -1; b <= 1; b++)
          for (let c = -1; c <= 1; c++)
            for (const u of cell.get(key(q[0] + a, q[1] + b, q[2] + c)) || []) {
              const d = Math.hypot(at[u * 3] - at[v * 3], at[u * 3 + 1] - at[v * 3 + 1], at[u * 3 + 2] - at[v * 3 + 2]);
              if (d < E) {
                const x = root(u),
                  y = root(v);
                if (x !== y) {
                  J.set(y, x);
                  any = true;
                }
              }
            }
      const k = key(...q);
      cell.has(k) ? cell.get(k).push(v) : cell.set(k, [v]);
    }
    if (any) {
      map = Uint32Array.from(map, v => root(v));
      r = build();
    }
  }
  const V = new Float64Array(r.n * 3);
  for (let i = 0; i < nV; i++) {
    const w = map[i] * 3;
    V[w] = P[i * 3];
    V[w + 1] = P[i * 3 + 1];
    V[w + 2] = P[i * 3 + 2];
  }
  const N = new Float32Array(nF * 3),
    A = new Float32Array(nF);
  for (let f = 0; f < nF; f++) {
    const a = T[f * 3] * 3,
      b = T[f * 3 + 1] * 3,
      c = T[f * 3 + 2] * 3,
      ux = V[b] - V[a],
      uy = V[b + 1] - V[a + 1],
      uz = V[b + 2] - V[a + 2],
      vx = V[c] - V[a],
      vy = V[c + 1] - V[a + 1],
      vz = V[c + 2] - V[a + 2],
      x = uy * vz - uz * vy,
      y = uz * vx - ux * vz,
      z = ux * vy - uy * vx,
      l = Math.sqrt(x * x + y * y + z * z);
    A[f] = l / 2;
    if (l > 0) {
      N[f * 3] = x / l;
      N[f * 3 + 1] = y / l;
      N[f * 3 + 2] = z / l;
    }
  }
  const cj = new Join(r.n),
    pj = new Join(nF);
  for (let f = 0; f < nF; f++) {
    cj.join(T[f * 3], T[f * 3 + 1]);
    cj.join(T[f * 3], T[f * 3 + 2]);
    if (!dead[f])
      for (let k = 0; k < 3; k++) {
        const m = r.mate[f * 3 + k];
        if (m >= 0 && !r.odd[f * 3 + k]) pj.join(f, (m / 3) | 0);
      }
  }
  const num = (n, root) => {
    const id = new Int32Array(n).fill(-1),
      o = new Int32Array(n);
    let k = 0;
    for (let i = 0; i < n; i++) {
      const q = root(i);
      if (id[q] < 0) id[q] = k++;
      o[i] = id[q];
    }
    return [o, k];
  };
  const [vc, nc] = num(r.n, i => cj.root(i)),
    comp = new Int32Array(nF);
  for (let f = 0; f < nF; f++) comp[f] = vc[T[f * 3]];
  const [patch, np] = num(nF, f => pj.root(f));
  return { ...r, T, V, N, A, dead, nF, comp, nc, patch, np };
}

// 같은 세 점을 반대로 도는 짝이 있는 면. 두께 없는 판을 양쪽에서 보이게 하려고 이렇게 만든 모델이 있다. 없으면 null
export function bothSides(g, D) {
  const { map, n } = weld(g.pos, D),
    nF = g.tri.length / 3,
    st = new Uint32Array(n + 1),
    A = new Uint32Array(nF),
    B = new Uint32Array(nF),
    C = new Uint32Array(nF);
  for (let f = 0; f < nF; f++) {
    let a = map[g.tri[f * 3]],
      b = map[g.tri[f * 3 + 1]],
      c = map[g.tri[f * 3 + 2]];
    if (b < a && b < c) [a, b, c] = [b, c, a];
    else if (c < a && c < b) [a, b, c] = [c, a, b];
    A[f] = a;
    B[f] = b;
    C[f] = c;
    st[a + 1]++;
  }
  for (let i = 0; i < n; i++) st[i + 1] += st[i];
  const at = st.slice(),
    li = new Uint32Array(nF),
    tw = new Uint8Array(nF);
  let k = 0;
  for (let f = 0; f < nF; f++) li[at[A[f]]++] = f;
  for (let v = 0; v < n; v++)
    for (let i = st[v]; i < st[v + 1]; i++)
      for (let j = i + 1; j < st[v + 1]; j++) {
        const f = li[i],
          q = li[j];
        if (B[f] === C[q] && C[f] === B[q] && B[f] !== C[f]) {
          tw[f] = tw[q] = 1;
          k++;
        }
      }
  return k ? tw : null;
}
// 파일 안에 따로 든 벽이나 하늘이 모델을 둘러싸고 안쪽을 보고 있으면 그 면들 (방을 밖에서 그릴 때 뺀다)
export function roomShell(M) {
  const g = M.raw,
    D = M.bb.diag,
    P = M.prims;
  if (P.length < 3) return [];
  const f = new Uint32Array(P.length),
    b = new Uint32Array(P.length);
  let r = null,
    all = 0;
  for (const d of ball(14)) {
    const [y, p] = dirToYawPitch(d);
    r = raster(view(y, p, M.bb.center, D / 150, 158, 158), g.pos, g.tri, { buf: r, cull: M._twin });
    for (let i = 0; i < r.id.length; i++)
      if (r.id[i] >= 0) {
        all++;
        (r.back[i] ? b : f)[M.facePrim[r.id[i]]]++;
      }
  }
  const on = P.map((p, i) => b[i] > all * 0.2 && b[i] > f[i] * 4),
    out = [];
  if (on.some(Boolean)) for (let i = 0; i < M.facePrim.length; i++) if (on[M.facePrim[i]]) out.push(i);
  return out;
}
// 같은 흠이 여기저기 많으면 큰 것 넷만 따로 찍고 나머지는 번호 하나로 묶는다
function bundle(out) {
  const by = new Map();
  for (const o of out) {
    const k = o.kind + o.sure + o.memo.replace(/[\d.]+%/g, '');
    by.has(k) ? by.get(k).push(o) : by.set(k, [o]);
  }
  for (const l of by.values()) {
    if (l.length < 7) continue;
    const rest = l.slice(4),
      a = rest[0],
      all = k => rest.flatMap(o => o[k] || []);
    Object.assign(a, {
      memo: a.memo
        .replace(/ \((너비|틈|차이) [\d.]+%\)/, '')
        .replace(/[.] /, '. 같은 흠이 ' + rest.length + '곳에 있어서 한 번호로 묶어 칠했어요. '),
      faces: a.faces && all('faces'),
      ring: a.ring && all('ring'),
      pts: a.pts && all('pts'),
      near: a.near && all('near'),
      also: rest.map(o => o.c),
      num: { ...a.num, places: rest.length },
    });
    for (const o of rest.slice(1)) out.splice(out.indexOf(o), 1);
  }
}

// ───────── 광선과 가까운 면 ─────────
function tools(M) {
  const { tri, fgrid: G, src } = M,
    F = (M._f32 ||= new Float32Array(M.vtx.buffer, M.vtx.byteOffset, M.vtx.length)),
    n = [G.nx, G.ny, G.nz],
    tw = M._twin;
  // 앞뒤를 가리지 않고 처음 만나는 면
  const probe = (o, d, { from = 0, far = Infinity, not = -1 } = {}) => {
    let t0 = from,
      t1 = far;
    for (let k = 0; k < 3; k++) {
      const a = G.mn[k],
        b = a + n[k] * G.h;
      if (Math.abs(d[k]) < 1e-12) {
        if (o[k] < a || o[k] > b) return null;
        continue;
      }
      let u = (a - o[k]) / d[k],
        v = (b - o[k]) / d[k];
      if (u > v) [u, v] = [v, u];
      if (u > t0) t0 = u;
      if (v < t1) t1 = v;
    }
    if (t0 > t1) return null;
    const c = [0, 0, 0],
      sp = [0, 0, 0],
      nx = [Infinity, Infinity, Infinity],
      dt = [Infinity, Infinity, Infinity];
    for (let k = 0; k < 3; k++) {
      c[k] = clamp(Math.floor((o[k] + d[k] * t0 - G.mn[k]) / G.h), 0, n[k] - 1);
      if (Math.abs(d[k]) < 1e-12) continue;
      sp[k] = d[k] > 0 ? 1 : -1;
      dt[k] = G.h / Math.abs(d[k]);
      nx[k] = (G.mn[k] + (c[k] + (d[k] > 0 ? 1 : 0)) * G.h - o[k]) / d[k];
    }
    let f0 = -1,
      bt = far,
      bk = false;
    for (;;) {
      const q = c[0] + n[0] * (c[1] + n[1] * c[2]),
        out = Math.min(nx[0], nx[1], nx[2]);
      for (let g = G.st[q]; g < G.st[q + 1]; g++) {
        const f = G.li[g];
        if (src[f] === not) continue;
        const a = tri[f * 3] * 4,
          b = tri[f * 3 + 1] * 4,
          e = tri[f * 3 + 2] * 4,
          ax = F[a],
          ay = F[a + 1],
          az = F[a + 2],
          e1x = F[b] - ax,
          e1y = F[b + 1] - ay,
          e1z = F[b + 2] - az,
          e2x = F[e] - ax,
          e2y = F[e + 1] - ay,
          e2z = F[e + 2] - az,
          hx = d[1] * e2z - d[2] * e2y,
          hy = d[2] * e2x - d[0] * e2z,
          hz = d[0] * e2y - d[1] * e2x,
          det = e1x * hx + e1y * hy + e1z * hz;
        if (det === 0 || (det < 0 && tw && tw[src[f]])) continue;
        const i = 1 / det,
          sx = o[0] - ax,
          sy = o[1] - ay,
          sz = o[2] - az,
          u = (sx * hx + sy * hy + sz * hz) * i;
        if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y,
          qy = sz * e1x - sx * e1z,
          qz = sx * e1y - sy * e1x,
          v = (d[0] * qx + d[1] * qy + d[2] * qz) * i;
        if (v < 0 || u + v > 1) continue;
        const t = (e2x * qx + e2y * qy + e2z * qz) * i;
        if (t <= from || t >= bt) continue;
        bt = t;
        f0 = f;
        bk = det < 0;
      }
      if (bt <= out || out > t1) break;
      const ax = nx[0] <= nx[1] && nx[0] <= nx[2] ? 0 : nx[1] <= nx[2] ? 1 : 2;
      c[ax] += sp[ax];
      if (c[ax] < 0 || c[ax] >= n[ax]) break;
      nx[ax] += dt[ax];
    }
    return f0 < 0 ? null : { f: f0, t: bt, back: bk };
  };
  const toTri = (p, f) => {
    // 점에서 삼각형까지
    const g = i => {
        const v = tri[f * 3 + i] * 4;
        return [F[v], F[v + 1], F[v + 2]];
      },
      a = g(0),
      ab = sub(g(1), a),
      ac = sub(g(2), a),
      ap = sub(p, a),
      d1 = dot(ab, ap),
      d2 = dot(ac, ap);
    if (d1 <= 0 && d2 <= 0) return len(ap);
    const b = add(a, ab),
      bp = sub(p, b),
      d3 = dot(ab, bp),
      d4 = dot(ac, bp);
    if (d3 >= 0 && d4 <= d3) return len(bp);
    const vc = d1 * d4 - d3 * d2;
    if (vc <= 0 && d1 >= 0 && d3 <= 0) return len(sub(ap, mul(ab, d1 / (d1 - d3))));
    const cp = sub(p, add(a, ac)),
      d5 = dot(ab, cp),
      d6 = dot(ac, cp);
    if (d6 >= 0 && d5 <= d6) return len(cp);
    const vb = d5 * d2 - d1 * d6;
    if (vb <= 0 && d2 >= 0 && d6 <= 0) return len(sub(ap, mul(ac, d2 / (d2 - d6))));
    const va = d3 * d6 - d5 * d4;
    if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
      const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
      return len(sub(bp, mul(sub(ac, ab), w)));
    }
    const k = 1 / (va + vb + vc);
    return len(sub(sub(ap, mul(ab, vb * k)), mul(ac, vc * k)));
  };
  const near = (p, R, ok, fine = 0) => {
    // 반지름 R 안에서 제일 가까운 면까지. ok로 거른다
    let best = R,
      bf = -1;
    const c = [0, 1, 2].map(k => Math.floor((p[k] - G.mn[k]) / G.h)),
      rm = Math.ceil(R / G.h) + 1;
    for (let r = 0; r <= rm; r++) {
      if ((r - 1) * G.h > best) break;
      for (let z = Math.max(0, c[2] - r); z <= Math.min(n[2] - 1, c[2] + r); z++)
        for (let y = Math.max(0, c[1] - r); y <= Math.min(n[1] - 1, c[1] + r); y++) {
          const edge = Math.abs(z - c[2]) === r || Math.abs(y - c[1]) === r;
          for (let x = c[0] - r; x <= c[0] + r; x += edge ? 1 : Math.max(1, 2 * r)) {
            if (x < 0 || x >= n[0]) continue;
            const q = x + n[0] * (y + n[1] * z);
            for (let g = G.st[q]; g < G.st[q + 1]; g++) {
              const f = G.li[g];
              if (ok && !ok(f)) continue;
              const d = toTri(p, f);
              if (d < best) {
                best = d;
                bf = f;
                if (d < fine) return { d, f };
              }
            }
          }
        }
    }
    return { d: best, f: bf };
  };
  const mid = f => {
    const o = [0, 0, 0];
    for (let k = 0; k < 3; k++) {
      const v = tri[f * 3 + k] * 4;
      o[0] += F[v] / 3;
      o[1] += F[v + 1] / 3;
      o[2] += F[v + 2] / 3;
    }
    return o;
  };
  return { probe, near, mid };
}

const ball = n =>
  Array.from({ length: n }, (_, i) => {
    const y = 1 - ((i + 0.5) * 2) / n,
      r = Math.sqrt(1 - y * y),
      a = i * 2.399963229728653;
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  });

// 바깥 여러 방향에서 보고, 면마다 앞면과 뒷면이 몇 픽셀 보였는지 센다
function lookAround(M, g, say, twin) {
  const nF = g.tri.length / 3,
    dirs = ball(L.dirs),
    front = new Uint32Array(nF),
    back = new Uint32Array(nF),
    up = new Uint32Array(nF),
    bn = new Uint16Array(nF),
    bd = new Uint8Array(nF),
    fn = new Uint16Array(nF),
    fd = new Uint8Array(nF),
    buf = {};
  let b = null;
  const src = new Uint32Array(nF);
  for (let i = 0; i < nF; i++) src[i] = i;
  const skip = hole({ mats: M.mats, images: M.images, uv: g.uv, tri: g.tri, prims: M.prims, facePrim: M.facePrim, src }),
    cnt = new Uint16Array(nF),
    cb = new Uint16Array(nF);
  dirs.forEach((d, i) => {
    const [yaw, pitch] = dirToYawPitch(d);
    b = raster(view(yaw, pitch, M.bb.center, M.bb.diag / (L.px - 8), L.px, L.px), g.pos, g.tri, { buf: b, skip, cull: twin });
    const seen = [];
    for (let p = 0; p < b.id.length; p++) {
      const f = b.id[p];
      if (f < 0) continue;
      if (!cnt[f] && !cb[f]) seen.push(f);
      if (b.back[p]) cb[f]++;
      else cnt[f]++;
    }
    for (const f of seen) {
      front[f] += cnt[f];
      back[f] += cb[f];
      if (d[1] > -0.35) up[f] += cb[f];
      if (cb[f] > bn[f]) {
        bn[f] = cb[f];
        bd[f] = i;
      }
      if (cnt[f] > fn[f]) {
        fn[f] = cnt[f];
        fd[f] = i;
      }
      cnt[f] = cb[f] = 0;
    }
    if (i % 12 === 0) say('밖에서 둘러보는 중', i / dirs.length);
  });
  return { front, back, up, bd, fd, bn, fn, dirs, px: M.bb.diag / (L.px - 8) };
}

export function check(M, md, say = () => {}) {
  const clock = {},
    t0 = [Date.now(), ''];
  {
    const inner = say;
    say = (a, p) => {
      const n = Date.now();
      clock[t0[1]] = (clock[t0[1]] || 0) + n - t0[0];
      t0[0] = n;
      t0[1] = a;
      return inner(a, p);
    };
  }
  const g = M.raw,
    D = M.bb.diag,
    H = Math.max(M.bb.max[1] - M.bb.min[1], D * 0.05);
  say('이어짐 살피는 중', 0);
  const t = topology(g, D),
    { T, V, N, A, nF, comp, patch } = t,
    { probe, near, mid } = tools(M),
    e = lookAround(M, g, say, M._twin),
    out = [],
    notes = [],
    shell = [],
    inner = [];
  let deep = 0; // inner: 안쪽에 숨은 조각의 한가운데 if (M._twin) notes.push('같은 면을 앞뒤로 두 겹 넣어 양쪽에서 보이게 만든 곳이 있어요. 일부러 한 것으로 보고 흠으로 세지 않았어요.');
  const mats = M.mats,
    matOf = f => M.prims[M.facePrim[f]].material,
    dbl = f => {
      const m = matOf(f);
      return m >= 0 && mats[m].double;
    },
    ctr = f => [0, 1, 2].map(k => (V[T[f * 3] * 3 + k] + V[T[f * 3 + 1] * 3 + k] + V[T[f * 3 + 2] * 3 + k]) / 3),
    nOf = f => [N[f * 3], N[f * 3 + 1], N[f * 3 + 2]],
    vis = f => e.front[f] + e.back[f];
  let area = 0;
  for (let f = 0; f < nF; f++) area += A[f];
  const used = new Uint8Array(nF); // used: 이미 다른 흠으로 센 면
  const sum = fs => {
    let a = 0,
      c = [0, 0, 0],
      F = 0,
      B = 0,
      U = 0;
    const lo = [1e30, 1e30, 1e30],
      hi = [-1e30, -1e30, -1e30],
      dv = [0, 0, 0];
    for (const f of fs) {
      const q = ctr(f),
        w = A[f] + 1e-30;
      a += w;
      for (let k = 0; k < 3; k++) {
        c[k] += q[k] * w;
        for (let j = 0; j < 3; j++) {
          const v = V[T[f * 3 + j] * 3 + k];
          if (v < lo[k]) lo[k] = v;
          if (v > hi[k]) hi[k] = v;
        }
      }
      F += e.front[f];
      B += e.back[f];
      U += e.up[f];
      const bk = e.bn[f] > e.fn[f],
        v = e.dirs[bk ? e.bd[f] : e.fd[f]],
        s = Math.max(e.bn[f], e.fn[f]);
      for (let k = 0; k < 3; k++) dv[k] += v[k] * s;
    }
    return { area: a, c: mul(c, 1 / a), front: F, back: B, up: U, size: len(sub(hi, lo)), lo, hi, dir: len(dv) > 0 ? norm(dv) : [0, 0, 1] };
  };
  const group = (fs, gap = 0) => {
    // 붙어 있거나 가까운 면끼리 묶는다
    const id = new Map();
    fs.forEach((f, i) => id.set(f, i));
    const J = new Join(fs.length),
      byV = new Map();
    fs.forEach((f, i) => {
      for (let k = 0; k < 3; k++) {
        const v = T[f * 3 + k],
          o = byV.get(v);
        if (o === undefined) byV.set(v, i);
        else J.join(o, i);
      }
    });
    if (gap > 0) {
      const cell = new Map(),
        key = q => q.join();
      fs.forEach((f, i) => {
        const c = ctr(f),
          q = c.map(v => Math.floor(v / gap));
        for (let a = -1; a <= 1; a++)
          for (let b = -1; b <= 1; b++)
            for (let d = -1; d <= 1; d++) {
              const o = cell.get(key([q[0] + a, q[1] + b, q[2] + d]));
              if (o && len(sub(o.c, c)) < gap) J.join(o.i, i);
            }
        const k = key(q);
        if (!cell.has(k)) cell.set(k, { c, i });
      });
    }
    const by = new Map();
    fs.forEach((f, i) => {
      const r = J.root(i);
      by.has(r) ? by.get(r).push(f) : by.set(r, [f]);
    });
    return [...by.values()];
  };
  const put = (kind, sure, memo, o) => out.push({ kind, sure, memo, ...o });

  // ── 조각마다
  const nc = t.nc,
    C = Array.from({ length: nc }, () => ({
      area: 0,
      s: [0, 0, 0],
      n: 0,
      lo: [1e30, 1e30, 1e30],
      hi: [-1e30, -1e30, -1e30],
      front: 0,
      back: 0,
      up: 0,
      odd: 0,
    }));
  for (let f = 0; f < nF; f++) {
    const c = C[comp[f]];
    c.area += A[f];
    c.n++;
    c.front += e.front[f];
    c.back += e.back[f];
    c.up += e.up[f];
    for (let k = 0; k < 3; k++) {
      c.s[k] += N[f * 3 + k] * A[f];
      if (t.odd[f * 3 + k]) c.odd++;
      for (let j = 0; j < 3; j++) {
        const v = V[T[f * 3 + j] * 3 + k];
        if (v < c.lo[k]) c.lo[k] = v;
        if (v > c.hi[k]) c.hi[k] = v;
      }
    }
  }
  for (const c of C) {
    c.open = len(c.s) / (c.area || 1);
    c.size = len(sub(c.hi, c.lo));
  }

  // ── 뒤집힌 면: 밖에서 뒷면만 보이는 묶음
  say('뒤집힌 면 찾는 중', 0);
  {
    const pf = Array.from({ length: t.np }, () => null);
    for (let f = 0; f < nF; f++)
      if (!t.dead[f]) {
        const p = (pf[patch[f]] ||= { a: 0, f: 0, b: 0, n: 0, one: f, odd: 0 });
        p.a += A[f];
        p.f += e.front[f];
        p.b += e.back[f];
        p.n++;
        for (let k = 0; k < 3; k++) if (t.odd[f * 3 + k]) p.odd++;
      }
    const flip = new Uint8Array(t.np),
      big = new Map();
    pf.forEach((p, i) => {
      if (p) {
        const c = comp[p.one];
        if (!big.has(c) || p.a > pf[big.get(c)].a) big.set(c, i);
      }
    });
    pf.forEach((p, i) => {
      if (!p || p.b < 6) return;
      const r = p.b / (p.f + p.b),
        c = C[comp[p.one]];
      if (r > 0.8 || (p.odd && r > 0.55 && big.get(comp[p.one]) !== i)) flip[i] = 1;
      else if (p.odd && c.open > 0.25 && big.get(comp[p.one]) !== i && p.a < pf[big.get(comp[p.one])].a * 0.9) flip[i] = 2;
    }); // 2: 한 겹 천에서 반대로 도는 쪽
    const fs = [];
    for (let f = 0; f < nF; f++) if (flip[patch[f]] && !t.dead[f]) fs.push(f);
    for (const l of group(fs, D * 0.012)) {
      const s = sum(l);
      if (s.back < 12 && s.area < area * 2e-5) continue;
      // 방처럼 안쪽을 보는 껍데기, 만화 외곽선용 껍데기는 일부러 만든 것
      let boxed = 0,
        tot = 0,
        line = 0;
      const st = Math.max(1, Math.floor(l.length / 160));
      for (let i = 0; i < l.length; i += st) {
        const f = l[i];
        if (!e.bn[f]) continue;
        const d = mul(e.dirs[e.bd[f]], -1),
          h = probe(ctr(f), d, { from: D * 1e-5, not: f });
        tot++;
        if (!h) continue;
        if (!h.back && h.t < D * 0.03) line++;
      }
      for (const c of C)
        if (
          c.front > 60 &&
          c.lo.every((v, k) => v > s.lo[k] - D * 0.02) &&
          c.hi.every((v, k) => v < s.hi[k] + D * 0.02) &&
          c.area > area * 0.01
        )
          boxed += c.area;
      const whole = s.size > D * 0.9,
        m = matOf(l[0]),
        name = m >= 0 ? mats[m].name || '' : '';
      if (whole && boxed > area * 0.08 && !(tot && line > tot * 0.8)) {
        notes.push(
          '바깥을 둘러싼 벽이나 하늘이 안쪽을 보고 있어요. 안에서 보는 모델이면 정상이에요. 그림에서는 그 벽을 빼고 안이 보이게 그렸어요.',
        );
        l.forEach(f => {
          used[f] = 1;
          shell.push(f);
        });
        continue;
      }
      if (tot > 5 && line > tot * 0.8 && (/outline|외곽/i.test(name) || (m >= 0 && Math.max(...mats[m].color.slice(0, 3)) < 0.1))) {
        notes.push('만화 외곽선용으로 뒤집은 껍데기가 있어요. 일부러 만든 것으로 보고 뺐어요.');
        l.forEach(f => (used[f] = 1));
        continue;
      }
      l.forEach(f => (used[f] = 1));
      const low = s.up < s.back * 0.03;
      if (low) {
        const cs = new Set(l.map(f => comp[f]));
        let n = 0;
        for (const c of cs) n += C[c].n;
        if (l.length > n * 0.9 && [...cs].every(c => C[c].up < C[c].back * 0.03 + 1)) {
          deep++;
          inner.push(s.c);
          continue;
        }
      } // 열린 바닥으로만 들여다보이는 안쪽 조각
      const two = l.filter(dbl).length > l.length / 2;
      put(
        '뒤집힌 면',
        !two && !low,
        '면이 뒤집혀 있어요. ' +
          (low ? '밑에서 올려다봐야 보여요. ' : '') +
          (two ? '양면 재질이라 보이기는 하지만, ' : '') +
          '바깥을 보게 돌려 주세요.',
        { faces: l, ...s, num: { faces: l.length, area: s.area / area, seenFromBack: s.back / (s.back + s.front) } },
      );
    }
  }

  // ── 법선만 뒤집힌 곳: 모양은 맞는데 빛을 거꾸로 받는다
  {
    const fs = [];
    for (let f = 0; f < nF; f++) {
      if (used[f] || t.dead[f] || (!vis(f) && A[f] < area * 1e-5) || !M.prims[M.facePrim[f]].hasNormal) continue;
      let d = 0;
      for (let j = 0; j < 3; j++) {
        const v = g.tri[f * 3 + j] * 3;
        d += g.nrm[v] * N[f * 3] + g.nrm[v + 1] * N[f * 3 + 1] + g.nrm[v + 2] * N[f * 3 + 2];
      }
      if (d < -0.9) fs.push(f);
    }
    for (const l of group(fs, D * 0.012)) {
      const s = sum(l);
      if (s.area < area * 4e-4 || s.front < 40) continue;
      l.forEach(f => (used[f] = 1));
      put('빛 방향', true, '빛 받는 방향(법선)이 뒤집혀 어둡게 보여요. 법선을 다시 계산해 주세요.', {
        faces: l,
        ...s,
        num: { faces: l.length, area: s.area / area },
      });
    }
  }

  // ── 구멍과 한 겹 면
  say('구멍 찾는 중', 0);
  const shut = new Map();
  {
    const next = new Map(),
      seen = new Set(),
      loops = [];
    for (let i = 0; i < nF * 3; i++)
      if (!t.dead[(i / 3) | 0] && t.mate[i] === -1) {
        const v = T[i];
        next.has(v) ? next.get(v).push(i) : next.set(v, [i]);
      }
    for (const [, l] of next)
      for (const s of l) {
        if (seen.has(s)) continue;
        const lp = [];
        let i = s;
        while (i !== undefined && !seen.has(i)) {
          seen.add(i);
          lp.push(i);
          const o = next.get(T[t.nx(i)]) || [];
          i = o.find(q => !seen.has(q) && comp[(q / 3) | 0] === comp[(s / 3) | 0]);
        }
        if (lp.length > 2) loops.push(lp);
      }
    const holes = [],
      sheets = new Map();
    let hid = 0,
      floor = 0;
    for (const lp of loops) {
      const f0 = (lp[0] / 3) | 0,
        c = C[comp[f0]];
      if (used[f0] && lp.filter(i => used[(i / 3) | 0]).length > lp.length * 0.6) continue;
      const pt = lp.map(i => {
          const v = T[i] * 3;
          return [V[v], V[v + 1], V[v + 2]];
        }),
        m = mul(
          pt.reduce((a, p) => add(a, p), [0, 0, 0]),
          1 / pt.length,
        );
      let av = [0, 0, 0],
        L0 = 0;
      pt.forEach((p, i) => {
        const q = pt[(i + 1) % pt.length];
        av = add(av, cross(sub(p, m), sub(q, m)), 0.5);
        L0 += len(sub(q, p));
      });
      const a = len(av),
        nf = a > 0 ? mul(av, -1 / a) : [0, 1, 0],
        r = a / (c.area || 1),
        wide = (2 * a) / L0; // nf: 구멍을 막는 면이 볼 방향
      if (r >= L.sheet || c.open > 0.45) {
        if (!sheets.has(comp[f0])) sheets.set(comp[f0], []);
        sheets.get(comp[f0]).push(lp);
        continue;
      }
      if (wide < D * 1.5e-4) continue; // 눈에 안 보이는 실틈
      let clear = 0,
        bad = 0,
        all = 0,
        bdir = [0, 0, 0];
      const K = Math.min(pt.length, 26),
        step = pt.length / K;
      for (let k = 0; k < K; k++) {
        const i = Math.floor(k * step),
          p = pt[i],
          q = pt[(i + 1) % pt.length];
        for (const [w1, w2] of [
          [0.12, 0.12],
          [0.3, 0.3],
          [0.42, 0.42],
        ]) {
          const o = add(add(mul(m, 1 - w1 - w2), p, w1), q, w2);
          for (const d of dirsFor(nf).slice(0, 17)) {
            all++;
            if (probe(o, d, { from: D * 2e-4 })) continue;
            clear++;
            const h = probe(add(o, d, D * 2e-4), mul(d, -1), { from: 0 });
            if (!h || h.back) {
              bad++;
              bdir = add(bdir, d);
            }
          }
        }
      }
      const flat = lp.reduce((q, i) => q + dot(nOf((i / 3) | 0), nf), 0) / lp.length,
        see = bad / (clear || 1),
        low = nf[1] < -0.8 && m[1] < M.bb.min[1] + H * 0.04;
      if (
        clear < all * 0.04 ||
        (see < 0.12 && !(flat > 0.6 && clear > all * 0.25 && (wide > D * 0.004 || (flat > 0.9 && see > 0.04 && wide > D * 0.0015))))
      ) {
        hid++;
        continue;
      }
      if (low) {
        floor++;
        continue;
      }
      holes.push({
        c: m,
        n: nf,
        r,
        flat,
        L: L0,
        size: Math.max(...pt.map(p => len(sub(p, m)))) * 2,
        see,
        edges: lp.length,
        faces: lp.map(i => (i / 3) | 0),
        pts: pt.flatMap((p, i) => {
          const q = pt[(i + 1) % pt.length],
            n = Math.min(60, Math.ceil(len(sub(q, p)) / (D * 0.004)));
          return Array.from({ length: n }, (_, j) => add(p, sub(q, p), j / n));
        }),
        dir: len(bdir) > 0 ? norm(bdir) : nf,
        two: dbl(f0),
        comp: comp[f0],
        area: a,
      });
    }
    // 가까운 작은 구멍은 한 번호로
    const J = new Join(holes.length);
    for (let i = 0; i < holes.length; i++)
      for (let j = i + 1; j < holes.length; j++)
        if (len(sub(holes[i].c, holes[j].c)) < D * 0.025 + (holes[i].size + holes[j].size) * 0.5) J.join(i, j);
    const by = new Map();
    holes.forEach((h, i) => {
      const r = J.root(i);
      by.has(r) ? by.get(r).push(h) : by.set(r, [h]);
    });
    for (const l of by.values()) {
      l.sort((a, b) => b.area - a.area);
      const h = l[0],
        sure = (h.flat > 0.55 && h.see >= 0.12) || (h.r < L.holeSure && h.flat > 0.25);
      put(
        '구멍',
        sure,
        (l.length > 1 ? '작은 구멍이 ' + l.length + '개 모여 있어요' : sure ? '구멍이 나 있어요' : '뚫려서 안쪽이 보여요') +
          ' (너비 ' +
          pct(h.size / D) +
          '). ' +
          (sure ? '막아 주세요.' : '일부러 연 것이 아니면 막아 주세요.'),
        {
          ring: l.flatMap(q => q.faces),
          pts: l.flatMap(q => q.pts),
          c: h.c,
          dir: h.dir,
          size: h.size,
          area: h.area,
          n: h.n,
          num: { width: h.size / D, edges: h.edges, seeInside: h.see, flat: h.flat, share: h.r, count: l.length },
        },
      );
    }
    if (hid) notes.push('다른 부위에 가려서 밖에서는 안 보이는 열린 곳이 ' + hid + '군데 있어요. 고치지 않아도 보이는 데는 문제가 없어요.');
    if (floor) notes.push('바닥 쪽이 열려 있어요. 뒤집어 보일 일이 없으면 괜찮아요.');
    // 한 겹 면: 뒤에서 보면 사라지는 천이나 잎
    const one = new Map();
    for (const [c, lps] of sheets) {
      const f = (lps[0][0] / 3) | 0;
      if (used[f] || dbl(f)) continue;
      const q = C[c];
      if (q.up < 30 || q.up < 0.12 * (q.front + q.back)) continue;
      const m = matOf(f);
      one.has(m) ? one.get(m).push(c) : one.set(m, [c]);
    }
    for (const [, cs] of one) {
      const on = new Set(cs),
        fs = [];
      for (let f = 0; f < nF; f++) if (on.has(comp[f])) fs.push(f);
      for (const l of group(fs, D * 0.05)) {
        const s = sum(l);
        if (s.area < area * 1e-3) continue;
        const v = [0, 0, 0];
        for (const f of l) {
          const d = e.dirs[e.bd[f]];
          for (let k = 0; k < 3; k++) v[k] += d[k] * e.bn[f];
        }
        put('한 겹 면', false, '두께가 없어 뒤에서 보면 사라져요. 두께를 주거나 양면 재질로 바꿔 주세요.', {
          faces: l,
          ...s,
          dir: len(v) > 0 ? norm(v) : s.dir,
          num: { faces: l.length, area: s.area / area },
        });
        l.forEach(f => shut.set(f, 1));
      }
    }
  }

  // ── 떠 있는 조각
  say('떠 있는 조각 찾는 중', 0);
  if (nc > 1) {
    const cf = new Int32Array(M.nF);
    for (let f = 0; f < M.nF; f++) cf[f] = comp[M.src[f]];
    const pick = Array.from({ length: nc }, () => []),
      cnt = new Uint32Array(nc);
    for (let f = 0; f < M.nF; f++) cnt[cf[f]]++;
    const st = Array.from(cnt, n => Math.max(1, Math.floor(n / 700))),
      k = new Uint32Array(nc);
    for (let f = 0; f < M.nF; f++) {
      const c = cf[f];
      if (k[c]++ % st[c] === 0) pick[c].push(f);
    }
    const J = new Join(nc),
      order = [...C.keys()].sort((a, b) => C[a].area - C[b].area),
      touch = D * 0.0015;
    for (const c of order)
      for (const f of pick[c]) {
        const r = near(mid(f), touch, q => J.root(cf[q]) !== J.root(c), touch);
        if (r.f >= 0) J.join(cf[r.f], c);
      }
    const G = new Map();
    for (let c = 0; c < nc; c++) {
      const r = J.root(c),
        q = G.get(r) || { cs: [], area: 0, px: 0, lo: [1e30, 1e30, 1e30], hi: [-1e30, -1e30, -1e30], n: 0 };
      q.cs.push(c);
      q.area += C[c].area;
      q.px += C[c].front + C[c].back;
      q.n += C[c].n;
      for (let i = 0; i < 3; i++) {
        q.lo[i] = Math.min(q.lo[i], C[c].lo[i]);
        q.hi[i] = Math.max(q.hi[i], C[c].hi[i]);
      }
      G.set(r, q);
    }
    const all = [...G.values()].sort((a, b) => b.area - a.area),
      main = all[0],
      loose = [],
      large = [];
    let inside = 0;
    for (const q of all) {
      if (q === main) continue;
      const size = len(sub(q.hi, q.lo)) / D;
      if (size > L.big) {
        if (q.px > 3) large.push(q);
        continue;
      }
      if (q.px < 4) {
        inside++;
        inner.push(mul(add(q.lo, q.hi), 0.5));
        continue;
      }
      const on = new Set(q.cs);
      let gap = D * 0.12;
      for (const c of q.cs)
        for (const f of pick[c]) {
          const r = near(mid(f), gap, x => !on.has(cf[x]));
          if (r.f >= 0 && r.d < gap) gap = r.d;
        }
      if (gap < D * L.gap) continue;
      loose.push({ ...q, size, gap: gap / D, on });
    }
    if (inside + deep)
      notes.push(
        '안쪽에 숨어서 안 보이는 조각이 ' +
          (inside + deep) +
          '개 있어요. 지우면 가벼워져요. 자리(파일 좌표): ' +
          inner
            .slice(0, 5)
            .map(p => {
              const c = unturn(M, p);
              return ['x', 'y', 'z'].map((k, i) => k + ' ' + +c[i].toPrecision(3)).join(', ');
            })
            .join(' / ') +
          (inner.length > 5 ? ' …' : ''),
      );
    const objs = all.filter(q => len(sub(q.hi, q.lo)) > D * 0.05 && q.area > area * 0.01).length,
      Q = new Join(loose.length);
    for (let i = 0; i < loose.length; i++)
      for (let j = i + 1; j < loose.length; j++) {
        const a = loose[i],
          b = loose[j],
          ca = mul(add(a.lo, a.hi), 0.5),
          cb = mul(add(b.lo, b.hi), 0.5);
        if (len(sub(ca, cb)) < D * 0.03 + (a.size + b.size) * D * 0.6 && Math.max(a.size, b.size) < Math.min(a.size, b.size) * 4)
          Q.join(i, j);
      }
    const by = new Map();
    loose.forEach((q, i) => {
      const r = Q.root(i);
      by.has(r) ? by.get(r).push(q) : by.set(r, [q]);
    });
    for (const l of by.values()) {
      const on = new Set(l.flatMap(q => q.cs)),
        fs = [];
      for (let f = 0; f < nF; f++) if (on.has(comp[f]) && !used[f]) fs.push(f);
      if (!fs.length) continue;
      const s = sum(fs),
        size = Math.max(...l.map(q => q.size)),
        tiny = size < L.bit;
      if (!tiny && objs >= 6) continue; // 물체가 여럿 놓인 장면이면 부스러기만 센다
      put(
        '떠 있는 조각',
        tiny,
        (l.length > 1 ? '떨어진 조각 ' + l.length + '개가 떠 있어요' : '떨어진 조각이 떠 있어요') +
          ' (틈 ' +
          pct(Math.min(...l.map(q => q.gap))) +
          '). ' +
          (tiny ? '지워 주세요.' : '일부러 띄운 것이 아니면 붙이거나 지워 주세요.'),
        { faces: fs, ...s, num: { size, gap: Math.min(...l.map(q => q.gap)), pieces: l.length } },
      );
    }
    if (objs < 6)
      for (const q of large) {
        const on = new Set(q.cs);
        let gap = D * 0.12;
        for (const c of q.cs)
          for (const f of pick[c]) {
            const r = near(mid(f), gap, x => !on.has(cf[x]));
            if (r.f >= 0 && r.d < gap) gap = r.d;
          }
        if (gap < D * L.gap || gap >= D * 0.12) continue;
        const p = unturn(M, mul(add(q.lo, q.hi), 0.5));
        notes.push(
          '큰 조각 하나가 다른 조각에 닿지 않고 떠 있어요 (틈 ' +
            pct(gap / D) +
            ', 자리 ' +
            ['x', 'y', 'z'].map((k, i) => k + ' ' + +p[i].toPrecision(3)).join(', ') +
            '). 꼬리나 팔처럼 붙어 있어야 하는 것이면 흠이에요. 그림에서 보고 번호를 찍으세요.',
        );
      }
    if (objs >= 6) notes.push('따로 놓인 물체가 ' + objs + '개쯤 있는 장면이라, 큰 물체가 떨어져 있는 것은 세지 않았어요.');
  }

  // ── 겹친 면: 같은 쪽을 보는 두 면이 종이 한 장보다 가까이 붙어 깜빡인다
  say('겹친 면 찾는 중', 0);
  {
    const hit = new Map(),
      d0 = D * L.layer;
    let cum = 0;
    const step = area / 90000;
    const look = (f, P) => {
      const n = nOf(M.src[f]),
        s = M.src[f];
      let from = 0;
      const o = add(P, n, d0);
      for (let k = 0; k < 4; k++) {
        const h = probe(o, mul(n, -1), { from, far: d0 * 2, not: s });
        if (!h) return;
        const q = M.src[h.f];
        if (!h.back && dot(nOf(q), n) > 0.9995 && !t.dead[q]) {
          const d = Math.abs(h.t - d0) / D;
          let share = 0;
          for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (T[s * 3 + i] === T[q * 3 + j]) share++;
          if (share < 2 || share === 3) {
            for (const x of [s, q]) {
              const w = hit.get(x);
              if (!w || d < w.d) hit.set(x, { d, by: x === s ? q : s });
            }
            return;
          }
        }
        from = h.t + D * 1e-7;
      }
    };
    const F = M._f32,
      fa = f => {
        const a = M.tri[f * 3] * 4,
          b = M.tri[f * 3 + 1] * 4,
          c = M.tri[f * 3 + 2] * 4;
        return (
          len(cross([F[b] - F[a], F[b + 1] - F[a + 1], F[b + 2] - F[a + 2]], [F[c] - F[a], F[c + 1] - F[a + 1], F[c + 2] - F[a + 2]])) / 2
        );
      };
    for (let f = 0; f < M.nF; f++) {
      const s = M.src[f];
      if (!vis(s) || used[s] || t.dead[s] === 1) continue;
      cum += fa(f);
      if (cum < step) continue;
      cum %= step;
      look(f, mid(f));
    }
    for (let f = 0; f < nF; f++)
      if (t.twin[f] >= 0 && (vis(f) || vis(t.twin[f]))) {
        hit.set(f, { d: 0, by: t.twin[f] });
        hit.set(t.twin[f], { d: 0, by: f });
      }
    for (const l of group([...hit.keys()], D * 0.02)) {
      const s = sum(l);
      if ((s.front + s.back < 60 && s.area < area * 3e-4) || s.size < D * 0.008) continue;
      const w = l.map(f => hit.get(f)),
        d = Math.min(...w.map(q => q.d)),
        diff = l.some(f => {
          const a = matOf(f),
            b = matOf(hit.get(f).by);
          return a !== b;
        }),
        twin = w.every(q => q.d === 0) && l.some(f => t.twin[f] >= 0),
        sure = twin || (diff && d < L.layerSure);
      put(
        '겹친 면',
        sure,
        twin
          ? '똑같은 면이 두 겹이에요. 하나를 지워 주세요.'
          : '두 면이 겹쳐 있어요. ' + (diff ? '움직이면 깜빡거려요. ' : '깜빡일 수 있어요. ') + '한쪽을 지우거나 조금 띄워 주세요.',
        { faces: l, ...s, num: { faces: l.length, area: s.area / area, gap: d } },
      );
    }
  }

  // ── 튀어나오거나 파인 점
  say('튀어나온 점 찾는 중', 0);
  {
    const n = t.n,
      st = new Uint32Array(n + 1);
    for (let i = 0; i < nF * 3; i++) if (!t.dead[(i / 3) | 0]) st[T[i] + 1]++;
    for (let i = 0; i < n; i++) st[i + 1] += st[i];
    const cur = st.slice(),
      li = new Uint32Array(st[n]);
    for (let f = 0; f < nF; f++) if (!t.dead[f]) for (let k = 0; k < 3; k++) li[cur[T[f * 3 + k]]++] = f;
    const P = v => [V[v * 3], V[v * 3 + 1], V[v * 3 + 2]],
      got = [];
    for (let v = 0; v < n; v++) {
      const a = st[v],
        b = st[v + 1];
      if (b - a < 3 || b - a > 40) continue;
      let c = [0, 0, 0],
        k = 0,
        px = 0;
      const rg = new Set();
      for (let i = a; i < b; i++) {
        const f = li[i];
        px += vis(f);
        for (let j = 0; j < 3; j++) {
          const w = T[f * 3 + j];
          if (w !== v && !rg.has(w)) {
            rg.add(w);
            const o = w * 3;
            c[0] += V[o];
            c[1] += V[o + 1];
            c[2] += V[o + 2];
            k++;
          }
        }
      }
      if (!px || k < 3) continue;
      c = mul(c, 1 / k);
      const p = P(v),
        up = sub(p, c),
        h = len(up);
      let r = 0;
      for (const w of rg) r += len(sub(P(w), c));
      r /= k;
      if (h < r * L.spike || r > D * 0.04 || h < D * 0.004) continue;
      let No = [0, 0, 0],
        Ao = 0,
        m = 0;
      for (const w of rg)
        for (let i = st[w]; i < st[w + 1]; i++) {
          const f = li[i];
          if (T[f * 3] === v || T[f * 3 + 1] === v || T[f * 3 + 2] === v) continue;
          const x = Math.min(A[f], r * r * 4);
          No = add(No, nOf(f), x);
          Ao += x;
          m++;
        }
      if (m < k || len(No) / Ao < 0.55) continue;
      const q = dot(norm(No), mul(up, 1 / h));
      if (Math.abs(q) < 0.55) continue;
      got.push({ v, s: h / r, h, r, out: q > 0, p, c, n: norm(No), faces: [...li.subarray(a, b)] });
    }
    for (const x of got)
      x.twin = got.some(
        y => y !== x && Math.abs(y.p[1] - x.p[1]) < D * 0.004 && Math.abs(y.p[2] - x.p[2]) < D * 0.004 && Math.abs(y.h - x.h) < x.h * 0.1,
      );
    got.sort((a, b) => b.h - a.h);
    const kept = [];
    for (const x of got) {
      const k = kept.find(y => len(sub(y.c, x.c)) < Math.max(D * 0.02, y.h));
      if (k) {
        k.more.push(x);
        continue;
      }
      x.more = [];
      kept.push(x);
    }
    if (kept.length > nF * 0.002 && kept.length > 30)
      notes.push('뾰족한 점이 곳곳에 ' + kept.length + '군데 있어요. 원래 그런 모양으로 보고 번호는 안 찍었어요.');
    else
      for (const x of kept) {
        if (x.twin) continue;
        const fs = [x, ...x.more].flatMap(q => q.faces),
          s = sum([...new Set(fs)]);
        put(
          x.out ? '튀어나온 점' : '파인 점',
          x.s > L.spikeSure,
          (x.out ? '점 하나가 가시처럼 튀어나와 있어요' : '점 하나가 바늘로 찌른 듯 파여 있어요') +
            ' (' +
            pct(x.h / D) +
            '). 둘레와 매끈하게 이어 주세요.',
          { faces: [...new Set(fs)], ...s, c: x.p, dir: s.dir, num: { height: x.h / D, ratio: x.s } },
        );
      }
  }

  // ── 좌우 다름
  const spread = l => {
    if (l.length < 4) return l;
    notes.push(
      '좌우가 조금씩 다른 곳이 ' +
        l.length +
        '군데 흩어져 있어요 (' +
        l
          .slice(0, 5)
          .map(q => {
            const c = unturn(M, sum(q.faces).c);
            return ['x', 'y', 'z'].map((k, i) => k + ' ' + c[i].toPrecision(2)).join(', ');
          })
          .join(' / ') +
        (l.length > 5 ? ' …' : '') +
        '). 무늬나 자세처럼 일부러 그런 것으로 보고 번호는 안 찍었어요. 이상한 곳이 있는지 눈으로 봐 주세요.',
    );
    return [];
  }; // 여기저기 다르면 흠이라기보다 그런 모양
  say('좌우 견주는 중', 0);
  const sym = mirror(M, { near, mid, e, area, comp, nc: t.nc }, D);
  const touch = (o, a, b, r) => {
    const l = o.faces || o.ring || [],
      st = Math.max(1, Math.floor(l.length / 4000));
    for (let i = 0; i < l.length; i += st)
      for (let k = 0; k < 3; k++) {
        const v = T[l[i] * 3 + k] * 3,
          p = [V[v], V[v + 1], V[v + 2]];
        if (len(sub(p, a)) < r || len(sub(p, b)) < r) return true;
      }
    return false;
  }; // 넓게 퍼진 흠은 가운데가 아니라 실제 면까지의 거리로
  const told = q => {
    const s = sum(q.faces),
      m = [2 * sym.x - s.c[0], s.c[1], s.c[2]];
    return out.some(
      o =>
        o.kind !== '좌우 다름' &&
        s.size < o.size * 2.5 + D * 0.03 &&
        (o.size < D * 0.2
          ? Math.min(len(sub(s.c, o.c)), len(sub(m, o.c))) < Math.max(o.size, s.size) * 0.6 + D * 0.015
          : touch(o, s.c, m, s.size * 0.6 + D * 0.015)),
    );
  }; // 이미 찍은 구멍이나 뜬 조각 때문에 다른 것은 두 번 찍지 않는다
  if (shell.length) notes.push('방처럼 둘러싼 모델이라 좌우 다름은 재지 않았어요.');
  else if (sym.same >= L.same)
    for (const q of sym.off.length > 3 ? spread(sym.off.filter(q => !told(q))) : sym.off) {
      if (!told(q))
        put(
          '좌우 다름',
          false,
          q.only
            ? '반대쪽에는 없는 모양이에요 (차이 ' + pct(q.far / D) + '). 일부러가 아니면 맞춰 주세요.'
            : '반대쪽과 모양이 달라요 (차이 ' + pct(q.far / D) + '). 일부러가 아니면 맞춰 주세요.',
          { faces: q.faces, near: q.near, ...sum(q.faces), num: { differ: q.far / D, symmetric: sym.same } },
        );
    }
  else notes.push('좌우가 ' + Math.round(sym.same * 100) + '%만 같은 모델이라(자세나 모양) 좌우 다름은 재지 않았어요. 눈으로 봐 주세요.');
  const where = l =>
    l
      .slice(0, 4)
      .map(q => {
        const s = sum(q.faces),
          c = unturn(M, s.c);
        return 'x ' + c[0].toPrecision(2) + ', y ' + c[1].toPrecision(2) + ', z ' + c[2].toPrecision(2);
      })
      .join(' / ');
  sym.own = sym.own.filter(q => !told(q));
  if (sym.pose.length)
    notes.push(
      '좌우 자세나 큰 모양이 다른 곳이 ' +
        sym.pose.length +
        '군데 있어요 (' +
        where(sym.pose) +
        '). 일부러 그런 것으로 보고 번호는 안 찍었어요.',
    );
  if (sym.own.length)
    notes.push(
      '한쪽에만 있는 조각이 ' +
        sym.own.length +
        '군데 있어요 (' +
        where(sym.own) +
        '). 손잡이나 가방처럼 일부러 한쪽에 둔 것으로 보고 번호는 안 찍었어요.',
    );

  say('텍스처 자리 보는 중', 0);
  uvCheck(M, g, t, { e, vis, sum, group, matOf, area, D, put, notes, sym });

  // ── 색 얼룩: 둘레와 색이 뚜렷이 다른 작은 조각
  say('색 얼룩 찾는 중', 0);
  if (new Set(mats.map(m => m.image).filter(i => i >= 0)).size > 6 || mats.filter(m => m.image >= 0).length > 8)
    notes.push('그림이 여러 장인 장면이라 색 얼룩은 재지 않았어요. 눈으로 봐 주세요.');
  else {
    const free = new Uint8Array(nF),
      open = f => {
        if (vis(f)) return true;
        if (nF > 6e5 || used[f]) return false;
        if (!free[f]) {
          const n = nOf(f),
            o = add(ctr(f), n, D * 2e-4),
            h = probe(o, n, { not: f });
          free[f] = !h || (!h.back && h.t > D * 0.003) ? 1 : 2;
        }
        return free[f] === 1;
      }; // 팔에 가려 밖에서 안 보여도, 앞이 트여 있으면 겉면이다
    for (const o of stains(M, { vis: open, comp, part: md.facePart, D })) {
      let seen = 0;
      for (const f of o.faces) if (vis(f)) seen++;
      const wa = c => {
        const k = c.charCodeAt(c.length - 1);
        return c + ((k - 0xac00) % 28 ? '이' : '가');
      };
      put(
        '색 얼룩',
        false,
        '둘레와 색이 다른 조각이 있어요 (' +
          o.base +
          ' 위에 ' +
          o.color +
          ').' +
          (o.from ? ' 가까이 있는 ' + wa(o.color) + ' 번져 묻은 것 같아요.' : ' 얼룩인지 일부러 넣은 무늬인지 봐 주세요.'),
        {
          near: o.pts,
          tight: Math.max(o.step * 1.2, D * 0.005),
          part: o.part,
          c: o.c,
          dir: o.n,
          size: o.size,
          area: o.area,
          num: { colorDiff: o.d, width: o.size / D, share: o.share, bled: !!o.from, visible: seen / o.faces.length },
        },
      );
    }
  }

  // 순서: 확실한 것 먼저, 그 안에서는 잘 보이는 것 먼저
  const W = {
    '뒤집힌 면': 5,
    구멍: 5,
    '떠 있는 조각': 4,
    '겹친 면': 4,
    '빛 방향': 4,
    UV: 3,
    '튀어나온 점': 3,
    '파인 점': 3,
    '색 얼룩': 2.5,
    '한 겹 면': 2,
    '좌우 다름': 1,
  };
  out.sort((a, b) => b.sure - a.sure || W[b.kind] - W[a.kind] || b.size - a.size);
  bundle(out);
  const cut = out.slice(L.max);
  if (cut.length)
    notes.push(
      '번호는 ' +
        L.max +
        '개까지만 찍었어요. 작은 것 ' +
        cut.length +
        '개가 더 있어요: ' +
        [...new Set(cut.map(o => o.kind))].join(', ') +
        '.',
    );
  let lone = 0;
  for (let f = 0; f < nF; f++) if (t.dead[f] === 1) lone++;
  if (g.badPos) notes.push('좌표가 숫자가 아닌 점이 ' + g.badPos + '개 있어요. 파일을 다시 내보내 주세요.');
  if (lone > nF * 0.01) notes.push('넓이가 없는 삼각형이 ' + lone + '개 있어요. 보이는 데는 문제가 없어요.');
  say('끝', 1);
  return {
    shell,
    list: out.slice(0, L.max),
    notes,
    clock,
    back: e.back,
    stat: {
      triangles: nF,
      pieces: nc,
      symmetric: sym.same,
      openEdges: t.mate.reduce((n, v, i) => n + (v === -1 && !t.dead[(i / 3) | 0]), 0),
      edgesOfMany: t.many,
    },
  };
}

// 거울에 비춘 자리에 면이 있는지 재서 좌우가 다른 곳을 찾는다
function mirror(M, { near, mid, e, area, comp, nc }, D) {
  const vis = f => e.front[M.src[f]] + e.back[M.src[f]],
    F = M._f32,
    fa = f => {
      const a = M.tri[f * 3] * 4,
        b = M.tri[f * 3 + 1] * 4,
        c = M.tri[f * 3 + 2] * 4;
      return (
        len(cross([F[b] - F[a], F[b + 1] - F[a + 1], F[b + 2] - F[a + 2]], [F[c] - F[a], F[c + 1] - F[a + 1], F[c + 2] - F[a + 2]])) / 2
      );
    },
    take = n => {
      const o = [],
        st = area / n;
      let c = 0;
      for (let f = 0; f < M.nF; f++) {
        if (!vis(f)) continue;
        c += fa(f);
        if (c < st) continue;
        c %= st;
        o.push(f);
      }
      return o;
    };
  const few = take(1100),
    P = few.map(mid),
    rate = x => {
      let n = 0;
      for (const p of P) if (near([2 * x - p[0], p[1], p[2]], D * 0.005, null, D * 0.005).f >= 0) n++;
      return n / P.length;
    };
  let bx = M.bb.center[0],
    br = -1;
  const mx = P.map(p => p[0]).sort((a, b) => a - b)[P.length >> 1],
    av = P.reduce((s, p) => s + p[0], 0) / P.length;
  for (const x of [M.bb.center[0], 0, av, mx]) {
    const r = rate(x);
    if (r > br + 1e-9) {
      br = r;
      bx = x;
    }
  }
  for (const st of [0.01, 0.004, 0.0015])
    for (let k = -3; k <= 3; k++) {
      const x = bx + k * st * D;
      if (!k) continue;
      const r = rate(x);
      if (r > br) {
        br = r;
        bx = x;
      }
    }
  if (br < L.same) return { x: bx, same: br, off: [], own: [], pose: [] };
  const many = take(26000),
    bad = [];
  for (const f of many) {
    const p = mid(f),
      q = [2 * bx - p[0], p[1], p[2]],
      r = near(q, D * L.differ, null, D * L.differ).f >= 0 ? { d: 0 } : near(q, D * 0.06);
    if (r.d > D * L.differ) bad.push({ f, p, d: r.d });
  }
  // 반으로 접어 놓고 묶으면 서로 마주 보는 자리가 한 덩어리가 된다
  const R = D * 0.022,
    J = new Join(bad.length),
    cell = new Map(),
    fold = p => [Math.abs(p[0] - bx), p[1], p[2]];
  bad.forEach((b, i) => {
    b.q = fold(b.p);
    const q = b.q.map(v => Math.floor(v / R));
    for (let a = -1; a <= 1; a++)
      for (let c = -1; c <= 1; c++)
        for (let d = -1; d <= 1; d++)
          for (const j of cell.get([q[0] + a, q[1] + c, q[2] + d].join()) || []) if (len(sub(bad[j].q, b.q)) < R) J.join(j, i);
    const k = q.join();
    cell.has(k) ? cell.get(k).push(i) : cell.set(k, [i]);
  });
  const by = new Map();
  bad.forEach((b, i) => {
    const r = J.root(i);
    by.has(r) ? by.get(r).push(b) : by.set(r, [b]);
  });
  const off = [],
    own = [],
    pose = [],
    ext = l => [0, 1, 2].map(k => Math.max(...l.map(b => b.p[k])) - Math.min(...l.map(b => b.p[k])));
  for (const l of [...by.values()].filter(l => l.length >= 9).sort((a, b) => b.length - a.length)) {
    // 더 많이 벗어난 쪽을 대표로
    const S = [l.filter(b => b.p[0] < bx), l.filter(b => b.p[0] >= bx)],
      w = S.map(q => q.reduce((s, b) => s + b.d, 0)),
      k = w[1] > w[0] ? 1 : 0,
      faces = [...new Set(S[k].map(b => M.src[b.f]))],
      far = Math.min(Math.max(...l.map(b => b.d)), D * 0.06),
      on = new Map();
    for (const f of faces) on.set(comp[f], (on.get(comp[f]) || 0) + 1);
    const main = [...on].sort((a, b) => b[1] - a[1])[0],
      piece =
        nc > 1 &&
        main[1] > faces.length * 0.7 &&
        bad.filter(b => comp[M.src[b.f]] === main[0]).length > 0.7 * many.filter(f => comp[M.src[f]] === main[0]).length;
    (piece ? own : len(ext(S[k])) > D * 0.24 ? pose : off).push({
      faces,
      near: S[k].map(b => b.p),
      far,
      only: S[1 - k].length < S[k].length * 0.15,
    });
  }
  return { x: bx, same: br, off: off.slice(0, 12), own, pose };
}

// ───────── UV ─────────
function uvCheck(M, g, t, { vis, sum, group, matOf, area, D, put, notes, sym }) {
  const { T, V, A, nF } = t,
    mats = M.mats,
    tex = f => {
      const p = M.prims[M.facePrim[f]],
        m = p.material;
      return m >= 0 && mats[m].map >= 0 ? m : -1;
    };
  if (!mats.some(m => m.map >= 0)) return;
  const none = [];
  for (let f = 0; f < nF; f++) if (tex(f) >= 0 && !M.prims[M.facePrim[f]].hasUV && !t.dead[f]) none.push(f);
  for (const l of none.length ? group(none, D) : [])
    put('UV', true, 'UV(텍스처 자리)가 없어요. UV를 펴 주세요.', { faces: l, ...sum(l), num: { missing: l.length } });
  if (!g.uv) return;
  const S1 = new Float32Array(nF),
    S2 = new Float32Array(nF),
    by = new Map(),
    uv = g.uv;
  for (let f = 0; f < nF; f++) {
    const m = tex(f);
    if (m < 0 || t.dead[f] || !M.prims[M.facePrim[f]].hasUV || A[f] < area * 1e-9) {
      S1[f] = -1;
      continue;
    }
    const im = M.images[mats[m].map],
      w = (im && im.w) || 1024,
      h = (im && im.h) || 1024,
      [a, b, c] = [0, 1, 2].map(k => T[f * 3 + k] * 3),
      [i, j, k] = [0, 1, 2].map(k => g.tri[f * 3 + k] * 2),
      p = [V[b] - V[a], V[b + 1] - V[a + 1], V[b + 2] - V[a + 2]],
      q = [V[c] - V[a], V[c + 1] - V[a + 1], V[c + 2] - V[a + 2]],
      x1 = len(p),
      ux = mul(p, 1 / x1),
      x2 = dot(q, ux),
      y2 = (2 * A[f]) / x1,
      du1 = (uv[j] - uv[i]) * w,
      dv1 = (uv[j + 1] - uv[i + 1]) * h,
      du2 = (uv[k] - uv[i]) * w,
      dv2 = (uv[k + 1] - uv[i + 1]) * h,
      ax = du1 / x1,
      ay = dv1 / x1,
      bx = (du2 - ax * x2) / y2,
      by2 = (dv2 - ay * x2) / y2,
      s = ax * ax + ay * ay + bx * bx + by2 * by2,
      d = ax * by2 - ay * bx,
      z = Math.sqrt(Math.max(0, (s * s) / 4 - d * d));
    S1[f] = Math.sqrt(s / 2 + z);
    S2[f] = Math.sqrt(Math.max(0, s / 2 - z));
    if (vis(f)) by.has(m) ? by.get(m).push(f) : by.set(m, [f]);
  }
  const long = [];
  for (const [m, fs] of by) {
    const o = fs.map(f => [Math.sqrt(S1[f] * S2[f]), A[f]]).sort((a, b) => a[0] - b[0]),
      tot = o.reduce((s, q) => s + q[1], 0);
    let c = 0,
      med = 0;
    for (const q of o)
      if ((c += q[1]) > tot / 2) {
        med = q[0];
        break;
      }
    if (med * D < 60) {
      notes.push('재질 "' + (mats[m].name || m) + '"은 색표에서 색만 골라 쓰는 방식으로 보여서 텍스처 늘어남은 재지 않았어요.');
      continue;
    }
    const im = M.images[mats[m].map].px,
      flat = f => {
        if (!im) return false;
        const q = [];
        for (const [a, b, c] of [
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
          [0.34, 0.33, 0.33],
          [0.5, 0.5, 0],
          [0, 0.5, 0.5],
          [0.5, 0, 0.5],
        ]) {
          const i = g.tri[f * 3] * 2,
            j = g.tri[f * 3 + 1] * 2,
            k = g.tri[f * 3 + 2] * 2;
          q.push(sample(im, uv[i] * a + uv[j] * b + uv[k] * c, uv[i + 1] * a + uv[j + 1] * b + uv[k + 1] * c));
        }
        return [0, 1, 2].every(k => Math.max(...q.map(v => v[k])) - Math.min(...q.map(v => v[k])) < 10);
      };
    for (const f of fs)
      if ((S2[f] < med / 9 && S1[f] > S2[f] * 5) || S1[f] > S2[f] * 14 || S1[f] < med / 14)
        long.push([f, S1[f] < med / 14 ? 1 : flat(f) ? 2 : 0, med]);
  }
  const kind = new Map(long.map(q => [q[0], q]));
  for (const l of group(
    long.map(q => q[0]),
    D * 0.01,
  )) {
    const s = sum(l);
    if (s.area < area * 1.2e-3 || s.front < 40) continue;
    const plain = l.filter(f => kind.get(f)[1] === 2).length;
    if (plain > l.length * 0.6) continue;
    const pt = l.filter(f => kind.get(f)[1] === 1).length > l.length / 2,
      r = l.reduce((q, f) => q + Math.min(99, S1[f] / Math.max(S2[f], 1e-9)) * A[f], 0) / s.area;
    put(
      'UV',
      !pt && r > 20,
      pt ? '텍스처가 크게 늘어나 뭉개져 보여요. UV를 다시 펴 주세요.' : '텍스처가 줄무늬처럼 늘어나 보여요. UV를 다시 펴 주세요.',
      { faces: l, ...s, num: { stretch: r, area: s.area / area } },
    );
  }
  // 그림 밖으로 나간 자리
  const outF = [];
  let inA = 0,
    ouA = 0;
  for (let f = 0; f < nF; f++) {
    if (S1[f] < 0 || !vis(f)) continue;
    const u = [0, 1, 2].map(k => g.tri[f * 3 + k] * 2),
      q = Math.max(...u.map(i => Math.max(-uv[i], uv[i] - 1, -uv[i + 1], uv[i + 1] - 1)));
    if (q > 0.02) {
      ouA += A[f];
      outF.push(f);
    } else inA += A[f];
  }
  if (ouA > area * 1e-3) {
    const clampOn =
      outF.filter(f => {
        const m = mats[matOf(f)];
        return m.wrapS === 33071 || m.wrapT === 33071;
      }).length >
      outF.length / 2;
    if (clampOn || ouA < inA * 0.12)
      for (const l of group(outF, D * 0.03)) {
        const s = sum(l);
        if (s.area > area * 1e-3 && s.front > 40)
          put(
            'UV',
            clampOn,
            clampOn
              ? 'UV가 텍스처 밖으로 나가 색이 늘어져 보여요. 안으로 옮겨 주세요.'
              : '여기만 UV가 텍스처 밖에 있어요. 반복 무늬가 아니면 안으로 옮겨 주세요.',
            { faces: l, ...s, num: { area: s.area / area } },
          );
      }
  }
  // 다른 부위와 텍스처 자리가 겹친 곳: 대부분 따로 쓰는 모델에서 일부만 겹쳤을 때
  const R = 1024,
    own = new Map(),
    hit = new Uint32Array(nF);
  let tot = 0,
    dup = 0;
  const mirrored = (a, b) =>
      Math.abs(a[0] + b[0] - 2 * sym.x) < D * 0.02 && Math.abs(a[1] - b[1]) < D * 0.02 && Math.abs(a[2] - b[2]) < D * 0.02,
    ctr = f => [0, 1, 2].map(k => (V[T[f * 3] * 3 + k] + V[T[f * 3 + 1] * 3 + k] + V[T[f * 3 + 2] * 3 + k]) / 3),
    other = new Map();
  for (let f = 0; f < nF; f++) {
    if (S1[f] < 0) continue;
    const im = mats[tex(f)].map;
    let o = own.get(im);
    if (!o) own.set(im, (o = new Int32Array(R * R).fill(-1)));
    const q = [0, 1, 2].map(k => {
        const i = g.tri[f * 3 + k] * 2;
        return [uv[i], uv[i + 1]];
      }),
      su = Math.floor((q[0][0] + q[1][0] + q[2][0]) / 3),
      sv = Math.floor((q[0][1] + q[1][1] + q[2][1]) / 3),
      [ax, ay, bx, by1, cx, cy] = q.flatMap(p => [(p[0] - su) * R, (p[1] - sv) * R]),
      d = (bx - ax) * (cy - ay) - (cx - ax) * (by1 - ay);
    if (Math.abs(d) < 1e-9) continue;
    const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)),
      x1 = Math.min(R - 1, Math.floor(Math.max(ax, bx, cx) - 0.5)),
      y0 = Math.max(0, Math.ceil(Math.min(ay, by1, cy) - 0.5)),
      y1 = Math.min(R - 1, Math.floor(Math.max(ay, by1, cy) - 0.5));
    if ((x1 - x0) * (y1 - y0) > 4e5) continue;
    let far = new Map();
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5 - ax,
          py = y + 0.5 - ay,
          s = (px * (cy - ay) - (cx - ax) * py) / d,
          w = ((bx - ax) * py - px * (by1 - ay)) / d;
        if (s < 0.001 || w < 0.001 || s + w > 0.999) continue;
        tot++;
        const i = y * R + x,
          k = o[i];
        if (k < 0) {
          o[i] = f;
          continue;
        }
        let v = far.get(k);
        if (v === undefined) {
          const a = ctr(f),
            b = ctr(k);
          v = len(sub(a, b)) > D * 0.03 && !mirrored(a, b) ? 1 : 0;
          far.set(k, v);
        }
        if (v) {
          dup++;
          hit[f]++;
          hit[k]++;
          if (!other.has(f)) other.set(f, k);
        }
      }
  }
  const rate = tot ? dup / tot : 0;
  if (rate > 0.12) notes.push('여러 곳이 같은 텍스처 자리를 나눠 써요 (' + pct(rate) + '). 일부러 아낀 것으로 보고 번호는 안 찍었어요.');
  else if (rate > 0.0008) {
    // 서로 겹치는 자리끼리는 한 번호로. 제일 넓은 쪽을 대표로 삼는다
    const fs = [];
    for (let f = 0; f < nF; f++) if (hit[f] > 0 && vis(f)) fs.push(f);
    const g2 = group(fs, D * 0.02).map(q => ({ q, s: sum(q) })),
      at = new Map();
    g2.forEach((o, i) => o.q.forEach(f => at.set(f, i)));
    const link = g2.map(() => new Set());
    for (const f of fs) {
      const o = at.get(other.get(f));
      if (o !== undefined && o !== at.get(f)) {
        link[at.get(f)].add(o);
        link[o].add(at.get(f));
      }
    }
    const done = new Set();
    for (const i of [...g2.keys()].sort((a, b) => g2[b].s.area - g2[a].s.area)) {
      if (done.has(i)) continue;
      const { q, s } = g2[i],
        pal = [...link[i]];
      done.add(i);
      pal.forEach(j => done.add(j));
      if (s.area < area * 1.5e-3 || s.front < 40) continue;
      put('UV', false, '다른 곳과 텍스처 자리가 겹쳐서, 한쪽을 칠하면 다른 쪽도 바뀌어요. UV를 떼어 놓아 주세요.', {
        faces: q,
        ...s,
        alt: pal.map(j => g2[j].s.c),
        num: { area: s.area / area, with: pal.length },
      });
    }
  }
}
