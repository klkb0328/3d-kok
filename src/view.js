// 카메라와 펼친 그림 배치
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const len = a => Math.hypot(a[0], a[1], a[2]);
export const norm = a => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function rotFrom(yaw, pitch) {
  // 줄: 오른쪽, 위, 보는 사람 쪽
  const c = Math.cos(yaw),
    s = Math.sin(yaw),
    cp = Math.cos(pitch),
    sp = Math.sin(pitch);
  return [
    [c, 0, -s],
    [-sp * s, cp, -sp * c],
    [cp * s, sp, cp * c],
  ];
}
export function dirToYawPitch(d, yaw0 = 0) {
  const n = norm(d),
    p = Math.asin(clamp(n[1], -1, 1));
  const h = Math.hypot(n[0], n[2]);
  return [h < 0.02 ? yaw0 : Math.atan2(n[0], n[2]), p];
}
const nrm3 = R => new Float32Array([R[0][0], R[1][0], R[2][0], R[0][1], R[1][1], R[2][1], R[0][2], R[1][2], R[2][2]]);

// 왼쪽 3D
export class Camera {
  constructor() {
    this.yaw = 0.5;
    this.pitch = 0.18;
    this.target = [0, 0, 0];
    this.dist = 3;
    this.tan = Math.tan((14 * Math.PI) / 180);
    this.w = 1;
    this.h = 1;
    this.rad = 1;
  }
  fit(bb, w, h) {
    this.rad = bb.diag / 2;
    this.target = [...bb.center];
    const ex = bb.max.map((v, i) => (v - bb.min[i]) / 2),
      hw = Math.hypot(ex[0], ex[2]) * 0.98,
      hh = ex[1] + Math.hypot(ex[0], ex[2]) * 0.22;
    const a = w / h;
    this.dist = (Math.max(hh, hw / a) / this.tan) * 1.12 + Math.hypot(ex[0], ex[2]) * 0.5;
  }
  get R() {
    if (this._y !== this.yaw || this._p !== this.pitch) {
      this._y = this.yaw;
      this._p = this.pitch;
      this._R = rotFrom(this.yaw, this.pitch);
    }
    return this._R;
  }
  get eye() {
    return add(this.target, this.R[2], this.dist);
  }
  view() {
    // 셰이더에 넘길 값
    const R = this.R,
      t = this.target,
      a = this.w / this.h,
      f = 1 / this.tan,
      n = Math.max(this.dist - this.rad * 2.2, this.dist * 0.01, this.rad * 0.002),
      fr = this.dist + this.rad * 2.6;
    const tx = -dot(R[0], t),
      ty = -dot(R[1], t),
      tz = -dot(R[2], t) - this.dist,
      A = -(fr + n) / (fr - n),
      B = (-2 * fr * n) / (fr - n);
    const m = new Float32Array(16);
    for (let c = 0; c < 3; c++) {
      m[c * 4] = (R[0][c] * f) / a;
      m[c * 4 + 1] = R[1][c] * f;
      m[c * 4 + 2] = R[2][c] * A;
      m[c * 4 + 3] = -R[2][c];
    }
    m[12] = (tx * f) / a;
    m[13] = ty * f;
    m[14] = tz * A + B;
    m[15] = -tz;
    return { mvp: m, nrm: nrm3(R), parts: null, tile: 0 };
  }
  project(P) {
    const R = this.R,
      d = sub(P, this.target),
      z = this.dist - dot(R[2], d),
      k = this.h / 2 / this.tan / Math.max(z, 1e-9);
    return [this.w / 2 + dot(R[0], d) * k, this.h / 2 - dot(R[1], d) * k, z];
  }
  ray(x, y) {
    const R = this.R,
      o = add(this.target, R[2], this.dist),
      k = (this.tan * 2) / this.h,
      a = (x - this.w / 2) * k,
      b = (this.h / 2 - y) * k;
    return { o, d: norm([R[0][0] * a + R[1][0] * b - R[2][0], R[0][1] * a + R[1][1] * b - R[2][1], R[0][2] * a + R[1][2] * b - R[2][2]]) };
  }
  px(P) {
    const d = sub(P, this.target);
    return ((this.dist - dot(this.R[2], d)) * this.tan * 2) / this.h;
  } // 그 자리에서 1픽셀이 모델에서 얼마인지
  toEye(P) {
    return norm(sub(add(this.target, this.R[2], this.dist), P));
  }
}

