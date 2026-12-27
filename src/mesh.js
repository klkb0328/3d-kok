// 모양 자료 손질: 같은 자리 점 묶기, 큰 삼각형 잘게 나누기, 이웃 찾기

export function bounds(pos) {
  const a = [Infinity, Infinity, Infinity],
    b = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const v = pos[i + k];
      if (v < a[k]) a[k] = v;
      if (v > b[k]) b[k] = v;
    }
  return { min: a, max: b, center: a.map((v, k) => (v + b[k]) / 2), diag: Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1 };
}

// 같은 자리의 점 묶기 -> { map: 점 -> 묶음 번호, n: 묶음 수 }
export function weld(pos, diag) {
  const nV = pos.length / 3,
    q = 1 / (diag * 2e-6);
  let cap = 1;
  while (cap < nV * 2) cap <<= 1;
  const table = new Int32Array(cap).fill(-1),
    mask = cap - 1,
    map = new Uint32Array(nV),
    first = new Uint32Array(nV);
  const Q = new Int32Array(nV * 3);
  for (let i = 0; i < Q.length; i++) Q[i] = Math.round(pos[i] * q);
  let n = 0;
  for (let i = 0; i < nV; i++) {
    const x = Q[i * 3],
      y = Q[i * 3 + 1],
      z = Q[i * 3 + 2];
    let h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791);
    h ^= h >>> 15;
    h = Math.imul(h, 0x2c1b3c6d);
    h ^= h >>> 13;
    h &= mask;
    for (;;) {
      const t = table[h];
      if (t < 0) {
        table[h] = i;
        map[i] = n;
        first[n] = i;
        n++;
        break;
      }
      if (Q[t * 3] === x && Q[t * 3 + 1] === y && Q[t * 3 + 2] === z) {
        map[i] = map[t];
        break;
      }
      h = (h + 1) & mask;
    }
  }
  return { map, n, first: first.slice(0, n) };
}

