// 부위 나누기. 삼각형 수와 상관없이 같은 크기의 작은 그래프로 줄여서 계산한다.

// 1) 표면을 작은 칸으로 묶어 "큰 점" 그래프 만들기
export function buildCoarse(wpos, wnrm, warea, tri, map, nW, bb, res = 170, maxNodes = 42000) {
  const ext = Math.max(bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]) || 1;
  let areaSum = 0;
  for (let i = 0; i < nW; i++) areaSum += warea[i];
  const h = Math.max(ext / res, Math.sqrt(areaSum / maxNodes));
  const nx = Math.floor((bb.max[0] - bb.min[0]) / h) + 3,
    ny = Math.floor((bb.max[1] - bb.min[1]) / h) + 3,
    nz = Math.floor((bb.max[2] - bb.min[2]) / h) + 3;
  const cell = new Int32Array(nW);
  for (let i = 0; i < nW; i++) {
    const x = Math.floor((wpos[i * 3] - bb.min[0]) / h) + 1,
      y = Math.floor((wpos[i * 3 + 1] - bb.min[1]) / h) + 1,
      z = Math.floor((wpos[i * 3 + 2] - bb.min[2]) / h) + 1;
    cell[i] = x + nx * (y + ny * z);
  }
  const uf = new Uint32Array(nW);
  for (let i = 0; i < nW; i++) uf[i] = i;
  const find = a => {
    while (uf[a] !== a) {
      uf[a] = uf[uf[a]];
      a = uf[a];
    }
    return a;
  };
  for (let f = 0; f < tri.length; f += 3)
    for (let k = 0; k < 3; k++) {
      const a = map[tri[f + k]],
        b = map[tri[f + ((k + 1) % 3)]];
      if (cell[a] === cell[b] && wnrm[a * 3] * wnrm[b * 3] + wnrm[a * 3 + 1] * wnrm[b * 3 + 1] + wnrm[a * 3 + 2] * wnrm[b * 3 + 2] > 0) {
        const x = find(a),
          y = find(b);
        if (x !== y) uf[x] = y;
      }
    }
  const node = new Int32Array(nW).fill(-1);
  let n = 0;
  for (let i = 0; i < nW; i++) {
    const r = find(i);
    if (node[r] < 0) node[r] = n++;
    node[i] = node[r];
  }
  const P = new Float32Array(n * 3),
    N = new Float32Array(n * 3),
    A = new Float32Array(n),
    cnt = new Uint32Array(n),
    nc = new Int32Array(n);
  for (let i = 0; i < nW; i++) {
    const c = node[i],
      w = warea[i] + 1e-20;
    A[c] += w;
    cnt[c]++;
    nc[c] = cell[i];
    for (let k = 0; k < 3; k++) {
      P[c * 3 + k] += wpos[i * 3 + k] * w;
      N[c * 3 + k] += wnrm[i * 3 + k] * w;
    }
  }
  for (let c = 0; c < n; c++) {
    for (let k = 0; k < 3; k++) P[c * 3 + k] /= A[c];
    const l = Math.hypot(N[c * 3], N[c * 3 + 1], N[c * 3 + 2]) || 1;
    for (let k = 0; k < 3; k++) N[c * 3 + k] /= l;
  }
  // 이웃
  const ek = new Map();
  for (let f = 0; f < tri.length; f += 3)
    for (let k = 0; k < 3; k++) {
      const a = node[map[tri[f + k]]],
        b = node[map[tri[f + ((k + 1) % 3)]]];
      if (a === b) continue;
      const key = a < b ? a * n + b : b * n + a;
      ek.set(key, (ek.get(key) || 0) + 1);
    }
  const E = new Uint32Array(ek.size * 2);
  let e = 0;
  for (const k of ek.keys()) {
    E[e++] = Math.floor(k / n);
    E[e++] = k % n;
  }
  return { node, n, P, N, A, E, h, grid: { nx, ny, nz, min: bb.min.map(v => v - h), h }, cellOf: nc };
}

// 떨어져 있는 덩어리끼리도 가까운 순서로 약하게 이어 준다 (단추, 눈알, 겹쳐 입은 옷)
export function linkIslands(co, comp) {
  const { nx, ny, nz } = co.grid,
    N = nx * ny * nz,
    own = new Int32Array(N).fill(-1),
    dist = new Uint8Array(N),
    q = new Int32Array(N);
  let qt = 0;
  const link = new Map(),
    key = (a, b) => (a < b ? a * co.n + b : b * co.n + a);
  const add = (a, b, w) => {
    const k = key(a, b);
    link.set(k, (link.get(k) || 0) + w);
  };
  for (let i = 0; i < co.n; i++) {
    const c = co.cellOf[i];
    if (own[c] < 0) {
      own[c] = i;
      q[qt++] = c;
    } else if (comp[own[c]] !== comp[i]) add(own[c], i, 0.5);
  }
  const st = [1, -1, nx, -nx, nx * ny, -nx * ny];
  for (let h = 0; h < qt; h++) {
    const c = q[h],
      x = c % nx,
      y = Math.floor(c / nx) % ny,
      z = Math.floor(c / (nx * ny));
    if (x === 0 || y === 0 || z === 0 || x === nx - 1 || y === ny - 1 || z === nz - 1) continue;
    for (const s of st) {
      const d = c + s;
      if (own[d] < 0) {
        own[d] = own[c];
        dist[d] = Math.min(255, dist[c] + 1);
        q[qt++] = d;
      } else if (comp[own[d]] !== comp[own[c]] && c < d) {
        const g = dist[c] + dist[d];
        add(own[c], own[d], g < 2 ? 0.25 : 0.12 / (g * g));
      }
    }
  }
  const E = new Uint32Array(link.size * 2),
    W = new Float32Array(link.size);
  let e = 0;
  for (const [k, w] of link) {
    E[e * 2] = Math.floor(k / co.n);
    E[e * 2 + 1] = k % co.n;
    W[e++] = w * co.h;
  }
  return { E, W };
}
export function components(co) {
  const uf = new Int32Array(co.n);
  for (let i = 0; i < co.n; i++) uf[i] = i;
  const find = a => {
    while (uf[a] !== a) {
      uf[a] = uf[uf[a]];
      a = uf[a];
    }
    return a;
  };
  for (let e = 0; e < co.E.length; e += 2) {
    const a = find(co.E[e]),
      b = find(co.E[e + 1]);
    if (a !== b) uf[a] = b;
  }
  const id = new Map(),
    L = new Int32Array(co.n);
  for (let i = 0; i < co.n; i++) {
    const r = find(i);
    if (!id.has(r)) id.set(r, id.size);
    L[i] = id.get(r);
  }
  return { comp: L, n: id.size };
}

// 상자, 공, 원기둥 같은 조각을 맞춰 세운 모델은 조각 한가운데보다 조각 사이에서 나뉘게 한다. 몸 전체가 한 조각인 모델에는 손대지 않는다
export function keepPieces(co, E, cost, comp, n) {
  const A = new Float64Array(n);
  let t = 0;
  for (let i = 0; i < co.n; i++) {
    A[comp[i]] += co.A[i];
    t += co.A[i];
  }
  const big = Array.from(A).filter(a => a > t * 0.004);
  if (big.length < 4 || big.length > 80 || Math.max(...big) > t * 0.4 || big.reduce((s, a) => s + a, 0) < t * 0.9) return false;
  return { comp, n, A, t, cost: cost.map((v, e) => (comp[E[e * 2]] === comp[E[e * 2 + 1]] ? v * PIECE : v)) };
}
// 팔다리가 짝이 맞고 크기도 비슷한가. 바지나 옷처럼 한 조각이 여러 부위에 걸친 모델에서는 조각대로 나누면 짝이 어긋난다
export function evenLimbs(co, auto) {
  const A = new Float64Array(auto.k);
  for (let i = 0; i < co.n; i++) A[auto.L[i]] += co.A[i];
  const R = auto.roles,
    ls = R.map((q, i) => [q, i]).filter(([q]) => q && /[LR]$/.test(q));
  return (
    ls.length >= 4 &&
    ls.every(([q, i]) => {
      const j = R.indexOf(q.slice(0, -1) + (q.endsWith('L') ? 'R' : 'L'));
      return j >= 0 && Math.min(A[i], A[j]) > 0.65 * Math.max(A[i], A[j]);
    })
  );
}
// 조각마다 제일 많이 차지한 부위 하나로 맞춘다. 좌우로 마주 보는 조각은 같은 팔다리에 속하게 한다
function snapPieces(co, L, k, roles, pc) {
  const by = Array.from({ length: pc.n }, () => new Float64Array(k)),
    C = new Float64Array(pc.n * 3),
    x = [1e30, -1e30];
  for (let i = 0; i < co.n; i++) {
    const c = pc.comp[i];
    by[c][L[i]] += co.A[i];
    for (let d = 0; d < 3; d++) C[c * 3 + d] += co.P[i * 3 + d] * co.A[i];
    x[0] = Math.min(x[0], co.P[i * 3]);
    x[1] = Math.max(x[1], co.P[i * 3]);
  }
  const to = by.map(b => b.indexOf(Math.max(...b))),
    mx = (x[0] + x[1]) / 2;
  for (let c = 0; c < pc.n; c++) for (let d = 0; d < 3; d++) C[c * 3 + d] /= pc.A[c] || 1;
  const flip = q => (q && /[LR]$/.test(q) ? q.slice(0, -1) + (q.endsWith('L') ? 'R' : 'L') : null),
    pair = c => {
      let b = -1,
        v = co.h * 6;
      for (let e = 0; e < pc.n; e++) {
        if (e === c || Math.abs(C[e * 3] - mx) < co.h * 2 || Math.min(pc.A[e], pc.A[c]) < 0.8 * Math.max(pc.A[e], pc.A[c])) continue;
        const d = Math.hypot(C[c * 3] + C[e * 3] - 2 * mx, C[c * 3 + 1] - C[e * 3 + 1], C[c * 3 + 2] - C[e * 3 + 2]);
        if (d < v) {
          v = d;
          b = e;
        }
      }
      return b;
    };
  for (let c = 0; c < pc.n; c++) {
    const o = flip(roles[to[c]]),
      i = o ? roles.indexOf(o) : -1,
      e = i >= 0 ? pair(c) : -1;
    if (e >= 0 && to[e] !== i) to[e] = i;
  }
  const live = new Set(to),
    L2 = L.map((_, i) => to[pc.comp[i]]);
  return live.size < 2 ? null : { L: L2, live };
}
const PIECE = 6; // 조각 안쪽을 가르기 어려운 정도 (배)

// 2) 속이 찬 칸(솔리드)과 안쪽 깊이
export function buildSolid(co, wpos, tri, map) {
  const { nx, ny, nz, min, h } = co.grid,
    N = nx * ny * nz,
    vox = new Uint8Array(N); // 1=표면 2=바깥 0=속
  const put = (x, y, z) => {
    const i = Math.floor((x - min[0]) / h) + nx * (Math.floor((y - min[1]) / h) + ny * Math.floor((z - min[2]) / h));
    if (i >= 0 && i < N) vox[i] = 1;
  };
  for (let f = 0; f < tri.length; f += 3) {
    const a = map[tri[f]] * 3,
      b = map[tri[f + 1]] * 3,
      c = map[tri[f + 2]] * 3;
    const l = Math.max(
      Math.hypot(wpos[a] - wpos[b], wpos[a + 1] - wpos[b + 1], wpos[a + 2] - wpos[b + 2]),
      Math.hypot(wpos[c] - wpos[b], wpos[c + 1] - wpos[b + 1], wpos[c + 2] - wpos[b + 2]),
      Math.hypot(wpos[a] - wpos[c], wpos[a + 1] - wpos[c + 1], wpos[a + 2] - wpos[c + 2]),
    );
    const s = Math.min(64, Math.ceil((l / h) * 1.5));
    if (s <= 1) {
      put(wpos[a], wpos[a + 1], wpos[a + 2]);
      put(wpos[b], wpos[b + 1], wpos[b + 2]);
      put(wpos[c], wpos[c + 1], wpos[c + 2]);
    } else
      for (let i = 0; i <= s; i++)
        for (let j = 0; j <= s - i; j++) {
          const u = i / s,
            v = j / s,
            w = 1 - u - v;
          put(
            wpos[a] * w + wpos[b] * u + wpos[c] * v,
            wpos[a + 1] * w + wpos[b + 1] * u + wpos[c + 1] * v,
            wpos[a + 2] * w + wpos[b + 2] * u + wpos[c + 2] * v,
          );
        }
  }
  const q = new Int32Array(N);
  let qh = 0,
    qt = 0;
  q[qt++] = 0;
  vox[0] = 2;
  while (qh < qt) {
    const i = q[qh++],
      x = i % nx,
      y = Math.floor(i / nx) % ny,
      z = Math.floor(i / (nx * ny));
    if (x > 0 && !vox[i - 1]) {
      vox[i - 1] = 2;
      q[qt++] = i - 1;
    }
    if (x < nx - 1 && !vox[i + 1]) {
      vox[i + 1] = 2;
      q[qt++] = i + 1;
    }
    if (y > 0 && !vox[i - nx]) {
      vox[i - nx] = 2;
      q[qt++] = i - nx;
    }
    if (y < ny - 1 && !vox[i + nx]) {
      vox[i + nx] = 2;
      q[qt++] = i + nx;
    }
    if (z > 0 && !vox[i - nx * ny]) {
      vox[i - nx * ny] = 2;
      q[qt++] = i - nx * ny;
    }
    if (z < nz - 1 && !vox[i + nx * ny]) {
      vox[i + nx * ny] = 2;
      q[qt++] = i + nx * ny;
    }
  }
  // 안쪽 깊이(바깥까지 거리, 3-4-5 근사)
  const D = new Uint16Array(N);
  for (let i = 0; i < N; i++) D[i] = vox[i] === 2 ? 0 : 60000;
  const off = [];
  for (let dz = -1; dz <= 0; dz++)
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const i = dx + nx * (dy + ny * dz);
        if (i < 0) off.push([i, 2 + Math.abs(dx) + Math.abs(dy) + Math.abs(dz)]);
      }
  const N0 = nx * ny + nx + 1;
  for (let i = N0; i < N; i++)
    if (D[i]) {
      let d = D[i];
      for (const [o, w] of off) {
        const v = D[i + o] + w;
        if (v < d) d = v;
      }
      D[i] = d;
    }
  for (let i = N - 1 - N0; i >= 0; i--)
    if (D[i]) {
      let d = D[i];
      for (const [o, w] of off) {
        const v = D[i - o] + w;
        if (v < d) d = v;
      }
      D[i] = d;
    }
  co.vox = vox;
  co.depth = D;
  // 큰 점마다 굵기: 안쪽으로 들어가며 만나는 가장 깊은 곳
  const T = new Float32Array(co.n),
    { P, N: Nn } = co;
  for (let c = 0; c < co.n; c++) {
    let best = 0,
      x = P[c * 3],
      y = P[c * 3 + 1],
      z = P[c * 3 + 2];
    const ax = -Nn[c * 3] * h,
      ay = -Nn[c * 3 + 1] * h,
      az = -Nn[c * 3 + 2] * h;
    for (let s = 0; s < 90; s++) {
      const i = Math.floor((x - min[0]) / h) + nx * (Math.floor((y - min[1]) / h) + ny * Math.floor((z - min[2]) / h));
      if (i < 0 || i >= N) break;
      const d = D[i];
      if (d > best) best = d;
      else if (d < best - 4 || (d === 0 && s > 2)) break;
      x += ax;
      y += ay;
      z += az;
    }
    T[c] = (best / 3) * h;
  }
  co.T = T;
}