// 오른쪽 펼친 그림 한 칸
export class Tile {
  constructor(part, R, c, box, label) {
    this.part = part;
    this.R = R;
    this.c = c;
    this.box = box;
    this.label = label;
    this.ox = 0;
    this.oy = 0;
    this.oz = 0;
    this.zr = box ? box.zr : 1;
  }
}
export class Sheet {
  constructor() {
    this.cx = 0;
    this.cy = 0;
    this.z = 100;
    this.w = 1;
    this.h = 1;
    this.tiles = [];
    this.b = { x0: 0, x1: 1, y0: 0, y1: 1 };
  }
  view(t, i) {
    const { R, c } = t,
      sx = (2 * this.z) / this.w,
      sy = (2 * this.z) / this.h,
      zs = 0.98 / t.zr,
      m = new Float32Array(16);
    for (let k = 0; k < 3; k++) {
      m[k * 4] = R[0][k] * sx;
      m[k * 4 + 1] = R[1][k] * sy;
      m[k * 4 + 2] = -R[2][k] * zs;
    }
    m[12] = (t.ox - this.cx - dot(R[0], c)) * sx;
    m[13] = (t.oy - this.cy - dot(R[1], c)) * sy;
    m[14] = (dot(R[2], c) - t.oz) * zs;
    m[15] = 1;
    return { mvp: m, nrm: nrm3(R), parts: [t.part], tile: i, wall: !!t.wall };
  }
  visible(t) {
    const x = this.w / 2 + (t.ox - this.cx) * this.z,
      y = this.h / 2 - (t.oy - this.cy) * this.z,
      a = t.box.hw * this.z,
      b = t.box.hh * this.z;
    return x + a > 0 && x - a < this.w && y + b > 0 && y - b < this.h;
  }
  // 부위를 떼어 놓은 채로 통째로 돌린다. 앞모습 무리와 뒷모습 무리가 제자리에서 같이 돈다.
  // 기울이면 위아래로 벌린 틈이 줄어 조각이 다시 겹치므로, 틈은 그대로 두고 그래도 닿는 조각은 처음 떼어 낸 쪽으로 더 민다
  turn(M, yaw, pitch) {
    const F = rotFrom(yaw, pitch),
      B = F.map((r, i) => r.map((v, j) => ((i === 1) !== (j === 1) ? -v : v)));
    this.yaw = yaw;
    this.pitch = pitch;
    this.lz = 0; // B: 뒷모습은 앞모습을 정확히 등 뒤에서 본 모습. 위아래로 돌려도 늘 반대쪽이다
    const D = M.bb.diag,
      cell = D / 60,
      pad = M.grid.h * 0.8,
      groups = [[], []],
      least = -D * 0.015;
    for (const t of this.tiles) {
      t.base ||= { R: t.R, ox: t.ox, oy: t.oy };
      groups[t.label === 'back' ? 1 : 0].push(t);
    }
    const box = q => ({ hw: Math.max(-q.x0, q.x1), hh: Math.max(-q.y0, q.y1), ...q }),
      ends = [];
    groups.forEach((l, gi) => {
      const V = gi ? B : F,
        apart = l.length > 1 && l.every(t => t.link);
      if (apart) l.sort((a, b) => a.link.n - b.link.n);
      if (apart && !l[0].cons)
        for (const t of l) {
          // 처음 모습에서 누가 누구를 비켜 섰는지, 틈은 얼마였는지
          const b = t.base;
          t.p0 = edges(M, t.s, b.R, t.c, cell, pad);
          t.cons = [];
          const k = t.link.dir;
          if (!k) continue;
          const ax = k[0] ? 0 : 1,
            sg = k[ax],
            at = [b.ox, b.oy];
          for (const u of l) {
            if (u === t) break;
            const c = need(t.p0, at, u.p0, [u.base.ox, u.base.oy], ax, sg, cell);
            if (!c || c.share < 0.3 || (at[ax] - [u.base.ox, u.base.oy][ax]) * sg <= 0) continue;
            const e = q => (ax ? q.y1 - q.y0 : q.x1 - q.x0);
            if (c.by < 0.25 * Math.min(e(t.p0), e(u.p0))) t.cons.push([u, Math.max(c.by, least)]);
          }
        }
      let y0 = 1e30,
        y1 = -1e30,
        z0 = 1e30,
        z1 = -1e30,
        x0 = 1e30,
        x1 = -1e30;
      for (const t of l) {
        const b = t.base,
          g = t.g,
          o = [b.ox - g.x, b.oy - g.y, t.oz0];
        t.R = mulR(V, b.R);
        t.ox = g.x + dot(V[0], o);
        t.oy = g.y + dot(V[1], o);
        t.oz = dot(V[2], o);
        t.zr = D * 1.6;
        t.go = [0, 0];
        const q = apart ? edges(M, t.s, t.R, t.c, cell, pad) : boxOf(M, t.s, t.R, t.c, pad);
        t.box = box(q);
        t.pq = q;
        if (apart) {
          t.oy += o[1] * (1 - V[1][1]);
          const p = l.find(u => u.part === t.link.p);
          if (p) {
            t.ox += p.go[0];
            t.oy += p.go[1];
            t.go = [...p.go];
          }
          const k = t.link.dir,
            ax = k && !k[0] ? 1 : 0;
          let sg = k ? k[ax] : 0,
            w = 1;
          if (k && !ax && p) {
            const d = t.ox - p.ox,
              d0 = Math.abs(b.ox - p.base.ox) || 1;
            sg = Math.sign(d) || 1;
            w = clamp(Math.abs(d) / d0 / 0.6, 0, 1);
            w = w * w * (3 - 2 * w);
          } // 옆으로 돌려 팔이 몸 앞을 지나갈 때는 서서히 덜 민다
          let by = 0;
          for (const [u, c0] of t.cons) {
            const c = need(q, [t.ox, t.oy], u.pq, [u.ox, u.oy], ax, sg, cell);
            if (c) by = Math.max(by, c.by - c0);
          }
          if (by > 0) {
            const m = by * w * sg;
            if (ax) t.oy += m;
            else t.ox += m;
            t.go[ax] += m;
          }
        }
        if (t.p0) {
          y0 = Math.min(y0, t.oy + q.y0);
          y1 = Math.max(y1, t.oy + q.y1);
          z0 = Math.min(z0, t.base.oy + t.p0.y0);
          z1 = Math.max(z1, t.base.oy + t.p0.y1);
          x0 = Math.min(x0, t.ox + q.x0);
          x1 = Math.max(x1, t.ox + q.x1);
        }
      }
      if (apart) {
        const m = (z0 + z1 - y0 - y1) / 2;
        for (const t of l) t.oy += m;
        ends.push([y0 + m, y1 + m, z0, z1, x0, x1]);
      } // 무리의 가운데는 제자리에
    });
    if (this.heads && this.heads.length === 2 && ends.length === 2) {
      // 위아래로 놓았을 때 두 무리가 닿으면 서로 밀고, 글자는 무리 위에 얹는다
      const more = this.col ? Math.max(0, ends[0][2] - ends[1][3] - ends[0][0] + ends[1][1]) / 2 : 0;
      groups.forEach((l, i) => {
        for (const t of l) t.oy += i ? -more : more;
      });
      this.heads.forEach((h, i) => {
        h.y0 ??= h.y;
        h.y = h.y0 + ends[i][1] - ends[i][3] + (i ? -more : more);
      });
      if (!this.col) {
        const m = Math.max(this.heads[0].y, this.heads[1].y),
          room = D * 0.04;
        this.heads.forEach((h, i) => {
          h.y = m;
          h.x0 ??= h.x;
          const s = i ? Math.max(0, room - ends[i][4]) : Math.min(0, -room - ends[i][5]);
          h.x = h.x0 + s;
          for (const t of groups[i]) t.ox += s;
        });
      } /* 옆으로 놓았을 때는 가운데 선(x = 0)을 넘지 않게 */
    }
  }
  reach() {
    const b = { x0: 1e30, x1: -1e30, y0: 1e30, y1: -1e30 };
    for (const t of this.tiles) {
      b.x0 = Math.min(b.x0, t.ox + t.box.x0);
      b.x1 = Math.max(b.x1, t.ox + t.box.x1);
      b.y0 = Math.min(b.y0, t.oy + t.box.y0);
      b.y1 = Math.max(b.y1, t.oy + t.box.y1);
    }
    return b;
  } // 지금 그림이 닿는 끝
  uvViews() {
    const o = [],
      a = (2 * this.z) / this.w,
      b = (2 * this.z) / this.h;
    this.tiles.forEach((t, i) => {
      if (this.visible(t))
        o.push({ rect: [t.aw * a, b, (t.ox - this.cx) * a, (t.oy - this.cy) * b], image: t.tex.image, mats: t.tex.mats, tile: i });
    });
    return o;
  }
  views() {
    const o = [];
    this.tiles.forEach((t, i) => {
      if (this.visible(t)) o.push(this.view(t, i));
    });
    return o;
  }
  project(P, t) {
    const d = sub(P, t.c);
    return [
      this.w / 2 + (t.ox + dot(t.R[0], d) - this.cx) * this.z,
      this.h / 2 - (t.oy + dot(t.R[1], d) - this.cy) * this.z,
      -dot(t.R[2], d),
    ];
  }
  ray(x, y, t) {
    const a = (x - this.w / 2) / this.z + this.cx - t.ox,
      b = (this.h / 2 - y) / this.z + this.cy - t.oy;
    return { o: add(add(add(t.c, t.R[0], a), t.R[1], b), t.R[2], t.zr * 2), d: mul(t.R[2], -1) };
  }
  px() {
    return 1 / this.z;
  }
  toEye(P, t) {
    return t.R[2];
  }
  fit(b, pad = 26, top = 0, bot = 0) {
    const w = this.w - pad * 2,
      h = this.h - pad * 2 - top - bot;
    this.z = Math.min(w / (b.x1 - b.x0), h / (b.y1 - b.y0));
    this.cx = (b.x0 + b.x1) / 2;
    this.cy = (b.y0 + b.y1) / 2 + (top - bot) / 2 / this.z;
    this.fitZ = this.z;
  }
}

