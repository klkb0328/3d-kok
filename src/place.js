// 자리를 말로 적기. 화면과 클로드용 검수가 함께 쓰므로 화면 요소는 쓰지 않는다
import { dot, sub, add, mul, norm, cross, len, clamp } from './view.js';

export function sideName(n) {
  if (Math.abs(n[1]) > 0.86) return n[1] > 0 ? '윗면' : '아랫면';
  const a = [
    [n[2], '앞쪽'],
    [-n[2], '뒤쪽'],
    [n[0], '왼쪽'],
    [-n[0], '오른쪽'],
  ].sort((x, y) => y[0] - x[0]);
  return a[0][1];
} // 비스듬한 면은 어느 옆을 보는지로 말한다. '등 쪽 가방끈'이 '위쪽'이 되지 않게
export function sideOf(p, n) {
  const s = sideName(n),
    m = /^(arm|leg|fore|hind)(L|R)$/.exec(p.role || '');
  return !m || !/^(왼|오른)쪽$/.test(s) ? s : (s === '왼쪽') === (m[2] === 'L') ? '바깥쪽' : '안쪽';
} // "오른팔 왼쪽"은 헷갈린다
const whole = (md, fn) => {
  const k = md.hidden;
  md.hidden = 0;
  try {
    return fn();
  } finally {
    md.hidden = k;
  }
}; // 앞을 숨긴 채 찍어도 자리 이름은 숨기기 전 모델로 정한다
const pits = new WeakMap();
export function inPit(md, it, parts) {
  // 소매 속이나 귓속처럼 움푹 들어간 자리인가. 둘레의 반 넘는 방향이 제 부위에 막혀 있으면 그렇다
  if (it.kind !== 'point' || manyThings({ parts })) return false;
  const o = pits.get(it),
    key = it.face + ':' + it.part + ':' + it.P[0];
  if (o && o.key === key) return o.v;
  let k = 0;
  const l = dirsFor(it.n),
    p = add(it.P, it.n, md.M.bb.diag * 1e-4);
  whole(md, () => {
    for (const d of l) if (md.cast(p, d, { part: it.part, any: true, far: md.M.bb.diag * 0.5 }) >= 0) k++;
  });
  const v = k > l.length * 0.55;
  pits.set(it, { key, v });
  return v;
}
const deeps = new WeakMap();
export function inside(md, it, parts) {
  // 기둥 속의 숨은 조각처럼 제 부위에 둘러싸여 밖 어디서도 안 보이는 자리인가. 뒷면도 막는 것으로 센다. 벽이 가까울 때만 그렇다. 사방이 막힌 방의 바닥은 '속'이 아니다
  const o = deeps.get(it),
    key = it.face + ':' + it.part + ':' + it.P[0];
  if (o && o.key === key && o.at === md.facePart) return o.v;
  const D = md.M.bb.diag,
    p = add(it.P, it.n, D * 1e-4),
    l = dirsFor(it.n);
  let v = false;
  whole(md, () => {
    if (l.some(d => md.cast(p, d, { any: true, back: true, far: D * 3 }) < 0)) return;
    let k = 0;
    for (const d of l) if (md.cast(p, d, { part: it.part, any: true, back: true, far: D * 0.22 }) >= 0) k++;
    v = k > l.length * 0.55;
  });
  deeps.set(it, { key, at: md.facePart, v });
  return v;
}
// 자리 이름은 면이 바라보는 쪽이 아니라 그 자리가 부위의 어디에 있는지로 정한다. 오른쪽 귀의 안쪽 면은 왼쪽을 보지만 자리는 오른쪽이다
const mids = new WeakMap(),
  sides = new WeakMap(),
  BINS = 1024;