// 삼각형이 큰 모델(저폴리)은 칠하기와 부위 나누기가 거칠어지므로 안쪽에서만 잘게 나눈다.
// 원래 삼각형 번호(src)는 그대로 기억한다. 모양은 바뀌지 않는다.
export function refine(m, diag, target = 420000) {
  let { pos, nrm, uv, col, jnt, tri } = m,
    nF = tri.length / 3;
  let src = new Uint32Array(nF);
  for (let i = 0; i < nF; i++) src[i] = i;
  let area = 0;
  for (let f = 0; f < nF; f++) area += triArea(pos, tri[f * 3], tri[f * 3 + 1], tri[f * 3 + 2]);
  const budget = Math.max(target - nF * 0.5, 200000); // 이미 촘촘한 모델도 큰 삼각형은 나눈다. 자동차 문처럼 넓고 평평한 곳이 칠해지게
  let L = Math.max(Math.sqrt(area / budget / 0.18), diag / 2500);
  const L2 = L * L * 1.0;
  const long = new Uint8Array(nF);
  let nl = 0;
  for (let f = 0; f < nF; f++) {
    const a = tri[f * 3],
      b = tri[f * 3 + 1],
      c = tri[f * 3 + 2];
    if (dist2(pos, a, b) > L2 || dist2(pos, b, c) > L2 || dist2(pos, c, a) > L2) {
      long[f] = 1;
      nl++;
    }
  }
  let la = 0;
  if (nF >= target * 0.7) for (let f = 0; f < nF; f++) if (long[f]) la += triArea(pos, tri[f * 3], tri[f * 3 + 1], tri[f * 3 + 2]); // 촘촘한 모델에 큰 삼각형이 몇 개뿐이면 그대로 둔다
  if (!nl || (nF >= target * 0.7 && la < area * 0.01)) return { pos, nrm, uv, col, jnt, tri, src, refined: false };
  const nk = nF - nl,
    keepT = new Uint32Array(nk * 3),
    keepS = new Uint32Array(nk),
    lt = new Uint32Array(nl * 3),
    ls = new Uint32Array(nl);
  for (let f = 0, i = 0, j = 0; f < nF; f++) {
    const t = tri.subarray(f * 3, f * 3 + 3);
    if (long[f]) {
      lt.set(t, j * 3);
      ls[j++] = f;
    } else {
      keepT.set(t, i * 3);
      keepS[i++] = f;
    }
  }
  tri = lt;
  src = ls;
  nF = nl; // 긴 변이 없는 삼각형은 그대로 둔다. 긴 변은 긴 것끼리만 맞닿으므로 틈이 생기지 않는다
  const wm = weld(pos, diag).map;
  let P = grow(pos, 3),
    N = grow(nrm, 3),
    U = uv && grow(uv, 2),
    C = col && grow(col, 4),
    J = jnt && grow(jnt, 1),
    W = grow(wm, 1);
  let nV = pos.length / 3;
  let nW = 0;
  for (let i = 0; i < wm.length; i++) if (wm[i] >= nW) nW = wm[i] + 1;
  for (let pass = 0; pass < 14; pass++) {
    // 긴 변에 가운데 점 넣기. 이웃 삼각형도 같은 변을 같은 기준으로 재므로 틈이 생기지 않는다.
    const mid = new Map(),
      wmid = new Map();
    let changed = 0;
    const getMid = (a, b) => {
      const wa = W.d[a],
        wb = W.d[b];
      if (wa === wb) return -1;
      // 양쪽에서 같은 길이가 나오도록 번호가 작은 쪽부터 뺀다
      const p = wa < wb ? a : b,
        q = wa < wb ? b : a,
        D = P.d;
      const dx = D[q * 3] - D[p * 3],
        dy = D[q * 3 + 1] - D[p * 3 + 1],
        dz = D[q * 3 + 2] - D[p * 3 + 2];
      if (dx * dx + dy * dy + dz * dz <= L2) return -1;
      const key = p < q ? p * 67108864 + q : q * 67108864 + p;
      let v = mid.get(key);
      if (v !== undefined) return v;
      v = nV++;
      mid.set(key, v);
      for (let k = 0; k < 3; k++) P.push((D[p * 3 + k] + P.d[q * 3 + k]) / 2);
      {
        let x = N.d[p * 3] + N.d[q * 3],
          y = N.d[p * 3 + 1] + N.d[q * 3 + 1],
          z = N.d[p * 3 + 2] + N.d[q * 3 + 2];
        const l = Math.hypot(x, y, z) || 1;
        N.push(x / l);
        N.push(y / l);
        N.push(z / l);
      }
      if (U) for (let k = 0; k < 2; k++) U.push((U.d[p * 2 + k] + U.d[q * 2 + k]) / 2);
      if (C) for (let k = 0; k < 4; k++) C.push((C.d[p * 4 + k] + C.d[q * 4 + k]) >> 1);
      if (J) J.push(J.d[p]);
      const wk = Math.min(wa, wb) * 67108864 + Math.max(wa, wb);
      let wv = wmid.get(wk);
      if (wv === undefined) {
        wv = nW++;
        wmid.set(wk, wv);
      }
      W.push(wv);
      return v;
    };
    const out = [],
      os = [];
    for (let f = 0; f < nF; f++) {
      const a = tri[f * 3],
        b = tri[f * 3 + 1],
        c = tri[f * 3 + 2],
        s = src[f];
      const ab = getMid(a, b),
        bc = getMid(b, c),
        ca = getMid(c, a),
        n = (ab >= 0) + (bc >= 0) + (ca >= 0);
      if (n === 0) {
        out.push(a, b, c);
        os.push(s);
        continue;
      }
      changed++;
      if (n === 3) {
        out.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
        os.push(s, s, s, s);
      } else if (n === 1) {
        if (ab >= 0) out.push(a, ab, c, ab, b, c);
        else if (bc >= 0) out.push(b, bc, a, bc, c, a);
        else out.push(c, ca, b, ca, a, b);
        os.push(s, s);
      } else {
        // 두 변: 안 나눈 변을 (x,y), 맞은편 점을 z 로 돌려 놓는다
        let x, y, z, yz, zx;
        if (ab < 0) {
          x = a;
          y = b;
          z = c;
          yz = bc;
          zx = ca;
        } else if (bc < 0) {
          x = b;
          y = c;
          z = a;
          yz = ca;
          zx = ab;
        } else {
          x = c;
          y = a;
          z = b;
          yz = ab;
          zx = bc;
        }
        const d1 = dist2(P.d, x, yz),
          d2 = dist2(P.d, y, zx);
        if (d1 < d2) out.push(x, y, yz, x, yz, zx, zx, yz, z);
        else out.push(x, y, zx, y, yz, zx, zx, yz, z);
        os.push(s, s, s);
      }
    }
    if (!changed) break;
    tri = Uint32Array.from(out);
    src = Uint32Array.from(os);
    nF = src.length;
    if (nF > target * 2.5) break;
  }
  const n2 = nk + nF,
    T = new Uint32Array(n2 * 3),
    Q = new Uint32Array(n2),
    ord = new Uint32Array(n2);
  T.set(keepT);
  T.set(tri, nk * 3);
  Q.set(keepS);
  Q.set(src, nk);
  const cnt = new Uint32Array(long.length + 1);
  for (let i = 0; i < n2; i++) cnt[Q[i] + 1]++;
  for (let i = 0; i < long.length; i++) cnt[i + 1] += cnt[i];
  for (let i = 0; i < n2; i++) ord[cnt[Q[i]]++] = i; // 원래 차례대로
  const T2 = new Uint32Array(n2 * 3),
    Q2 = new Uint32Array(n2);
  for (let i = 0; i < n2; i++) {
    const o = ord[i];
    Q2[i] = Q[o];
    T2[i * 3] = T[o * 3];
    T2[i * 3 + 1] = T[o * 3 + 1];
    T2[i * 3 + 2] = T[o * 3 + 2];
  }
  return { pos: P.end(), nrm: N.end(), uv: U && U.end(), col: C && C.end(), jnt: J && J.end(), tri: T2, src: Q2, refined: true };
}
const dist2 = (P, a, b) => {
  const x = P[a * 3] - P[b * 3],
    y = P[a * 3 + 1] - P[b * 3 + 1],
    z = P[a * 3 + 2] - P[b * 3 + 2];
  return x * x + y * y + z * z;
};
export function triArea(P, a, b, c) {
  const ux = P[b * 3] - P[a * 3],
    uy = P[b * 3 + 1] - P[a * 3 + 1],
    uz = P[b * 3 + 2] - P[a * 3 + 2],
    vx = P[c * 3] - P[a * 3],
    vy = P[c * 3 + 1] - P[a * 3 + 1],
    vz = P[c * 3 + 2] - P[a * 3 + 2];
  const x = uy * vz - uz * vy,
    y = uz * vx - ux * vz,
    z = ux * vy - uy * vx;
  return Math.sqrt(x * x + y * y + z * z) / 2;
}
function grow(arr) {
  const T = arr.constructor;
  let d = new T(Math.max(64, arr.length * 2)),
    n = arr.length;
  d.set(arr);
  const o = {
    get d() {
      return d;
    },
    push(v) {
      if (n === d.length) {
        const e = new T(d.length * 2);
        e.set(d);
        d = e;
      }
      d[n++] = v;
    },
    end() {
      return d.slice(0, n);
    },
  };
  return o;
}