const ID3 = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];
const mulR = (V, Q) => V.map(r => [0, 1, 2].map(c => r[0] * Q[0][c] + r[1] * Q[1][c] + r[2] * Q[2][c])); // V*Q (줄 벡터)
export const FACES = {
  front: { R: ID3, name: '앞' },
  back: {
    R: [
      [-1, 0, 0],
      [0, 1, 0],
      [0, 0, -1],
    ],
    name: '뒤',
  },
  left: {
    R: [
      [0, 0, -1],
      [0, 1, 0],
      [1, 0, 0],
    ],
    name: '왼쪽',
  },
  right: {
    R: [
      [0, 0, 1],
      [0, 1, 0],
      [-1, 0, 0],
    ],
    name: '오른쪽',
  },
  top: {
    R: [
      [1, 0, 0],
      [0, 0, -1],
      [0, 1, 0],
    ],
    name: '위',
  },
  bottom: {
    R: [
      [1, 0, 0],
      [0, 0, 1],
      [0, -1, 0],
    ],
    name: '아래',
  },
};

// 부위 모양 요약: 중심, 크기, 길쭉한 방향
export function partStats(M, nodeLabel, k) {
  const P = M.nodePos,
    A = M.nodeArea,
    n = nodeLabel.length,
    S = Array.from({ length: k }, () => ({ area: 0, c: [0, 0, 0], nodes: [], cov: new Float64Array(6) }));
  for (let i = 0; i < n; i++) {
    const s = S[nodeLabel[i]];
    s.area += A[i];
    s.nodes.push(i);
    for (let d = 0; d < 3; d++) s.c[d] += P[i * 3 + d] * A[i];
  }
  for (const s of S) {
    s.c = s.c.map(v => v / (s.area || 1));
    for (const i of s.nodes) {
      const x = P[i * 3] - s.c[0],
        y = P[i * 3 + 1] - s.c[1],
        z = P[i * 3 + 2] - s.c[2],
        a = A[i];
      s.cov[0] += a * x * x;
      s.cov[1] += a * y * y;
      s.cov[2] += a * z * z;
      s.cov[3] += a * x * y;
      s.cov[4] += a * y * z;
      s.cov[5] += a * x * z;
    }
    let v = [0.31, 0.62, 0.71];
    const [xx, yy, zz, xy, yz, xz] = s.cov;
    let l1 = 0;
    for (let it = 0; it < 60; it++) {
      v = [xx * v[0] + xy * v[1] + xz * v[2], xy * v[0] + yy * v[1] + yz * v[2], xz * v[0] + yz * v[1] + zz * v[2]];
      l1 = len(v);
      if (l1 < 1e-30) break;
      v = mul(v, 1 / l1);
    }
    s.axis = v;
    s.long = Math.sqrt(l1 / Math.max(1e-30, (xx + yy + zz - l1) / 2));
  }
  const W = Array.from({ length: k }, () => new Float64Array(k));
  for (let e = 0; e < M.nodeE.length; e += 2) {
    const a = nodeLabel[M.nodeE[e]],
      b = nodeLabel[M.nodeE[e + 1]];
    if (a !== b) {
      W[a][b]++;
      W[b][a]++;
    }
  }
  return { S, W };
}
export function boxOf(M, s, R, c, pad) {
  // 투영한 크기
  const P = M.nodePos;
  let x0 = 1e30,
    x1 = -1e30,
    y0 = 1e30,
    y1 = -1e30,
    zr = 0;
  for (const i of s.nodes) {
    const d = [P[i * 3] - c[0], P[i * 3 + 1] - c[1], P[i * 3 + 2] - c[2]],
      x = dot(R[0], d),
      y = dot(R[1], d),
      z = Math.abs(dot(R[2], d));
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    if (z > zr) zr = z;
  }
  if (x0 > x1) x0 = x1 = y0 = y1 = 0;
  return { x0: x0 - pad, x1: x1 + pad, y0: y0 - pad, y1: y1 + pad, zr: zr + pad * 3 };
}