// 3) 비슷하고 넓게 붙은 것끼리 합쳐 가기. 오목하게 꺾인 곳은 잘 안 붙는다.
export function edgeCosts(co) {
  const { E, P, N, T, h } = co,
    m = E.length / 2,
    c = new Float32Array(m);
  for (let e = 0; e < m; e++) {
    const a = E[e * 2],
      b = E[e * 2 + 1];
    let dx = P[b * 3] - P[a * 3],
      dy = P[b * 3 + 1] - P[a * 3 + 1],
      dz = P[b * 3 + 2] - P[a * 3 + 2];
    const l = Math.hypot(dx, dy, dz) || 1e-9;
    dx /= l;
    dy /= l;
    dz /= l;
    // >0 볼록, <0 오목 (라디안 비슷한 값)
    const bend = (N[b * 3] - N[a * 3]) * dx + (N[b * 3 + 1] - N[a * 3 + 1]) * dy + (N[b * 3 + 2] - N[a * 3 + 2]) * dz;
    let w = 1;
    if (bend < -0.05) w = Math.max(0.03, Math.exp(-(-bend - 0.05) * 2.6));
    else if (bend > 0.6) w = 0.75;
    if (T) {
      const r = Math.abs(Math.log((T[a] + h * 0.5) / (T[b] + h * 0.5)));
      w *= Math.max(0.35, 1 - 0.6 * Math.min(1, r));
    }
    c[e] = w * h;
  }
  return c;
}

export function agglomerate(co, cost, opt = {}) {
  const { n, E, A } = co,
    m = E.length / 2;
  const adj = Array.from({ length: n }, () => new Map());
  for (let e = 0; e < m; e++) {
    const a = E[e * 2],
      b = E[e * 2 + 1];
    adj[a].set(b, (adj[a].get(b) || 0) + cost[e]);
    adj[b].set(a, (adj[b].get(a) || 0) + cost[e]);
  }
  const area = Float64Array.from(A),
    par = new Int32Array(n).fill(-1),
    ver = new Int32Array(n);
  const total = area.reduce((s, v) => s + v, 0);
  const small = opt.small ?? 0.002;
  const pr = (a, b, w) => {
    const m = Math.min(area[a], area[b]) + total * 2e-6;
    return (w / Math.sqrt(m)) * (1 + (small * total) / m);
  };
  const H = new Heap(); // 큰 값 먼저
  for (let a = 0; a < n; a++) for (const [b, w] of adj[a]) if (a < b) H.push(pr(a, b, w), a, b, 0);
  const merges = [];
  let alive = n;
  while (H.n) {
    const { p, a, b, v } = H.pop();
    if (par[a] >= 0 || par[b] >= 0) continue;
    if (v !== ver[a] + ver[b]) continue;
    // b를 a에 합침 (이웃 많은 쪽을 남긴다)
    let x = a,
      y = b;
    if (adj[x].size < adj[y].size) {
      x = b;
      y = a;
    }
    merges.push({ x, y, p, ax: area[x], ay: area[y] });
    par[y] = x;
    area[x] += area[y];
    alive--;
    adj[x].delete(y);
    for (const [c, w] of adj[y]) {
      if (c === x) continue;
      adj[c].delete(y);
      const t = (adj[x].get(c) || 0) + w;
      adj[x].set(c, t);
      adj[c].set(x, t);
    }
    adj[y] = null;
    ver[x] += 1;
    for (const [c, w] of adj[x]) H.push(pr(x, c, w), x, c, ver[x] + ver[c]);
  }
  return { merges, total };
}
class Heap {
  constructor() {
    this.n = 0;
    this.P = new Float64Array(1024);
    this.A = new Int32Array(1024);
    this.B = new Int32Array(1024);
    this.V = new Int32Array(1024);
  }
  push(p, a, b, v) {
    if (this.n === this.P.length)
      for (const k of ['P', 'A', 'B', 'V']) {
        const o = this[k],
          q = new o.constructor(o.length * 2);
        q.set(o);
        this[k] = q;
      }
    let i = this.n++;
    const { P, A, B, V } = this;
    while (i > 0) {
      const j = (i - 1) >> 1;
      if (P[j] >= p) break;
      P[i] = P[j];
      A[i] = A[j];
      B[i] = B[j];
      V[i] = V[j];
      i = j;
    }
    P[i] = p;
    A[i] = a;
    B[i] = b;
    V[i] = v;
  }
  pop() {
    const { P, A, B, V } = this,
      r = { p: P[0], a: A[0], b: B[0], v: V[0] },
      n = --this.n,
      p = P[n],
      a = A[n],
      b = B[n],
      v = V[n];
    let i = 0;
    for (;;) {
      let c = i * 2 + 1;
      if (c >= n) break;
      if (c + 1 < n && P[c + 1] > P[c]) c++;
      if (P[c] <= p) break;
      P[i] = P[c];
      A[i] = A[c];
      B[i] = B[c];
      V[i] = V[c];
      i = c;
    }
    P[i] = p;
    A[i] = a;
    B[i] = b;
    V[i] = v;
    return r;
  }
}
export function labelsAt(co, merges, stopAt) {
  // 처음 stopAt개 합치기만 적용
  const uf = new Int32Array(co.n);
  for (let i = 0; i < co.n; i++) uf[i] = i;
  const find = a => {
    while (uf[a] !== a) {
      uf[a] = uf[uf[a]];
      a = uf[a];
    }
    return a;
  };
  const end = Math.min(stopAt, merges.length);
  for (let i = 0; i < end; i++) uf[find(merges[i].y)] = find(merges[i].x);
  const id = new Map(),
    L = new Int32Array(co.n);
  for (let i = 0; i < co.n; i++) {
    const r = find(i);
    if (!id.has(r)) id.set(r, id.size);
    L[i] = id.get(r);
  }
  return { L, k: id.size };
}

// ---------- 뼈대가 든 모델: 뼈 이름으로 몸 부위 알아내기 ----------
export function boneClasses(joints, nodes) {
  const cls = nodes.map(() => null);
  const clean = s =>
    s
      .replace(/^.*[:|]/, '')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .replace(/[_\-.\s]+/g, ' ')
      .toLowerCase();
  const kind = s =>
    /light|lamp|glass|wheel|door|window/.test(s)
      ? null
      : /\b(tail)/.test(s)
        ? 'tail'
        : /\b(wing)/.test(s)
          ? 'wing'
          : /(head|neck|jaw|eye|hair|face|\bear|brow|tongue|\blip|teeth|nose|cheek|horn|\bhat)/.test(s)
            ? 'head'
            : /(forearm|upper ?arm|lower ?arm|\barm(?!at)|hand|finger|thumb|elbow|wrist|index|middle|pinky|\bring|palm|bicep)/.test(s)
              ? 'arm'
              : /(shoulder|clavicle|collar)/.test(s)
                ? 'shoulder'
                : /(up ?leg|\bleg|thigh|calf|shin|knee|foot|feet|ankle|\btoe|ball)/.test(s)
                  ? 'leg'
                  : /(hip|pelvis|spine|chest|torso|\bbody|waist|belly|\bcog|abdomen|stomach|breast)/.test(s)
                    ? 'torso'
                    : null;
  const side = s => (/\b(left|l|lft)\b/.test(s) ? 'L' : /\b(right|r|rgt)\b/.test(s) ? 'R' : null);
  const memo = i => {
    if (i < 0) return null;
    if (cls[i]) return cls[i];
    const s = clean(nodes[i].name),
      up = memo(nodes[i].parent);
    let k = kind(s),
      d = side(s) || (up && up.d) || null;
    if (k === 'shoulder') k = 'torso';
    if (!k) k = up ? up.k : null;
    if ((k === 'torso' || k === 'head') && up && up.k === 'arm') k = 'arm';
    return (cls[i] = { k, d });
  };
  return joints.map(j => memo(j.node));
}

// ---------- 최종 나누기 ----------
export function regionGraph(co, E, cost, L, k) {
  const area = new Float64Array(k),
    c = new Float64Array(k * 3),
    lo = new Float64Array(k * 3).fill(Infinity),
    hi = new Float64Array(k * 3).fill(-Infinity),
    W = new Map(),
    at = new Map();
  for (let i = 0; i < co.n; i++) {
    const l = L[i],
      a = co.A[i];
    area[l] += a;
    for (let d = 0; d < 3; d++) {
      const v = co.P[i * 3 + d];
      c[l * 3 + d] += v * a;
      if (v < lo[l * 3 + d]) lo[l * 3 + d] = v;
      if (v > hi[l * 3 + d]) hi[l * 3 + d] = v;
    }
  }
  for (let l = 0; l < k; l++) for (let d = 0; d < 3; d++) c[l * 3 + d] /= area[l] || 1;
  for (let e = 0; e < cost.length; e++) {
    const a = E[e * 2],
      b = E[e * 2 + 1],
      x = L[a],
      y = L[b];
    if (x === y) continue;
    const key = x < y ? x * k + y : y * k + x;
    let r = W.get(key);
    if (!r) W.set(key, (r = { a: Math.min(x, y), b: Math.max(x, y), w: 0, len: 0, p: [0, 0, 0] }));
    r.w += cost[e];
    r.len += co.h;
    for (let d = 0; d < 3; d++) r.p[d] += co.P[a * 3 + d] * co.h;
  }
  const links = [...W.values()];
  for (const r of links) r.p = r.p.map(v => v / r.len);
  return { k, area, c, lo, hi, links, total: area.reduce((s, v) => s + v, 0) };
}
export function compact(L) {
  const id = new Map(),
    o = new Int32Array(L.length);
  for (let i = 0; i < L.length; i++) {
    if (!id.has(L[i])) id.set(L[i], id.size);
    o[i] = id.get(L[i]);
  }
  return { L: o, k: id.size };
}

export function mergeSmall(co, E, cost, L, k, minShare) {
  if (k > 60) {
    // 조각이 아주 많을 때: 그래프에서 한꺼번에
    const g = regionGraph(co, E, cost, L, k),
      adj = Array.from({ length: k }, () => new Map());
    for (const r of g.links) {
      const v = r.w + r.len * 0.15;
      adj[r.a].set(r.b, v);
      adj[r.b].set(r.a, v);
    }
    const area = Float64Array.from(g.area),
      par = Int32Array.from({ length: k }, (_, i) => i),
      find = a => {
        while (par[a] !== a) a = par[a] = par[par[a]];
        return a;
      },
      lim = Math.min(minShare, 0.004) * g.total;
    const q = [...Array(k).keys()].sort((a, b) => area[a] - area[b]);
    for (let h = 0; h < q.length; h++) {
      const i = q[h];
      if (par[i] !== i || area[i] >= lim || !adj[i].size) continue;
      let to = -1,
        w = -1;
      for (const [j, v] of adj[i])
        if (v > w) {
          w = v;
          to = j;
        }
      par[i] = to;
      area[to] += area[i];
      adj[to].delete(i);
      for (const [j, v] of adj[i]) {
        if (j === to) continue;
        adj[j].delete(i);
        adj[j].set(to, (adj[j].get(to) || 0) + v);
        adj[to].set(j, (adj[to].get(j) || 0) + v);
      }
      adj[i].clear();
      if (area[to] < lim) q.push(to);
    }
    ({ L, k } = compact(L.map(find)));
    if (k > 400) return { L, k };
  }
  for (;;) {
    const g = regionGraph(co, E, cost, L, k);
    let best = -1,
      ba = minShare * g.total;
    const has = new Set();
    for (const r of g.links) {
      has.add(r.a);
      has.add(r.b);
    }
    for (let i = 0; i < k; i++)
      if (g.area[i] < ba && has.has(i)) {
        ba = g.area[i];
        best = i;
      }
    if (best < 0) return { L, k };
    let to = -1,
      w = -1;
    for (const r of g.links)
      if (r.a === best || r.b === best) {
        const v = r.w + r.len * 0.15;
        if (v > w) {
          w = v;
          to = r.a === best ? r.b : r.a;
        }
      }
    L = L.map(v => (v === best ? to : v));
    ({ L, k } = compact(L));
  }
}