// 묶은 점마다: 둘레 삼각형 법선 평균(넓이 비중)과 넓이
export function weldedNormals(pos, tri, map, n) {
  const N = new Float32Array(n * 3),
    A = new Float32Array(n),
    any = new Uint8Array(n); // any: 앞면과 뒷면이 같은 점을 나눠 써서 보는 쪽을 정할 수 없는 점
  for (let f = 0; f < tri.length; f += 3) {
    const a = tri[f],
      b = tri[f + 1],
      c = tri[f + 2];
    const ux = pos[b * 3] - pos[a * 3],
      uy = pos[b * 3 + 1] - pos[a * 3 + 1],
      uz = pos[b * 3 + 2] - pos[a * 3 + 2],
      vx = pos[c * 3] - pos[a * 3],
      vy = pos[c * 3 + 1] - pos[a * 3 + 1],
      vz = pos[c * 3 + 2] - pos[a * 3 + 2];
    const x = uy * vz - uz * vy,
      y = uz * vx - ux * vz,
      z = ux * vy - uy * vx,
      ar = Math.sqrt(x * x + y * y + z * z) / 6;
    for (let k = 0; k < 3; k++) {
      const w = map[tri[f + k]];
      N[w * 3] += x;
      N[w * 3 + 1] += y;
      N[w * 3 + 2] += z;
      A[w] += ar;
    }
  }
  for (let i = 0; i < n; i++) {
    const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1;
    if (l < A[i] * 6 * 0.45) any[i] = 1;
    N[i * 3] /= l;
    N[i * 3 + 1] /= l;
    N[i * 3 + 2] /= l;
  }
  return { N, A, any };
}

// 광선을 빨리 쏘기 위한 칸 나누기: 칸마다 걸친 면 번호
export function faceGrid(P, T, bb, res = 200) {
  const nF = T.length / 3,
    h = bb.diag / res,
    mn = bb.min.map(v => v - h * 0.5),
    nx = Math.floor((bb.max[0] - mn[0]) / h) + 2,
    ny = Math.floor((bb.max[1] - mn[1]) / h) + 2,
    nz = Math.floor((bb.max[2] - mn[2]) / h) + 2,
    st = new Uint32Array(nx * ny * nz + 1);
  const each = fn => {
    for (let f = 0; f < nF; f++) {
      const a = T[f * 3] * 3,
        b = T[f * 3 + 1] * 3,
        c = T[f * 3 + 2] * 3,
        ax = P[a],
        ay = P[a + 1],
        az = P[a + 2],
        bx = P[b],
        by = P[b + 1],
        bz = P[b + 2],
        cx = P[c],
        cy = P[c + 1],
        cz = P[c + 2],
        e = h * 1e-3;
      const x0 = Math.floor((Math.min(ax, bx, cx) - e - mn[0]) / h),
        x1 = Math.floor((Math.max(ax, bx, cx) + e - mn[0]) / h),
        y0 = Math.floor((Math.min(ay, by, cy) - e - mn[1]) / h),
        y1 = Math.floor((Math.max(ay, by, cy) + e - mn[1]) / h),
        z0 = Math.floor((Math.min(az, bz, cz) - e - mn[2]) / h),
        z1 = Math.floor((Math.max(az, bz, cz) + e - mn[2]) / h);
      for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) fn(x + nx * (y + ny * z), f);
    }
  };
  each(q => st[q + 1]++);
  for (let i = 0; i < st.length - 1; i++) st[i + 1] += st[i];
  const cur = st.slice(),
    li = new Uint32Array(st[st.length - 1]);
  each((q, f) => {
    li[cur[q]++] = f;
  });
  return { h, mn, nx, ny, nz, st, li };
}