// 투영한 크기에 더해, 세로줄과 가로줄마다 어디서 어디까지 차 있는지. cell: 줄의 너비
function edges(M, s, R, c, cell, pad) {
  const P = M.nodePos,
    n = 160,
    m = n / 2,
    lo = [new Float32Array(n).fill(1e30), new Float32Array(n).fill(1e30)],
    hi = [new Float32Array(n).fill(-1e30), new Float32Array(n).fill(-1e30)];
  let x0 = 1e30,
    x1 = -1e30,
    y0 = 1e30,
    y1 = -1e30;
  for (const i of s.nodes) {
    const a = P[i * 3] - c[0],
      b = P[i * 3 + 1] - c[1],
      d = P[i * 3 + 2] - c[2],
      x = R[0][0] * a + R[0][1] * b + R[0][2] * d,
      y = R[1][0] * a + R[1][1] * b + R[1][2] * d;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    const u = clamp(Math.round(x / cell) + m, 0, n - 1),
      v = clamp(Math.round(y / cell) + m, 0, n - 1);
    if (x < lo[0][v]) lo[0][v] = x;
    if (x > hi[0][v]) hi[0][v] = x;
    if (y < lo[1][u]) lo[1][u] = y;
    if (y > hi[1][u]) hi[1][u] = y;
  }
  if (x0 > x1) x0 = x1 = y0 = y1 = 0;
  return { x0: x0 - pad, x1: x1 + pad, y0: y0 - pad, y1: y1 + pad, zr: 0, lo, hi };
}
function need(a, A, b, B, ax, sg, cell) {
  // a를 sg쪽으로 얼마나 밀어야 b를 벗어나나. 같은 줄에 든 곳만 본다. 음수면 그만큼 떨어져 있다
  const n = 160,
    off = Math.round((A[1 - ax] - B[1 - ax]) / cell),
    la = a.lo[ax],
    ha = a.hi[ax],
    lb = b.lo[ax],
    hb = b.hi[ax];
  let by = -1e30,
    na = 0,
    nb = 0,
    both = 0;
  for (let i = 0; i < n; i++) {
    if (hb[i] > -1e29) nb++;
    if (ha[i] < -1e29) continue;
    na++;
    let l = 1e30,
      h = -1e30;
    for (let q = -1; q <= 1; q++) {
      const j = i + off + q;
      if (j < 0 || j >= n) continue;
      if (lb[j] < l) l = lb[j];
      if (hb[j] > h) h = hb[j];
    }
    if (h < -1e29) continue;
    both++;
    const d = sg > 0 ? h + B[ax] - la[i] - A[ax] : ha[i] + A[ax] - l - B[ax];
    if (d > by) by = d;
  }
  return both ? { by, share: both / Math.max(1, Math.min(na, nb)) } : null;
}

// 앞으로 뻗은 팔처럼 길쭉한데 화면 쪽을 보는 부위는 옆으로 눕혀서 온전히 보이게 한다
function layFlat(s, side, any) {
  // any: 팔인지 모르는 부위는 아주 길 때만
  if (!(s.long > (any ? 2.4 : 1.45))) return ID3;
  const a = s.axis,
    h = Math.hypot(a[0], a[2]);
  if (h < 0.35 || Math.abs(a[2]) < 0.55 * h || Math.abs(a[2]) < 0.4) return ID3;
  const sg = a[2] >= 0 ? 1 : -1,
    ang = Math.atan2(a[2] * sg, a[0] * sg),
    to = side >= 0 ? 0 : Math.PI,
    d = ang - to,
    c = Math.cos(d),
    n = Math.sin(d);
  return [
    [c, 0, n],
    [0, 1, 0],
    [-n, 0, c],
  ]; // y축으로 돌려 축을 옆으로
}

export const sideways = bb => {
  const e = bb.max.map((v, i) => v - bb.min[i]);
  return e[2] > e[0] * 1.3 && e[2] > e[1] * 0.75;
}; // 네발짐승이나 차처럼 앞뒤로 긴 모델은 옆모습이 알아보기 쉽다