// 사람, 네발짐승 모양이면 역할(머리, 몸통, 팔, 다리)을 붙이고 토막 난 팔다리를 잇는다
export function semantics(g, bb) {
  const { k, area, c, lo, hi, links, total } = g,
    C = (i, d) => c[i * 3 + d],
    Lo = (i, d) => lo[i * 3 + d],
    Hi = (i, d) => hi[i * 3 + d];
  const role = new Array(k).fill(null),
    W = Math.max(bb.max[0] - bb.min[0], bb.max[2] - bb.min[2]);
  // 받침대
  let base = -1;
  for (let i = 0; i < k; i++)
    if (
      Lo(i, 1) < bb.min[1] + 0.02 * (bb.max[1] - bb.min[1]) &&
      Hi(i, 1) - Lo(i, 1) < 0.16 * (bb.max[1] - bb.min[1]) &&
      Math.max(Hi(i, 0) - Lo(i, 0), Hi(i, 2) - Lo(i, 2)) > 0.6 * W &&
      Math.min(Hi(i, 0) - Lo(i, 0), Hi(i, 2) - Lo(i, 2)) > 0.4 * W &&
      k > 3
    ) {
      if (base < 0 || area[i] > area[base]) base = i;
    }
  if (base >= 0) role[base] = 'base';
  const act = [...Array(k).keys()].filter(i => i !== base);
  if (act.length < 3) return { role, score: 0 };
  // 가장 넓게 붙은 쪽으로 잇는 나무. 몸통 후보에 바로 붙은 것은 몸통 쪽을 먼저 본다 (손이 치마에 닿은 경우)
  let T;
  const lk = links.filter(r => r.a !== base && r.b !== base);
  const tree = root => {
    const uf = [...Array(k).keys()],
      find = a => (uf[a] === a ? a : (uf[a] = find(uf[a])));
    T = Array.from({ length: k }, () => []);
    const w = r => r.len * (r.a === root || r.b === root ? 2 : 1);
    for (const r of [...lk].sort((a, b) => w(b) - w(a))) {
      const a = find(r.a),
        b = find(r.b);
      if (a !== b) {
        uf[a] = b;
        T[r.a].push([r.b, r.p]);
        T[r.b].push([r.a, r.p]);
      }
    }
  };
  const y0 = Math.min(...act.map(i => Lo(i, 1))),
    y1 = Math.max(...act.map(i => Hi(i, 1))),
    H = y1 - y0;
  const aw = act.reduce((s, i) => s + area[i], 0),
    Xc = act.reduce((s, i) => s + C(i, 0) * area[i], 0) / aw;
  const sub = (r, from) => {
    const o = [r];
    for (let h = 0; h < o.length; h++) for (const [n] of T[o[h]]) if (n !== from && !o.includes(n)) o.push(n);
    return o;
  };
  const boxOf = s => {
    const b = { lo: [1e9, 1e9, 1e9], hi: [-1e9, -1e9, -1e9], a: 0, c: [0, 0, 0] };
    for (const i of s) {
      b.a += area[i];
      for (let d = 0; d < 3; d++) {
        b.lo[d] = Math.min(b.lo[d], Lo(i, d));
        b.hi[d] = Math.max(b.hi[d], Hi(i, d));
        b.c[d] += C(i, d) * area[i];
      }
    }
    b.c = b.c.map(v => v / b.a);
    return b;
  };
  const sum = l => l.reduce((s, o) => s + o.b.a, 0),
    sym = (p, q) => (p.length && q.length ? Math.min(sum(p), sum(q)) / Math.max(sum(p), sum(q)) : 0);
  let best = null;
  for (const r of act) {
    if (area[r] < 0.05 * aw) continue;
    tree(r);
    const R = [0, 1, 2].map(d => ({ c: (Lo(r, d) + Hi(r, d)) / 2, h: (Hi(r, d) - Lo(r, d)) / 2 || 1 }));
    const wide = W * 0.5;
    if (Math.abs(R[0].c - Xc) > 0.16 * W) continue;
    const out = [];
    let s = 0;
    const visit = (root, from, Rr, viaSkirt) => {
      for (const [n, p] of T[root]) {
        if (n === from) continue;
        const set = sub(n, root),
          b = boxOf(set),
          ax = (p[0] - Rr[0].c) / Rr[0].h,
          ay = (p[1] - Rr[1].c) / Rr[1].h,
          az = (p[2] - Rr[2].c) / Rr[2].h;
        const sideOff = (b.c[0] - Rr[0].c) / Rr[0].h,
          ground = b.lo[1] < y0 + 0.07 * H,
          oneSide = b.lo[0] > Rr[0].c - 0.12 * Rr[0].h || b.hi[0] < Rr[0].c + 0.12 * Rr[0].h,
          S = b.c[0] > Rr[0].c ? 'L' : 'R';
        const tall = b.hi[1] - b.lo[1];
        let k2 = null;
        if (ground && oneSide && b.c[1] < Rr[1].c && ay < 0.3) k2 = 'leg' + S;
        else if (
          !viaSkirt &&
          ground &&
          !oneSide &&
          ay < -0.3 &&
          Math.abs(sideOff) < 0.5 &&
          n !== root &&
          Lo(n, 2) < Rr[2].c - 0.3 * Rr[2].h &&
          Hi(n, 2) > Rr[2].c + 0.3 * Rr[2].h
        ) {
          // 가운데 아래: 옷자락이나 붙은 두 다리
          const Rn = [0, 1, 2].map(d => ({ c: (Lo(n, d) + Hi(n, d)) / 2, h: (Hi(n, d) - Lo(n, d)) / 2 || 1 }));
          const before = out.length;
          visit(n, root, Rn, true);
          const legs = out.slice(before).filter(o => o.k.startsWith('leg')).length;
          out.push({ k: legs ? 'skirt' : 'legs', set: [n], b, p });
          continue;
        } else if (
          !viaSkirt &&
          oneSide &&
          Math.abs(sideOff) > 0.35 &&
          ay > -0.35 &&
          b.a < 0.35 * aw &&
          b.a > 0.008 * aw &&
          !(ay > 0.75 && Math.abs(ax) < 0.4)
        )
          k2 = 'arm' + S;
        else if (!viaSkirt && b.c[1] > Rr[1].c + 0.3 * Rr[1].h && ay > 0.3 && Math.abs(sideOff) < 0.6) k2 = 'head';
        else if (!viaSkirt && az > 0.55 && b.a > 0.03 * aw && b.c[1] > Rr[1].c - Rr[1].h * 0.6 && Math.abs(sideOff) < 0.6) k2 = 'headF';
        else if (!viaSkirt && az < -0.55 && b.a < 0.25 * aw && Math.abs(sideOff) < 0.35 && b.c[2] < Rr[2].c - 0.9 * Rr[2].h) k2 = 'tail';
        else k2 = 'etc';
        out.push({ k: k2, set, b, p, root: n });
      }
    };
    visit(r, -1, R, false);
    const A = n => out.filter(o => o.k === n),
      big = n => Math.max(0, ...A(n).map(o => o.b.a / aw));
    const legs = A('legL').length + A('legR').length;
    s =
      (A('armL').length ? 1.5 : 0) +
      (A('armR').length ? 1.5 : 0) +
      (big('head') > 0.03 ? 2 : big('headF') > 0.03 ? 1.6 : 0) +
      (A('legL').length ? 1.2 : 0) +
      (A('legR').length ? 1.2 : 0) +
      (A('skirt').length || A('legs').length ? 0.4 : 0) +
      (legs >= 4 ? 1 : 0) -
      0.4 * A('etc').length +
      (area[r] / aw) * 1.5 +
      sym(A('armL'), A('armR')) +
      sym(A('legL'), A('legR')) -
      (A('armL').length > 1) * 0.7 -
      (A('armR').length > 1) * 0.7 -
      (big('head') > 0.6) * 1;
    // 좌우 다리의 옆 폭과 가운데에서 떨어진 거리가 크게 다르면 한쪽은 꼬리나 딴 물건이다
    const mir = () => {
      const u = n => A(n).reduce((o, q) => [Math.min(o[0], q.b.lo[0]), Math.max(o[1], q.b.hi[0])], [1e9, -1e9]),
        l = u('legL'),
        m = u('legR');
      if (l[0] > l[1] || m[0] > m[1]) return true;
      const cx = R[0].c,
        a = l[1] - cx,
        b = cx - m[0];
      return Math.abs(a - b) < 0.3 * Math.max(a, b) + 0.06 * H;
    };
    const both = (a, b, lo) => A(a).length && A(b).length && Math.min(sum(A(a)), sum(A(b))) > lo * aw && sym(A(a), A(b)) > 0.3;
    const hd = Math.max(big('head'), big('headF')),
      arms = both('armL', 'armR', 0.012),
      lg = both('legL', 'legR', 0.012) && mir(),
      low = lg || A('skirt').length || A('legs').length;
    const ok =
      area[r] < 0.72 * aw && hd > 0.025 && hd < 0.72 && ((arms && low) || (lg && legs >= 4 && !A('armL').length && !A('armR').length));
    if (!best || s + ok * 10 > best.s + best.ok * 10) best = { s, r, out, R, ok };
  }
  const deep = Math.max(...act.map(i => Hi(i, 2))) - Math.min(...act.map(i => Lo(i, 2))),
    four = best && best.out.filter(o => /^leg/.test(o.k)).length >= 4;
  if (best && best.ok && !four && deep > 0.85 * H) return { role, score: 0 }; // 앞뒤로 키만큼 두꺼우면 사람이 아니라 투구 같은 물건
  if (!best || !best.ok) return { role, score: 0 };
  role[best.r] = 'torso';
  {
    // 옆으로 뻗은 꼬리가 뒷다리로 잡히지 않게: 맞은편 다리보다 훨씬 멀리 나간 뒤쪽 것은 꼬리다
    const cx = best.R[0].c,
      reach = o => Math.max(Math.abs(o.b.lo[0] - cx), Math.abs(o.b.hi[0] - cx)),
      of = q => best.out.filter(o => o.k === q);
    for (const [q, z] of [
      ['legL', 'legR'],
      ['legR', 'legL'],
    ]) {
      const a = of(q),
        b = of(z);
      if (!b.length) continue;
      const M = Math.max(...b.map(reach));
      for (const o of a) if (o.b.c[2] < best.R[2].c && reach(o) - M > 0.22 * reach(o) + 0.04 * H) o.k = 'tail';
    }
  }
  const legsL = best.out.filter(o => o.k === 'legL'),
    legsR = best.out.filter(o => o.k === 'legR'),
    zc = l => l.map(o => o.b.c[2]),
    gap = l => Math.max(...zc(l)) - Math.min(...zc(l)),
    arms = best.out.some(o => o.k.startsWith('arm')),
    quad =
      legsL.length >= 2 &&
      legsR.length >= 2 &&
      (best.R[2].h > best.R[0].h * 1.3 || (!arms && Math.min(gap(legsL), gap(legsR)) > 0.2 * deep)),
    mid = l => (Math.max(...zc(l)) + Math.min(...zc(l))) / 2,
    midZ = quad && !(best.R[2].h > best.R[0].h * 1.3) ? (mid(legsL) + mid(legsR)) / 2 : best.R[2].c; // 앉은 짐승은 몸통이 세로라서 네 다리의 가운데로 앞뒤를 가른다
  for (const o of best.out) {
    let k2 = o.k;
    if (quad && k2.startsWith('leg')) k2 = (o.b.c[2] > midZ ? 'fore' : 'hind') + k2[3];
    if (k2 === 'head' || k2 === 'headF') {
      // 머리 묶음: 몸통에 가장 가까운 큰 덩어리가 머리, 그 위에 얹힌 큰 것은 모자
      const hs = o.set.filter(i => area[i] > 0.02 * aw).sort((a, b) => C(a, 1) - C(b, 1));
      let h = hs[0] ?? o.root;
      if (hs.length > 1 && area[hs[1]] > area[h] * 2.5) h = hs[1];
      role[h] = 'head';
      for (const i of o.set) if (i !== h) role[i] = C(i, 1) > Hi(h, 1) - 0.12 * (Hi(h, 1) - Lo(h, 1)) ? 'hat' : 'head';
      continue;
    }
    if (k2 === 'etc') {
      for (const i of o.set) role[i] = null;
      continue;
    }
    for (const i of o.set) role[i] = k2;
  }
  // 몸통에 붙은 자잘한 것은 몸통으로
  for (const o of best.out) if (o.k === 'etc' && o.b.a < 0.02 * aw) for (const i of o.set) role[i] = 'torso';
  return { role, score: best.s };
}