function midOf(md, i) {
  // 부위의 가운데와 크기. 좌우의 가운데는 한쪽에 매단 가방에 끌려가지 않게 넓이로 반을 가르는 자리, 앞뒤의 가운데는 앞 끝과 뒤 끝의 사이
  let l = mids.get(md.facePart);
  if (!l) {
    l = [];
    const P = md.pos,
      L = md.label,
      A = md.areas();
    for (let w = 0; w < md.nW; w++) {
      const o = (l[L[w]] ||= { lo: [1e30, 1e30], hi: [-1e30, -1e30], h: new Float64Array(BINS), a: 0 });
      for (let k = 0; k < 2; k++) {
        const v = P[w * 3 + k * 2];
        if (v < o.lo[k]) o.lo[k] = v;
        if (v > o.hi[k]) o.hi[k] = v;
      }
    }
    for (let w = 0; w < md.nW; w++) {
      const o = l[L[w]];
      o.a += A[w];
      o.h[Math.min(BINS - 1, Math.floor(((P[w * 3] - o.lo[0]) / (o.hi[0] - o.lo[0] || 1)) * BINS))] += A[w];
    }
    for (const o of l)
      if (o) {
        let s = 0,
          b = 0;
        while (b < BINS - 1 && s + o.h[b] < o.a / 2) s += o.h[b++];
        o.c = [o.lo[0] + ((b + 0.5) / BINS) * (o.hi[0] - o.lo[0]), (o.lo[1] + o.hi[1]) / 2];
        o.h = null;
      }
    mids.set(md.facePart, l);
  }
  return l[i];
}
const share = (o, k, v) => clamp((v - o.c[k]) / ((v > o.c[k] ? o.hi[k] - o.c[k] : o.c[k] - o.lo[k]) || 1), -1, 1); // 가운데 0, 끝 1. k: 0이면 좌우, 1이면 앞뒤
function around(md, it, i) {
  // 둘레가 두루 바라보는 쪽. 혹의 앞을 찍든 뒤를 찍든 혹이 붙은 쪽이 나온다
  const R = md.M.bb.diag * 0.05,
    P = md.pos,
    N = md.nrm,
    A = md.areas(),
    n = it.n;
  let s = [0, 0, 0];
  md.near(it.P, R, w => {
    if (md.label[w] !== i) return;
    const q = w * 3,
      d = ((P[q] - it.P[0]) ** 2 + (P[q + 1] - it.P[1]) ** 2 + (P[q + 2] - it.P[2]) ** 2) / (R * R);
    if (d >= 1 || N[q] * n[0] + N[q + 1] * n[1] + N[q + 2] * n[2] < -0.15) return;
    const k = A[w] * (1 - d);
    s = [s[0] + N[q] * k, s[1] + N[q + 1] * k, s[2] + N[q + 2] * k];
  });
  return len(s) > 1e-20 ? norm(s) : n;
}
const axes = new WeakMap();
function limbOf(md, parts, i) {
  // 팔다리가 뻗은 쪽. 어깨나 골반에서 멀어지는 쪽이 +이고, at은 어깨 끝 0, 손 끝 1
  const r = (parts[i] || {}).role || '',
    arm = /^arm/.test(r),
    leg = /^(leg[LR]|fore|hind)/.test(r),
    X = md.stats,
    st = X && X.S[i],
    N = md.M.nodePos;
  if ((!arm && !leg) || !st) return null;
  let o = axes.get(st);
  if (o) return o;
  let a = st.axis;
  const t = parts.findIndex(p => p.role === 'torso'),
    ref = t >= 0 && X.S[t] ? sub(st.c, X.S[t].c) : [0, -1, 0];
  if (leg) a = [0, -1, 0];
  else if (dot(a, ref) < 0) a = mul(a, -1);
  let lo = 1e30,
    hi = -1e30;
  for (const i of st.nodes) {
    const v = a[0] * N[i * 3] + a[1] * N[i * 3 + 1] + a[2] * N[i * 3 + 2];
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  axes.set(st, (o = { arm, leg, a, at: p => (dot(a, p) - lo) / (hi - lo || 1) }));
  return o;
}
const FACE = { 앞쪽: '앞을', 뒤쪽: '뒤를', 왼쪽: '왼쪽을', 오른쪽: '오른쪽을', 윗면: '위를', 아랫면: '아래를' },
  OPP = { 앞쪽: '뒤쪽', 뒤쪽: '앞쪽', 왼쪽: '오른쪽', 오른쪽: '왼쪽' };
export function sideAt(md, parts, i, it) {
  // side: 자리 이름, look: 이름과 다른 쪽을 보는 면일 때 그쪽
  const area = it.sn && len(it.sn) >= 0.3,
    key = it.face + ':' + i + ':' + it.P.join() + ':' + (area ? it.sn.join() : ''),
    o = sides.get(it);
  if (o && o.key === key && o.at === md.facePart) return o;
  const m = midOf(md, i),
    n = area ? norm(it.sn) : it.n;
  let side = sideName(n),
    look = '',
    inner = false,
    end = '';
  const L = limbOf(md, parts, i);
  if (L && L.arm) {
    const t = dot(n, L.a);
    if (Math.abs(t) > 0.72) end = t < 0 ? '어깨를 보는 면' : L.at((area && it.sc) || it.P) > 0.9 ? '끝' : '손을 보는 면';
  } // 소매 끝의 테두리처럼 팔이 뻗은 쪽을 보는 면은 '바깥쪽'이 아니다
  if (m && !/^(arm|leg|fore|hind)(L|R)$/.test(parts[i].role || '')) {
    const a = area ? n : around(md, it, i),
      p = (area && it.sc) || it.P,
      flat = /면$/.test(side);
    if (!flat || Math.abs(a[1]) < 0.5) side = sideName(Math.hypot(a[0], a[2]) > 0.3 ? [a[0], 0, a[2]] : [n[0], 0, n[2]]);
    const t0 = sideName(n),
      off = p[0] - m.c[0],
      e = md.M.bb.diag;
    if (!area && t0 !== side && /^(왼|오른)쪽$/.test(t0) && off * n[0] < 0 && Math.abs(off) > e * 0.012) {
      const u = [Math.sign(n[0]), 0, 0],
        f = whole(md, () => md.cast(add(p, n, e * 1e-4), u, { far: e * 0.5 }));
      if (f >= 0 && (md.corners(f)[0][0] - m.c[0]) * off < 0) side = t0;
    } // 가는 다리의 안쪽: 맞은편 다리를 마주 본다
    if (/^(왼|오른)쪽$/.test(side)) {
      const s = side === '왼쪽' ? 1 : -1;
      if ((p[0] - m.c[0]) * s < -md.M.bb.diag * 0.012) {
        side = OPP[side];
        inner = true;
      }
    } else if (!/면$/.test(side)) {
      const s = side === '앞쪽' ? 1 : -1,
        z = share(m, 1, p[2]) * s;
      if (z < -0.6 || (z < -0.3 && !whole(md, () => md.open(it, [0, 0, s])))) side = OPP[side];
    }
    if (!inner) {
      const u = { 앞쪽: [0, 0, 1], 뒤쪽: [0, 0, -1], 왼쪽: [1, 0, 0], 오른쪽: [-1, 0, 0], 윗면: [0, 1, 0], 아랫면: [0, -1, 0] }[side];
      if (t0 !== side && dot(n, u) < 0.3) look = t0;
    }
  }
  const q = { key, at: md.facePart, side, look, inner, end };
  sides.set(it, q);
  return q;
}
const PLAIN = { 윗면: '위', 아랫면: '아래' };
export const placeOf = (parts, i, it, md) => {
  // md가 없으면(부위를 고치는 중) 아까 정한 이름을 그대로 쓴다
  if (!parts[i]) return '';
  const o = md ? sideAt(md, parts, i, it) : sides.get(it) || { side: sideName(it.sn && len(it.sn) >= 0.3 ? norm(it.sn) : it.n) },
    r = /^(arm|leg|fore|hind)(L|R)$/.test(parts[i].role || '');
  const s = r ? sideOf(parts[i], it.sn && len(it.sn) >= 0.3 ? norm(it.sn) : it.n) : o.side;
  return (
    parts[i].name +
    ' ' +
    (md && inside(md, it, parts)
      ? '속'
      : md && inPit(md, it, parts)
        ? (r ? '' : (PLAIN[s] || s) + '의 ') + '움푹 들어간 곳'
        : it.sn && len(it.sn) < 0.3
          ? '둘레'
          : r
            ? o.end && !/면$/.test(s)
              ? o.end
              : s
            : s + (o.inner ? ' 안쪽 면' : ''))
  );
};
export const manyThings = S => S.parts.length >= 5 && !S.parts.some(p => p.role); // 방처럼 물체가 여럿 든 파일
export const dirsFor = n => {
  const c = [n],
    u = norm(cross(n, Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])),
    v = cross(n, u);
  for (const r of [0.35, 0.7, 1.05, 1.3])
    for (let a = 0; a < 8; a++)
      c.push(norm(add(add(n, u, Math.tan(r) * Math.cos((a * Math.PI) / 4)), v, Math.tan(r) * Math.sin((a * Math.PI) / 4))));
  return c;
};