// 전체 보기: 부위를 떼어 놓은 앞모습, 뒷모습
export function layoutAll(M, st, parts, aspect = 1, px = 0) {
  // px: 그릴 자리의 높이. 위아래로 놓을 때 글자 자리를 남긴다
  const { W } = st,
    turned = sideways(M.bb),
    RA = turned ? FACES.left.R : ID3;
  const to = v => RA.map(r => dot(r, v)),
    S = st.S.map(s => ({ ...s, c: to(s.c), c0: s.c, axis: to(s.axis) })),
    mid0 = to(M.bb.center),
    k = S.length,
    live = S.map((s, i) => i).filter(i => S[i].nodes.length);
  if (!live.length) return { tiles: [], b: { x0: 0, x1: 1, y0: 0, y1: 1 }, heads: [] };
  const diag = M.bb.diag,
    h = M.grid.h,
    tot = live.reduce((s, i) => s + S[i].area, 0);
  let root = parts.findIndex((p, i) => p.role === 'torso' && S[i].nodes.length); // 가운데 기준
  if (root < 0) {
    let b = -1;
    for (const i of live) {
      const v = S[i].area / tot - (len(sub(S[i].c, mid0)) / diag) * 0.8;
      if (b < 0 || v > b) {
        b = v;
        root = i;
      }
    }
    if (root < 0) root = live[0];
  }
  // 잇는 차례
  const par = new Int32Array(k).fill(-1),
    order = [root],
    inn = new Set([root]);
  while (inn.size < live.length) {
    let bw = 0,
      bi = -1,
      bp = -1;
    for (const i of live)
      if (!inn.has(i))
        for (const j of inn) {
          const w = W[i][j] * (j === root ? 2 : 1);
          if (w > bw) {
            bw = w;
            bi = i;
            bp = j;
          }
        }
    if (bi < 0) {
      bi = live.find(i => !inn.has(i));
      let bd = 1e30;
      for (const j of inn) {
        const d = len(sub(S[bi].c, S[j].c));
        if (d < bd) {
          bd = d;
          bp = j;
        }
      }
    }
    par[bi] = bp;
    inn.add(bi);
    order.push(bi);
  }
  const at = r => parts.findIndex((p, i) => p.role === r && inn.has(i)),
    tor = at('torso'),
    hd = at('head'); // 사람이면 붙는 곳이 정해져 있다
  if (tor >= 0)
    for (const i of live) {
      const r = parts[i].role || '';
      if (i !== tor && /^(head|arm|leg|skirt)/.test(r)) par[i] = tor;
      if (r === 'hat' && hd >= 0) par[i] = hd;
    }
  if (tor < 0) {
    for (const i of live) par[i] = i === root ? -1 : root;
    const far = i => Math.hypot(S[i].c[0] - S[root].c[0], S[i].c[1] - S[root].c[1]);
    order.sort((a, b) => far(a) - far(b));
  } // 사람이 아니면 가운데에서 바깥으로 벌린다. 가까운 것부터 놓아야 차례가 안 섞인다
  const rank = i =>
    i === root ? -1 : ({ head: 0, hat: 1, armL: 2, armR: 2, skirt: 3, legs: 4, legL: 4, legR: 4, base: 9 }[parts[i].role] ?? 5);
  if (tor >= 0) order.sort((a, b) => rank(a) - rank(b));
  const baseLast = i => (parts[i].role === 'base' ? 1 : 0);
  order.sort((a, b) => baseLast(a) - baseLast(b)); // 받침대는 맨 아래로
  const res = 150,
    cell = diag / res,
    info = [];
  for (const i of live) {
    const s = S[i],
      side = s.c[0] - S[root].c[0],
      Q =
        i === root || tor < 0 || /^(head|hat|skirt|base|tail|leg|fore|hind)/.test(parts[i].role || '')
          ? ID3
          : layFlat(s, side, !/^arm/.test(parts[i].role || '')),
      R = mulR(Q, RA),
      box = boxOf(M, s, R, s.c0, h * 0.8);
    const mask = new Set(),
      P = M.nodePos;
    for (const n of s.nodes) {
      const d = [P[n * 3] - s.c0[0], P[n * 3 + 1] - s.c0[1], P[n * 3 + 2] - s.c0[2]];
      mask.add(Math.round(dot(R[0], d) / cell) + 4096 + 8192 * (Math.round(dot(R[1], d) / cell) + 4096));
    }
    info[i] = { Q, box, mask: [...mask].map(v => [(v % 8192) - 4096, Math.floor(v / 8192) - 4096]), off: [s.c[0], s.c[1]] };
  }
  const occ = new Set(),
    stamp = (i, g) => {
      const [ox, oy] = info[i].off.map(v => Math.round(v / cell));
      for (const [x, y] of info[i].mask)
        for (let a = -g; a <= g; a += g) for (let b = -g; b <= g; b += g) occ.add(x + ox + a + 9000 + 20000 * (y + oy + b + 9000));
    };
  const hit = (i, dx, dy) => {
    const ox = Math.round((info[i].off[0] + dx) / cell),
      oy = Math.round((info[i].off[1] + dy) / cell);
    for (const [x, y] of info[i].mask) if (occ.has(x + ox + 9000 + 20000 * (y + oy + 9000))) return true;
    return false;
  };
  const all = { x0: 1e30, x1: -1e30, y0: 1e30, y1: -1e30 },
    grow = i => {
      const o = info[i];
      all.x0 = Math.min(all.x0, o.off[0] + o.box.x0);
      all.x1 = Math.max(all.x1, o.off[0] + o.box.x1);
      all.y0 = Math.min(all.y0, o.off[1] + o.box.y0);
      all.y1 = Math.max(all.y1, o.off[1] + o.box.y1);
    };
  stamp(root, 3);
  grow(root);
  const done = new Set([root]);
  for (const i of order.slice(1)) {
    if (done.has(i)) continue;
    const p = par[i],
      s = S[i],
      shift = [info[p].off[0] - S[p].c[0], info[p].off[1] - S[p].c[1]];
    info[i].off = [s.c[0] + shift[0], s.c[1] + shift[1]];
    const dx = s.c[0] - S[p].c[0],
      dy = s.c[1] - S[p].c[1],
      role = parts[i].role || '';
    let dir = /^arm/.test(role) || Math.abs(dx) > Math.abs(dy) * 1.05 ? [Math.sign(dx) || 1, 0] : [0, Math.sign(dy) || 1];
    if (/^(head|hat)/.test(role) && tor >= 0) dir = [0, 1];
    if (/^leg|^fore|^hind/.test(role)) dir = [Math.sign(dx) * 0.35, -1];
    if (role === 'base') {
      dir = [0, -1];
      info[i].off[0] = s.c[0];
    }
    if (Math.abs(dx) + Math.abs(dy) < diag * 0.02) dir = [s.c[0] >= mid0[0] ? 1 : -1, 0];
    if (info[i].Q !== ID3) {
      // 눕힌 팔은 어깨 쪽 끝이 몸에 붙게
      const b = info[i].box;
      info[i].off[0] = S[p].c[0] + shift[0] + dir[0] * 0;
      dir = [Math.sign(dx) || 1, 0];
      info[i].off[0] -= dir[0] > 0 ? b.x0 : b.x1;
    }
    if (/^leg/.test(role)) {
      // 두 다리는 나란히 같은 높이로. 둘 다 안 부딪히는 곳까지 함께 내린다
      const two = order.filter(j => /^leg/.test(parts[j].role || '') && !done.has(j));
      if (!two.includes(i)) continue;
      for (const j of two) {
        info[j].dir = [0, -1];
        info[j].off = [S[j].c[0] + shift[0] + (Math.sign(S[j].c[0] - S[root].c[0]) || 1) * diag * 0.022, S[j].c[1] + shift[1]];
        done.add(j);
      }
      let n = 0;
      while (two.some(j => hit(j, 0, -cell * n)) && n < res * 4) n++;
      for (const j of two) {
        info[j].off[1] -= cell * n;
        let q = 0;
        const sx = Math.sign(S[j].c[0] - S[root].c[0]) || 1;
        while (hit(j, sx * cell * q, 0) && q < res) q++;
        info[j].off[0] += sx * cell * q;
        stamp(j, 3);
      }
      continue;
    }
    if (tor < 0) {
      // 물건: 네 방향 가운데 조금만 옮겨도 떨어지고 그림이 덜 커지는 쪽으로 민다
      const l = Math.hypot(dx, dy) || 1,
        b = info[i].box;
      let bc = Infinity;
      for (const d of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        let n = 0;
        while (hit(i, d[0] * cell * n, d[1] * cell * n) && n < res * 4) n++;
        const x = info[i].off[0] + d[0] * cell * n,
          y = info[i].off[1] + d[1] * cell * n,
          al = (d[0] * dx + d[1] * dy) / l;
        const X0 = Math.min(all.x0, x + b.x0),
          X1 = Math.max(all.x1, x + b.x1),
          Y0 = Math.min(all.y0, y + b.y0),
          Y1 = Math.max(all.y1, y + b.y1),
          c = n * cell * (2.4 - al * 1.4) + 0.4 * (Math.max(X1 - X0, Y1 - Y0) - Math.max(all.x1 - all.x0, all.y1 - all.y0));
        if (c < bc) {
          bc = c;
          dir = d;
        }
      }
    }
    done.add(i);
    let n = 0;
    while (hit(i, dir[0] * cell * n, dir[1] * cell * n) && n < res * 4) n++;
    info[i].off[0] += dir[0] * cell * n;
    info[i].off[1] += dir[1] * cell * n;
    info[i].dir = Math.abs(dir[0]) > Math.abs(dir[1]) ? [Math.sign(dir[0]), 0] : [0, Math.sign(dir[1])];
    stamp(i, 3);
    grow(i);
  }
  const bb = { x0: 1e30, x1: -1e30, y0: 1e30, y1: -1e30 };
  for (const i of live) {
    const o = info[i];
    bb.x0 = Math.min(bb.x0, o.off[0] + o.box.x0);
    bb.x1 = Math.max(bb.x1, o.off[0] + o.box.x1);
    bb.y0 = Math.min(bb.y0, o.off[1] + o.box.y0);
    bb.y1 = Math.max(bb.y1, o.off[1] + o.box.y1);
  }
  // 옆으로 나란히와 위아래 중 더 크게 보이는 쪽으로 놓는다
  const w = bb.x1 - bb.x0,
    hh = bb.y1 - bb.y0,
    mid = (bb.x0 + bb.x1) / 2,
    midY = (bb.y0 + bb.y1) / 2,
    gap = diag * 0.07 + clamp((aspect * hh - w * 2 - diag * 0.07) * 0.6, 0, (hh * 96) / Math.max(300, px)) * (px ? 1 : 0),
    gapY = Math.max(diag * 0.15, px > 200 ? (hh * 2 * 66) / (px - 66) : 0),
    zs = Math.min(aspect / (w * 2 + gap), 1 / hh),
    zv = Math.min(aspect / w, 1 / (hh * 2 + gapY)),
    col = zv > zs * 1.18,
    tiles = [],
    sx = col ? 0 : (w + gap) / 2,
    sy = col ? (hh + gapY) / 2 : 0;
  for (const f of ['front', 'back'])
    for (const i of live) {
      const o = info[i],
        fr = f === 'front',
        R = mulR(mulR(FACES[f].R, o.Q), RA),
        b = fr ? o.box : { ...o.box, x0: -o.box.x1, x1: -o.box.x0 },
        t = new Tile(i, R, S[i].c0, null, f),
        g = fr ? -1 : 1;
      t.box = { hw: Math.max(-b.x0, b.x1), hh: Math.max(-b.y0, b.y1), ...b };
      t.zr = b.zr;
      const x = o.off[0] - mid;
      t.ox = (fr ? x : -x) + g * sx;
      t.oy = o.off[1] - midY - g * sy;
      t.g = { x: g * sx, y: -g * sy };
      t.oz0 = (S[i].c[2] - mid0[2]) * (fr ? 1 : -1);
      t.s = st.S[i];
      t.link = {
        n: i === root ? -1 : order.indexOf(i),
        p: i === root ? -1 : par[i],
        dir: i === root ? null : o.dir[0] && !fr ? [-o.dir[0], 0] : o.dir,
      };
      tiles.push(t);
    }
  const name = turned ? ['왼쪽 모습', '오른쪽 모습'] : ['앞모습', '뒷모습'],
    top = hh / 2,
    rx = tor >= 0 ? info[root].off[0] - mid : 0; // 글자는 몸통 위에
  return {
    tiles,
    col,
    b: { x0: -w / 2 - sx, x1: w / 2 + sx, y0: -top - sy, y1: top + sy },
    heads: [
      { x: -sx + rx, y: top + sy, name: name[0] },
      { x: sx - rx, y: top - sy, name: name[1] },
    ],
  };
}