export const ROLE_NAME = {
  head: '머리',
  torso: '몸통',
  armL: '왼팔',
  armR: '오른팔',
  legL: '왼다리',
  legR: '오른다리',
  legs: '다리',
  skirt: '옷자락',
  hat: '모자',
  headx: '머리 장식',
  base: '받침대',
  tail: '꼬리',
  foreL: '왼쪽 앞다리',
  foreR: '오른쪽 앞다리',
  hindL: '왼쪽 뒷다리',
  hindR: '오른쪽 뒷다리',
  wingL: '왼쪽 날개',
  wingR: '오른쪽 날개',
};
const ONE = new Set([
  'head',
  'torso',
  'armL',
  'armR',
  'legL',
  'legR',
  'legs',
  'skirt',
  'base',
  'tail',
  'foreL',
  'foreR',
  'hindL',
  'hindR',
  'wingL',
  'wingR',
  'hat',
]);

// 처음 보여 줄 나누기 + "더 잘게 / 더 크게" 단계
// 넓은 소매: 손만 팔로 잡히면 소매를 따라 어깨까지 넓힌다. 손에서부터 표면을 따라 퍼뜨리다가 둘레가 갑자기 커지는 곳이 어깨다
export function growArms(co, E, L, k, roles, bb) {
  const T = roles.indexOf('torso');
  if (T < 0) return L;
  const tot = co.A.reduce((s, v) => s + v, 0),
    adj = Array.from({ length: co.n }, () => []);
  L = L.slice();
  for (let e = 0; e < E.length; e += 2) {
    const a = E[e],
      b = E[e + 1],
      d = Math.hypot(co.P[a * 3] - co.P[b * 3], co.P[a * 3 + 1] - co.P[b * 3 + 1], co.P[a * 3 + 2] - co.P[b * 3 + 2]);
    if (d < co.h * 3) {
      adj[a].push(b, d);
      adj[b].push(a, d);
    }
  }
  const found = [];
  for (const role of ['armL', 'armR']) {
    const R = roles.indexOf(role);
    if (R < 0) continue;
    let area = 0,
      tc = 0,
      ta = 0,
      ac = 0;
    for (let i = 0; i < co.n; i++) {
      if (L[i] === R) {
        area += co.A[i];
        ac += co.P[i * 3] * co.A[i];
      }
      if (L[i] === T) {
        ta += co.A[i];
        tc += co.P[i * 3] * co.A[i];
      }
    }
    if (area > tot * 0.05) continue;
    tc /= ta;
    ac /= area;
    const sg = Math.sign(ac - tc);
    const D = new Float64Array(co.n).fill(Infinity),
      h = [],
      push = (i, d) => {
        let c = h.length;
        h.push([d, i]);
        while (c) {
          const p = (c - 1) >> 1;
          if (h[p][0] <= h[c][0]) break;
          [h[p], h[c]] = [h[c], h[p]];
          c = p;
        }
      },
      pop = () => {
        const t = h[0],
          e = h.pop();
        if (h.length) {
          h[0] = e;
          let c = 0;
          for (;;) {
            let m = c * 2 + 1;
            if (m >= h.length) break;
            if (m + 1 < h.length && h[m + 1][0] < h[m][0]) m++;
            if (h[c][0] <= h[m][0]) break;
            [h[m], h[c]] = [h[c], h[m]];
            c = m;
          }
        }
        return t;
      };
    for (let i = 0; i < co.n; i++)
      if (L[i] === R) {
        D[i] = 0;
        push(i, 0);
      }
    while (h.length) {
      const [d, i] = pop();
      if (d > D[i]) continue;
      const a = adj[i];
      for (let q = 0; q < a.length; q += 2) {
        const j = a[q];
        if (L[j] !== T) continue;
        const v = d + a[q + 1];
        if (v < D[j]) {
          D[j] = v;
          push(j, v);
        }
      }
    }
    const w = co.h * 2,
      B = [];
    for (let i = 0; i < co.n; i++)
      if (L[i] === T && D[i] < Infinity) {
        const b = Math.floor(D[i] / w);
        B[b] = (B[b] || 0) + co.A[i];
      }
    for (let i = 0; i < B.length; i++) B[i] = (B[i] || 0) / w;
    let cut = -1,
      cum = 0;
    const ref = B.slice(1, 11).sort((x, y) => x - y)[5] || 0;
    for (let b = 0; b < B.length - 3; b++) {
      cum += B[b] * w;
      if (cum > tot * 0.16) break;
      if (b >= 4 && cum > area * 0.8 && (B[b] + B[b + 1] + B[b + 2]) / 3 > ref * 1.8) {
        cut = b;
        break;
      }
    }
    if (cut >= 0) found.push({ R, D, cut, sg, tc, w });
  }
  const far = Math.max(...found.map(f => f.cut)); // 두 소매 길이는 비슷하다
  for (const { R, D, cut, sg, tc, w } of found)
    for (const c of far > cut && far < cut * 1.9 ? [far, cut] : [cut]) {
      let bad = 0,
        n = 0;
      const lim = (c + 0.3) * w;
      for (let i = 0; i < co.n; i++)
        if (L[i] === T && D[i] < lim) {
          n++;
          if ((co.P[i * 3] - tc) * sg < 0) bad++;
        }
      if (!n || bad > n * 0.02) continue;
      for (let i = 0; i < co.n; i++) if (L[i] === T && D[i] < lim) L[i] = R;
      break;
    }
  return L;
}

// 팔에 딸려 온 옷자락을 떼어 낸다. 손끝에서 어깨 쪽으로 팔의 한가운데 선을 따라가며, 그 선에서 소매 굵기보다 훨씬 먼 곳은 몸통으로 돌려준다
export function trimArms(co, E, L, roles) {
  const T = roles.indexOf('torso');
  if (T < 0) return L;
  const adj = Array.from({ length: co.n }, () => []),
    P = co.P;
  L = L.slice();
  let ta = 0;
  const tc = [0, 0, 0];
  for (let i = 0; i < co.n; i++)
    if (L[i] === T) {
      ta += co.A[i];
      for (let d = 0; d < 3; d++) tc[d] += P[i * 3 + d] * co.A[i];
    }
  for (let d = 0; d < 3; d++) tc[d] /= ta;
  for (let e = 0; e < E.length; e += 2) {
    const a = E[e],
      b = E[e + 1];
    if (L[a] === L[b]) {
      const d = Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]);
      if (d < co.h * 3) {
        adj[a].push(b, d);
        adj[b].push(a, d);
      }
    }
  }
  const arms = [];
  for (const role of ['armL', 'armR']) {
    const R = roles.indexOf(role);
    if (R < 0) continue;
    const N = [];
    let tip = -1,
      far = -1,
      area = 0;
    for (let i = 0; i < co.n; i++)
      if (L[i] === R) {
        N.push(i);
        area += co.A[i];
        const d = Math.hypot(P[i * 3] - tc[0], P[i * 3 + 1] - tc[1], P[i * 3 + 2] - tc[2]);
        if (d > far) {
          far = d;
          tip = i;
        }
      }
    if (N.length < 60) continue;
    const D = new Float64Array(co.n).fill(Infinity),
      w = co.h * 1.5,
      Q = [[tip]];
    D[tip] = 0;
    for (let b = 0; b < Q.length; b++) {
      const q = Q[b] || [];
      for (let h = 0; h < q.length; h++) {
        const i = q[h];
        if (Math.floor(D[i] / w) !== b) continue;
        const a = adj[i];
        for (let e = 0; e < a.length; e += 2) {
          const v = D[i] + a[e + 1],
            j = a[e];
          if (v < D[j] - 1e-9) {
            D[j] = v;
            (Q[Math.floor(v / w)] ||= []).push(j);
          }
        }
      }
    }
    const bins = [];
    for (const i of N) if (D[i] < Infinity) (bins[Math.floor(D[i] / w)] ||= []).push(i);
    const n = bins.length;
    if (n < 12) continue;
    const mid = l => {
        const c = [0, 0, 0];
        let s = 0;
        for (const i of l) {
          s += co.A[i];
          for (let d = 0; d < 3; d++) c[d] += P[i * 3 + d] * co.A[i];
        }
        return c.map(v => v / (s || 1));
      },
      dist = (i, c) => Math.hypot(P[i * 3] - c[0], P[i * 3 + 1] - c[1], P[i * 3 + 2] - c[2]);
    const C = [],
      rad = [];
    let from = Math.floor(n * 0.4);
    for (let b = 0; b < n; b++) {
      const l = bins[b] || [];
      if (b < from || C.length < 6) {
        C[b] = l.length ? mid(l) : C[b - 1];
        rad[b] = l.length ? l.reduce((s, i) => s + dist(i, C[b]), 0) / l.length : rad[b - 1];
      }
    }
    const ref =
      rad
        .slice(Math.floor(from * 0.35), from)
        .sort((x, y) => x - y)
        .at(-1) || 0;
    if (!ref) continue;
    const out = [];
    for (let b = from; b < n; b++) {
      const a = C[b - 1],
        z = C[Math.max(0, b - 5)],
        g = Math.min(4, b - 1) || 1,
        c = a.map((v, d) => v + ((v - z[d]) / g) * 0.8),
        l = bins[b] || [],
        keep = [];
      for (const i of l) {
        const r = dist(i, c);
        if (r > ref * 1.7) out.push([i, r]);
        else keep.push(i);
      }
      C[b] = keep.length > 3 ? mid(keep).map((v, d) => v * 0.6 + c[d] * 0.4) : c;
    }
    arms.push({ area, out });
  }
  // 두 팔 크기는 비슷하다. 큰 쪽에서 가운데 선과 먼 곳부터, 작은 쪽만 해질 때까지 떼어 낸다
  if (arms.length < 2) return L;
  const [x, y] = arms[0].area > arms[1].area ? arms : [arms[1], arms[0]];
  let over = x.area - y.area;
  if (over < y.area * 0.08 || x.area > y.area * 2.5) return L;
  x.out.sort((p, q) => q[1] - p[1]);
  for (const [i] of x.out) {
    if (over <= 0) break;
    over -= co.A[i];
    L[i] = T;
  }
  return L;
}