export function atVertex(md, w, d) {
  // d: 이쪽을 보는 면을 고른다. 문처럼 안팎이 붙은 곳에서 안쪽 면을 고르지 않게
  const { st, li } = md.adj(),
    { tri, wmap } = md.M;
  let f = li[st[w]];
  if (d) {
    let b = -9;
    for (let k = st[w]; k < st[w + 1]; k++) {
      const c = md.corners(li[k]),
        q = dot(norm(cross(sub(c[1], c[0]), sub(c[2], c[0]))), d);
      if (q > b) {
        b = q;
        f = li[k];
      }
    }
  }
  const bary = [0, 1, 2].map(j => (wmap[tri[f * 3 + j]] === w ? 0.9 : 0.05)),
    c = md.corners(f);
  const P = add(add(mul(c[0], bary[0]), c[1], bary[1]), c[2], bary[2]),
    n = norm(cross(sub(c[1], c[0]), sub(c[2], c[0])));
  return { P, n, bary, face: f, part: md.facePart[f] };
}
export function areaSpot(md, it) {
  // 칠한 곳의 한가운데 자리와 칠한 곳 전체가 보는 쪽(it.sn)
  const { M } = md;
  let c = [0, 0, 0],
    n = 0;
  const P = md.pos;
  for (let w = 0; w < md.nW; w++)
    if (md.slot[w] === it.slot && md.wt[w] > 127) {
      c[0] += P[w * 3];
      c[1] += P[w * 3 + 1];
      c[2] += P[w * 3 + 2];
      n++;
    }
  if (!n) return null;
  c = mul(c, 1 / n);
  const at = [],
    dist = w => (P[w * 3] - c[0]) ** 2 + (P[w * 3 + 1] - c[1]) ** 2 + (P[w * 3 + 2] - c[2]) ** 2;
  let b = -1,
    bd = 1e30;
  for (let w = 0; w < md.nW; w++)
    if (md.slot[w] === it.slot && md.wt[w] > 200) {
      const d = dist(w);
      at.push([d, w]);
      if (d < bd) {
        bd = d;
        b = w;
      }
    }
  if (b < 0)
    for (let w = 0; w < md.nW; w++)
      if (md.slot[w] === it.slot && md.wt[w] > 127) {
        const d = dist(w);
        at.push([d, w]);
        if (d < bd) {
          bd = d;
          b = w;
        }
      }
  if (b < 0) return null;
  const vs = w => atVertex(md, w, M.wany[w] ? it.dir : null);
  const open = g => md.open(g, md.smoothN(g)),
    front = g => !it.dir || (dot(md.smoothN(g), it.dir) > 0.25 && md.open(g, it.dir));
  let h = vs(b);
  if (!open(h) || !front(h)) {
    at.sort((x, y) => x[0] - y[0]);
    const st = Math.max(1, Math.floor(at.length / 400));
    let q = null;
    for (let i = 0; i < at.length; i += i < 60 ? 1 : st) {
      const g = vs(at[i][1]);
      if (!open(g)) continue;
      q ||= g;
      if (front(g)) {
        q = g;
        break;
      }
    }
    if (q) h = q;
  } /* 칠할 때 보던 쪽에서 보이는 자리를 먼저 고른다 */ // 겹옷처럼 한 겹 아래로 들어가지 않게
  const N = md.nrm,
    any = M.wany,
    D = it.dir;
  let sn = [0, 0, 0];
  for (const [, w] of at) {
    const g = any[w] && D && N[w * 3] * D[0] + N[w * 3 + 1] * D[1] + N[w * 3 + 2] * D[2] < 0 ? -1 : 1;
    sn = [sn[0] + g * N[w * 3], sn[1] + g * N[w * 3 + 1], sn[2] + g * N[w * 3 + 2]];
  }
  it.sn = mul(sn, 1 / (at.length || 1));
  it.sc = c; // 칠한 곳 전체가 보는 쪽
  return h;
}