// 한 부위 자세히: 상자 전개도처럼 여섯 방향
export function layoutPart(M, st, i, aspect = 1, px = 700) {
  // 십자로 펼치거나, 자리가 좁고 길면 두세 칸씩 놓아 더 크게 보인다. px: 그릴 자리의 높이
  const s = st.S[i],
    pad = M.grid.h * 0.8,
    c = s.c,
    B = {};
  for (const f in FACES) B[f] = boxOf(M, s, FACES[f].R, c, pad);
  const W = f => B[f].x1 - B[f].x0,
    H = f => B[f].y1 - B[f].y0,
    big = Math.max(W('front'), H('front'), W('left')),
    g = M.bb.diag * 0.012 + big * 0.05,
    sum = a => a.reduce((p, q) => p + q, 0);
  const put = (f, x, y) => {
    const b = B[f],
      t = new Tile(i, FACES[f].R, c, null, f);
    t.box = { hw: Math.max(-b.x0, b.x1), hh: Math.max(-b.y0, b.y1), ...b };
    t.zr = b.zr;
    t.ox = x - b.x0;
    t.oy = y - b.y1;
    return t;
  }; // (x, y): 왼쪽 위
  const plan = lab => {
    // 줄마다 세로 가운데, 칸마다 가로 가운데를 맞춘다
    const all = [
      [
        [, 'top'],
        ['right', 'front', 'left', 'back'],
        [, 'bottom'],
      ],
      [
        ['front', 'back'],
        ['right', 'left'],
        ['top', 'bottom'],
      ],
      [
        ['front', 'back', 'right'],
        ['left', 'top', 'bottom'],
      ],
    ].map((rows, n) => {
      const cols = Math.max(...rows.map(r => r.length)),
        cw = Array.from({ length: cols }, (_, c) => Math.max(0, ...rows.map(r => (r[c] ? W(r[c]) : 0)))),
        rh = rows.map(r => Math.max(...r.filter(Boolean).map(H))),
        gx = n ? g * 1.6 : g,
        w = sum(cw) + gx * (cols - 1),
        h = sum(rh) + (g + lab) * (rows.length - 1) + lab;
      const k = Math.min(aspect / w, 1 / h);
      return { rows, cw, rh, gx, w, h, k, like: n ? k : k * 1.15 };
    });
    return all.reduce((a, b) => (b.like > a.like ? b : a));
  };
  let lab = big * 0.075,
    q = plan(lab);
  for (let n = 0; n < 3; n++) q = plan((lab = Math.max(big * 0.075, 27 / (q.k * px) - g))); // 작게 보일 때도 이름이 윗그림에 닿지 않게
  const tiles = [];
  let y = 0;
  q.rows.forEach((r, a) => {
    let x = 0;
    q.cw.forEach((cw, n) => {
      const f = r[n];
      if (f) tiles.push(put(f, x + (cw - W(f)) / 2, y - (q.rh[a] - H(f)) / 2));
      x += cw + q.gx;
    });
    y -= q.rh[a] + g + lab;
  });
  return { tiles, b: { x0: 0, x1: q.w, y0: lab - q.h, y1: lab }, heads: [], lab };
}