// 사람 모양이 아니면: 약하게 붙은 곳에서만 자른다
export function plainParts(co, E, cost, merges, islands = 1) {
  const strong = merges.filter(m => m.p >= 2.3);
  let { L, k } = labelsAt(co, strong, strong.length);
  let min = 0.018;
  ({ L, k } = mergeSmall(co, E, cost, L, k, min));
  while (k > 10) {
    min *= 1.4;
    ({ L, k } = mergeSmall(co, E, cost, L, k, min));
  }
  if (k < 3 && islands > 200) {
    const r = labelsAt(co, merges, Math.max(0, co.n - 80)),
      q = mergeSmall(co, E, cost, r.L, r.k, 0.03);
    if (q.k > k && q.k <= 10) ({ L, k } = q);
  }
  return { L, k, names: new Array(k).fill(null), roles: new Array(k).fill(null) };
}
// 자른 선을 다듬고, 매끈한 살 한가운데를 가른 곳이 있으면 물린다. 배가 두 팔에 나뉘어 붙는 것보다 덜 나누는 편이 낫다
export function finishParts(co, E, cost, auto, merges, diag, islands = 1, pieces = null) {
  const smooth = L =>
      dropIslands(co, E, smoothCuts(co, E, cost, refineCuts(co, E, cost, dropIslands(co, E, L, auto.k), auto.k, diag), auto.k), auto.k),
    tidy = L => {
      // 조각을 맞춰 세운 모델은 조각의 경계가 곧 자를 선이다
      const s = pieces && snapPieces(co, L, auto.k, auto.roles, pieces);
      if (!s) return smooth(L);
      const id = [...Array(auto.k).keys()].filter(i => s.live.has(i));
      for (const q of ['names', 'roles']) auto[q] = id.map(i => auto[q][i]);
      auto.k = id.length;
      const h = auto.roles.indexOf('hat');
      if (h >= 0 && !auto.roles.includes('head')) {
        auto.roles[h] = 'head';
        auto.names[h] = ROLE_NAME.head;
      }
      return s.L.map(v => id.indexOf(v));
    };
  auto.L = tidy(auto.L);
  if (!auto.score) return auto;
  const rough = () => {
    const g = regionGraph(co, E, cost, auto.L, auto.k),
      l = g.links.filter(r => r.len > co.h * 3),
      bad = l.filter(r => r.w > 0.6 * r.len && r.w > 1.2 * Math.sqrt(Math.min(g.area[r.a], g.area[r.b]))),
      sum = o => o.reduce((s, r) => s + r.len, 0);
    return { g, bad, share: sum(bad) / (sum(l) || 1) };
  };
  let r = rough();
  if (r.share > 0.5) {
    // 거의 다 어색하면 뚜렷한 목에서만 자르고, 머리와 몸통 이름만 물려받는다
    const old = auto,
      p = plainParts(co, E, cost, merges, islands);
    if (p.k > 1) {
      auto = { ...old, ...p, score: 0 };
      auto.L = tidy(auto.L);
      const A = new Float64Array(old.k),
        B = new Float64Array(auto.k),
        X = new Float64Array(old.k * auto.k);
      for (let i = 0; i < co.n; i++) {
        A[old.L[i]] += co.A[i];
        B[auto.L[i]] += co.A[i];
        X[old.L[i] * auto.k + auto.L[i]] += co.A[i];
      }
      for (const [role, like] of [
        ['torso', null],
        ['head', ['head', 'hat', 'headx']],
      ]) {
        const o = old.roles.indexOf(role);
        if (o < 0) continue;
        for (let j = 0; j < auto.k; j++)
          if (
            !auto.roles[j] &&
            X[o * auto.k + j] > A[o] * 0.6 &&
            (!like || old.roles.reduce((s, q, i) => s + (like.includes(q) ? X[i * auto.k + j] : 0), 0) > B[j] * 0.6)
          ) {
            auto.roles[j] = role;
            auto.names[j] = ROLE_NAME[role];
          }
      }
      return auto;
    }
  }
  const flip = q => (q && /[LR]$/.test(q) ? q.slice(0, -1) + (q.endsWith('L') ? 'R' : 'L') : null);
  {
    // 다듬고 나서 다리 자리에 꼬리만 남은 경우
    const { g } = r,
      R = auto.roles,
      t = R.indexOf('torso'),
      H = Math.max(...g.hi.filter((_, i) => i % 3 === 1)) - Math.min(...g.lo.filter((_, i) => i % 3 === 1)),
      hd = R.indexOf('head'),
      cx = t < 0 ? 0 : hd >= 0 ? g.c[hd * 3] : (g.lo[t * 3] + g.hi[t * 3]) / 2,
      reach = i => Math.max(Math.abs(g.lo[i * 3] - cx), Math.abs(g.hi[i * 3] - cx));
    if (t >= 0 && !R.includes('tail'))
      for (const [a, b] of [
        ['hindL', 'hindR'],
        ['hindR', 'hindL'],
      ]) {
        const i = R.indexOf(a),
          j = R.indexOf(b);
        if (i >= 0 && j >= 0 && g.c[i * 3 + 2] < g.c[t * 3 + 2] && reach(i) - reach(j) > 0.22 * reach(i) + 0.04 * H) {
          auto.roles = R.slice();
          auto.names = auto.names.slice();
          auto.roles[i] = 'tail';
          auto.names[i] = ROLE_NAME.tail;
          break;
        }
      }
  }
  const had = new Set(auto.roles);
  for (let n = 0; auto.k > 1 && n < 14; n++, r = rough()) {
    const R = auto.roles,
      sore = new Set(r.bad.flatMap(w => [w.a, w.b])),
      pick = w =>
        R[w.a] === 'torso' ? [w.a, w.b] : R[w.b] === 'torso' ? [w.b, w.a] : r.g.area[w.a] >= r.g.area[w.b] ? [w.a, w.b] : [w.b, w.a];
    const l = r.bad
      .map(w => [w, ...pick(w)])
      .filter(([, big, small]) => {
        if (R[big] === 'torso' && R[small] === 'head') return false;
        const m = R.indexOf(flip(R[small]));
        return m < 0 || sore.has(m);
      });
    if (!l.length) {
      const t = R.indexOf('torso'),
        i = R.findIndex(
          (q, i) =>
            flip(q) &&
            !R.includes(flip(q)) &&
            (had.has(flip(q)) || r.g.links.some(w => ((w.a === i && w.b === t) || (w.b === i && w.a === t)) && w.w > 0.45 * w.len)),
        );
      if (t < 0 || i < 0) break;
      l.push([{ w: 1, len: 1 }, t, i]);
    } // 한쪽만 어색하면 짝을 맞춰 둘 다 남긴다
    const [, big, small] = l.sort((a, b) => b[0].w / b[0].len - a[0].w / a[0].len)[0],
      last = auto.k - 1;
    auto.L = auto.L.map(v => (v === small ? big : v)).map(v => (v === last && small !== last ? small : v));
    for (const q of ['names', 'roles']) {
      auto[q] = auto[q].slice();
      auto[q][small] = auto[q][last];
      auto[q].length = last;
    }
    auto.k = last;
  }
  return auto;
}

export function autoParts(co, E, cost, merges, bb, bones, islands = 1, thing = false) {
  const at = K => labelsAt(co, merges, Math.max(0, co.n - Math.max(1, K)));
  let L, k, names, roles;
  if (bones) return { ...bones, names: bones.roles.map(r => ROLE_NAME[r] || null) };
  // 여러 굵기로 잘라 보고 사람(네발짐승) 모양이 가장 또렷한 것을 고른다
  let best = null,
    seen = new Set();
  const search = (at, min, Ks) => {
    seen = new Set();
    let top = 0;
    for (const K of Ks) {
      let r = at(K);
      r = mergeSmall(co, E, cost, r.L, r.k, 0.004);
      if (seen.has(r.k)) continue;
      seen.add(r.k);
      const s = semantics(regionGraph(co, E, cost, r.L, r.k), bb),
        v = s.score - r.k * 0.03;
      if (s.score >= min && (!best || v > best.v)) best = { v, s, ...r };
      top = Math.max(top, s.score);
    }
    return top;
  };
  if (!thing) {
    search(at, 6.2, [6, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 26, 28, 30, 33]); // 6.2: 제대로 나뉜 사람과 짐승은 모두 6.5를 넘고, 5점대는 가슴 조각이 머리에 붙는 식으로 엉뚱하게 잘렸다. 합치는 차례는 작은 차이에도 달라진다. 사람 모양을 못 찾았으면 큰 조각끼리 합치는 비용을 조금씩 흔들어 다시 찾는다
    if (!(best && best.s.score > 8) && co.n > 500 && at(400).k < 1500) {
      const s = at(400),
        A = new Float64Array(s.k),
        m = new Map();
      for (let i = 0; i < co.n; i++) A[s.L[i]] += co.A[i];
      for (let e = 0; e < cost.length; e++) {
        const a = s.L[E[e * 2]],
          b = s.L[E[e * 2 + 1]];
        if (a !== b) {
          const q = Math.min(a, b) * 4096 + Math.max(a, b);
          m.set(q, (m.get(q) || 0) + cost[e]);
        }
      }
      const c = { n: s.k, E: Uint32Array.from([...m.keys()].flatMap(q => [Math.floor(q / 4096), q % 4096])), A },
        w = [...m.values()];
      let hope = 0;
      for (let t = 1; t <= (hope ? 24 : 5) && !(best && best.s.score > 9.2); t++) {
        let sd = t * 7919;
        const g = agglomerate(
          c,
          w.map(v => ((sd = (sd * 16807) % 2147483647), v * (0.85 + (0.3 * sd) / 2147483647))),
        ).merges;
        hope += search(
          K => {
            const r = labelsAt(c, g, Math.max(0, c.n - K));
            return { L: s.L.map(v => r.L[v]), k: r.k };
          },
          8.5,
          [9, 11, 13, 15, 17, 20, 23, 26, 30],
        );
      } // 물건을 사람으로 잘못 보지 않게 아주 또렷할 때만
    }
  }
  if (best) {
    ({ L, k } = best);
    const key = best.s.role.map((r, i) => (r && ONE.has(r) ? r : (r || 'etc') + i)),
      ids = [...new Set(key)];
    L = L.map(v => ids.indexOf(key[v]));
    k = ids.length;
    roles = ids.map(x => x.replace(/\d+$/, ''));
    // 역할이 없는 작은 조각은 붙은 쪽으로
    const g = regionGraph(co, E, cost, L, k),
      to = [...Array(k).keys()];
    for (let i = 0; i < k; i++)
      if ((roles[i] === 'etc' || roles[i] === 'headx') && g.area[i] < 0.04 * g.total) {
        let w = -1;
        for (const r of g.links)
          if (r.a === i || r.b === i) {
            const j = r.a === i ? r.b : r.a,
              v = (r.w + 0.15 * r.len) * (roles[j] === 'torso' ? 4 : 1);
            if (to[j] === j && v > w) {
              w = v;
              to[i] = j;
            }
          }
      }
    const res = i => {
      let n = 0;
      while (to[i] !== i && n++ < 50) i = to[i];
      return i;
    };
    L = L.map(res);
    const old = L;
    ({ L, k } = compact(L));
    const rr = [];
    for (let i = 0; i < L.length; i++) rr[L[i]] = roles[old[i]];
    roles = rr;
    L = trimArms(co, E, growArms(co, E, L, k, roles, bb), roles);
    names = roles.map(r => ROLE_NAME[r] || null);
  } else {
    ({ L, k, names, roles } = plainParts(co, E, cost, merges, islands));
  }
  return { L, k, names, roles, score: best ? best.s.score : 0 };
}

// ---------- 덩어리: 한 번에 숨기거나 옮기는 단위 ----------
// 잘게 나눈 조각을 모양과 색이 닮은 것끼리 합쳐 가며 나무를 만든다. 클릭하면 그 조각을 품은 묶음 가운데 바깥과 제일 가늘게 이어진 것을 고른다
export function lumpTree(co, E, cost, merges, col, parts, fo, diag) {
  const pass = first => {
      const many = fo && fo.n > 1 && fo.n < 200,
        r = first || labelsAt(co, merges, Math.max(0, co.n - 700));
      if (many && !first) {
        const c = compact(r.L.map((v, i) => v * 256 + fo.L[i]));
        r.L = c.L;
        r.k = c.k;
      }
      const own = new Int32Array(r.k);
      if (many) r.L.forEach((v, i) => (own[v] = fo.L[i])); // 덩어리는 물체의 경계를 넘지 않는다
      const g = regionGraph(co, E, cost, r.L, r.k),
        n = r.k,
        area = Float64Array.from(g.area),
        tot = g.total,
        adj = Array.from({ length: n }, () => new Map()),
        C = col ? new Float64Array(n * 3) : null,
        par = Int32Array.from({ length: n }, (_, i) => i),
        node = new Int32Array(n).fill(-1);
      for (const l of g.links) {
        adj[l.a].set(l.b, l.w);
        adj[l.b].set(l.a, l.w);
      }
      if (C) {
        for (let i = 0; i < co.n; i++) for (let d = 0; d < 3; d++) C[r.L[i] * 3 + d] += col[i * 3 + d] * co.A[i];
        for (let i = 0; i < n; i++) for (let d = 0; d < 3; d++) C[i * 3 + d] /= area[i] || 1;
      }
      const sim = (a, b) => {
        if (!C) return 1;
        const x = C[a * 3] - C[b * 3],
          y = C[a * 3 + 1] - C[b * 3 + 1],
          z = C[a * 3 + 2] - C[b * 3 + 2];
        return Math.max(0.06, Math.exp(-(x * x * 0.8 + y * y * 1.4 + z * z * 0.8) / 4200));
      };
      const pr = (a, b, w) => {
        const m = Math.min(area[a], area[b]) + tot * 2e-6;
        return (w / Math.sqrt(m)) * (1 + (0.0009 * tot) / m) * sim(a, b) * (own[a] !== own[b] ? 1e-4 : 1);
      };
      const find = a => {
          while (par[a] !== a) a = par[a] = par[par[a]];
          return a;
        },
        out = [],
        ext = a => {
          let w = 0;
          for (const [b, v] of adj[a]) w += v * sim(a, b);
          return w / Math.sqrt(Math.min(area[a], tot - area[a]) + tot * 1e-4);
        };
      let alive = n,
        fine = null,
        link = null;
      const start = () => {
        fine = compact(r.L.map(find));
        const seen = new Set();
        r.L.forEach((v, i) => {
          const a = find(v);
          if (!seen.has(a)) {
            seen.add(a);
            node[a] = fine.L[i];
            out[node[a]] = { p: -1, area: area[a] / tot, ext: ext(a), obj: own[a] };
          }
        });
        link = [];
        for (let a = 0; a < n; a++)
          if (par[a] === a) for (const [b, w] of adj[a]) if (a < b) link.push(node[a], node[b], (w * sim(a, b)) / Math.sqrt(tot));
      };
      for (;;) {
        if (!fine && alive <= 250) {
          if (!first) {
            const L = refineCuts(co, E, cost, r.L.map(find), n, diag);
            return pass(compact(many ? compact(L.map((v, i) => v * 256 + fo.L[i])).L : L));
          }
          start();
        }
        if (alive <= 1) break;
        let bp = -1,
          x = -1,
          y = -1;
        for (let a = 0; a < n; a++)
          if (par[a] === a)
            for (const [b, w] of adj[a])
              if (a < b) {
                const p = pr(a, b, w);
                if (p > bp) {
                  bp = p;
                  x = a;
                  y = b;
                }
              }
        if (x < 0) break;
        if (C) for (let d = 0; d < 3; d++) C[x * 3 + d] = (C[x * 3 + d] * area[x] + C[y * 3 + d] * area[y]) / (area[x] + area[y]);
        area[x] += area[y];
        par[y] = x;
        if (own[x] !== own[y]) own[x] = -1;
        alive--;
        adj[x].delete(y);
        for (const [c, w] of adj[y]) {
          if (c === x) continue;
          adj[c].delete(y);
          const t = (adj[x].get(c) || 0) + w;
          adj[x].set(c, t);
          adj[c].set(x, t);
        }
        adj[y].clear();
        if (fine) {
          const k = out.length;
          out[node[x]].p = k;
          out[node[y]].p = k;
          node[x] = k;
          out.push({ p: -1, area: area[x] / tot, ext: ext(x), obj: own[x] });
        }
      }
      if (!fine) start();
      return { many, fine, out, link, tot };
    },
    { many, fine, out, link, tot } = pass(null); // 1차로 250조각까지 합친 뒤 경계를 꺾인 골로 옮기고, 그 조각으로 나무를 만든다
  const size = Float32Array.from({ length: fine.k }, (_, i) => out[i].area);
  const N = out.length,
    by = Array.from({ length: N }, () => new Float64Array(parts.k)),
    pa = new Float64Array(parts.k);
  for (let i = 0; i < co.n; i++) {
    by[fine.L[i]][parts.L[i]] += co.A[i];
    pa[parts.L[i]] += co.A[i];
  }
  for (let i = 0; i < N; i++) {
    const q = out[i].p;
    if (q >= 0) for (let k = 0; k < parts.k; k++) by[q][k] += by[i][k];
    let m = 0;
    for (let k = 1; k < parts.k; k++) if (by[i][k] > by[i][m]) m = k;
    if (by[i][m] > out[i].area * tot * 0.9 && by[i][m] > pa[m] * 0.85) out[i].area *= 0.5;
  } // 자동으로 나눈 부위와 맞아떨어지는 묶음은 조금 커도 한 번에 고르게 한다
  return {
    L: fine.L,
    k: fine.k,
    link: Float32Array.from(link),
    par: Int32Array.from(out, o => o.p),
    area: Float32Array.from(out, o => o.area),
    ext: Float32Array.from(out, o => o.ext),
    obj: Int32Array.from(out, o => o.obj),
    share: many ? fo.share : [1],
    size,
  };
}