// 어느 쪽에서 볼 때 그 자리를 앞에서 가리는 것 찾기. u: 자리에서 보는 사람 쪽, r: 함께 보여야 할 둘레의 크기
// 가리는 것이 없으면 null, 있으면 { hide: 점마다 숨길지(255), parts: 숨긴 부위 번호 }. 다른 부위는 통째로, 같은 부위면 떨어진 조각만, 이어져 있으면 앞쪽만 숨긴다
export function coverOf(md, it, u, r, { back = false, least = 0.25 } = {}) {
  const { M } = md,
    D = M.bb.diag,
    P = md.pos,
    N = md.nrm,
    { tri, wmap } = M,
    { st, li } = md.adj(),
    [a, b, c] = md.corners(it.face),
    n0 = norm(cross(sub(b, a), sub(c, a))),
    up = (p, n) => add(p, n, D * 3e-5 * (dot(n, u) < 0 ? -1 : 1)),
    at = w => [P[w * 3], P[w * 3 + 1], P[w * 3 + 2]],
    nr = w => [N[w * 3], N[w * 3 + 1], N[w * 3 + 2]],
    vs = f => [0, 1, 2].map(k => wmap[tri[f * 3 + k]]);
  const keep = [md.hide, md.hidden],
    H = keep[0].slice(),
    part = md.facePart[it.face],
    face = Math.sign(dot(n0, u)) || 1;
  let cnt = keep[1];
  const hit = (p, any) => md.cast(add(p, u, D * 3), mul(u, -1), { back, any, far: D * 2.9999 });
  // 자리에서 이어진, 보는 쪽을 향한 둘레
  const near = new Set(vs(it.face)),
    go = [...near];
  for (let i = 0; i < go.length; i++)
    for (let e = st[go[i]]; e < st[go[i] + 1]; e++)
      for (const w of vs(li[e]))
        if (!near.has(w) && len(sub(at(w), it.P)) < r && dot(nr(w), u) * face > 0.2) {
          near.add(w);
          go.push(w);
        }
  const ring = go.filter(w => md.label[w] === part && len(sub(at(w), it.P)) < r * 0.7),
    k = Math.max(1, Math.floor(ring.length / 40)),
    spots = [up(it.P, n0), ...ring.filter((_, i) => i % k === 0).map(w => up(at(w), nr(w)))];
  if (hit(spots[0], true) < 0 && spots.filter(p => hit(p, true) < 0).length >= spots.length * least) return null;
  const parts = new Set(),
    put = w => {
      if (H[w] < 128) {
        H[w] = 255;
        cnt++;
      }
    };
  try {
    md.hide = H;
    for (const p of spots)
      for (let t = 0; t < 24; t++) {
        md.hidden = cnt;
        const f = hit(p, false),
          was = cnt;
        if (f < 0) break;
        const q = md.facePart[f];
        if (q !== part) {
          for (let w = 0; w < md.nW; w++) if (md.label[w] === q) put(w);
          vs(f).forEach(put);
        } else {
          // 같은 부위
          const on = new Set(vs(f)),
            l = [...on];
          for (let i = 0; i < l.length; i++)
            for (let e = st[l[i]]; e < st[l[i] + 1]; e++)
              for (const w of vs(li[e]))
                if (!on.has(w)) {
                  on.add(w);
                  l.push(w);
                }
          if (!go.some(w => on.has(w))) l.forEach(put);
          else {
            const z = dot(u, p) + r * 0.02;
            for (const w of l) if (!near.has(w) && dot(u, at(w)) > z) put(w);
            vs(f).forEach(w => near.has(w) || put(w));
          }
        }
        if (cnt === was) break;
        parts.add(q);
      }
  } finally {
    [md.hide, md.hidden] = keep;
  }
  return cnt > keep[1] ? { hide: H, n: cnt, parts: [...parts] } : null;
}