// 한 부위만 돌려 볼 때: 앞과 뒤 두 칸
export function layoutSpin(M, st, i, aspect = 1) {
  const s = st.S[i],
    pad = M.grid.h * 0.8,
    B = f => boxOf(M, s, FACES[f].R, s.c, pad),
    f = B('front'),
    l = B('left'),
    hw = Math.hypot(Math.max(-f.x0, f.x1), Math.max(-l.x0, l.x1)),
    hh = Math.hypot(hw, Math.max(-f.y0, f.y1)) * 1.02,
    gap = hw * 0.14,
    col = Math.min(aspect / (hw * 2), 1 / (hh * 4 + gap)) > Math.min(aspect / (hw * 4 + gap), 1 / (hh * 2)) * 1.18,
    dx = col ? 0 : hw + gap / 2,
    dy = col ? hh + gap / 2 : 0;
  const tiles = ['front', 'back'].map((k, j) => {
    const t = new Tile(i, FACES[k].R, s.c, null, k),
      g = j ? 1 : -1;
    t.ox = g * dx;
    t.oy = -g * dy;
    t.g = { x: t.ox, y: t.oy };
    t.oz0 = 0;
    t.s = s;
    return t;
  });
  return {
    tiles,
    col,
    b: { x0: -hw - dx, x1: hw + dx, y0: -hh - dy, y1: hh + dy },
    heads: [
      { x: -dx, y: hh + dy, name: '앞모습' },
      { x: dx, y: hh - dy, name: '뒷모습' },
    ],
  };
}
// UV 도면: 텍스처 그림마다 한 칸
export function layoutUV(texs) {
  const n = texs.length,
    cols = Math.ceil(Math.sqrt(n)),
    tiles = [],
    g = 0.08;
  let y = 0,
    W = 0;
  for (let i = 0; i < n; i += cols) {
    let x = 0;
    for (const tex of texs.slice(i, i + cols)) {
      const t = new Tile(-1, ID3, [0, 0, 0], null, 'uv');
      t.tex = tex;
      t.aw = clamp(tex.w / tex.h || 1, 0.25, 4);
      t.ox = x;
      t.oy = y - 1;
      t.box = { x0: 0, x1: t.aw, y0: 0, y1: 1, hw: t.aw, hh: 1 };
      x += t.aw + g;
      tiles.push(t);
    }
    W = Math.max(W, x - g);
    y -= 1 + (n > 1 ? g * 1.6 : 0);
  }
  return { tiles, b: { x0: 0, x1: W, y0: tiles[n - 1].oy, y1: n > 1 ? 0.04 : 0 }, heads: null };
}
export const safe = s =>
  s
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    .trim()
    .slice(0, 80) || '모델';
export function texTargets(M) {
  // 바탕 텍스처마다 하나
  const m = new Map();
  M.mats.forEach((q, i) => {
    const k = q.map;
    if (!m.has(k)) m.set(k, { image: k, mats: new Set(), w: 2048, h: 2048, name: '' });
    m.get(k).mats.add(i);
  });
  if (M.prims.some(p => p.material < 0)) {
    if (!m.has(-1)) m.set(-1, { image: -1, mats: new Set(), w: 2048, h: 2048, name: '' });
    m.get(-1).mats.add(-1);
  }
  const o = [...m.values()],
    used = new Set();
  for (const t of o) {
    const im = t.image >= 0 ? M.images[t.image] : null;
    if (im && im.w) {
      t.w = im.w;
      t.h = im.h;
    }
    let nm = safe((im && im.name) || (t.image >= 0 ? '텍스처' + (t.image + 1) : '색만_있는_재질')).replace(/\.(png|jpe?g|webp)$/i, ''),
      b = nm,
      i = 2;
    while (used.has(nm)) nm = b + '_' + i++;
    used.add(nm);
    t.name = nm;
  }
  return o;
}