// 덩어리로 손보기: 옷에 묻힌 다리와 손을 되찾는다. 짝이 한쪽만 있을 때, 맞은편에 똑같이 생긴 또렷한 덩어리가 있을 때만 고친다
export function mendParts(co, E, tree, auto, col) {
  const R = auto.roles;
  if (!auto.score || !R || !R.includes('torso')) return auto;
  const N = tree.par.length,
    P = co.P,
    q = Array.from({ length: N }, () => ({
      a: 0,
      by: new Float64Array(auto.k),
      c: [0, 0, 0],
      h: [0, 0, 0],
      lo: [1e9, 1e9, 1e9],
      hi: [-1e9, -1e9, -1e9],
    })),
    pa = new Float64Array(auto.k),
    lo = [1e9, 1e9, 1e9],
    hi = [-1e9, -1e9, -1e9];
  let tot = 0;
  for (let n = 0; n < co.n; n++) {
    const a = co.A[n];
    tot += a;
    pa[auto.L[n]] += a;
    for (let d = 0; d < 3; d++) {
      lo[d] = Math.min(lo[d], P[n * 3 + d]);
      hi[d] = Math.max(hi[d], P[n * 3 + d]);
    }
    for (let i = tree.L[n]; i >= 0; i = tree.par[i]) {
      const o = q[i];
      o.a += a;
      o.by[auto.L[n]] += a;
      for (let d = 0; d < 3; d++) {
        const v = P[n * 3 + d];
        o.c[d] += v * a;
        if (col) o.h[d] += col[n * 3 + d] * a;
        if (v < o.lo[d]) o.lo[d] = v;
        if (v > o.hi[d]) o.hi[d] = v;
      }
    }
  }
  for (const o of q)
    for (let d = 0; d < 3; d++) {
      o.c[d] /= o.a || 1;
      o.h[d] /= o.a || 1;
    }
  const H = hi[1] - lo[1],
    at = r => R.indexOf(r),
    inside = (i, p) => q[i].by[p] > 0.97 * q[i].a,
    has = (n, i) => {
      for (let v = tree.L[n]; v >= 0; v = tree.par[v]) if (v === i) return true;
      return false;
    },
    ids = [...Array(N).keys()],
    cloth = ['skirt', 'legs', 'torso'].map(at).filter(i => i >= 0),
    hue = (a, b) => (col ? Math.hypot(q[a].h[0] - q[b].h[0], q[a].h[1] - q[b].h[1], q[a].h[2] - q[b].h[2]) : 0);
  let L = auto.L,
    roles = R,
    names = auto.names,
    k = auto.k;
  const T = at('torso'),
    mid = (() => {
      let a = 1e9,
        b = -1e9;
      for (let n = 0; n < co.n; n++)
        if (L[n] === T) {
          a = Math.min(a, P[n * 3]);
          b = Math.max(b, P[n * 3]);
        }
      return (a + b) / 2;
    })();
  for (const [x, y] of [
    ['legL', 'legR'],
    ['legR', 'legL'],
  ]) {
    // 한쪽 다리만 있다
    const i = at(x);
    if (i < 0 || at(y) >= 0) continue;
    let best = null;
    for (const m of ids) {
      if (!inside(m, i) || q[m].a < 0.55 * pa[i] || q[m].a < 0.006 * tot) continue;
      const u = q[m];
      for (const t of cloth)
        for (const n of ids) {
          const v = q[n];
          if (!inside(n, t) || tree.ext[n] > 0.35 || v.lo[1] > lo[1] + 0.07 * H || Math.min(u.a, v.a) < 0.75 * Math.max(u.a, v.a)) continue;
          const off = Math.hypot(u.c[0] + v.c[0] - 2 * mid, u.c[1] - v.c[1], u.c[2] - v.c[2]),
            box = [0, 1, 2].reduce((s, d) => s + Math.abs(u.hi[d] - u.lo[d] - (v.hi[d] - v.lo[d])), 0);
          if (off > 0.09 * H || box > 0.12 * H || hue(m, n) > 45 || Math.abs(u.c[0] - v.c[0]) < 0.04 * H) continue;
          const w = (Math.min(u.a, v.a) * (1 - (off / H) * 4)) / (1 + tree.ext[n]);
          if (!best || w > best.w) best = { w, m, n, t };
        }
    }
    if (!best) continue;
    const id = k++,
      a = q[best.m].c,
      b = q[best.n].c,
      far = co.h * 1.6,
      key = (x, y, z) => Math.floor(x / far) + ',' + Math.floor(y / far) + ',' + Math.floor(z / far),
      cell = new Map();
    let rest = 0;
    for (let n = 0; n < co.n; n++)
      if (L[n] === i && !has(n, best.m)) {
        rest += co.A[n];
        const p = [a[0] + b[0] - P[n * 3], P[n * 3 + 1] + b[1] - a[1], P[n * 3 + 2] + b[2] - a[2]],
          c = key(...p);
        cell.has(c) ? cell.get(c).push(p) : cell.set(c, [p]);
      } // 발목처럼 덩어리 밖에 남은 곳은 맞은편을 거울에 비춰 찾는다
    const twin = n => {
        const x = P[n * 3],
          y = P[n * 3 + 1],
          z = P[n * 3 + 2];
        for (let i = -1; i < 2; i++)
          for (let j = -1; j < 2; j++)
            for (let e = -1; e < 2; e++)
              for (const p of cell.get(key(x + i * far, y + j * far, z + e * far)) || [])
                if (Math.hypot(p[0] - x, p[1] - y, p[2] - z) < far) return true;
        return false;
      },
      add = new Uint8Array(co.n);
    let got = 0;
    if (rest)
      for (let n = 0; n < co.n; n++)
        if (cloth.includes(L[n]) && !has(n, best.n) && twin(n)) {
          add[n] = 1;
          got += co.A[n];
        }
    const ok = got > rest * 0.5;
    L = L.map((v, n) => (has(n, best.n) || (ok && add[n]) ? id : !ok && v === i && !has(n, best.m) ? best.t : v));
    roles = [...roles, y];
    names = [...names, ROLE_NAME[y]];
  }
  for (const [x, y] of [
    ['armL', 'armR'],
    ['armR', 'armL'],
  ]) {
    // 손이 옷에 붙어 몸통으로 넘어갔다. 맞은편 손과 빛깔과 크기가 닮고, 팔의 끝에 닿아 있을 때만
    const i = at(x),
      j = at(y);
    if (i < 0 || j < 0 || !col) continue;
    const tip = p => {
        let a = null,
          d = -1,
          s = [0, 0, 0],
          w = 0;
        for (let e = 0; e < E.length; e += 2) {
          const u = L[E[e]],
            v = L[E[e + 1]],
            b = u === p && v === T ? E[e] : v === p && u === T ? E[e + 1] : -1;
          if (b >= 0) {
            const g = Math.max(0, P[b * 3 + 1] - lo[1]) ** 6;
            w += g;
            for (let c = 0; c < 3; c++) s[c] += P[b * 3 + c] * g;
          }
        }
        if (!w) return null;
        s = s.map(v => v / w);
        for (let n = 0; n < co.n; n++)
          if (L[n] === p) {
            const r = Math.hypot(P[n * 3] - s[0], P[n * 3 + 1] - s[1], P[n * 3 + 2] - s[2]);
            if (r > d) {
              d = r;
              a = n;
            }
          }
        return { s, d, u: [0, 1, 2].map(c => (P[a * 3 + c] - s[c]) / d) };
      },
      along = (g, c) => (c[0] - g.s[0]) * g.u[0] + (c[1] - g.s[1]) * g.u[1] + (c[2] - g.s[2]) * g.u[2];
    const g = tip(i),
      g2 = tip(j);
    if (!g || !g2) continue;
    const far = ids.filter(m => inside(m, j) && q[m].a > 0.004 * tot && q[m].a < 0.6 * pa[j] && along(g2, q[m].c) > 0.75 * g2.d),
      touch = new Map(),
      edge = new Map();
    for (let e = 0; e < E.length; e += 2)
      for (const [a, b] of [
        [E[e], E[e + 1]],
        [E[e + 1], E[e]],
      ])
        for (let v = tree.L[a]; v >= 0; v = tree.par[v])
          if (!has(b, v)) {
            edge.set(v, (edge.get(v) || 0) + 1);
            if (L[b] === i) touch.set(v, (touch.get(v) || 0) + 1);
          }
    let best = null;
    for (const n of ids) {
      const o = q[n];
      if (
        !cloth.some(t => inside(n, t)) ||
        o.a < 0.004 * tot ||
        o.a > 0.8 * pa[i] ||
        tree.ext[n] > 0.7 ||
        (touch.get(n) || 0) < 0.15 * (edge.get(n) || 1) ||
        along(g, o.c) < 0.8 * g.d
      )
        continue;
      for (const m of far) {
        const r = Math.min(o.a, q[m].a) / Math.max(o.a, q[m].a),
          c = hue(n, m);
        if (r < 0.5 || c > 45) continue;
        const w = (r * (1 - c / 90)) / (0.3 + tree.ext[n]);
        if (!best || w > best.w) best = { w, n, m };
      }
    }
    if (best) L = L.map((v, n) => (has(n, best.n) ? i : v));
  }
  {
    // 모자 챙이 머리에 남았다. 모자의 밑동을 빙 두르고, 납작하고, 남은 머리보다 사방으로 넓을 때만 모자에 넣는다
    const h = at('hat'),
      d = at('head');
    if (h >= 0 && d >= 0) {
      let all = 0;
      const rim = new Map(),
        up = v => {
          const r = [];
          for (let i = tree.L[v]; i >= 0; i = tree.par[i]) r.push(i);
          return r;
        };
      for (let e = 0; e < E.length; e += 2)
        for (const [a, b] of [
          [E[e], E[e + 1]],
          [E[e + 1], E[e]],
        ])
          if (L[a] === d && L[b] === h) {
            all++;
            for (const i of up(a)) rim.set(i, (rim.get(i) || 0) + 1);
          }
      let best = null;
      for (const [m, c] of rim) {
        const o = q[m];
        if (c < 0.8 * all || !inside(m, d) || o.a < 0.02 * tot) continue;
        const s = new Float64Array(9),
          box = [1e9, 1e9, -1e9, -1e9],
          on = new Uint8Array(co.n);
        for (let n = 0; n < co.n; n++)
          if (has(n, m)) {
            on[n] = 1;
            const w = co.A[n],
              x = P[n * 3] - o.c[0],
              y = P[n * 3 + 1] - o.c[1],
              z = P[n * 3 + 2] - o.c[2];
            s[0] += w * x * x;
            s[1] += w * x * z;
            s[2] += w * z * z;
            s[3] += w * x * y;
            s[4] += w * z * y;
          }
        const D = s[0] * s[2] - s[1] * s[1];
        if (!(D > 0)) continue;
        const A = (s[3] * s[2] - s[4] * s[1]) / D,
          B = (s[4] * s[0] - s[3] * s[1]) / D,
          g = Math.sqrt(1 + A * A + B * B);
        let r = 0,
          w2 = 0;
        for (let n = 0; n < co.n; n++) {
          const x = P[n * 3],
            z = P[n * 3 + 2];
          if (on[n]) {
            const t = (P[n * 3 + 1] - o.c[1] - A * (x - o.c[0]) - B * (z - o.c[2])) / g;
            r += co.A[n] * t * t;
            w2 += co.A[n];
          } else if (L[n] === d) {
            box[0] = Math.min(box[0], x);
            box[1] = Math.min(box[1], z);
            box[2] = Math.max(box[2], x);
            box[3] = Math.max(box[3], z);
          }
        }
        const R1 = Math.min(o.hi[0] - o.lo[0], o.hi[2] - o.lo[2]) / 2,
          thin = Math.sqrt(r / w2) / R1,
          out = Math.min(box[0] - o.lo[0], box[1] - o.lo[2], o.hi[0] - box[2], o.hi[2] - box[3]) / R1;
        if (globalThis.kokBrim)
          console.log('챙?', m, (o.a / tot).toFixed(3), 'rim', (c / all).toFixed(2), '두께', thin.toFixed(3), '밖으로', out.toFixed(3));
        if (thin < 0.12 && out > 0.1 && (!best || thin < best.thin)) best = { thin, on };
      }
      if (best) L = L.map((v, n) => (best.on[n] ? h : v));
    }
  }
  return L === auto.L ? auto : { ...auto, L, k, roles, names };
}