export const unturn = (M, v) => {
  const [c, n] = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ][M.turn || 0];
  return [c * v[0] - n * v[2], v[1], n * v[0] + c * v[2]];
};
function limb(X, it) {
  // 팔다리는 어깨 쪽인지 손 쪽인지로 말한다
  const L = limbOf(X.md, X.S.parts, it.part),
    u = L && L.at(it.P);
  return !L
    ? ''
    : u < 0.33
      ? L.arm
        ? '어깨 쪽'
        : '다리 위쪽'
      : u > (L.arm ? 0.67 : 0.6)
        ? L.arm
          ? '손 쪽'
          : '발 쪽'
        : L.arm
          ? '팔 가운데'
          : '다리 가운데';
}
export function describe(X, it, n) {
  const { M, md, S } = X,
    src = md.srcBary(it),
    uv = md.uvAt(it),
    im = src.prim.material >= 0 ? M.mats[src.prim.material].map : -1,
    t = im >= 0 ? M.images[im] : null,
    o = { n, place: placeOf(S.parts, it.part, it, md), P: unturn(M, it.P), nrm: unturn(M, it.n), src, uv, tex: t };
  o.h = (it.P[1] - M.bb.min[1]) / (M.bb.max[1] - M.bb.min[1] || 1);
  const lo = [1e30, 1e30, 1e30],
    hi = [-1e30, -1e30, -1e30],
    at = [1e30, -1e30],
    P = md.pos,
    L = md.label,
    tall = (M.bb.max[1] - M.bb.min[1]) * 0.03;
  for (let w = 0; w < md.nW; w++)
    if (L[w] === it.part)
      for (let d = 0; d < 3; d++) {
        if (!d && Math.abs(P[w * 3 + 1] - it.P[1]) < tall) {
          const v = P[w * 3];
          if (v < at[0]) at[0] = v;
          if (v > at[1]) at[1] = v;
        }
        const v = P[w * 3 + d];
        if (v < lo[d]) lo[d] = v;
        if (v > hi[d]) hi[d] = v;
      }
  if (it.kind === 'area') {
    const a = [1e30, 1e30, 1e30],
      b = [-1e30, -1e30, -1e30];
    for (let q = 0; q < md.nW; q++)
      if (md.slot[q] === it.slot && md.wt[q] > 127)
        for (let d = 0; d < 3; d++) {
          const v = P[q * 3 + d];
          if (v < a[d]) a[d] = v;
          if (v > b[d]) b[d] = v;
        }
    o.box = { min: a, max: b, size: a[0] > b[0] ? 0 : Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) };
    const by = new Map();
    let nn = 0;
    for (let q = 0; q < md.nW; q++)
      if (md.slot[q] === it.slot && md.wt[q] > 127) {
        nn++;
        by.set(L[q], (by.get(L[q]) || 0) + 1);
      }
    o.also = [...by]
      .filter(([k, v]) => k !== it.part && v > nn * 0.06)
      .sort((p, q) => q[1] - p[1])
      .map(([k]) => S.parts[k].name);
    const f = new Set(),
      bits = new Set(),
      isl = uv ? md.islands() : null;
    const { tri, wmap } = M;
    for (let i = 0; i < M.nF; i++) {
      let c = 0;
      for (let k = 0; k < 3; k++) {
        const q = wmap[tri[i * 3 + k]];
        if (md.slot[q] === it.slot) c += md.wt[q];
      }
      if (c > 382) {
        // 면의 반 넘게 칠해졌을 때만 센다
        if (isl && md.hasUV(i)) bits.add(isl[tri[i * 3]]);
        f.add(M.src[i]);
        for (let k = 0; k < 3; k++) {
          const q = wmap[tri[i * 3 + k]] * 3;
          for (let d = 0; d < 3; d++) {
            const v = P[q + d];
            if (v < o.box.min[d]) o.box.min[d] = v;
            if (v > o.box.max[d]) o.box.max[d] = v;
          }
        }
      }
    }
    o.faces = [...f].sort((p, q) => p - q);
    o.pieces = bits.size;
  }
  if (o.box && o.box.size) {
    const h = M.bb.max[1] - M.bb.min[1] || 1;
    o.span = [clamp((o.box.min[1] - M.bb.min[1]) / h, 0, 1), clamp((o.box.max[1] - M.bb.min[1]) / h, 0, 1)];
    if (Math.round(o.span[0] * 100) === Math.round(o.span[1] * 100)) o.span = null;
  }
  const bx = o.box && o.box.size ? o.box : { min: it.P, max: it.P },
    mid = midOf(md, it.part) || { c: [0, 0], lo: [-1, -1], hi: [1, 1] },
    near = v => {
      const c = mid.c[0],
        s = v > c,
        a = s ? mid.hi[0] - c : c - mid.lo[0];
      return clamp((v - c) / (Math.max(s ? at[1] - c : c - at[0], a * 0.3) || 1), -1, 1);
    },
    /* 그 높이의 너비에 견준다. 가는 두 다리가 모두 '한가운데'가 되지 않게 */ [y0, y1] = [bx.min, bx.max].map(
      v => (v[1] - lo[1]) / (hi[1] - lo[1] || 1),
    ),
    r = k => [bx.min, bx.max].map(v => share(mid, k, v[k * 2])),
    [x0, x1] = it.kind === 'area' ? r(0) : [near(bx.min[0]), near(bx.min[0])],
    [z0, z1] = r(1),
    ym = (y0 + y1) / 2,
    xm = (x0 + x1) / 2,
    zm = (z0 + z1) / 2,
    w = []; // 칠한 곳은 번호 자리가 아니라 칠한 범위로 말한다
  const wide = Math.max(bx.max[0] - bx.min[0], bx.max[2] - bx.min[2]),
    high = bx.max[1] - bx.min[1],
    a = sideAt(md, S.parts, it.part, it),
    side = o.place.slice(S.parts[it.part].name.length + 1),
    deep = side === '속',
    pit = deep || /움푹/.test(side),
    flat = /[윗랫]면$/.test(side) || (pit && /^(위|아래)의/.test(side)),
    lr = /^(왼|오른)쪽/.test(side),
    fb = /^[앞뒤]쪽/.test(side),
    nf = a.look ? null : it.n;
  if (limb(X, it)) o.fine = limb(X, it);
  else {
    if (!flat)
      w.push(
        y1 - y0 > 0.6
          ? high > wide * 1.2
            ? '위아래로 길게'
            : '넓게'
          : ym > 0.74
            ? '위'
            : ym > 0.58
              ? '가운데보다 조금 위'
              : ym < 0.26
                ? '아래'
                : ym < 0.42
                  ? '가운데보다 조금 아래'
                  : '가운데 높이',
      );
    if (deep) w.unshift('밖에서 안 보이는 자리');
    if (!fb && z1 - z0 < 1.2) {
      const s =
        zm > 0.24 ? '앞쪽' : zm < -0.24 ? '뒤쪽' : lr && nf && Math.abs(nf[2]) > 0.35 ? '조금 ' + (nf[2] > 0 ? '앞쪽' : '뒤쪽') : '';
      if (s) w.push(s + (flat && Math.abs(zm) > 0.7 ? ' 끝' : ''));
    } // 윗면, 아랫면, 옆면은 앞뒤도 말한다
    if (!lr)
      w.push(
        x1 - x0 > 1 && x0 < -0.1 && x1 > 0.1
          ? '양쪽에 걸쳐'
          : xm > 0.2
            ? '왼쪽'
            : xm < -0.2
              ? '오른쪽'
              : (flat || pit) && w.length
                ? '좌우 한가운데'
                : '한가운데',
      );
    if (a.look && !/둘레|안쪽|움푹|^속$/.test(side) && !w.some(s => s.includes(a.look))) w.push(FACE[a.look] + ' 보는 면');
    else if (fb && !pit && hi[2] - lo[2] > 0.25 * Math.max(hi[0] - lo[0], hi[1] - lo[1])) {
      const z = side === '앞쪽' ? zm : -zm;
      if (z < 0.2)
        w.push(
          (side === '앞쪽' ? '맨 앞보다 ' : '맨 뒤보다 ') + (z < -0.3 ? '많이 ' : '') + (side === '앞쪽' ? '뒤' : '앞') + '에 있는 곳',
        );
    } // 앞에서 보이지만 깊이 물러난 자리는 그것도 말한다
    o.fine = w.join(', ');
  }
  if (!(o.also && o.also.length)) {
    const D = M.bb.diag,
      R = D * 0.035,
      d2 = new Map();
    md.near(it.P, R, q => {
      const k = L[q];
      if (k === it.part) return;
      const d = (P[q * 3] - it.P[0]) ** 2 + (P[q * 3 + 1] - it.P[1]) ** 2 + (P[q * 3 + 2] - it.P[2]) ** 2;
      if (d < R * R && !(d2.get(k) <= d)) d2.set(k, d);
    });
    const b = [...d2].sort((p, q) => p[1] - q[1])[0];
    if (b && S.parts[b[0]]) {
      o.next = S.parts[b[0]].name;
      o.fine += (o.fine ? ', ' : '') + o.next + ' 가까이';
    }
  } // 바로 옆에 다른 부위가 있으면 그것도 말한다. '몸통 왼쪽, 위'보다 '왼팔 가까이'가 찾기 쉽다
  return o;
}

// 메모의 "의심돼요"를 다른 말로. 확실한지는 딱지가 알려 주니, 딱지를 뗀 뒤에 글만 의심으로 남지 않게 한다
const END = '(?:돼요|되어요|됩니다|스러워요|스럽습니다|해요|합니다)';
export const softWords = s =>
  s
    .replace(/^\s*(\(의심\)|의심\s*[:.,])\s*(?=\S)/, '')
    .replace(/의심(스러운|되는| 가는| 되는) /g, '')
    .replace(/\s*\(의심\)/g, '')
    .replace(new RegExp('(으?로) 의심' + END, 'g'), '$1 보여요')
    .replace(new RegExp('([이가]) 의심' + END, 'g'), '$1 있어 보여요')
    .replace(new RegExp('(\\S)인지 의심' + END, 'g'), (_, c) => {
      const k = (c.charCodeAt(0) - 0xac00) % 28;
      return c + (k > 0 && k !== 8 ? '으로' : '로') + ' 보여요';
    });
export const sureWords = s => softWords(s).replace(/([이가]) 있어 보여요/g, '$1 있어요');