// 부위 이름을 둘 자리. 실제로 그려진 픽셀(면 번호 그림)을 보고 빈자리를 찾는다. tiles[i].lw = 글자 너비
export function spotNames(sh, ids, dpr, topH = 40, half = 11, pins = [], { keep, bot = 40, own, moved = false } = {}) {
  // own(X, Y): 하늘색 자리까지 넣은 조각 번호 + 1. 돌려주는 값: [x, y, 끝]. 이름이 그 조각에서 떨어지거나 다른 조각에 더 가까우면 끝까지 선을 긋는다
  const cells = sh.tiles.map(() => []),
    split =
      !sh.heads || sh.heads.length < 2
        ? null
        : sh.col
          ? ['y', sh.h / 2 - (sh.heads[1].y - sh.cy) * sh.z - 42]
          : ['x', sh.w / 2 - sh.cx * sh.z];
  const x = v => sh.w / 2 + (v - sh.cx) * sh.z,
    y = v => sh.h / 2 - (v - sh.cy) * sh.z,
    W = Math.round(sh.w * dpr),
    HH = Math.round(sh.h * dpr),
    q = 6,
    cw = Math.ceil(sh.w / q),
    ch = Math.ceil(sh.h / q),
    g = new Int32Array(cw * ch).fill(-1),
    used = [],
    out = [],
    boxes = sh.tiles.map(t => [x(t.ox + t.box.x0), y(t.oy + t.box.y1), x(t.ox + t.box.x1), y(t.oy + t.box.y0)]);
  for (let j = 0; j < ch; j++)
    for (let i = 0; i < cw; i++) {
      const X = Math.min(W - 1, Math.round((i + 0.5) * q * dpr)),
        Y = Math.min(HH - 1, Math.round((j + 0.5) * q * dpr)),
        id = ids[(HH - 1 - Y) * W + X],
        v = id ? (id >>> 25) + 1 : own ? own(((i + 0.5) * q - sh.w / 2) / sh.z + sh.cx, (sh.h / 2 - (j + 0.5) * q) / sh.z + sh.cy) : 0;
      if (v) {
        g[j * cw + i] = v - 1;
        cells[v - 1]?.push((i + 0.5) * q, (j + 0.5) * q);
      }
    }
  const rim = cells.map((l, k) => {
    const o = [];
    for (let i = 0; i < l.length; i += 2) {
      const a = (l[i] / q) | 0,
        b = (l[i + 1] / q) | 0;
      if (
        !a ||
        !b ||
        a === cw - 1 ||
        b === ch - 1 ||
        g[b * cw + a - 1] !== k ||
        g[b * cw + a + 1] !== k ||
        g[(b - 1) * cw + a] !== k ||
        g[(b + 1) * cw + a] !== k
      )
        o.push(l[i], l[i + 1]);
    }
    return o;
  }); // 조각의 가장자리만
  for (const h of sh.heads) {
    const hy = sh.headY ? sh.headY(h) : y(h.y) - half * 2.2;
    const hx = sh.headX ? sh.headX(h) : x(h.x);
    used.push([hx - half * 3, hy - half * 1.1, hx + half * 3, hy + half * 1.1]);
  }
  sh.tiles.forEach((t, me) => {
    const hw = t.lw / 2 + 2,
      b = [x(t.ox + t.box.x0), y(t.oy + t.box.y1), x(t.ox + t.box.x1), y(t.oy + t.box.y0)],
      v = [Math.max(b[0], 0), Math.max(b[1], topH), Math.min(b[2], sh.w), Math.min(b[3], sh.h - bot)];
    const seen = v[0] < v[2] && v[1] < v[3];
    if (seen) for (let i = 0; i < 4; i++) b[i] = v[i];
    /* 화면에 보이는 만큼만 보고 자리를 잡는다 */ const cx = (b[0] + b[2]) / 2,
      cy = (b[1] + b[3]) / 2,
      head = sh.heads[t.label === 'front' ? 0 : 1],
      out1 = cx < x(head.x) - 2 ? -1 : 1,
      st = Math.max(1, (b[2] - b[0] + hw * 2 + 40) / 360);
    let best = null,
      bs = 1e9;
    const list = [],
      WIDE = 30,
      over = (px, py) => pins.some(u => px + hw > u[0] && px - hw < u[2] && py + half > u[1] && py - half < u[3]);
    if (keep && keep[me] && !over(...keep[me])) {
      best = keep[me];
      bs = -1;
    }
    if (bs > 0)
      for (let dy = b[1] - b[3] - 60; dy <= b[3] - b[1] + 60; dy += 7)
        for (let s = 0; s < 60; s++) {
          const px = cx + (s % 2 ? 1 : -1) * Math.ceil(s / 2) * 6 * st,
            py = cy + dy / 2;
          if (px - hw < 4 || px + hw > sh.w - 4 || py < topH + 20 || py > sh.h - bot) continue;
          const gx = Math.max(0, px - b[2], b[0] - px),
            gy = Math.max(0, py - b[3], b[1] - py);
          let c =
            Math.hypot(Math.max(0, gx - hw), Math.max(0, gy - half)) +
            (gx > hw ? 2 + Math.abs(py - cy) * 0.4 : 3 + Math.abs(px - cx) * 0.25) +
            ((px - cx) * out1 < 0 ? 14 : 0);
          if (
            split &&
            (split[0] === 'x'
              ? cx < split[1]
                ? px + hw > split[1] - 4
                : px - hw < split[1] + 4
              : cy < split[1]
                ? py + half > split[1]
                : py - half < split[1])
          )
            c += 90;
          for (const u of boxes) if (u !== boxes[me] && px > u[0] && px < u[2] && py > u[1] && py < u[3]) c += 16;
          if (c >= bs + WIDE) continue;
          for (let j = Math.floor((py - half) / q); j <= (py + half) / q && c < bs + WIDE; j++)
            for (let i = Math.floor((px - hw - 3) / q); i <= (px + hw + 3) / q; i++) {
              const v = i < 0 || j < 0 || i >= cw || j >= ch ? -1 : g[j * cw + i];
              if (v >= 0) c += v === me ? 10 : 60;
            }
          for (const j of [Math.floor((py - half) / q) - 1, Math.floor((py + half) / q) + 1])
            for (let i = Math.floor((px - hw) / q); i <= (px + hw) / q && c < bs + WIDE; i++) {
              const v = i < 0 || j < 0 || i >= cw || j >= ch ? -1 : g[j * cw + i];
              if (v >= 0 && v !== me) c += 2.5;
            } // 다른 부위에 바짝 붙으면 그 부위 이름으로 읽힌다
          for (const u of used) if (px + hw > u[0] && px - hw < u[2] && py + half > u[1] && py - half < u[3]) c += 400;
          for (const u of pins) if (px + hw > u[0] && px - hw < u[2] && py + half > u[1] && py - half < u[3]) c += u[4] || 200;
          if (c < bs + WIDE) list.push([c, px, py]);
          if (c < bs) {
            bs = c;
            best = [px, py];
          }
        }
    if (bs > 0 && list.length) {
      let v = 1e9;
      for (const [c, px, py] of list.sort((a, b) => a[0] - b[0]).slice(0, 80)) {
        if (c >= v) break;
        const near = l => {
          let d = 1e9;
          for (let k = 0; k < l.length; k += 2) {
            const x = Math.max(0, Math.abs(l[k] - px) - hw),
              y = Math.max(0, Math.abs(l[k + 1] - py) - half),
              r = x * x + y * y;
            if (r < d) d = r;
          }
          return Math.sqrt(d);
        };
        const mine = near(rim[me]);
        let other = 1e9;
        rim.forEach((l, i) => {
          if (i !== me && sh.tiles[i].part !== t.part) other = Math.min(other, near(l));
        });
        const e = c + Math.max(0, mine + 10 - other) * 1.6;
        if (e < v) {
          v = e;
          best = [px, py];
        }
      }
    } // 다른 부위가 제 부위만큼 가까운 자리는 피한다
    if (!best) best = [cx, b[1] - 12];
    const far = (x, y) => Math.hypot(Math.max(0, Math.abs(x - best[0]) - hw), Math.max(0, Math.abs(y - best[1]) - half));
    let dm = 1e9,
      tm = 1e9,
      other = 1e9,
      tip = null;
    rim.forEach((l, i) => {
      for (let k = 0; k < l.length; k += 2) {
        const d = far(l[k], l[k + 1]);
        if (i === me) {
          const m = d + Math.hypot(l[k] - best[0], l[k + 1] - best[1]) * 0.12;
          if (m < tm) {
            tm = m;
            tip = [l[k], l[k + 1]];
          }
          dm = Math.min(dm, d);
        } else if (d < other) other = d;
      }
    });
    best = [
      best[0],
      best[1],
      cells[me].length < 8 ? null : tip && (dm > 16 || (dm > 4 && dm > other - 3) || (dm > 4 && other < 16 && dm > other - 6)) ? tip : null,
      cells[me].length < 8,
      (p => (p < 0.7 && (dm > 90 || (dm > 30 && other < dm - 12))) || (moved && dm > 90 && other < dm - 12))(
        (seen ? (b[2] - b[0]) * (b[3] - b[1]) : 0) / ((boxes[me][2] - boxes[me][0]) * (boxes[me][3] - boxes[me][1]) || 1),
      ),
    ];
    /* 끝만 조금 보이는 조각의 이름이 다른 부위 곁에 놓일 바에는 감춘다. 키우거나 민 화면(moved)에서는 단추에 가려진 조각도 그렇다 */ if (
      !best[4]
    )
      used.push([best[0] - hw, best[1] - half, best[0] + hw, best[1] + half]);
    out.push(best);
  });
  return out;
}
export function nameLine(g, x, y, hw, half, tip, k = 1) {
  // 이름표에서 그 조각까지
  const a = [clamp(tip[0], x - hw, x + hw), clamp(tip[1], y - half, y + half)];
  g.save();
  g.lineCap = 'round';
  for (const [w, c] of [
    [4 * k, '#ffffffd0'],
    [1.3 * k, '#6b7689'],
  ]) {
    g.lineWidth = w;
    g.strokeStyle = c;
    g.beginPath();
    g.moveTo(...a);
    g.lineTo(...tip);
    g.stroke();
  }
  g.fillStyle = '#6b7689';
  g.beginPath();
  g.arc(tip[0], tip[1], 2.4 * k, 0, 7);
  g.fill();
  g.restore();
}