// 뼈대 정보로 나누기. 뼈가 없는 부속(칼, 모자 메시)은 붙은 곳을 따라간다
export function boneParts(co, E, nodeJoint, cls, strict = false) {
  const key = new Int32Array(co.n).fill(-1),
    keys = [],
    idx = r => {
      let i = keys.indexOf(r);
      if (i < 0) {
        i = keys.length;
        keys.push(r);
      }
      return i;
    };
  const Xc = co.P.reduce((s, v, i) => (i % 3 ? s : s + v), 0) / co.n;
  let miss = 0;
  // 같은 뼈는 같은 쪽
  const jx = new Map();
  for (let i = 0; i < co.n; i++) {
    const j = nodeJoint[i];
    if (j < 0) continue;
    const o = jx.get(j) || [0, 0];
    o[0] += co.P[i * 3];
    o[1]++;
    jx.set(j, o);
  }
  for (let i = 0; i < co.n; i++) {
    const j = nodeJoint[i],
      c = j >= 0 ? cls[j] : null;
    if (!c || !c.k) {
      miss++;
      continue;
    }
    let r = c.k;
    if (r === 'arm' || r === 'leg' || r === 'wing') {
      const o = jx.get(j);
      r += c.d || (o[0] / o[1] > Xc ? 'L' : 'R');
    }
    key[i] = idx(r);
  }
  if (keys.length < 3 || miss > co.n * 0.6 || !keys.includes('torso')) return null;
  if (strict) {
    const h = r => keys.includes(r);
    if (!h('head') || !((h('armL') && h('armR')) || (h('legL') && h('legR')))) return null;
  } // 이름만 보고 나눌 때는 사람 꼴이 갖춰졌을 때만
  const adj = Array.from({ length: co.n }, () => []);
  for (let e = 0; e < E.length; e += 2) {
    adj[E[e]].push(E[e + 1]);
    adj[E[e + 1]].push(E[e]);
  }
  const q = [];
  for (let i = 0; i < co.n; i++) if (key[i] >= 0) q.push(i);
  for (let h = 0; h < q.length; h++)
    for (const b of adj[q[h]])
      if (key[b] < 0) {
        key[b] = key[q[h]];
        q.push(b);
      }
  for (let i = 0; i < co.n; i++) if (key[i] < 0) key[i] = keys.indexOf('torso');
  // 가장자리 다듬기
  for (let it = 0; it < 4; it++)
    for (let i = 0; i < co.n; i++) {
      const m = new Map([[key[i], 1.5]]);
      for (const b of adj[i]) m.set(key[b], (m.get(key[b]) || 0) + 1);
      let w = 0,
        k = key[i];
      for (const [a, c] of m)
        if (c > w) {
          w = c;
          k = a;
        }
      key[i] = k;
    }
  const c = compact(key),
    roles = [];
  for (let i = 0; i < co.n; i++) roles[c.L[i]] = keys[key[i]];
  return { L: c.L, k: c.k, roles };
}

// ---------- 자른 선 다듬기: 가장 짧고 오목한 곳을 따라 다시 자른다 (최소 절단) ----------
export function refineCuts(co, E, cost, L, k, diag) {
  const n = co.n,
    m = cost.length,
    st = new Uint32Array(n + 1);
  for (let e = 0; e < m * 2; e++) st[E[e] + 1]++;
  for (let i = 0; i < n; i++) st[i + 1] += st[i];
  const cur = st.slice(),
    to = new Uint32Array(m * 2),
    ce = new Float32Array(m * 2);
  for (let e = 0; e < m; e++) {
    const a = E[e * 2],
      b = E[e * 2 + 1];
    to[cur[a]] = b;
    ce[cur[a]++] = cost[e];
    to[cur[b]] = a;
    ce[cur[b]++] = cost[e];
  }
  L = Int32Array.from(L);
  const g = regionGraph(co, E, cost, L, k),
    pairs = g.links.filter(r => r.len > co.h * 3).sort((a, b) => b.len - a.len);
  for (const { a, b } of pairs) {
    const hop = new Map(),
      q = [];
    for (let i = 0; i < n; i++)
      if (L[i] === a || L[i] === b)
        for (let e = st[i]; e < st[i + 1]; e++) {
          const l = L[to[e]];
          if ((l === a || l === b) && l !== L[i]) {
            hop.set(i, 0);
            q.push(i);
            break;
          }
        }
    if (q.length < 6) continue;
    for (let h = 0; h < q.length; h++) {
      const i = q[h],
        d = hop.get(i);
      for (let e = st[i]; e < st[i + 1]; e++) {
        const j = to[e];
        if (L[j] === L[i] && !hop.has(j)) {
          hop.set(j, d + 1);
          q.push(j);
        }
      }
    }
    let da = 0,
      db = 0;
    for (const [i, d] of hop) {
      if (L[i] === a) {
        if (d > da) da = d;
      } else if (d > db) db = d;
    }
    const lim = Math.floor(Math.min((diag * 0.045) / co.h, da * 0.45, db * 0.45));
    if (lim < 2) continue;
    const id = new Map(),
      nodes = [];
    for (const [i, d] of hop)
      if (d <= lim) {
        id.set(i, nodes.length);
        nodes.push(i);
      }
    const N = nodes.length + 2,
      s = N - 2,
      t = N - 1,
      F = new Flow(N);
    for (const i of nodes) {
      const x = id.get(i);
      if (hop.get(i) === lim) {
        F.add(L[i] === a ? s : t, x, 1e9, 1e9);
      }
      for (let e = st[i]; e < st[i + 1]; e++) {
        const j = to[e];
        if (j > i && id.has(j)) F.add(x, id.get(j), ce[e], ce[e]);
      }
    }
    const side = F.cut(s, t);
    for (const i of nodes) L[i] = side[id.get(i)] ? a : b;
  }
  return L;
}
class Flow {
  // Dinic
  constructor(n) {
    this.n = n;
    this.h = new Int32Array(n).fill(-1);
    this.nx = [];
    this.to = [];
    this.c = [];
  }
  add(a, b, c, r) {
    this.to.push(b, a);
    this.c.push(c, r);
    this.nx.push(this.h[a], this.h[b]);
    this.h[a] = this.to.length - 2;
    this.h[b] = this.to.length - 1;
  }
  cut(s, t) {
    const { n, h } = this,
      nx = Int32Array.from(this.nx),
      to = Int32Array.from(this.to),
      c = Float64Array.from(this.c),
      lv = new Int32Array(n),
      it = new Int32Array(n),
      q = new Int32Array(n),
      path = new Int32Array(n + 1);
    for (let round = 0; round < 400; round++) {
      lv.fill(-1);
      lv[s] = 0;
      let qt = 0;
      q[qt++] = s;
      for (let i = 0; i < qt; i++) {
        const u = q[i];
        for (let e = h[u]; e >= 0; e = nx[e])
          if (c[e] > 1e-9 && lv[to[e]] < 0) {
            lv[to[e]] = lv[u] + 1;
            q[qt++] = to[e];
          }
      }
      if (lv[t] < 0) break;
      it.set(h);
      let d = 0,
        u = s;
      for (;;) {
        if (u === t) {
          let f = Infinity,
            bi = 0;
          for (let i = 0; i < d; i++)
            if (c[path[i]] < f) {
              f = c[path[i]];
              bi = i;
            }
          for (let i = 0; i < d; i++) {
            c[path[i]] -= f;
            c[path[i] ^ 1] += f;
          }
          d = bi;
          u = to[path[bi] ^ 1];
          continue;
        }
        let e = it[u];
        while (e >= 0 && !(c[e] > 1e-9 && lv[to[e]] === lv[u] + 1)) e = nx[e];
        it[u] = e;
        if (e >= 0) {
          path[d++] = e;
          u = to[e];
        } else {
          if (u === s) break;
          lv[u] = -1;
          d--;
          u = to[path[d] ^ 1];
        }
      }
    }
    const S = new Uint8Array(n);
    S[s] = 1;
    let qt = 0;
    q[qt++] = s;
    for (let i = 0; i < qt; i++)
      for (let e = h[q[i]]; e >= 0; e = nx[e])
        if (c[e] > 1e-9 && !S[to[e]]) {
          S[to[e]] = 1;
          q[qt++] = to[e];
        }
    return S;
  }
}
// 자른 선의 물결을 편다. 라벨을 이웃과 섞고 다시 가르기를 되풀이한다. 오목한 골은 섞이는 힘이 약해 선이 그대로 남는다
export function smoothCuts(co, E, cost, L, k, rounds = 4, steps = 7) {
  const n = co.n,
    m = cost.length,
    st = new Uint32Array(n + 1);
  for (let e = 0; e < m * 2; e++) st[E[e] + 1]++;
  for (let i = 0; i < n; i++) st[i + 1] += st[i];
  const cur = st.slice(),
    to = new Uint32Array(m * 2),
    ce = new Float32Array(m * 2);
  for (let e = 0; e < m; e++) {
    const a = E[e * 2],
      b = E[e * 2 + 1];
    to[cur[a]] = b;
    ce[cur[a]++] = cost[e];
    to[cur[b]] = a;
    ce[cur[b]++] = cost[e];
  }
  const O = Int32Array.from(L);
  L = Int32Array.from(L);
  for (let r = 0; r < rounds; r++) {
    const hop = new Int32Array(n).fill(-1),
      act = [];
    for (let i = 0; i < n; i++)
      for (let e = st[i]; e < st[i + 1]; e++)
        if (L[to[e]] !== L[i]) {
          hop[i] = 0;
          act.push(i);
          break;
        }
    for (let h = 0; h < act.length; h++) {
      const i = act[h];
      if (hop[i] >= steps) continue;
      for (let e = st[i]; e < st[i + 1]; e++)
        if (hop[to[e]] < 0) {
          hop[to[e]] = hop[i] + 1;
          act.push(to[e]);
        }
    }
    // 점마다 둘레에 있는 라벨 몇 개만 셈한다
    const K = 4,
      X = act.length,
      nm = new Int32Array(X * K).fill(-1),
      id = new Int32Array(n).fill(-1);
    act.forEach((i, x) => {
      id[i] = x;
      nm[x * K] = L[i];
    });
    const has = (x, l) => {
      for (let c = 0; c < K; c++) {
        const v = nm[x * K + c];
        if (v === l) return;
        if (v < 0) {
          nm[x * K + c] = l;
          return 1;
        }
      }
    };
    {
      const q = [];
      act.forEach((i, x) => {
        if (hop[i] === 0) for (let e = st[i]; e < st[i + 1]; e++) if (L[to[e]] !== L[i] && has(x, L[to[e]])) q.push(x, L[to[e]], 0);
      });
      for (let h = 0; h < q.length; h += 3) {
        if (q[h + 2] >= steps) continue;
        const i = act[q[h]];
        for (let e = st[i]; e < st[i + 1]; e++) {
          const y = id[to[e]];
          if (y >= 0 && has(y, q[h + 1])) q.push(y, q[h + 1], q[h + 2] + 1);
        }
      }
    }
    let P = new Float32Array(X * K),
      Q = new Float32Array(X * K);
    for (let x = 0; x < X; x++) P[x * K] = 1;
    for (let t = 0; t < steps; t++) {
      for (let x = 0; x < X; x++) {
        const i = act[x],
          o = x * K;
        let s = 0.6;
        for (let c = 0; c < K; c++) Q[o + c] = P[o + c] * 0.6;
        for (let e = st[i]; e < st[i + 1]; e++) {
          const j = to[e],
            w = ce[e],
            y = id[j];
          s += w;
          for (let c = 0; c < K && nm[o + c] >= 0; c++) {
            const l = nm[o + c];
            if (y < 0) {
              if (L[j] === l) Q[o + c] += w;
            } else
              for (let d = y * K; d < y * K + K; d++)
                if (nm[d] === l) {
                  Q[o + c] += w * P[d];
                  break;
                }
          }
        }
        s = 1 / s;
        for (let c = 0; c < K; c++) Q[o + c] *= s;
      }
      [P, Q] = [Q, P];
    }
    const next = act.map((i, x) => {
      let b = L[i],
        v = P[x * K];
      for (let c = 1; c < K; c++)
        if (P[x * K + c] > v + 1e-6) {
          v = P[x * K + c];
          b = nm[x * K + c];
        }
      return b;
    });
    act.forEach((i, x) => {
      L[i] = next[x];
    });
  }
  // 가는 부위가 쪼그라들었으면 그 부위는 원래대로 둔다
  const a0 = new Float64Array(k),
    a1 = new Float64Array(k);
  for (let i = 0; i < n; i++) {
    a0[O[i]] += co.A[i];
    a1[L[i]] += co.A[i];
  }
  const bad = a0.map((v, l) => (v > 0 && Math.abs(a1[l] - v) > v * 0.2 ? 1 : 0));
  for (let i = 0; i < n; i++) if (bad[O[i]] || bad[L[i]]) L[i] = O[i];
  return L;
}
// 본체에서 떨어져 나온 작은 섬은 둘러싼 부위로
export function dropIslands(co, E, L, k) {
  const n = co.n,
    uf = new Int32Array(n);
  for (let i = 0; i < n; i++) uf[i] = i;
  const find = a => {
    while (uf[a] !== a) {
      uf[a] = uf[uf[a]];
      a = uf[a];
    }
    return a;
  };
  for (let e = 0; e < E.length; e += 2)
    if (L[E[e]] === L[E[e + 1]]) {
      const a = find(E[e]),
        b = find(E[e + 1]);
      if (a !== b) uf[a] = b;
    }
  const ar = new Float64Array(n),
    big = new Float64Array(k);
  for (let i = 0; i < n; i++) ar[find(i)] += co.A[i];
  for (let i = 0; i < n; i++) if (uf[i] === i && ar[i] > big[L[i]]) big[L[i]] = ar[i];
  const vote = new Map();
  for (let e = 0; e < E.length; e += 2) {
    const a = E[e],
      b = E[e + 1];
    if (L[a] === L[b]) continue;
    for (const [x, y] of [
      [a, b],
      [b, a],
    ]) {
      const r = find(x);
      if (ar[r] < big[L[x]] * 0.12) {
        let m = vote.get(r);
        if (!m) vote.set(r, (m = new Map()));
        m.set(L[y], (m.get(L[y]) || 0) + 1);
      }
    }
  }
  const o = Int32Array.from(L);
  for (let i = 0; i < n; i++) {
    const m = vote.get(find(i));
    if (m) {
      let b = 0;
      for (const [l, c] of m)
        if (c > b) {
          b = c;
          o[i] = l;
        }
    }
  }
  return o;
}

