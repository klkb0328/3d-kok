// 펼친 그림의 빈자리 가려내기. 부위를 떼어 낸 자리(하늘색)와 모델에 정말로 뚫린 구멍(회색)을 나눈다
import { Sheet, add, dot, sub } from './view.js';
export const CUT = [175, 207, 241],
  HOLE = [122, 133, 153];
const BIG = 1000,
  RAYS = 3000,
  SPECK = 40; // 재는 그림의 긴 변(픽셀), 종류마다 쏘는 광선 수, 이보다 작은 회색 점은 버린다
export function cutMap(R, T, tiles, md, hide = true) {
  const D = md.bb.diag,
    b = { x0: 1e30, x1: -1e30, y0: 1e30, y1: -1e30 };
  for (const t of tiles) {
    const o = t.box;
    b.x0 = Math.min(b.x0, t.ox + o.x0);
    b.x1 = Math.max(b.x1, t.ox + o.x1);
    b.y0 = Math.min(b.y0, t.oy + o.y0);
    b.y1 = Math.max(b.y1, t.oy + o.y1);
  }
  const s = new Sheet(),
    dx = b.x1 - b.x0,
    dy = b.y1 - b.y0;
  if (!(dx > 0 && dy > 0)) return null;
  s.w = Math.max(64, Math.round(BIG * Math.min(1, dx / dy)));
  s.h = Math.max(64, Math.round(BIG * Math.min(1, dy / dx)));
  s.tiles = tiles;
  s.fit(b, 5);
  const w = s.w,
    h = s.h,
    N = w * h,
    keep = [R.anyHide, md.hidden],
    hid = hide ? md.hidden : 0;
  let base = null;
  if (hid) {
    R.anyHide = false;
    R.ensure(T, w, h, 0);
    R.ids(T, s.views(), false, true);
    base = R.readIDs(T).slice();
  }
  /* 숨기기 전 그림. 좁은 홈은 이것으로 정한다. 숨긴 뒤로 재면 남은 것들 사이에 네모난 하늘색이 생긴다 */ R.anyHide = hide && keep[0];
  R.ensure(T, w, h, 0);
  R.ids(T, s.views(), false, true);
  const solid = R.readIDs(T),
    front = R.readIDs(T, 1);
  let solid2 = null,
    front2;
  for (const t of tiles) t.wall = false;
  if (!hid) {
    R.ids(T, s.views(), false, 2);
    solid2 = R.readIDs(T);
    front2 = R.readIDs(T, 1);
  }
  R.anyHide = keep[0]; // solid: 보이는 면(하늘색으로 보이는 안쪽 면까지), front: 겉면이면 1
  const out = new Uint8Array(N),
    own = new Uint8Array(N),
    q = new Int32Array(N);
  let e = 0;
  const step = (i, fn) => {
    const x = i % w;
    if (x) fn(i - 1);
    if (x < w - 1) fn(i + 1);
    if (i >= w) fn(i - w);
    if (i < N - w) fn(i + w);
  };
  const rayAt = (i, t) => {
      const ray = s.ray((i % w) + 0.5, h - ((i / w) | 0) - 0.5, t);
      ray.o = add(ray.o, t.R[2], D * 3);
      return ray;
    },
    z = (t, P) => dot(t.R[2], sub(P, t.c)),
    top = (t, ray) => {
      md.hidden = 0;
      const f = md.cast(ray.o, ray.d);
      md.hidden = hid;
      return f < 0 ? -Infinity : z(t, md.hitFace(f, ray).P);
    }; // top: 온 모델에서 맨 앞에 보이는 겉면의 깊이
  const blocks = (n, fn) => {
    const g = Math.max(1, Math.ceil(Math.sqrt(n / RAYS))),
      memo = new Map();
    return i => {
      const x = i % w,
        c = Math.floor(x / g) + 4096 * Math.floor((i - x) / w / g);
      let v = memo.get(c);
      if (v === undefined) memo.set(c, (v = fn(i)));
      return v;
    };
  };
  // 0. 떼어 낸 자리로 들여다보이는 안쪽 벽 너머에 겉면이 또 있으면 벽에 가려져야 맞다. 뒤집힌 면이 많은 부위는 벽이 아니라 겉이므로 그대로 둔다
  if (solid2) {
    const l = tiles.map(() => []);
    for (let i = 0; i < N; i++) if (solid2[i] && front[i] && !front2[i]) l[solid2[i] >>> 25].push(i);
    l.forEach((m, k) => {
      if (m.length < 4) return;
      const t = tiles[k];
      let yes = 0,
        all = 0;
      for (let j = 0; j < m.length; j += Math.ceil(m.length / 300)) {
        const ray = rayAt(m[j], t);
        all++;
        if (top(t, ray) > z(t, md.hitFace((solid2[m[j]] & 33554431) - 1, ray).P) + D * 1e-4) yes++;
      }
      t.wall = yes > all * 0.7;
    });
    for (let i = 0; i < N; i++)
      if (solid2[i] && tiles[solid2[i] >>> 25].wall) {
        solid[i] = solid2[i];
        front[i] = front2[i];
      }
  }
  // 1. 안쪽 면이 보이는데 온 모델에서도 덮는 것이 없으면 정말로 뚫린 구멍
  let n = 0;
  for (let i = 0; i < N; i++) if (solid[i] && !front[i]) n++;
  if (n) {
    const f = blocks(n, i => {
      const t = tiles[solid[i] >>> 25],
        ray = rayAt(i, t);
      return top(t, ray) > z(t, md.hitFace((solid[i] & 33554431) - 1, ray).P) + D * 1e-4 ? 0 : 2;
    });
    for (let i = 0; i < N; i++) if (solid[i] && !front[i]) out[i] = f(i);
  }
  const seen = new Uint8Array(N),
    gray = [];
  for (let i0 = 0; i0 < N; i0++)
    if (out[i0] === 2 && !seen[i0]) {
      e = 0;
      seen[i0] = 1;
      q[e++] = i0;
      for (let k = 0; k < e; k++)
        step(q[k], i => {
          if (out[i] === 2 && !seen[i]) {
            seen[i] = 1;
            q[e++] = i;
          }
        });
      gray.push(Int32Array.from(q.subarray(0, e)));
    }
  if (gray.length) {
    // 작은 회색 점은 대개 잰 오차라 버린다. 다른 쪽 그림에서 크게 보이는 구멍과 같은 자리면 남긴다
    const rim = l => {
        const o = [];
        for (let k = 0; k < l.length && o.length < 60; k += Math.ceil(l.length / 400))
          step(l[k], i => {
            if (solid[i] && front[i] && o.length < 60) {
              const t = tiles[solid[i] >>> 25];
              o.push([t.part, md.hitFace((solid[i] & 33554431) - 1, rayAt(i, t)).P]);
            }
          });
        return o;
      },
      big = gray.filter(l => l.length >= SPECK).flatMap(rim),
      near = l =>
        big.length > 0 &&
        l.length >= 4 &&
        rim(l).some(([p, P]) => big.some(([r, Q]) => r === p && Math.hypot(P[0] - Q[0], P[1] - Q[1], P[2] - Q[2]) < D * 0.012));
    for (const l of gray) if (l.length < SPECK && !near(l)) for (const i of l) out[i] = 0;
  }
  // 2. 비어 보이지만 온 모델에서는 다른 부위가 덮고 있던 자리. 그림에 둘러싸인 곳과, 바깥으로 살짝 트인 좁은 홈만 본다
  seen.fill(0);
  e = 0;
  const put = i => {
    if (!seen[i] && !solid[i]) {
      seen[i] = 1;
      q[e++] = i;
    }
  };
  for (let x = 0; x < w; x++) {
    put(x);
    put(N - 1 - x);
  }
  for (let y = 0; y < h; y++) {
    put(y * w);
    put(y * w + w - 1);
  }
  for (let k = 0; k < e; k++) step(q[k], put);
  const full = solid,
    slit = new Uint8Array(N),
    lim = tiles.map(t => Math.min(t.box.x1 - t.box.x0, t.box.y1 - t.box.y0) * s.z * 0.2),
    scan = (a, c, da, dc) => {
      const solid = base || full;
      for (let k = 0; k < a; k++) {
        let last = -1,
          at = -1;
        for (let m = 0; m < c; m++) {
          const i = k * da + m * dc;
          if (!solid[i]) continue;
          const t = solid[i] >>> 25;
          if (t === last && m - at > 1 && m - at <= lim[t] + 1) for (let j = at + 1; j < m; j++) slit[k * da + j * dc] = 1;
          last = t;
          at = m;
        }
      }
    };
  scan(h, w, w, 1);
  scan(w, h, 1, w);
  for (let i = 0; i < N; i++)
    if (slit[i] && seen[i] && !solid[i]) seen[i] = 0;
    else slit[i] = 0;
  for (let i0 = 0; i0 < N; i0++) {
    if (seen[i0] || solid[i0]) continue;
    e = 0;
    put(i0);
    const open = slit[i0],
      rim = new Map();
    for (let k = 0; k < e; k++)
      step(q[k], i => {
        if (solid[i]) {
          const t = solid[i] >>> 25;
          let l = rim.get(t);
          if (!l) rim.set(t, (l = []));
          l.push(i);
        } else put(i);
      });
    let l = [],
      ti = -1;
    for (const [t, m] of rim)
      if (m.length > l.length) {
        l = m;
        ti = t;
      }
    const t = tiles[ti];
    if (!t) continue;
    let lo = Infinity,
      hi = -Infinity;
    for (let k = 0; k < l.length; k += Math.ceil(l.length / 40)) {
      const v = z(t, md.hitFace((solid[l[k]] & 33554431) - 1, rayAt(l[k], t)).P);
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    lo -= D * 0.02;
    hi = open && l.filter(i => front[i]).length > l.length / 2 ? hi + D * 0.08 : Infinity;
    const f = blocks(e, i => {
      const a = top(t, rayAt(i, t));
      return a > lo && a < hi ? 1 : 0;
    });
    let yes = 0;
    for (let k = 0; k < e; k++) yes += out[q[k]] = f(q[k]);
    if (open && yes) for (let k = 0; k < e; k++) out[q[k]] = yes > e / 2 ? 1 : 0;
    for (let k = 0; k < e; k++) if (out[q[k]]) own[q[k]] = ti + 1; // 트인 홈은 통째로 정한다. 줄무늬처럼 끊기지 않게
  }
  md.hidden = keep[1];
  const c = [0, 0, 0];
  for (let i = 0; i < N; i++) {
    c[out[i]]++;
    if (solid[i]) own[i] = (solid[i] >>> 25) + 1;
  }
  const m = { w, h, cx: s.cx, cy: s.cy, z: s.z, n: c, cls: null, own }; // own: 그 점에 그려진 조각 번호 + 1 (하늘색 자리도) if (!c[1] && !c[2]) return m;
  const px = new Uint8Array(N * 4);
  for (let i = 0; i < N; i++) {
    let v = out[i];
    if (!v && solid[i]) {
      const x = i % w;
      for (let a = -2; a <= 2 && !v; a++)
        for (let d = -2; d <= 2 && !v; d++) {
          const j = i + a * w + d;
          if (x + d >= 0 && x + d < w && j >= 0 && j < N && out[j] && (front[i] || out[j] === 1)) v = out[j];
        }
    }
    if (v) {
      const o = ((h - 1 - ((i / w) | 0)) * w + (i % w)) * 4;
      px.set(v === 1 ? CUT : HOLE, o);
      px[o + 3] = 255;
    }
  } // 모델 가장자리 밑까지 조금 넓혀 틈이 안 보이게
  m.cls = out;
  m.px = px;
  return m;
}
const at = (m, l, X, Y) => {
  if (!m || !l) return 0;
  const x = Math.floor((X - m.cx) * m.z + m.w / 2),
    y = Math.floor((Y - m.cy) * m.z + m.h / 2);
  return x < 0 || y < 0 || x >= m.w || y >= m.h ? 0 : l[y * m.w + x];
};
export const cutAt = (m, X, Y) => at(m, m && m.cls, X, Y),
  ownAt = (m, X, Y) => at(m, m && m.own, X, Y);
export const cutRect = (m, s) => {
  const a = (2 * s.z) / s.w,
    b = (2 * s.z) / s.h;
  return [(m.w / m.z) * a, (m.h / m.z) * b, (m.cx - m.w / 2 / m.z - s.cx) * a, (m.cy - m.h / 2 / m.z - s.cy) * b];
};