// 굵기 단계. 자동으로 나눈 것에서 출발해, 적게는 작은 부위를 옆에 합치고 많이는 각 부위 안에서만 더 나눈다
export function levelChain(co, E, cost, auto, mk) {
  const pull = r => r.w + r.len * 0.15,
    down = [],
    up = [];
  let L = Int32Array.from(auto.L),
    k = auto.k;
  const NM = auto.names || [],
    T = NM.indexOf('몸통'),
    Hd = NM.indexOf('머리'),
    home = NM.map(n =>
      /팔$|옷자락|꼬리/.test(n || '')
        ? T
        : /모자|머리 장식/.test(n || '')
          ? Hd
          : n === '왼다리'
            ? NM.indexOf('오른다리')
            : n === '오른다리'
              ? NM.indexOf('왼다리')
              : -1,
    ); // 팔은 몸통에, 모자는 머리에, 다리는 다리끼리 먼저 합친다
  while (k > 2) {
    const own = Array.from({ length: k }, () => new Float64Array(auto.k));
    for (let i = 0; i < co.n; i++) own[L[i]][auto.L[i]] += co.A[i];
    const maj = own.map(o => (T >= 0 && o[T] > 0 ? T : Hd >= 0 && o[Hd] > 0 ? Hd : o.indexOf(Math.max(...o))));
    const pull = (r, a, b) => (r.w + r.len * 0.15) * (home[maj[a]] >= 0 && home[maj[a]] === maj[b] ? 1000 : 1);
    const g = regionGraph(co, E, cost, L, k),
      to = new Int32Array(k).fill(-1),
      w = new Float64Array(k).fill(-1);
    for (const r of g.links)
      for (const [a, b] of [
        [r.a, r.b],
        [r.b, r.a],
      ])
        if (pull(r, a, b) > w[a]) {
          w[a] = pull(r, a, b);
          to[a] = b;
        }
    const ord = [...Array(k).keys()].filter(i => to[i] >= 0).sort((a, b) => g.area[a] - g.area[b]);
    if (!ord.length) break;
    const lim = g.area[ord[0]] * 1.3,
      gone = new Set();
    for (const i of ord) {
      if (g.area[i] > lim || k - gone.size <= 2) break;
      if (gone.has(to[i])) continue;
      gone.add(i);
    } // 양팔처럼 크기가 비슷한 짝은 함께
    L = L.map(v => (gone.has(v) ? to[v] : v));
    ({ L, k } = compact(L));
    down.push({ L, k });
  }
  const want = [];
  for (let v = auto.k; v < 40;) want.push((v = Math.min(40, Math.max(v + 2, Math.round(v * 1.35)))));
  const r = mk(Math.min(36, co.n), 0.0025);
  ({ L, k } = compact(r.L.map((v, i) => auto.L[i] * 4096 + v)));
  for (;;) {
    // 가장 작은 것부터 같은 부위 안의 옆 조각에 합치며, 원하는 개수가 될 때마다 적어 둔다
    const g = regionGraph(co, E, cost, L, k);
    while (want.length && want[want.length - 1] >= k) {
      want.pop();
      if (k > auto.k && (!up.length || up[0].k > k)) up.unshift({ L, k });
    }
    if (!want.length) break;
    const own = new Int32Array(k),
      to = new Int32Array(k).fill(-1),
      w = new Float64Array(k).fill(-1);
    for (let i = 0; i < co.n; i++) own[L[i]] = auto.L[i];
    let best = -1,
      ba = Infinity;
    for (const r of g.links)
      if (own[r.a] === own[r.b])
        for (const [a, b] of [
          [r.a, r.b],
          [r.b, r.a],
        ])
          if (pull(r) > w[a]) {
            w[a] = pull(r);
            to[a] = b;
          }
    for (let i = 0; i < k; i++)
      if (to[i] >= 0 && g.area[i] < ba) {
        ba = g.area[i];
        best = i;
      }
    if (best < 0) break;
    const t = to[best],
      b = best;
    ({ L, k } = compact(L.map(v => (v === b ? t : v))));
  }
  for (const u of up) u.L = smoothCuts(co, E, cost, u.L, u.k, 2, 5);
  return [...down.reverse(), ...up];
}

// ---------- 파일 안에 따로 들어 있는 물체 ----------
// 물체(노드)가 둘 이상이면 노드로, 하나뿐이면 재질로 가른다. 숨길 때와 부위를 나눌 때 물체의 경계를 지킨다
const GENERIC =
  /^(object|obj|mesh|node|group|cube|sphere|cylinder|plane|cone|torus|circle|pcube|psphere|pcylinder|pplane|polysurface|poly|default|root|scene|geometry|geo|primitive|model|mat|material|figure|rootnode|lambert|blinn|phong|standardsurface|aistandardsurface|initialshadinggroup|untitled|empty|null|shape|part|tripo|meshy|texture|uv|none|surface|instance|entity|component|body\d+|재질|머티리얼|물체|메시|메쉬|오브젝트|부품|도형)(?![a-z가-힣])/i;
export function niceName(s) {
  // 사람이 읽을 만한 이름만 쓴다
  s = String(s || '')
    .replace(/\.(glb|gltf|fbx|obj|blend|dae)$/i, '')
    .replace(/([._\s-]+\d+)+$/, '')
    .replace(/[_\s]+/g, ' ')
    .trim();
  if (s.length > 24 || (s.match(/[a-z가-힣]/gi) || []).length < 2 || /\d{3,}/.test(s) || GENERIC.test(s)) return '';
  return s;
}
const headOf = l => {
  let p = l[0] || '';
  for (const s of l) while (!s.startsWith(p)) p = p.slice(0, -1);
  const i = p.search(/[\s.:-][^\s.:-]*$/);
  return l.some(s => s === p) || /[\s.:-]$/.test(p) ? p : i >= 0 ? p.slice(0, i + 1) : '';
}; // 낱말 단위로 같은 앞머리
export function fileObjects(prims, mats, nodeMat, co) {
  const multi = new Set(prims.map(p => p.node)).size > 1,
    ids = new Map(),
    raw = [],
    of = prims.map(p => {
      const k = multi ? p.node : 'm' + p.material;
      if (!ids.has(k)) {
        ids.set(k, ids.size);
        const m = p.material >= 0 && mats[p.material] ? mats[p.material].name : '';
        raw.push(
          multi
            ? niceName(p.nodeName) ||
                niceName(p.meshName) ||
                (new Set(prims.filter(q => q.material === p.material).map(q => q.node)).size === 1 ? niceName(m) : '')
            : niceName(m),
        );
      }
      return ids.get(k);
    });
  const n = raw.length,
    L = new Int32Array(co.n),
    area = new Float64Array(n);
  let tot = 0;
  for (let i = 0; i < co.n; i++) {
    L[i] = nodeMat[i] >= 0 ? of[nodeMat[i]] : 0;
    area[L[i]] += co.A[i];
    tot += co.A[i];
  }
  const got = raw.filter(Boolean),
    pre = got.length > 1 && got.length === n ? headOf(got) : '',
    names = raw.map(s => (s && pre && s.length > pre.length + 1 ? s.slice(pre.length).trim() : s));
  return {
    n,
    multi,
    of,
    skin: raw.map((_, i) => prims.some((p, j) => of[j] === i && p.skin)),
    L,
    area,
    share: Array.from(area, a => a / (tot || 1)),
    names,
    raw,
  };
}
const PERSON =
  /^(heads?|face|hairs?|torso|chest|arms?|forearms?|hands?|fingers?|necks?|eyes?|eyebrows?|mouth|nose|ears?|skin|body|foot|feet|toes?|shirt|pants|trousers|shorts|shoes?|boots?|sneakers?|cloth|clothes|clothing|outfit|jacket|coat|dress|skirt|sleeves?|belt|gloves?|helmet|mask|hat|cap|hood|armor|armour|cape|robe|tail|paws?|wings?|character|avatar|human|man|woman|girl|boy|robot|머리.*|얼굴|눈|코|입|귀|목|몸|몸통|팔|왼팔|오른팔|손|다리|왼다리|오른다리|발|옷|바지|치마|신발|모자|꼬리)$/i;
export const namedThing = fo => {
  const l = [...new Set(fo.raw.filter(Boolean))];
  return (
    fo.multi &&
    l.length > 2 &&
    !l.some(s =>
      s
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .split(/[^a-z가-힣]+/i)
        .some(w => PERSON.test(w)),
    )
  );
}; // 물체마다 이름이 있는데 몸이나 옷 이름이 하나도 없으면(Seat, Leg, Backrest) 사람으로 보지 않는다
export function objParts(co, E, cost, fo, max = 11) {
  // 물체대로 나눈 부위. 아주 작은 물체는 붙은 물체와 한 부위로
  if (fo.n < 2 || fo.n > (fo.multi ? 60 : 8)) return null; // 물체나 재질이 아주 많으면 모양으로 나누는 쪽이 낫다
  const head = fo.raw.map(s => (s.match(/^[^\s.:-]{3,}(?=[\s.:-])/) || [''])[0]),
    cnt = {};
  for (const h of head) if (h) cnt[h] = (cnt[h] || 0) + 1;
  const grp = fo.raw.map((s, i) => (cnt[head[i]] >= 3 && cnt[head[i]] < fo.n * 0.6 ? 'h' + head[i] : i)),
    gi = [...new Set(grp)],
    to = grp.map(g => gi.indexOf(g)),
    live = new Set(gi.map((g, i) => i).filter(i => fo.skin.some((s, j) => s && to[j] === i))); // Kira_Hair, Kira_Shirt처럼 앞머리가 같은 것은 한 물체
  if (live.size && live.size < 3) {
    const A = co.A.map((a, i) => (live.has(to[fo.L[i]]) ? a * 60 : a));
    co = { ...co, A };
  } // 방 안의 작은 캐릭터가 벽이나 의자에 묻히지 않게
  let { L, k } = compact(fo.L.map(v => to[v])),
    min = 0.004;
  if (k < 2) return null;
  ({ L, k } = mergeSmall(co, E, cost, L, k, min));
  while (k > max) {
    min *= 1.35;
    if (min > 0.12) return null;
    ({ L, k } = mergeSmall(co, E, cost, L, k, min));
  }
  if (k < 2) return null;
  const by = Array.from({ length: k }, () => new Map());
  for (let i = 0; i < co.n; i++) by[L[i]].set(fo.L[i], (by[L[i]].get(fo.L[i]) || 0) + co.A[i]);
  const names = by.map(m => {
    const l = [...m].sort((a, b) => b[1] - a[1]),
      t = l.reduce((s, q) => s + q[1], 0);
    if (l[0][1] > t * 0.8) return fo.names[l[0][0]] || null;
    const h = l.map(q => fo.raw[q[0]]),
      p = h.every(Boolean) ? headOf(h).replace(/[\s.:-]+$/, '') : '';
    return p.length > 1 ? p : (l[0][1] > t * 0.3 && fo.names[l[0][0]]) || null;
  });
  const ofObj = new Int16Array(fo.n).fill(-1);
  for (let i = 0; i < co.n; i++) ofObj[fo.L[i]] = L[i];
  return { L, k, names, ofObj, roles: new Array(k).fill(null) };
}
