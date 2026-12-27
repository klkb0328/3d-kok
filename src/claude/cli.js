// 클로드가 명령으로 쓰는 3D 콕: 검수, 보기, 찍기, 확인, 마무리
import fs from 'node:fs';
import path from 'node:path';
import { openModel, saveWork, readWork, setCull } from './load.js';
import { check } from './check.js';
import {
  view,
  project,
  rayAt,
  draw,
  encodePNG,
  pngNote,
  blank,
  paste,
  text,
  textW,
  ring,
  pins,
  frame,
  LIFT,
  px,
  colorNote,
  rough,
  noteBar,
} from './soft.js';
import { describe, areaSpot, atVertex, dirsFor, unturn, coverOf, softWords, sureWords } from '../place.js';
import { autoParts, PART_COL, ROLE } from '../parts.js';
import { dot, sub, add, mul, norm, cross, len, clamp, dirToYawPitch, rotFrom, safe, partStats } from '../view.js';

const COL = [
  [220, 47, 30],
  [16, 105, 219],
  [0, 131, 75],
  [189, 82, 0],
  [161, 63, 224],
  [216, 27, 116],
  [0, 127, 150],
  [125, 102, 0],
  [86, 86, 230],
  [82, 96, 122],
]; // 사람 화면의 번호 색과 같다
const INK = [24, 30, 44],
  SOFT = [120, 128, 142],
  PAPER = [255, 255, 255],
  GROUND = [226, 231, 238],
  q = s => (/[\s"'()&;]/.test(s) ? '"' + s + '"' : s);
class Stop extends Error {}
const stop = m => {
  throw new Stop(m);
};

const DIR = {
  앞: [0, 0.06],
  뒤: [Math.PI, 0.06],
  왼쪽: [Math.PI / 2, 0.06],
  오른쪽: [-Math.PI / 2, 0.06],
  위: [0, 1.45],
  아래: [0, -1.45],
  앞왼쪽: [Math.PI / 4, 0.3],
  앞오른쪽: [-Math.PI / 4, 0.3],
  뒤왼쪽: [(Math.PI * 3) / 4, 0.3],
  뒤오른쪽: [(-Math.PI * 3) / 4, 0.3],
};
const EN = Object.fromEntries(['앞', '뒤', '왼쪽', '오른쪽', '위', '아래', '앞왼쪽', '앞오른쪽', '뒤왼쪽', '뒤오른쪽'].map(k => [k, k])); // 그림에 적는 방향 이름. 명령에 적는 이름과 같다
for (const [k, v] of Object.entries({ front: '앞', back: '뒤', left: '왼쪽', right: '오른쪽', top: '위', bottom: '아래' })) DIR[k] = DIR[v];
const nameOf = d => EN[d] || EN[Object.keys(EN).find(k => DIR[k] === DIR[d])] || '보기';

// ───────── 그림 한 칸 ─────────
const slotOf = (X, n) => {
  const it = X.S.items[n];
  return it && it.kind === 'area' ? it.slot : 0;
};
function tint(X, only = 0) {
  const { md, M, S } = X,
    c = [];
  for (const it of S.items)
    if (it.slot && (!only || it.slot === only)) {
      c[it.slot] = [...COL[it.col % COL.length]];
      c[it.slot].slot = it.slot;
    }
  if (!c.length) return null;
  return f => {
    const a = M.wmap[M.tri[f * 3]],
      b = M.wmap[M.tri[f * 3 + 1]],
      d = M.wmap[M.tri[f * 3 + 2]],
      s = md.slot[a] || md.slot[b] || md.slot[d];
    return s && c[s] && (md.slot[a] === s ? md.wt[a] : 0) + (md.slot[b] === s ? md.wt[b] : 0) + (md.slot[d] === s ? md.wt[d] : 0) > 382
      ? c[s]
      : null;
  };
}
const label = (im, s, x = 10, y = 10, hid = false) => {
  const t = hid ? s + ', 앞을 숨김' : s,
    w0 = textW(s, 2),
    w = textW(t, 2) + 14;
  for (let j = 0; j < 24; j++) for (let i = 0; i < w; i++) px(im, x + i, y + j, PAPER);
  text(im, s, x + 7, y + 4, 2, INK);
  if (hid) text(im, ', 앞을 숨김', x + 7 + w0, y + 4, 2, COL[0]);
};
function fitView(X, yaw, pitch, w, h, { box = null, zoom = 1, at = null, pad = 1.12 } = {}) {
  const gap = at || zoom !== 1 ? 0 : 36; // 위의 이름표와 아래의 색 설명이 모델을 덮지 않게 비워 두는 높이
  const R = rotFrom(yaw, pitch),
    P = X.md.pos,
    lo = [1e30, 1e30],
    hi = [-1e30, -1e30];
  let c = X.M.bb.center;
  if (box) {
    for (const p of box)
      for (let k = 0; k < 2; k++) {
        const v = dot(R[k], p);
        if (v < lo[k]) lo[k] = v;
        if (v > hi[k]) hi[k] = v;
      }
  } else
    for (let i = 0; i < X.md.nW; i++)
      for (let k = 0; k < 2; k++) {
        const v = R[k][0] * P[i * 3] + R[k][1] * P[i * 3 + 1] + R[k][2] * P[i * 3 + 2];
        if (v < lo[k]) lo[k] = v;
        if (v > hi[k]) hi[k] = v;
      }
  const s = (Math.max((hi[0] - lo[0]) / w, (hi[1] - lo[1]) / (h - gap)) * pad) / zoom || X.M.bb.diag / w;
  if (at) c = at;
  else for (let k = 0; k < 2; k++) c = add(c, R[k], (lo[k] + hi[k]) / 2 - dot(R[k], c));
  return view(yaw, pitch, c, s, w, h);
}
const faceN = (X, it) => {
  const [a, b, c] = X.md.corners(it.face);
  return norm(cross(sub(b, a), sub(c, a)));
};
const seen = (X, it, u, side = 0) => {
  const D = X.M.bb.diag,
    n = faceN(X, it),
    f = dot(n, u);
  if (Math.abs(f) < 0.02 || (side && f * side < 0)) return false;
  return X.md.cast(add(add(it.P, n, Math.sign(f) * D * 3e-5), u, D * 3), mul(u, -1), { any: true, far: D * 2.9999, back: true }) < 0;
}; // 그림은 뒷면도 그리므로 뒷면에 찍은 자리도 보이는 것으로 센다
const shows = (X, it, v) => seen(X, it, v.R[2]);
function base(X, v, { tex = true, flat = false, mark = null, solid = false, part = -1, gone = null, edge = false, ss = 2 } = {}) {
  // 표시 없이 모델만. gone: 앞을 가려서 숨긴 것
  const M = X.M,
    keep = M._hole,
    T = M.tri,
    W = M.wmap,
    off = gone && (f => gone.hide[W[T[f * 3]]] + gone.hide[W[T[f * 3 + 1]]] + gone.hide[W[T[f * 3 + 2]]] > 382);
  if (part >= 0 || off) M._part = f => (part >= 0 && X.md.facePart[f] !== part) || (!!off && off(f));
  const im = draw(M, v, { tex, flat, bg: GROUND, mark, solid, edge, ss });
  M._part = null;
  M._hole = keep;
  return im;
}
function whereOn(X, it, v, im) {
  // 번호를 세울 자리. 짚은 점이 안 보여도 칠한 곳이 보이면 보이는 칠의 한가운데에 세운다
  if (shows(X, it, v)) return project(v, it.P);
  const t = it.slot && im.tints.find(q => q.c.slot === it.slot);
  if (!t) return null;
  const m = [0, 1].map(k => t.at.reduce((a, p) => a + p[k], 0) / t.at.length);
  return t.at.reduce((a, p) => (Math.hypot(p[0] - m[0], p[1] - m[1]) < Math.hypot(a[0] - m[0], a[1] - m[1]) ? p : a));
}
function dress(X, v, im, { pins: on = true, part = -1, name = '', faint = null, bare = false } = {}) {
  // 번호, 방향 이름, 색 설명
  im.miss = [];
  if (on) {
    const l = [],
      wide = X.S.items.length > 9;
    X.S.items.forEach((it, i) => {
      if (part >= 0 && it.part !== part) return;
      const s = whereOn(X, it, v, im),
        p = s || project(v, it.P);
      if (!(p[0] > -20 && p[1] > -20 && p[0] < v.w + 20 && p[1] < v.h + 60)) return;
      if (!s && !(faint && faint.includes(i))) {
        im.miss.push(i + 1);
        return;
      }
      /* 다른 쪽에 있는 번호를 흐리게라도 그리면 앞의 눈이나 볼을 짚은 것으로 읽힌다 */ l.push({
        x: p[0],
        y: p[1],
        n: i + 1,
        c: COL[it.col % COL.length],
        dash: !s,
        a: 0,
      });
    });
    spread(l, v.w, v.h, name, wide, im);
    im.dim = l.some(q => q.dash);
    pins(
      im,
      l.sort((a, b) => b.dash - a.dash),
      wide,
    );
  }
  if (name) label(im, name);
  if (!bare) colorNote(im);
  return im;
}
const shot = (X, v, o = {}) => dress(X, v, base(X, v, o), o);
function spread(l, w, h, name, wide, im) {
  // 번호 머리가 포개지면 부채처럼 벌린다. 보이는 번호가 먼저 자리를 잡는다. 그림 끝에서 잘리거나 방향 이름을 덮는 쪽으로는 눕히지 않는다
  const gap = wide ? 33 : 27,
    out = p => p[0] < 17 || p[1] < 17 || p[0] > w - 17 || p[1] > h - 17 || (name && p[0] < textW(name, 2) + 40 && p[1] < 50);
  const off = (x, y, h, p) => {
    const a = h[0] - x,
      b = h[1] - y,
      t = clamp(((p[0] - x) * a + (p[1] - y) * b) / (a * a + b * b), 0, 1);
    return Math.hypot(x + a * t - p[0], y + b * t - p[1]);
  }; // 선에서 얼마나 떨어졌나
  const head = (q, a, L) => [q.x + Math.sin(a) * (L + 8), q.y - Math.cos(a) * (L + 8)],
    done = [];
  for (const q of [...l].sort((a, b) => a.dash - b.dash)) {
    let best = [0, LIFT],
      far = -1e9,
      low = 1e9;
    for (const L of [LIFT, 40, 56])
      for (const a of [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8, 2.5, -2.5, 3.14]) {
        const h = head(q, a, L),
          d =
            Math.min(
              1e9,
              ...done.map(({ q: p, h: k }) =>
                Math.min(Math.hypot(h[0] - k[0], h[1] - k[1]), off(q.x, q.y, h, k) + gap / 2 + 1, off(p.x, p.y, k, h) + gap / 2 + 1),
              ),
              ...l
                .filter(p => p !== q)
                .map(p =>
                  Math.min(
                    Math.hypot(h[0] - p.x, h[1] - p.y) + 10,
                    Math.hypot(q.x - p.x, q.y - p.y) > 5 && off(q.x, q.y, h, [p.x, p.y]) < 6 ? 14 : 1e9,
                  ),
                ),
            ) -
            (out(h) ? 1e6 : 0) -
            (L - LIFT) * 0.2;
        if (d >= gap) {
          const c = rough(im, ...h) + Math.abs(a) * 0.09 + (L - LIFT) * 0.012;
          if (c < low) {
            low = c;
            best = [a, L];
            far = 1e9;
          }
        } else if (d > far + 1) {
          far = d;
          best = [a, L];
        }
      }
    [q.a, q.lift] = best;
    done.push({ q, h: head(q, ...best) });
  }
}
// 앞을 숨긴 그림에는 무엇을 숨겼는지도 적어 둔다. 그 그림의 자리로 찍을 때 숨긴 것에 찍히지 않게
const cover = (X, it, u, r) => {
  const g = coverOf(X.md, it, u, r, { back: true });
  if (g) g.key = { at: [it.face, ...it.P, r, ...u] };
  return g;
};
const hideAll = (X, g, l) => {
  const { md } = X,
    H = g ? g.hide : md.hide.slice();
  for (let w = 0; w < md.nW; w++) if (l.includes(md.label[w])) H[w] = 255;
  return { hide: H, parts: [...new Set([...(g ? g.parts : []), ...l])], key: { ...(g && g.key), l } };
};
const again = (X, k) => {
  if (!k) return null;
  const a = k.at,
    g = a ? cover(X, { face: a[0], P: a.slice(1, 4) }, a.slice(5, 8), a[4]) : null;
  return k.l ? hideAll(X, g, k.l) : g;
};
const RULE = 26; // 자: 그림의 자리 숫자를 읽는 눈금
function withRuler(im) {
  const o = blank(im.w + RULE, im.h + RULE, [246, 248, 251]);
  paste(o, im, RULE, RULE);
  for (let i = 0; i < Math.max(o.w, o.h); i += 10) {
    const l = i % 100 === 0 ? 12 : i % 50 === 0 ? 8 : 4,
      l2 = i % 100 === 0 ? Math.max(2, RULE - 4 - textW(i, 1)) : i % 50 === 0 ? 6 : 3;
    /* 왼쪽 자는 숫자를 눈금과 같은 높이에 적으니 눈금이 짧다 */ if (i < o.w && i >= RULE)
      for (let k = 0; k < l; k++) px(o, i, RULE - 1 - k, SOFT);
    if (i < o.h && i >= RULE) for (let k = 0; k < l2; k++) px(o, RULE - 1 - k, i, SOFT);
    if (i % 100 === 0 && i) {
      if (i < o.w - 10) text(o, i, i - textW(i, 1) / 2, 3, 1, INK);
      if (i < o.h - 6) text(o, i, 1, i - 3, 1, INK);
    }
  }
  return o;
}
function sheet(cells, cols, gap = 6, foot = false) {
  const w = cells[0].im.w,
    h = cells[0].im.h,
    rows = Math.ceil(cells.length / cols),
    o = blank(cols * (w + gap) - gap, rows * (h + gap) - gap, PAPER),
    note = [];
  cells.forEach((c, i) => {
    const x = (i % cols) * (w + gap),
      y = Math.floor(i / cols) * (h + gap);
    paste(o, c.im, x, y);
    note.push([
      x + RULE,
      y + RULE,
      c.v.yaw,
      c.v.pitch,
      ...c.v.target,
      c.v.s,
      w,
      h,
      c.part ?? -1,
      ...(c.gone && c.gone.key ? [c.gone.key] : []),
    ]);
  });
  const f =
    foot &&
    noteBar(
      cells.map(c => c.im),
      o.w,
    );
  if (f) {
    const q = blank(o.w, o.h + gap + f.h, PAPER);
    paste(q, o, 0, 0);
    paste(q, f, 0, o.h + gap);
    return { im: withRuler(q), note };
  }
  return { im: withRuler(o), note };
}
const write = (f, o) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(
    f,
    encodePNG(
      o.im,
      o.note.map(a => a.map(v => (typeof v === 'number' ? +v.toPrecision(9) : v))),
    ),
  );
  return f;
};
function spot(X, file, at) {
  // 그림의 자리 → 모델의 자리
  let b;
  try {
    b = fs.readFileSync(file);
  } catch (e) {
    stop('그림 파일이 없어요: ' + file);
  }
  const n = pngNote(b);
  if (!n)
    stop(
      '이 그림에는 방향 정보가 없어요. 3D 콕이 만든 그림(검수나 보기의 결과)만 쓸 수 있어요. 다른 도구로 줄이거나 다시 저장한 그림도 안 돼요.',
    );
  const m = /^\s*(\d+(?:\.\d+)?)\s*[,x ]\s*(\d+(?:\.\d+)?)\s*$/.exec(at || '');
  if (!m) stop('자리는 "가로,세로" 숫자로 적어 주세요. 예: 412,233 (그림 가장자리의 자에 적힌 숫자)');
  const x = +m[1],
    y = +m[2],
    c = n.find(c => x >= c[0] && y >= c[1] && x < c[0] + c[8] && y < c[1] + c[9]);
  if (!c) stop('그 자리는 그림의 빈 곳이에요. 자의 숫자를 다시 읽어 주세요.');
  const v = view(c[2], c[3], [c[4], c[5], c[6]], c[7], c[8], c[9]),
    r = rayAt(v, x - c[0], y - c[1], X.M.bb.diag * 3),
    part = c[10],
    gone = again(X, c[11]),
    keep = [X.md.hide, X.md.hidden];
  if (gone) {
    X.md.hide = gone.hide;
    X.md.hidden = gone.hide.reduce((a, b) => a + (b > 127), 0);
  }
  try {
    let f = X.md.cast(r.o, r.d, { part, back: true }),
      near = 0;
    if (f < 0)
      for (let k = 1; k <= 12 && f < 0; k++)
        for (let a = 0; a < 12 && f < 0; a++) {
          const q = rayAt(v, x - c[0] + k * Math.cos((a * Math.PI) / 6), y - c[1] + k * Math.sin((a * Math.PI) / 6), X.M.bb.diag * 3);
          f = X.md.cast(q.o, q.d, { part, back: true });
          if (f >= 0) {
            near = k;
            r.o = q.o;
          }
        }
    if (f < 0) stop('그 자리에는 모델이 없어요 (배경이에요). 그림을 다시 보고 모델 위의 자리를 적어 주세요.');
    return { h: X.md.hitFace(f, r), v, near };
  } finally {
    [X.md.hide, X.md.hidden] = keep;
  }
}

// ───────── 번호 만들기 ─────────
function newItem(X, kind, h, dir, memo, more = {}) {
  const { S, md } = X,
    [yaw, pitch] = dirToYawPitch(dir),
    use = new Array(COL.length).fill(0);
  S.items.forEach(i => use[i.col % COL.length]++);
  const it = {
    id: S.nextId++,
    kind,
    memo: memo.slice(0, 200),
    col: use.indexOf(Math.min(...use)),
    slot: 0,
    from: 'L',
    cam: { yaw, pitch },
    dir: [...dir],
    ...more,
  };
  if (h) put(X, it, h);
  return it;
}
const put = (X, it, h) => {
  it.P = h.P;
  it.n = X.md.smoothN(h);
  it.rear = !!(it.dir && dot(h.n, it.dir) < 0);
  if (it.rear) it.n = mul(it.n, -1); // 뒷면에 찍은 것은 보이는 쪽을 바깥으로 센다
  it.face = h.face;
  it.bary = h.bary;
  it.part = X.md.facePart[h.face];
};
function freeSlot(X) {
  const u = new Set(X.S.items.map(i => i.slot));
  for (let i = 1; i < 256; i++) if (!u.has(i)) return i;
  return 0;
}
function paintOn(X, slot, ws) {
  const { md } = X;
  let n = 0;
  for (const w of ws)
    if (!md.slot[w]) {
      md.slot[w] = slot;
      md.wt[w] = 255;
      n++;
    }
  return n;
}
function openSpot(X, c, dir, R, only = null) {
  // c 둘레에서 dir 쪽으로 보이는, 제일 가까운 자리
  const { md } = X,
    l = [],
    P = md.pos;
  md.near(c, R, w => {
    const d = Math.hypot(P[w * 3] - c[0], P[w * 3 + 1] - c[1], P[w * 3 + 2] - c[2]);
    if (d <= R && (!only || only.has(w))) l.push([d, w]);
  });
  l.sort((a, b) => a[0] - b[0]);
  const st = Math.max(1, Math.floor(l.length / 500));
  for (const strict of [0.25, 0.05])
    for (let i = 0; i < l.length; i += i < 80 ? 1 : st) {
      const h = atVertex(md, l[i][1], dir);
      if (dot(h.n, dir) < strict) continue;
      if (md.open(h, dir)) return h;
    }
  return null;
}
// 재서 찾았지만 흠이 아니라고 지운 것: 무엇이, 어디에(파일 좌표), 얼마나 컸는지
const noOf = (X, it) => {
  const g = X.M;
  return { what: it.what, at: it.at || [unturn(g, it.P)], size: it.size || 0, box: [unturn(g, g.bb.center), g.bb.diag], n: g.srcF };
};
const drop = (X, i) => {
  const it = X.S.items[i],
    { md } = X;
  if (it.slot) for (let w = 0; w < md.nW; w++) if (md.slot[w] === it.slot) md.slot[w] = md.wt[w] = 0;
  X.S.items.splice(i, 1);
};
function wasNo(X, it) {
  // 전에 지운 것과 같은 흠이 같은 자리에 비슷한 크기로 또 나왔나. 모델을 옮기거나 키웠어도 알아보게 상자에 견준 자리로도 본다
  const D = X.M.bb.diag,
    C = unturn(X.M, X.M.bb.center),
    l = X.no.filter(q => q.what === it.what);
  if (!l.length) return false;
  const hit = c =>
    l.some(q => {
      const k = D / q.box[1],
        tol = Math.max(D * 0.012, q.size * k * 0.3),
        same = it.at.length > 1 === q.at.length > 1;
      return (
        (!same || it.size <= q.size * k * 1.5 + D * 0.006) &&
        q.at.some(a => len(sub(a, c)) < tol || len(sub(mul(sub(a, q.box[0]), k), sub(c, C))) < tol)
      );
    });
  return it.at.filter(hit).length >= it.at.length * 0.8;
}
function kinNo(X, dir, out) {
  // 고친 모델을 다른 이름으로 저장했을 때: 같은 폴더의 다른 검수 결과 가운데 크기와 자리가 거의 같은 모델에서 지운 것을 이어받는다
  const D = X.M.bb.diag,
    C = unturn(X.M, X.M.bb.center),
    l = [];
  let s = [];
  try {
    s = fs.readdirSync(dir).filter(n => n.normalize('NFC').endsWith('_검수') && path.resolve(dir, n) !== path.resolve(out));
  } catch (e) {
    /* 없음 */
  }
  for (const n of s)
    try {
      for (const k of fs.readdirSync(path.join(dir, n)).filter(k => k.endsWith('.kok'))) {
        const p = path.join(dir, n, k),
          h = headOf(p);
        if (
          h &&
          h.no &&
          h.no.length &&
          h.no.every(
            q => Math.abs(q.box[1] / D - 1) < 0.03 && len(sub(q.box[0], C)) < D * 0.03 && q.n / X.M.srcF > 0.7 && q.n / X.M.srcF < 1.43,
          )
        )
          l.push([fs.statSync(p).mtimeMs, h.no, n]);
      }
    } catch (e) {
      /* 읽을 수 없는 폴더 */
    }
  l.sort((a, b) => b[0] - a[0]);
  return l.length ? [l[0][1], l[0][2]] : [null, ''];
}
const headOf = f => {
  const fd = fs.openSync(f, 'r');
  try {
    const b = Buffer.alloc(8);
    fs.readSync(fd, b, 0, 8, 0);
    if (b.toString('latin1', 0, 4) !== 'KOK1') return null;
    const j = Buffer.alloc(b.readUInt32LE(4));
    fs.readSync(fd, j, 0, j.length, 8);
    return JSON.parse(j.toString('utf8'));
  } finally {
    fs.closeSync(fd);
  }
}; // 모델까지 읽지 않고 앞부분만
function carry(X, w) {
  // 같은 모델을 다시 잴 때: 직접 찍은 번호와 칠, 고친 메모를 이어받는다
  const { S, md } = X,
    D = X.M.bb.diag;
  for (const it of S.items) {
    const o = w.items.find(q => q.by === 'check' && q.what === it.what && len(sub((q.at && q.at[0]) || q.P, it.at[0])) < D * 1e-4);
    if (o && o.memo !== it.memo) {
      it.memo = o.memo;
      it.sure = o.sure;
    }
  }
  const l = w.items.filter(q => q.by !== 'check');
  for (const q of l) {
    const it = { ...q, id: S.nextId++, slot: 0, hid: undefined, part: md.facePart[q.face] };
    if (q.slot) {
      it.slot = freeSlot(X);
      w.paintW.forEach((k, i) => {
        if ((w.paintV[i] & 255) === q.slot) {
          md.slot[k] = it.slot;
          md.wt[k] = w.paintV[i] >> 8;
        }
      });
    }
    S.items.push(it);
  }
  return l.length;
}
const EASY = new Set(['떠 있는 조각', '좌우 다름', '한 겹 면']);
function rearSpot(X, o, dir) {
  // 뒤집힌 면: 밖에서 볼 때 그 면이 있어야 할 자리
  const { md, M } = X,
    on = new Set(o.faces),
    l = [];
  for (let f = 0; f < M.nF; f++)
    if (on.has(M.src[f])) {
      const [a, b, c] = md.corners(f),
        P = mul(add(add(a, b), c), 1 / 3);
      l.push([len(sub(P, o.c)), f, P]);
    }
  l.sort((a, b) => a[0] - b[0]);
  const st = Math.max(1, Math.floor(l.length / 300));
  for (const d of [[0, 0, 1], [0, 0, -1], dir, ...dirsFor(dir)])
    for (let i = 0; i < l.length; i += i < 60 ? 1 : st) {
      const [, f, P] = l[i],
        h = { P, face: f, bary: [1 / 3, 1 / 3, 1 / 3] };
      h.n = faceN(X, h);
      if (dot(h.n, d) < -0.35 && seen(X, h, d)) return { h, d };
    }
  return null;
}
function fromCheck(X, o) {
  // 재서 찾은 것 하나를 번호로
  const { md, M } = X,
    D = M.bb.diag,
    P = md.pos;
  let ws = new Set();
  const touch = (p, r) =>
    md.near(p, r, w => {
      if (Math.hypot(P[w * 3] - p[0], P[w * 3 + 1] - p[1], P[w * 3 + 2] - p[2]) < r) ws.add(w);
    });
  if (o.near) {
    o.near.forEach(p => touch(p, o.tight || D * 0.011));
    if (o.tight && o.part >= 0) ws = new Set([...ws].filter(w => md.label[w] === o.part));
  } /* 얼룩 앞의 손까지 칠하지 않게 */ else if (o.ring) {
    // 구멍 테두리에서 이어진 면만 칠한다. 구멍 안으로 보이는 다른 조각은 칠하지 않는다
    o.pts.forEach(p => touch(p, D * 0.0065));
    const all = ws,
      on = new Set(o.ring),
      { st, li } = md.adj(),
      go = [];
    ws = new Set();
    for (let f = 0; f < M.nF; f++)
      if (on.has(M.src[f]))
        for (let k = 0; k < 3; k++) {
          const w = M.wmap[M.tri[f * 3 + k]];
          if (all.has(w) && !ws.has(w)) {
            ws.add(w);
            go.push(w);
          }
        }
    for (let i = 0; i < go.length; i++)
      for (let e = st[go[i]]; e < st[go[i] + 1]; e++)
        for (let k = 0; k < 3; k++) {
          const w = M.wmap[M.tri[li[e] * 3 + k]];
          if (all.has(w) && !ws.has(w)) {
            ws.add(w);
            go.push(w);
          }
        }
    if (!ws.size) ws = all;
  } else {
    const on = new Set(o.faces);
    for (let f = 0; f < M.nF; f++) if (on.has(M.src[f])) for (let k = 0; k < 3; k++) ws.add(M.wmap[M.tri[f * 3 + k]]);
  }
  let dir = norm(o.dir || [0, 0, 1]),
    h = null;
  const R = Math.max(o.size * 0.75, D * 0.02);
  const rear = o.kind === '뒤집힌 면' ? rearSpot(X, o, dir) : null;
  if (rear) {
    h = rear.h;
    dir = rear.d;
  }
  if (EASY.has(o.kind))
    for (const d of [
      [0, 0, 1],
      [0, 0, -1],
      [1, 0, 0],
      [-1, 0, 0],
    ]) {
      h = openSpot(X, o.c, d, R * 1.4, ws);
      if (h) {
        dir = d;
        break;
      }
    } // 앞이나 뒤에서 보이는 것은 그쪽에서 가리킨다
  if (!h)
    for (const d of dirsFor(dir)) {
      h = openSpot(X, o.c, d, R * (o.ring ? 1.6 : 1), o.ring || (o.tight && ws.size) ? ws : null);
      if (h) {
        dir = d;
        break;
      }
    } // 구멍은 안에 보이는 다른 것이 아니라 가장자리를 짚는다
  if (!h) h = openSpot(X, o.c, dir, R * 2.5);
  let best = null;
  if (!h)
    md.near(o.c, R * 3, w => {
      const d = Math.hypot(P[w * 3] - o.c[0], P[w * 3 + 1] - o.c[1], P[w * 3 + 2] - o.c[2]);
      if (!best || d < best[0]) best = [d, w];
    });
  if (!h) h = atVertex(md, best ? best[1] : 0, dir);
  const slot = freeSlot(X),
    n = slot ? paintOn(X, slot, ws) : 0,
    it = newItem(X, n ? 'area' : 'point', h, dir, (o.sure ? '[잰 것] ' : '[잰 것, 의심] ') + o.memo, {
      by: 'check',
      what: o.kind,
      sure: o.sure,
      num: o.num,
      size: o.size,
      at: [o.c, ...(o.also || [])].map(c => unturn(M, c)),
    });
  if (n) {
    it.slot = slot;
    const a = rear ? null : areaSpot(md, it);
    if (a && md.open(a, dir) && !o.ring && dot(a.n, dir) > 0.15) put(X, it, a);
  }
  X.S.items.push(it);
  return it;
}

// 흠이 잘 드러나는 각도 고르기: 둘레만 작게 그려 보고, 가운데에 밝기의 굴곡이 많고 어둡지 않은 쪽을 높게 친다
function nearMesh(X, c, R) {
  // c 둘레의 면만 담은 작은 모델
  const { M, md } = X,
    on = new Uint8Array(M.nF),
    { st, li } = md.adj(),
    F = [];
  md.near(c, R, w => {
    for (let e = st[w]; e < st[w + 1]; e++)
      if (!on[li[e]]) {
        on[li[e]] = 1;
        F.push(li[e]);
      }
  });
  if (!F.length) return null;
  const at = new Map(),
    tri = new Uint32Array(F.length * 3),
    V = [];
  F.forEach((f, i) => {
    for (let k = 0; k < 3; k++) {
      const v = M.tri[f * 3 + k];
      let n = at.get(v);
      if (n === undefined) {
        n = V.length;
        at.set(v, n);
        V.push(v);
      }
      tri[i * 3 + k] = n;
    }
  });
  const pick = (a, n) => {
    if (!a) return a;
    const o = new a.constructor(V.length * n);
    V.forEach((v, i) => {
      for (let k = 0; k < n; k++) o[i * n + k] = a[v * n + k];
    });
    return o;
  };
  return {
    tri,
    vtx: pick(M.vtx, 4),
    uv: pick(M.uv, 2),
    col: pick(M.col, 4),
    mats: M.mats,
    prims: M.prims,
    images: M.images,
    facePrim: M.facePrim,
    src: Uint32Array.from(F, f => M.src[f]),
    nF: F.length,
    _cull: M._cull && Uint8Array.from(F, f => M._cull[f]),
    _hole: null,
  };
}
function telling(m, P, c, r, y0, d) {
  const W = 72,
    [yaw, pitch] = dirToYawPitch(d, y0),
    s = (r * 3.8) / W,
    v = view(yaw, pitch, c, s, W, W),
    im = draw(m, v, { ss: 1, bg: GROUND, edge: true }),
    L = (x, y) => {
      const i = (y * W + x) * 3;
      return im.d[i] * 0.3 + im.d[i + 1] * 0.59 + im.d[i + 2] * 0.11;
    },
    R = (1.15 * r) / s,
    p = project(v, P);
  let e = 0,
    n = 0,
    dark = 0;
  for (let y = 1; y < W - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      if (Math.min(Math.hypot(x - W / 2, y - W / 2), Math.hypot(x - p[0], y - p[1])) > R) continue;
      const a = L(x, y);
      n++;
      if (a < 112) dark++;
      e += Math.min(28, Math.abs(a - L(x + 1, y)) + Math.abs(a - L(x, y + 1)));
    }
  return (e / (n || 1) + 0.15) * (1 - (0.75 * dark) / (n || 1)) * (d[1] < -0.2 ? 0.55 : d[1] > 0.85 ? 0.7 : 1);
}

// 번호 하나를 네 각도에서
function clearAt(X, P, u, R) {
  // 그쪽에서 볼 때 자리 둘레가 얼마나 트였나. 앞에 다른 것이 걸치거나 뒤로 뚝 떨어지는 경계면 낮다
  const { md, M } = X,
    D = M.bb.diag,
    a = norm(cross(u, Math.abs(u[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])),
    b = cross(u, a);
  let s = 0,
    n = 0;
  for (const q of [0.5, 1])
    for (let k = 0; k < 8; k++) {
      const t = ((k + q) * Math.PI) / 4,
        r = { o: add(add(add(P, a, Math.cos(t) * R * q), b, Math.sin(t) * R * q), u, D * 3), d: mul(u, -1) },
        f = md.cast(r.o, r.d, { far: D * 6, back: true });
      n++;
      if (f < 0) s += 0.4;
      else {
        const z = dot(u, sub(md.hitFace(f, r).P, P));
        s += z > R * 1.2 ? 0 : z < -R * 1.5 ? 0.5 : 1;
      }
    }
  return s / n;
}
function around(X, n, W = 560) {
  const { md, M } = X,
    it = X.S.items[n],
    D = M.bb.diag;
  let r = D * 0.035,
    mid = null;
  if (it.kind === 'area') {
    const P = md.pos;
    let lo = [1e30, 1e30, 1e30],
      hi = [-1e30, -1e30, -1e30];
    for (let w = 0; w < md.nW; w++)
      if (md.slot[w] === it.slot && md.wt[w] > 127)
        for (let k = 0; k < 3; k++) {
          lo[k] = Math.min(lo[k], P[w * 3 + k]);
          hi[k] = Math.max(hi[k], P[w * 3 + k]);
        }
    if (lo[0] < 1e30) {
      r = Math.max(D * 0.02, len(sub(hi, lo)) * 0.5);
      mid = mul(add(lo, hi), 0.5);
      if (len(sub(mid, it.P)) >= r * 1.2) mid = null;
    }
  }
  const side = Math.sign(dot(faceN(X, it), it.dir)) || 1,
    fN = mul(faceN(X, it), side),
    c = mid || it.P,
    see = u => seen(X, it, u, side),
    from = norm(see(it.dir) ? it.dir : fN),
    l = dirsFor(from).filter(see),
    open = new Map(),
    clear = u => {
      let v = open.get(u);
      if (v === undefined) open.set(u, (v = clearAt(X, it.P, u, Math.min(r, D * 0.05))));
      return v;
    };
  const best = !l.length
    ? null
    : see(from) && clear(from) > 0.8
      ? from
      : l.filter(d => dot(d, fN) > 0.3).sort((a, b) => clear(b) + 0.4 * dot(b, from) - clear(a) - 0.4 * dot(a, from))[0] || l[0]; // 찍은 쪽에서 보되, 다른 것이 앞에 걸치면 트인 쪽으로 비킨다
  const first = best && !cover(X, it, best, r) ? best : norm(dot(it.dir, fN) > 0.2 ? it.dir : fN),
    shut = first !== best,
    l2 = shut ? dirsFor(fN).filter(d => dot(d, fN) > 0.5) : l,
    mini = nearMesh(X, c, r * 3),
    val = new Map(),
    [y00, p00] = dirToYawPitch(first),
    tell = d => {
      let v = val.get(d);
      if (v === undefined) val.set(d, (v = mini ? telling(mini, it.P, c, r, y00, d) : 0));
      return v;
    };
  const near1 = d => {
      const [y, p] = dirToYawPitch(d, y00);
      return (k, w = W) => view(y, p, c, (r * 2 * k) / w, w, w);
    },
    hides = new Map(),
    coverAt = d => {
      let g = hides.get(d);
      if (g === undefined) hides.set(d, (g = cover(X, it, d, r)));
      return g;
    },
    cutOf = d => {
      const g = coverAt(d);
      return g ? base(X, near1(d)(1.9, 64), { gone: g, ss: 1 }).odd[1] / 4096 : 0;
    }; // 앞을 숨겼을 때 하늘색 단면이 얼마나 차지하나
  const good = (m, near = 0.86, apart = 0.8) => {
    let top = null,
      s = -1;
    for (const d of l2
      .filter(d => dot(d, first) < near && dot(d, first) > 0.1 && m.every(q => dot(d, q) < apart))
      .sort((p, q) => tell(q) - tell(p))
      .slice(0, 12)) {
      const w = clear(d),
        q = coverAt(d) ? 0.7 * Math.max(0.02, 1 - 3 * cutOf(d)) : w > 0.85 ? 1 : w * w,
        v = (tell(d) + 0.05) * q;
      if (v > s) {
        s = v;
        top = d;
      }
      if (q === 1) break;
    }
    return top && near < 0.9 && cutOf(top) > 0.25 ? [top, good(m, 0.97, 0.95)].reduce((a, b) => (b && cutOf(b) < cutOf(a) ? b : a)) : top;
  }; // 흠이 잘 드러나는 쪽부터. 단면이 화면을 채우는 쪽은 뒤로 미룬다
  const hue = hasColor(X) && /색|얼룩|번[진졌지]|물들|물든|텍스처|무늬|stain|colou?r|textur/i.test((it.what || '') + it.memo); // 색 이야기인 번호는 명암을 뺀 그림을 함께 보여 준다. 그늘인지 얼룩인지 바로 알게
  const Q = rotFrom(y00, p00),
    flat = tell(first),
    near = l2.filter(d => dot(d, first) > 0.75 && clear(d) > 0.85).sort((p, q) => tell(q) - tell(p))[0],
    front = !hue && near && flat < tell(near) * 0.45 && !coverAt(near) ? near : first,
    turn = (m, ...o) =>
      good(m) ||
      o
        .map(([a, b]) => norm(add(add(first, Q[0], a), Q[1], b)))
        .map(d => [cutOf(d), d])
        .reduce((a, b) => (b[0] < a[0] - 0.05 ? b : a))[1],
    s2 = turn([front], [0.9, 0], [-0.9, 0], [0, 0.9]),
    s3 = turn([front, s2], [-0.7, 0.6], [0.7, 0.6], [0, 0.9], [-0.9, 0]); // 정면에서 흠이 거의 안 드러나면 "가까이"도 조금 비켜서 본다
  // 전체 그림은 늘 정해진 열 방향에서만, 아무것도 숨기지 않고 그린다. 가려진 자리면 점선 고리로 어디쯤인지만 보인다. 같은 이름이면 어느 그림에서나 같은 각도가 되게
  const way = Object.keys(EN)
    .map(k => {
      const u = rotFrom(...DIR[k])[2];
      return {
        k,
        u,
        s: dot(u, first) + (see(u) && dot(u, fN) > 0.08 ? 2 + 0.7 * clearAt(X, it.P, u, D * 0.03) : dot(u, fN) > 0.15 ? 0 : -1),
      };
    })
    .reduce((a, b) => (b.s > a.s ? b : a));
  const hid = new Set(),
    slot = slotOf(X, n),
    on = slot ? tint(X, slot) : null,
    col = COL[it.col % COL.length],
    cell = (v, name, o = {}, g = null) => {
      if (g) g.parts.forEach(p => hid.add(p));
      const im = shot(X, v, { pins: false, gone: g, edge: true, ...o }),
        p = project(v, o.whole ? it.P : c);
      if (o.whole) ring(im, p[0], p[1], 20, col, o.shut);
      else frame(im, Math.round(p[0]), Math.round(p[1]), mid ? Math.min(W / 2 - 34, Math.round(r / v.s) + 4) : 44, col);
      label(im, name, 10, 10, !!g);
      return { im, v, gone: g };
    },
    closeUp = (d, k, name, o) => cell(near1(d)(k), name, o, coverAt(d));
  const thin = on && /겹친 면/.test(it.what || ''),
    T = n + 1 + '번 '; // 겹친 면은 모양이 그대로라 칠한 자리를 보여 줘야 안다
  const s = sheet(
    [
      cell(fitView(X, ...DIR[way.k], W, W), T + '전체, ' + way.k + '에서' + (see(way.u) ? '' : ', 가려진 자리'), {
        whole: true,
        mark: on,
        shut: !see(way.u),
      }),
      closeUp(front, 1.7, T + '가까이' + (thin ? ', 칠한 곳 표시' : ''), thin ? { mark: on } : {}),
      hue ? closeUp(front, 1.7, T + '가까이, 색만', { flat: true }) : closeUp(s2, 1.9, T + '옆 각도 1'),
      closeUp(s3, 1.9, T + '옆 각도' + (hue ? '' : ' 2') + (on ? ', 칠한 곳 표시' : ''), { mark: on }),
    ],
    2,
  );
  s.hid = [...hid].map(p => X.S.parts[p].name + (p === it.part ? '의 앞쪽' : ''));
  return s;
}
function eight(X, W = 480) {
  // 번호는 보이는 칸에만 그린다. 여덟 칸 어디에서도 안 보이는 번호만 제일 가까운 칸에 흐리게
  const mark = tint(X),
    c = ['앞', '왼쪽', '뒤', '오른쪽', '앞왼쪽', '뒤오른쪽', '위', '아래'].map(d => {
      const v = fitView(X, ...DIR[d], W, W);
      return { d, v, im: base(X, v, { mark }), faint: [] };
    });
  X.S.items.forEach((it, i) => {
    if (!c.some(q => whereOn(X, it, q.v, q.im))) c.reduce((a, b) => (dot(b.v.R[2], it.n) > dot(a.v.R[2], it.n) ? b : a)).faint.push(i);
  });
  return sheet(
    c.map(({ d, v, im, faint }) => ({ im: dress(X, v, im, { name: EN[d], faint, bare: true }), v })),
    4,
    6,
    true,
  );
}
const colors = (X, W = 700) =>
  sheet(
    ['앞', '왼쪽', '뒤', '오른쪽'].map(d => {
      const v = fitView(X, ...DIR[d], W, W);
      return { im: shot(X, v, { name: EN[d] + ', 색만', pins: false, flat: true }), v };
    }),
    2,
  );
const one = (X, d, W = 1100) => {
  const v = fitView(X, ...DIR[d], W, W);
  return sheet([{ im: shot(X, v, { name: EN[d], pins: false }), v }], 1);
};
const hasColor = X => !!X.M.col || X.M.mats.some(q => q.image >= 0) || new Set(X.M.mats.map(q => q.color.slice(0, 3).join())).size > 1;
function partSheet(X, i, W = 430) {
  const st = X.stats.S[i];
  if (!st || !st.nodes.length) return null;
  const P = X.md.pos,
    box = [];
  for (let w = 0; w < X.md.nW; w++) if (X.md.label[w] === i) box.push([P[w * 3], P[w * 3 + 1], P[w * 3 + 2]]);
  if (box.length < 3) return null;
  const c = [],
    col = hasColor(X);
  if (!col) W = 560;
  for (const tex of col ? [true, false] : [true])
    for (const d of ['앞', '왼쪽', '뒤', '오른쪽']) {
      /* 윗줄은 색만, 아랫줄은 모양만. 얼룩과 그늘이 섞이지 않게 나눠 그린다. 색이 없는 모델은 같은 그림을 두 번 그리지 않고 크게 */ const v =
        fitView(X, ...DIR[d], W, W, { box });
      c.push({
        im: shot(X, v, { name: EN[d] + (!col ? '' : tex ? ', 색만' : ', 모양만'), pins: false, part: i, tex, flat: col && tex }),
        v,
        part: i,
      });
    }
  return sheet(c, col ? 4 : 2);
}

// ───────── 글 ─────────
const num = v => v.toLocaleString('en-US'),
  fine = o => o.place + (o.fine ? ', ' + o.fine : '');
function line(X, i) {
  const it = X.S.items[i],
    o = describe(X, it, i + 1);
  return {
    o,
    s:
      i +
      1 +
      '. ' +
      (it.memo.trim() || '(메모 없음)') +
      '\n   자리: ' +
      fine(o) +
      (it.kind === 'area' ? ' (칠한 곳)' : '') +
      ' | 파일 좌표 ' +
      o.P.map(v => +v.toPrecision(4)).join(', ') +
      ' | ' +
      (o.src.prim.meshName || '메쉬') +
      ' 삼각형 ' +
      o.src.tri +
      (o.uv && o.tex && o.tex.w
        ? ' | 텍스처 ' +
          [Math.floor((o.uv[0] - Math.floor(o.uv[0])) * o.tex.w), Math.floor((o.uv[1] - Math.floor(o.uv[1])) * o.tex.h)].join(', ') +
          ' (' +
          o.tex.w +
          '×' +
          o.tex.h +
          ')'
        : ''),
  };
}
const facts = X => {
  const g = X.M,
    r = v => +v.toPrecision(3),
    s = [0, 1, 2].map(k => r(g.bb.max[k] - g.bb.min[k]));
  return (
    '모델 ' +
    X.S.name +
    ' | 삼각형 ' +
    num(g.srcF) +
    ' | 크기 ' +
    (g.turn % 2 ? [s[2], s[1], s[0]] : s).join(' × ') +
    ' | 부위 ' +
    X.S.parts.map(p => p.name).join(', ')
  );
};

// ───────── 파일 ─────────
const read = f => {
  try {
    return fs.readFileSync(f);
  } catch (e) {
    stop('파일이 없어요: ' + f);
  }
};
async function openAny(f, env) {
  const b = read(f);
  if (b.toString('latin1', 0, 4) === 'KOK1') {
    const w = readWork(b);
    return openModel(new Uint8Array(w.glb), w.name, env.work, env.say, w);
  }
  if (b.toString('latin1', 0, 4) === 'glTF') return openModel(b, path.basename(f), env.work, env.say);
  stop(
    'GLB 파일이나 3D 콕 작업 파일(.kok)만 열 수 있어요. ' +
      (/\.(obj|fbx|stl|ply|gltf|dae)$/i.test(f)
        ? '이 파일은 GLB로 바꿔서 주세요. 예: 파이썬 trimesh로 trimesh.load("' + path.basename(f) + '").export("모델.glb")'
        : ''),
  );
}
const needWork = f => {
  if (!f) stop('작업 파일(.kok)을 적어 주세요. 먼저 "검수 모델.glb"를 하면 만들어져요.');
  if (!/\.kok$/i.test(f)) stop('여기에는 작업 파일(.kok)을 적어 주세요. 모델(.glb)이면 먼저 "검수"를 하세요.');
  return f;
};
async function lock(f, fn) {
  const l = f + '.lock';
  for (let i = 0; ; i++)
    try {
      fs.mkdirSync(l);
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      if (Date.now() - fs.statSync(l).mtimeMs > 600000) {
        fs.rmdirSync(l);
        continue;
      }
      if (i > 1200) stop('다른 명령이 이 작업 파일을 쓰고 있어요: ' + f);
      await new Promise(r => setTimeout(r, 500));
    }
  try {
    return await fn();
  } finally {
    fs.rmdirSync(l);
  }
} // 여러 명령을 한꺼번에 돌려도 서로 덮어쓰지 않게
const save = async (X, f) => {
  const b = await saveWork(X);
  fs.writeFileSync(f + '.tmp', b);
  fs.renameSync(f + '.tmp', f);
};
const numArg = (X, s) => {
  const n = parseInt(s, 10);
  if (!(n >= 1 && n <= X.S.items.length)) stop('그런 번호가 없어요: ' + s + '. 지금은 1번부터 ' + X.S.items.length + '번까지 있어요.');
  return n - 1;
};

// 전에 만든 결과를 지우지 않고 '이전_1' 같은 폴더로 옮긴다
function putAway(out, kok) {
  let n = 1;
  while (fs.existsSync(path.join(out, '이전_' + n))) n++;
  const to = path.join(out, '이전_' + n);
  fs.mkdirSync(to);
  for (const f of [path.basename(kok), '전체.png', '검수_결과.md', '재서_찾은_것.txt', '재서_찾은_것.json', '번호별', '눈으로', '보기'])
    if (fs.existsSync(path.join(out, f))) fs.renameSync(path.join(out, f), path.join(to, f));
  return '전에 검수한 결과는 ' + to + ' 에 옮겨 뒀어요';
}
const FINE = ['얼굴, 손가락, 발처럼 자잘한 곳이 뭉개지거나 서로 붙었나', '손잡이, 모서리, 장식처럼 자잘한 곳이 뭉개지거나 서로 붙었나'];
const EYES = [
  '부위가 빠졌거나, 개수나 비율, 붙은 자리가 이상한가',
  '둥글게 팬 곳, 혹, 긁힌 자국이 있나 (이런 것은 재서 못 찾아요)',
  '조각끼리 파고들거나 덜 붙어서 틈이 보이나',
  '납작해야 할 곳이 울퉁불퉁하거나, 매끈해야 할 곳에 각이 졌나',
  '텍스처에 얼룩, 이음매, 번진 글자, 앞뒤가 뒤섞인 무늬가 있나 (명암을 뺀 7_색만.png에서 보면 그늘과 헷갈리지 않아요)',
  '주문한 것과 다른 점이 있나 (만들라고 한 내용과 견주기)',
];
const cmds = {
  async 검수(a, env) {
    const f = a._[0] || stop('검수할 모델을 적어 주세요. 예: ' + env.me + ' 검수 모델.glb'),
      base = path.basename(f).replace(/\.(glb|kok)$/i, ''),
      out = a._[1] || a.o['결과'] || path.join(path.dirname(f), safe(base) + '_검수');
    if (/\.kok$/i.test(f)) stop('이미 번호가 있는 작업 파일이에요. 번호를 읽으려면 "읽기", 처음부터 다시 재려면 GLB로 "검수"를 하세요.');
    const X = await openAny(f, env),
      kok = path.join(out, safe(base) + '.kok');
    let old = '',
      no = null,
      from = '',
      w = null,
      lost = [];
    if (!fs.existsSync(kok)) [no, from] = kinNo(X, path.dirname(f), out);
    if (fs.existsSync(kok)) {
      let same = false;
      try {
        w = readWork(read(kok));
        no = w.no;
        same = Buffer.from(w.glb).equals(Buffer.from(X.bytes));
      } catch (e) {
        /* 깨진 작업 파일 */
      }
      if (same && !a.o['새로'] && !a.o['모두'])
        stop(
          '이 모델은 이미 검수한 결과가 있어요: ' +
            kok +
            '\n이어서 하려면 이 파일로 보기, 찍기를 쓰세요. 처음부터 다시 하려면 끝에 --새로 를 붙이세요 (전 결과는 옮겨 두고, 눈으로 찍은 번호는 이어받아요).',
        );
      old = putAway(out, kok);
      if (!same) {
        old += ' (모델이 바뀌어서 처음부터 다시 쟀어요)';
        if (w) lost = w.items.filter(i => i.by !== 'check');
        w = null;
      } else if (w.nW !== X.md.nW || w.nF !== X.M.nF) {
        lost = w.items.filter(i => i.by !== 'check');
        w = null;
      }
      if (w && w.edited) {
        X.md.label = w.label;
        X.S.parts = w.parts;
        X.edited = true;
        X.md.applyParts(w.parts.length);
        X.stats = partStats(X.M, X.md.nodeLabels(w.label, w.parts.length), w.parts.length);
      }
      if (lost.length)
        old +=
          '\n그 파일에 직접 찍은 번호 ' +
          lost.length +
          '개는 모델이 바뀌어서 옮기지 않았어요. 고쳐졌는지 보고, 남아 있으면 다시 찍으세요.\n' +
          lost
            .slice(0, 20)
            .map(
              i =>
                '- ' +
                (i.memo.trim() || '(메모 없음)') +
                ' | 좌표 ' +
                unturn(X.M, i.P)
                  .map(v => +v.toPrecision(4))
                  .join(', '),
            )
            .join('\n');
    }
    const r = check(X.M, X.md, env.say);
    if (r.shell.length) setCull(X.M, (X.shell = r.shell));
    X.M._bare = f => r.back[X.M.src[f]] > 0;
    env.say('번호 찍는 중', 0);
    for (const o of r.list) fromCheck(X, o);
    X.no = no || [];
    const again = [];
    if (!a.o['모두'])
      X.S.items
        .map((it, i) => i)
        .filter(i => wasNo(X, X.S.items[i]))
        .reverse()
        .forEach(i => {
          again.unshift(line(X, i).s.replace(/^\d+\. /, '- '));
          drop(X, i);
          r.list.splice(i, 1);
        });
    else X.no = X.no.filter(q => !X.S.items.some(it => wasNo({ ...X, no: [q] }, it)));
    /* 되살린 것은 지운 것에서 뺀다 */ const kept = w ? carry(X, w) : 0;
    if (kept)
      old += '\n직접 찍은 번호 ' + kept + '개는 그대로 이어받았어요 (' + (X.S.items.length - kept + 1) + '번부터). 필요 없으면 지우세요.';
    fs.mkdirSync(out, { recursive: true });
    await save(X, kok);
    write(path.join(out, '전체.png'), eight(X));
    X.S.items.forEach((it, i) => {
      env.say('번호별 그림', i / X.S.items.length);
      write(path.join(out, '번호별', String(i + 1).padStart(2, '0') + '.png'), around(X, i));
    });
    env.say('눈으로 볼 그림', 0);
    const eye = [];
    ['앞', '뒤', '왼쪽', '오른쪽', '위', '아래'].forEach((d, i) =>
      eye.push(write(path.join(out, '눈으로', i + 1 + '_' + d + '.png'), one(X, d))),
    );
    if (hasColor(X)) eye.push(write(path.join(out, '눈으로', '7_색만.png'), colors(X)));
    if (X.S.parts.length > 1)
      X.S.parts.slice(0, 12).forEach((p, i) => {
        const s = partSheet(X, i);
        if (s)
          eye.push(
            write(path.join(out, '눈으로', '부위_' + String(i + 1).padStart(2, '0') + '_' + safe(p.name).replace(/\s+/g, '_') + '.png'), s),
          );
      });
    const L = [],
      mine = X.S.items.length - kept,
      sure = X.S.items.slice(0, mine).filter(i => i.sure).length,
      items = X.S.items.slice(0, mine).map((it, i) => ({ ...line(X, i), it }));
    L.push(facts(X), '', mine ? '재서 찾은 것 ' + mine + '개 (확실 ' + sure + ', 의심 ' + (mine - sure) + ')' : '재서 찾은 흠은 없어요.');
    items.forEach(o => L.push(o.s));
    if (kept) L.push('', '이어받은 번호 ' + kept + '개', ...X.S.items.slice(mine).map((_, i) => line(X, mine + i).s));
    if (again.length)
      L.push(
        '',
        '전에 흠이 아니라고 지운 것 ' +
          again.length +
          '개는 이번에도 나왔지만' +
          (from ? ' (' + from + '에서 지운 것)' : '') +
          ' 번호를 찍지 않았어요. 다시 찍으려면 검수 끝에 --모두 를 붙이세요.',
        ...again,
      );
    if (r.notes.length) L.push('', '참고 (번호를 찍지 않은 것)', ...r.notes.map(n => '- ' + n));
    L.push(
      '',
      '잰 것: 구멍, 뒤집힌 면, 떠 있는 조각, 겹친 면, 바늘처럼 튀어나오거나 파인 점, 빛 방향, 한 겹 면, 좌우의 모양 차이, UV' +
        (hasColor(X) ? ', 둘레와 색이 다른 작은 조각 (큰 것 몇 개만)' : '') +
        '.',
      '못 잰 것: 둥글게 패거나 솟은 곳, 긁힌 자국, 모양이 어색한지, 뭉개졌는지, 한쪽에만 있는 작은 흠, 텍스처 무늬가 맞는지' +
        (hasColor(X) ? ', 무늬와 헷갈리는 색 얼룩' : '') +
        '. 이것은 그림을 보고 찾아야 해요.',
    );
    const rep = L.join('\n');
    fs.writeFileSync(
      path.join(out, '재서_찾은_것.txt'),
      '(검수한 바로 그때의 기록이에요. 그 뒤에 지우거나 옮긴 것은 여기에 안 나와요. 지금 번호는 "읽기"로 보세요.)\n\n' + rep + '\n',
    );
    fs.writeFileSync(
      path.join(out, '재서_찾은_것.json'),
      JSON.stringify(
        {
          about: '검수한 바로 그때의 기록. 지금 번호는 "읽기"로 보세요',
          model: X.S.name,
          stat: r.stat,
          notes: r.notes,
          items: items.map(({ o, it }, i) => ({
            n: i + 1,
            kind: it.what,
            sure: it.sure,
            memo: it.memo,
            place: fine(o),
            position: o.P,
            normal: o.nrm,
            mesh: o.src.prim.meshName,
            primitive: o.src.prim.primitive,
            triangle: o.src.tri,
            sizeOfModel: it.size / X.M.bb.diag,
            measured: it.num,
            alsoAt: r.list[i].also ? r.list[i].also.map(c => unturn(X.M, c)) : undefined,
            sharesTextureWith: r.list[i].alt ? r.list[i].alt.map(c => unturn(X.M, c)) : undefined,
            allTriangles: r.list[i].faces ? r.list[i].faces.slice(0, 2000).map(t => t - X.M.prims[X.M.facePrim[t]].faceStart) : undefined,
          })),
        },
        (k, v) => (typeof v === 'number' && !Number.isInteger(v) ? +v.toPrecision(6) : v),
        1,
      ),
    );
    const me = env.me,
      k = q(kok);
    console.log(
      (old ? old + '\n\n' : '') +
        rep +
        '\n\n다음 차례 (여기서 끝내지 마세요)\n' +
        [
          '1. ' +
            (X.S.items.length
              ? '번호마다 그림을 열어 정말 흠인지 보세요: ' +
                q(path.join(out, '번호별')) +
                '/01.png 부터. 자주색은 면의 뒤쪽이 보이는 곳이에요 (구멍 안이나 뒤집힌 면).\n   흠이 아니거나 일부러 그렇게 만든 것이면 지우세요 (뒤 번호가 앞으로 당겨지니 한 번에): ' +
                me +
                ' 지우기 ' +
                k +
                ' 3,5'
              : '재서 찾은 것은 없지만, 아래의 눈으로 보기는 꼭 하세요.'),
          '2. 눈으로 볼 그림 ' +
            eye.length +
            '장을 모두 여세요: ' +
            q(path.join(out, '눈으로')) +
            ' (부위 그림의 하늘색은 부위를 떼어 낸 자리라서 흠이 아니에요)\n   부위가 잘못 나뉘었으면(손이 몸통에 들어 있거나 다리 하나가 없거나): ' +
            me +
            ' 부위 ' +
            k,
          ...[FINE[X.M.humanoid ? 0 : 1], ...EYES.filter(s => hasColor(X) || !/7_색만/.test(s))].map(s => '   - ' + s),
          '   더 가까이: ' + me + ' 보기 ' + k + ' 앞 --가운데 그림.png@520,340 --확대 5',
          '3. 새로 찾은 흠은 찍으세요. 자리는 그림 가장자리의 자에 적힌 숫자로 읽어요.',
          '   ' +
            me +
            ' 찍기 ' +
            k +
            ' ' +
            q(path.join(out, '눈으로', '1_앞.png')) +
            ' 520,340 "왼손 손가락이 붙어 있어요" (확실하지 않으면 끝에 --의심)',
          '   찍을 때마다 네 각도 그림이 나와요. 열어서 맞는 자리인지 보고, 어긋났으면 옮기기를 쓰세요.',
          '4. 끝나면: ' + me + ' 마무리 ' + k,
        ].join('\n'),
    );
  },
  async 보기(a, env) {
    if (/^\d[\d,]*$/.test(a._[1] || '')) return cmds.확인(a, env); // 번호만 주면 그 번호를 보여 준다
    const f = a._[0] || stop('작업 파일이나 모델을 적어 주세요.'),
      X = await openAny(f, env),
      o = a.o,
      W = clamp(+(o['크기'] || 1100), 300, 2000),
      deg = k => {
        if (o[k] === undefined) return 0;
        const v = Number(o[k]);
        return Number.isFinite(v) ? v : stop('--' + k + ' 뒤에는 각도를 숫자로 적어요. 예: --' + k + ' 30');
      };
    let gone = null,
      d = null,
      at = null,
      zoom = +(o['확대'] || 1),
      part = -1,
      box = null,
      turned = '';
    if (a._[1] && !DIR[a._[1]])
      stop('방향은 ' + Object.keys(EN).join(', ') + ' 가운데 하나예요. 다른 각도는 --좌우 30 --위아래 20 처럼 적어요.');
    if (o['색만'] && o['회색']) stop('--색만 과 --회색 은 반대라서 함께 못 써요. 색만은 명암을 빼고, 회색은 색을 빼요.');
    const side = deg('좌우'),
      up = deg('위아래'),
      spin = o['좌우'] !== undefined || o['위아래'] !== undefined;
    if (a._[1]) {
      const [y, p] = DIR[a._[1]],
        flat = Math.abs(p) < 0.1;
      d = spin ? [y + (side * Math.PI) / 180, clamp((flat ? 0 : p) + (up * Math.PI) / 180, -1.553, 1.553)] : DIR[a._[1]];
      if (spin) turned = (side ? ' 좌우 ' + side : '') + (up ? ' 위아래 ' + up : '');
    } else if (spin) d = [(side * Math.PI) / 180, (clamp(up, -89, 89) * Math.PI) / 180]; // 이름과 각도를 함께 쓰면 그 방향에서부터 더 돌린다
    if (o['부위']) {
      part = partArg(X, o['부위']);
      box = [];
      const P = X.md.pos;
      for (let w = 0; w < X.md.nW; w++) if (X.md.label[w] === part) box.push([P[w * 3], P[w * 3 + 1], P[w * 3 + 2]]);
    }
    if (o['번호']) {
      const it = X.S.items[numArg(X, o['번호'])];
      at = it.P;
      d ||= dirToYawPitch(it.dir);
      if (!o['확대']) zoom = 5;
      if (part < 0) gone = cover(X, it, rotFrom(d[0], d[1])[2], X.M.bb.diag * 0.035);
    } else if (o['가운데']) {
      const m = /^(.*)@([\d.,x ]+)$/.exec(o['가운데']);
      if (!m) stop('--가운데 는 그림.png@가로,세로 로 적어요.');
      const s = spot(X, m[1], m[2]);
      at = s.h.P;
      d ||= [s.v.yaw, s.v.pitch];
      if (!o['확대']) zoom = 4;
    }
    d ||= DIR['앞'];
    if (o['숨기기'])
      gone = hideAll(
        X,
        gone,
        String(o['숨기기'])
          .split(',')
          .map(s => partArg(X, s.trim())),
      );
    const v = fitView(X, d[0], d[1], W, W, { zoom, at, box }),
      out = o['그림'] || path.join(path.dirname(f), '보기', nameFor(X, a, path.join(path.dirname(f), '보기'))),
      im = shot(X, v, {
        gone,
        pins: !o['번호없이'],
        tex: !o['회색'],
        flat: !!o['색만'],
        part,
        mark: o['번호없이'] ? null : tint(X),
        faint: o['번호'] ? [numArg(X, o['번호'])] : null,
        name: gone ? '' : ((a._[1] ? nameOf(a._[1]) + turned : '') + (o['색만'] ? ', 색만' : '')).trim(),
      });
    if (gone)
      label(
        im,
        (a._[1] ? nameOf(a._[1]) + turned : o['번호'] ? o['번호'] + '번 둘레' : '보기') + (o['색만'] ? ', 색만' : ''),
        10,
        10,
        true,
      );
    const s = sheet([{ im, v, part, gone }], 1);
    write(out, s);
    console.log(
      '그림: ' +
        out +
        (turned
          ? '\n' + a._[1] + '에서' + (side ? ' 좌우로 ' + side + '도' : '') + (up ? ' 위아래로 ' + up + '도' : '') + ' 돌려 본 그림'
          : '') +
        (o['색만'] && !hasColor(X) ? '\n이 모델에는 텍스처나 색이 없어서 한 가지 색으로만 보여요.' : '') +
        (gone
          ? '\n앞을 숨김: ' +
            gone.parts.map(p => X.S.parts[p].name + (o['번호'] && p === X.S.items[numArg(X, o['번호'])].part ? '의 앞쪽' : '')).join(', ') +
            ' (숨기고 그렸어요)'
          : '') +
        (im.miss.length && !o['번호없이'] ? '\n이 방향에서 안 보여서 안 그린 번호: ' + im.miss.join(', ') : '') +
        '\n이 그림의 자리로 찍을 수 있어요: ' +
        env.me +
        ' 찍기 ' +
        q(/\.kok$/i.test(f) ? f : '작업.kok') +
        ' ' +
        q(out) +
        ' 가로,세로 "메모"',
    );
  },
  찍기: (a, env) => marking(a, env, false),
  칠하기: (a, env) => marking(a, env, true),
  async 옮기기(a, env) {
    const f = needWork(a._[0]);
    await lock(f, async () => {
      const X = await openAny(f, env),
        i = numArg(X, a._[1]),
        { h, v } = spot(X, a._[2], a._[3]),
        it = X.S.items[i];
      if (it.kind === 'area') stop('칠한 번호는 옮기지 못해요. 지우기로 지우고 칠하기로 다시 칠하세요.');
      it.dir = [...v.R[2]];
      put(X, it, h);
      it.cam = { yaw: v.yaw, pitch: v.pitch };
      await save(X, f);
      tell(X, i, f, '옮겼어요.');
    });
  },
  async 메모(a, env) {
    const f = needWork(a._[0]);
    await lock(f, async () => {
      const X = await openAny(f, env),
        i = numArg(X, a._[1]),
        it = X.S.items[i];
      if (!a._[2]) stop('새 메모를 적어 주세요.');
      it.memo = tag(
        a._[2],
        it.by === 'check',
        a.o['의심'] !== undefined ? true : a.o['확실'] !== undefined ? false : it.sure === false,
      ).slice(0, 200);
      it.sure = !/의심\]/.test(it.memo);
      await save(X, f);
      console.log(line(X, i).s + sideTip(X, it));
    });
  },
  async 지우기(a, env) {
    const f = needWork(a._[0]);
    await lock(f, async () => {
      const X = await openAny(f, env),
        l = [
          ...new Set(
            (a._.slice(1).join(',') || stop('지울 번호를 적어 주세요. 예: 3,5'))
              .split(/[,\s]+/)
              .filter(Boolean)
              .map(s => numArg(X, s)),
          ),
        ].sort((p, q) => q - p);
      let kept = 0;
      for (const i of l) {
        const it = X.S.items[i];
        if (it.by === 'check') {
          (X.no ||= []).push(noOf(X, it));
          kept++;
        }
        drop(X, i);
      }
      await save(X, f);
      const dir = path.join(path.dirname(f), '번호별');
      if (fs.existsSync(dir)) renumber(dir, l);
      console.log(
        l.length +
          '개를 지웠어요. 남은 번호는 앞으로 당겨졌어요 (번호별 그림 이름도 함께).' +
          (kept
            ? '\n재서 찾은 것 ' +
              kept +
              '개는 흠이 아닌 것으로 기억해 둬요. 모델을 고쳐 다시 검수해도 같은 자리에는 번호를 찍지 않고 글로만 알려 줘요.'
            : '') +
          '\n' +
          (X.S.items.map((it, i) => i + 1 + '. ' + it.memo).join('\n') || '남은 번호가 없어요.'),
      );
    });
  },
  async 부위(a, env) {
    // 부위 보기와 고치기
    const f = a._[0] || stop('작업 파일을 적어 주세요.'),
      act = PARTS[a._[1]] || a._[1];
    if (!act) {
      const X = await openAny(f, env);
      return partList(X, f, env, '');
    }
    if (!['넣기', '이름', '합치기', '처음으로'].includes(act))
      stop('부위 뒤에는 넣기, 이름, 합치기, 처음으로 가운데 하나를 적어요. 아무것도 안 적으면 부위 목록과 그림이 나와요.');
    needWork(f);
    await lock(f, async () => {
      const X = await openAny(f, env),
        { md, S } = X,
        b = a._.slice(2),
        same = (p, s) => p.name.replace(/\s+/g, '') === s.replace(/\s+/g, ''),
        clean = s => {
          const v = String(s || '')
            .trim()
            .slice(0, 20);
          return v || stop('부위 이름을 적어 주세요.');
        },
        tot = md.areas().reduce((s, v) => s + v, 0);
      let said = '';
      if (act === '넣기') {
        const size = b.length > 3 ? +b[2] : 0,
          nm = clean(b[b.length > 3 ? 3 : 2]);
        if (b.length < 3 || (b.length > 3 && !(size > 1)))
          stop(
            '이렇게 적어 주세요: 부위 작업.kok 넣기 그림.png 520,340 오른팔 (그 자리의 덩어리를 통째로) 또는 부위 작업.kok 넣기 그림.png 520,340 40 오른팔 (반지름 40픽셀 안만)',
          );
        const { h, v } = spot(X, b[0], b[1]),
          was = md.facePart[h.face],
          W = [],
          P = md.pos,
          T = X.M.tri,
          WM = X.M.wmap;
        let to = S.parts.findIndex(p => same(p, nm));
        const fresh = to < 0;
        if (fresh) {
          if (S.parts.length >= 60) stop('부위는 60개까지 만들 수 있어요.');
          to = S.parts.length;
        }
        if (size) {
          const r = size * v.s,
            { st, li } = md.adj(),
            on = new Uint8Array(md.nW),
            go = [],
            push = w => {
              if (on[w] || md.label[w] !== was) return;
              const d = sub([P[w * 3], P[w * 3 + 1], P[w * 3 + 2]], h.P),
                z = dot(d, v.R[2]);
              if (Math.hypot(dot(d, v.R[0]), dot(d, v.R[1])) > r || z < -r * 2.2 || z > r) return;
              on[w] = 1;
              go.push(w);
            };
          for (let k = 0; k < 3; k++) push(WM[T[h.face * 3 + k]]);
          for (let i = 0; i < go.length; i++)
            for (let e = st[go[i]]; e < st[go[i] + 1]; e++) for (let k = 0; k < 3; k++) push(WM[T[li[e] * 3 + k]]);
          W.push(...go);
        } else {
          const s = md.lumpSet(md.faceLump[h.face], 0.05, false, fresh ? null : md.partLumps(to));
          for (let w = 0; w < md.nW; w++) if ((s[md.lump[w] >> 5] >>> (md.lump[w] & 31)) & 1) W.push(w);
        }
        const l = W.filter(w => md.label[w] !== to);
        if (!l.length)
          stop(
            W.length
              ? '그 자리는 이미 "' + S.parts[to].name + '"에 들어 있어요.'
              : '그 자리에는 옮길 면이 없어요. 반지름을 키우거나 자리를 다시 봐 주세요.',
          );
        if (fresh) S.parts.push({ name: nm, color: PART_COL[to % PART_COL.length], role: ROLE[nm] || '', keep: true });
        const A = md.areas(),
          from = [...new Set(l.map(w => S.parts[md.label[w]].name))];
        let sum = 0;
        for (const w of l) {
          sum += A[w];
          md.label[w] = to;
        }
        said =
          '모델 넓이의 ' +
          ((sum / tot) * 100).toFixed(1) +
          '%를 "' +
          from.join(', ') +
          '"에서 "' +
          S.parts[to].name +
          '"' +
          (fresh ? ' (새 부위)' : '') +
          '에 넣었어요.' +
          (size ? '' : ' 너무 많거나 적게 들어갔으면 자리 뒤에 반지름을 적으세요. 예: ' + b[1] + ' 40 ' + q(S.parts[to].name));
      } else if (act === '이름') {
        const i = partArg(X, b[0] || stop('이렇게 적어 주세요: 부위 작업.kok 이름 옷자락 치마')),
          nm = clean(b[1]);
        if (S.parts.some((p, j) => j !== i && same(p, nm))) stop('"' + nm + '" 부위가 이미 있어요. 하나로 만들려면 합치기를 쓰세요.');
        said = '"' + S.parts[i].name + '" 부위의 이름을 바꿨어요. 새 이름: ' + nm;
        S.parts[i].name = nm;
        S.parts[i].role = ROLE[nm] || '';
      } else if (act === '합치기') {
        const i = partArg(X, b[0] || stop('이렇게 적어 주세요: 부위 작업.kok 합치기 "부위 3" 몸통')),
          j = partArg(X, b[1] || stop('어디에 합칠지도 적어 주세요. 예: 합치기 "부위 3" 몸통'));
        if (i === j) stop('같은 부위예요.');
        for (let w = 0; w < md.nW; w++) if (md.label[w] === i) md.label[w] = j;
        said = '"' + S.parts[i].name + '" 부위를 "' + S.parts[j].name + '"에 합쳤어요.';
      } else {
        const n = autoParts(X.M, md);
        md.label = n.lab;
        S.parts = n.parts;
        X.edited = false;
        said = '부위를 처음부터 다시 나눴어요.';
      }
      if (act !== '처음으로') {
        X.edited = true;
        const live = new Set(md.label),
          keep = S.parts.map((_, i) => i).filter(i => live.has(i)),
          to = new Map(keep.map((i, k) => [i, k]));
        md.label = md.label.map(v => to.get(v));
        const gone = S.parts.filter((_, i) => !live.has(i)).map(p => p.name);
        S.parts = keep.map(i => S.parts[i]);
        if (gone.length && act === '넣기') said += ' "' + gone.join(', ') + '" 부위는 남은 것이 없어서 없앴어요.';
      }
      md.applyParts(S.parts.length);
      X.stats = md.stats = partStats(X.M, md.nodeLabels(md.label, S.parts.length), S.parts.length);
      await save(X, f);
      partList(X, f, env, said + '\n\n');
    });
  },
  async 확인(a, env) {
    const f = needWork(a._[0]),
      X = await openAny(f, env);
    for (const i of a._.length > 1
      ? a._.slice(1)
          .join(',')
          .split(/[,\s]+/)
          .filter(Boolean)
          .map(s => numArg(X, s))
      : X.S.items.map((_, i) => i))
      tell(X, i, f, '');
  },
  async 읽기(a, env) {
    const f = needWork(a._[0]),
      X = await openAny(f, env),
      out = a._[1] || f.replace(/\.kok$/i, '') + '_읽기';
    const L = [
      facts(X),
      '',
      '찍힌 곳 ' + X.S.items.length + '군데 (왼쪽과 오른쪽은 모델 자신을 기준으로 해요)',
      ...X.S.items.map((_, i) => line(X, i).s),
    ];
    write(path.join(out, '전체.png'), eight(X));
    X.S.items.forEach((_, i) => write(path.join(out, '번호별', String(i + 1).padStart(2, '0') + '.png'), around(X, i)));
    console.log(
      L.join('\n') +
        '\n\n그림: ' +
        q(path.join(out, '전체.png')) +
        ' (어디에 몇 번이 있는지), ' +
        q(path.join(out, '번호별')) +
        ' (번호마다 네 각도)\n번호가 찍힌 곳만 고치고 나머지는 그대로 두세요.',
    );
  },
  async 마무리(a, env) {
    const f = needWork(a._[0]),
      X = await openAny(f, env),
      out = path.dirname(f),
      it = X.S.items,
      k = i => (i.by === 'check' ? 0 : i.by === 'eye' ? 1 : 2);
    write(path.join(out, '전체.png'), eight(X));
    it.forEach((_, i) => write(path.join(out, '번호별', String(i + 1).padStart(2, '0') + '.png'), around(X, i)));
    const L = [
      '# ' + X.S.name + ' 검수 결과',
      '',
      it.length
        ? '고칠 곳 ' +
          it.length +
          '군데 (확실 ' +
          it.filter(i => i.sure !== false).length +
          ', 의심 ' +
          it.filter(i => i.sure === false).length +
          ')'
        : '고칠 곳을 못 찾았어요.',
      '',
    ];
    for (const [t, n] of [
      ['재서 찾은 것', 0],
      ['눈으로 본 것', 1],
      ['사람이 찍은 것', 2],
    ]) {
      const l = it.map((q, i) => [q, i]).filter(([q]) => k(q) === n);
      if (l.length) L.push('## ' + t, ...l.map(([, i]) => line(X, i).s), '');
    }
    let notes = [];
    try {
      notes = JSON.parse(fs.readFileSync(path.join(out, '재서_찾은_것.json'), 'utf8')).notes || [];
    } catch (e) {
      /* 재지 않은 파일 */
    }
    if (notes.length) L.push('## 참고 (번호를 찍지 않은 것)', ...notes.map(n => '- ' + n), '');
    fs.writeFileSync(path.join(out, '검수_결과.md'), L.join('\n'));
    console.log(
      L.join('\n') +
        '\n사용자에게 이렇게 주세요\n- ' +
        q(f) +
        ' : 이 파일을 3D 콕(같은 HTML을 브라우저로 연 것)에 끌어다 놓으면 ' +
        (it.length ? '번호가 그대로 보여요.' : '모델이 열려요. 고칠 곳을 직접 찍어 볼 수 있어요.') +
        '\n- ' +
        q(path.join(out, '전체.png')) +
        (it.length ? ' : 번호가 찍힌 그림' : ' : 여러 쪽에서 본 그림') +
        '\n- 의심으로 적은 것은 의심이라고 그대로 말하고, 눈으로 본 것과 재서 찾은 것을 나눠서 말하세요.',
    );
  },
};
const PARTS = { add: '넣기', put: '넣기', name: '이름', rename: '이름', merge: '합치기', reset: '처음으로' };
function partList(X, f, env, said) {
  // 부위마다 색을 칠하고 목록의 번호를 적은 그림
  const { md, S, M } = X,
    A = md.areas(),
    k = S.parts.length,
    sum = new Float64Array(k),
    by = S.parts.map(() => []);
  let tot = 0;
  for (let w = 0; w < md.nW; w++) {
    sum[md.label[w]] += A[w];
    tot += A[w];
    by[md.label[w]].push(w);
  }
  const col = S.parts.map(p => [1, 3, 5].map(i => parseInt(p.color.slice(i, i + 2), 16))),
    W = 480;
  const s = sheet(
    ['앞', '왼쪽', '뒤', '오른쪽', '앞왼쪽', '뒤오른쪽', '위', '아래'].map(d => {
      const v = fitView(X, ...DIR[d], W, W),
        im = shot(X, v, { name: EN[d], pins: false, tex: false, solid: true, mark: g => col[md.facePart[g]] });
      by.forEach((l, i) => {
        const o = [],
          st = Math.max(1, Math.floor(l.length / 90));
        for (let j = 0; j < l.length; j += st) {
          const h = atVertex(md, l[j], v.R[2]);
          if (md.facePart[h.face] === i && md.open(h, v.R[2])) o.push(project(v, h.P));
        }
        if (!o.length) return;
        const c = [0, 1].map(e => o.reduce((t, p) => t + p[e], 0) / o.length),
          p = o.reduce((m, p) => (Math.hypot(p[0] - c[0], p[1] - c[1]) < Math.hypot(m[0] - c[0], m[1] - c[1]) ? p : m)),
          t = String(i + 1),
          w = textW(t, 2) + 8;
        for (let y = 0; y < 22; y++)
          for (let x = 0; x < w; x++) px(im, p[0] - w / 2 + x, p[1] - 11 + y, y < 2 || y > 19 || x < 2 || x > w - 3 ? col[i] : PAPER);
        text(im, t, Math.round(p[0] - w / 2) + 4, Math.round(p[1]) - 8, 2, INK);
      });
      return { im, v };
    }),
    4,
  );
  const dir = path.join(path.dirname(f), '보기'),
    out = write(path.join(dir, nameFor(X, { _: ['', '부위'], o: {} }, dir)), s),
    me = env.me,
    g = q(/\.kok$/i.test(f) ? f : '작업.kok'),
    n1 = S.parts[0].name,
    n2 = (S.parts[1] || S.parts[0]).name;
  console.log(
    said +
      '부위 ' +
      k +
      '개 (숫자는 그림에 적힌 번호, 뒤는 넓이)\n' +
      S.parts.map((p, i) => '  ' + (i + 1) + '. ' + p.name + '  ' + ((sum[i] / tot) * 100).toFixed(1) + '%').join('\n') +
      '\n그림: ' +
      out +
      (said
        ? ''
        : '\n\n잘못 나뉘었으면 (모델은 안 바뀌고, 이름표만 바뀌어요)\n  ' +
          me +
          ' 부위 ' +
          g +
          ' 넣기 ' +
          q(out) +
          ' 가로,세로 ' +
          q(n1) +
          '   그 자리의 덩어리를 그 부위에. 없는 이름이면 새 부위\n  ' +
          me +
          ' 부위 ' +
          g +
          ' 이름 ' +
          q(n1) +
          ' 새이름\n  ' +
          me +
          ' 부위 ' +
          g +
          ' 합치기 ' +
          q(n2) +
          ' ' +
          q(n1) +
          '\n  ' +
          me +
          ' 부위 ' +
          g +
          ' 처음으로   자동으로 다시 나누기'),
  );
}
const tag = (m, measured, doubt) =>
  (measured ? (doubt ? '[잰 것, 의심] ' : '[잰 것] ') : doubt ? '[눈으로 봄, 의심] ' : '[눈으로 봄] ') +
  (doubt ? softWords : sureWords)(m.replace(/^\s*\[(잰 것|눈으로 봄)[^\]]*\]\s*/, '')).trim();
const partArg = (X, s) => {
  const i = X.S.parts.findIndex(p => p.name.replace(/\s+/g, '') === String(s).replace(/\s+/g, ''));
  if (i < 0) stop('그런 부위가 없어요: ' + s + '. 있는 부위: ' + X.S.parts.map(p => p.name).join(', '));
  return i;
};
const nameFor = (X, a, dir) => {
  let n = 1;
  try {
    n = fs.readdirSync(dir).length + 1;
  } catch (e) {
    /* 아직 없음 */
  }
  return (
    String(n).padStart(3, '0') +
    '_' +
    ([
      a._[1],
      a.o['부위'] && safe(a.o['부위']).replace(/\s+/g, '_'),
      a.o['번호'] ? a.o['번호'] + '번' : a.o['가운데'] ? '확대' : '',
      a.o['좌우'] && '좌우' + safe(a.o['좌우']),
      a.o['위아래'] && '위아래' + safe(a.o['위아래']),
      a.o['숨기기'] && safe(a.o['숨기기']).replace(/[\s,]+/g, '_') + '_숨김',
      a.o['색만'] && '색만',
      a.o['회색'] && '회색',
    ]
      .filter(Boolean)
      .join('_') || '각도') +
    '.png'
  );
};
function renumber(dir, gone) {
  const g = new Set(gone.map(i => i + 1)),
    l = fs
      .readdirSync(dir)
      .filter(n => /^\d+\.png$/.test(n))
      .sort();
  let k = 1;
  for (const n of l) {
    const i = parseInt(n, 10);
    if (g.has(i)) fs.unlinkSync(path.join(dir, n));
    else {
      const t = String(k++).padStart(2, '0') + '.png';
      if (t !== n) fs.renameSync(path.join(dir, n), path.join(dir, t));
    }
  }
}
const sideTip = (X, it) => {
  // 앞에서 본 그림의 왼쪽을 모델의 왼쪽으로 적기 쉽다
  const l = /왼|\bleft\b/i.test(it.memo),
    r = /오른|\bright\b/i.test(it.memo),
    bb = X.M.bb,
    x = (it.P[0] - bb.center[0]) / (bb.max[0] - bb.min[0] || 1);
  if (l === r || Math.abs(x) < 0.04 || l === x > 0) return '';
  return (
    '\n   확인: 메모에는 ' +
    (l ? '왼쪽' : '오른쪽') +
    '이라고 적었는데 이 자리는 모델의 ' +
    (l ? '오른쪽' : '왼쪽') +
    '이에요. 왼쪽과 오른쪽은 모델 자신을 기준으로 적어요. 메모가 틀렸으면 "메모", 자리가 틀렸으면 "옮기기"로 고치세요.'
  );
};
function tell(X, i, f, s) {
  const o = around(X, i),
    p = write(path.join(path.dirname(f), '번호별', String(i + 1).padStart(2, '0') + '.png'), o);
  console.log(
    (s ? s + '\n' : '') +
      line(X, i).s +
      '\n   네 각도 그림: ' +
      q(p) +
      (o.hid.length
        ? '\n   앞을 숨김: 이 자리를 가리는 것(' + o.hid.join(', ') + ')을 숨기고 그렸어요. 그림에도 "앞을 숨김"이라고 적혀 있어요.'
        : '') +
      sideTip(X, X.S.items[i]),
  );
}
async function marking(a, env, area) {
  const f = needWork(a._[0]),
    size = area ? +a._[3] : 0,
    memo = a._[area ? 4 : 3];
  if (area && !(size > 1)) stop('칠할 크기(그림에서의 반지름, 픽셀)를 적어 주세요. 예: 칠하기 작업.kok 그림.png 520,340 40 "메모"');
  if (!memo) stop('메모를 적어 주세요. 무엇이 이상하고 어떻게 고치면 되는지 한 줄로요.');
  await lock(f, async () => {
    const X = await openAny(f, env),
      { h, v, near } = spot(X, a._[1], a._[2]),
      it = newItem(X, area ? 'area' : 'point', h, v.R[2], tag(memo, false, a.o['의심'] !== undefined), {
        by: 'eye',
        sure: a.o['의심'] === undefined,
      });
    let n = 0;
    if (area) {
      const slot = freeSlot(X),
        P = X.md.pos,
        r = size * v.s,
        ws = [];
      X.md.near(h.P, r * 2.5, w => {
        const p = [P[w * 3], P[w * 3 + 1], P[w * 3 + 2]],
          d = sub(p, h.P);
        if (Math.hypot(dot(d, v.R[0]), dot(d, v.R[1])) > r) return;
        const g = atVertex(X.md, w, v.R[2]);
        if (X.md.open({ ...g, P: g.P }, v.R[2])) ws.push(w);
      });
      n = paintOn(X, slot, ws);
      if (!n) stop('그 범위에는 칠할 면이 없어요. 크기를 키우거나 자리를 다시 봐 주세요.');
      it.slot = slot;
      const c = areaSpot(X.md, it);
      if (c) put(X, it, c);
    }
    X.S.items.push(it);
    await save(X, f);
    tell(
      X,
      X.S.items.length - 1,
      f,
      X.S.items.length +
        '번을 ' +
        (area ? '칠했어요.' : '찍었어요.') +
        (near > 3 ? ' (적은 자리가 모델 밖이라 ' + near + '픽셀 옆의 가장자리에 찍었어요)' : ''),
    );
  });
}

const TAKES = {
  검수: ['결과', '새로', '모두'],
  보기: ['좌우', '위아래', '가운데', '확대', '번호', '부위', '숨기기', '회색', '색만', '번호없이', '크기', '그림'],
  찍기: ['의심', '확실'],
  칠하기: ['의심', '확실'],
  메모: ['의심', '확실'],
}; // 잘못 적은 옵션을 조용히 넘기지 않게
const ALIAS = {
  part: '부위',
  parts: '부위',
  check: '검수',
  inspect: '검수',
  view: '보기',
  look: '보기',
  mark: '찍기',
  add: '찍기',
  paint: '칠하기',
  move: '옮기기',
  memo: '메모',
  note: '메모',
  remove: '지우기',
  delete: '지우기',
  zoom: '확인',
  verify: '확인',
  read: '읽기',
  finish: '마무리',
  done: '마무리',
};
const OPT = {
    all: '모두',
    color: '색만',
    colour: '색만',
    flat: '색만',
    doubt: '의심',
    maybe: '의심',
    sure: '확실',
    zoom: '확대',
    at: '가운데',
    part: '부위',
    num: '번호',
    yaw: '좌우',
    hide: '숨기기',
    pitch: '위아래',
    gray: '회색',
    grey: '회색',
    out: '결과',
    size: '크기',
    new: '새로',
    image: '그림',
    plain: '번호없이',
  },
  FLAG = new Set(['의심', '확실', '회색', '색만', '새로', '모두', '번호없이']);
export async function main(argv, env) {
  const a = { _: [], o: {} };
  for (let i = 0; i < argv.length; i++) {
    const s = argv[i].normalize('NFC');
    if (s.startsWith('--') && s.length > 2) {
      const [k0, v0] = s.slice(2).split(/=(.*)/s),
        k = OPT[k0] || k0;
      a.o[k] = v0 !== undefined ? v0 : FLAG.has(k) ? true : argv[++i];
    } else a._.push(argv[i]);
  }
  const c0 = (a._.shift() || '').normalize('NFC'),
    c = ALIAS[c0.toLowerCase()] || c0;
  if (!c || c === '도움말' || c0 === 'help' || a.o.help) return console.log(env.usage);
  let last = 0;
  env.say = (t, p) => {
    if (!process.stderr.isTTY) return;
    const n = Date.now();
    if (n - last > 200) {
      last = n;
      process.stderr.write('\r' + t + ' '.repeat(12));
    }
  };
  if (!cmds[c]) {
    if (/\.glb$/i.test(c0)) {
      a._.unshift(c0);
      return go('검수');
    }
    if (/\.kok$/i.test(c0)) {
      a._.unshift(c0);
      return go('읽기');
    }
    console.error('모르는 명령이에요: ' + c0 + '\n\n' + env.usage);
    process.exitCode = 2;
    return;
  }
  return go(c);
  async function go(n) {
    try {
      const ok = TAKES[n] || [],
        odd = Object.keys(a.o).filter(k => !ok.includes(k));
      if (odd.length)
        stop(
          '"' +
            n +
            '"에서 쓸 수 없는 옵션이에요: ' +
            odd.map(k => '--' + k).join(', ') +
            (ok.length ? '\n쓸 수 있는 것: ' + ok.map(k => '--' + k).join(' ') : '') +
            '\n쓰는 법을 보려면 아무것도 적지 말고 ' +
            env.me,
        );
      await cmds[n](a, env);
    } catch (e) {
      if (e instanceof Stop || e.user) {
        console.error(e.message);
        process.exitCode = 1;
      } else {
        console.error('명령을 끝내지 못했어요: ' + (e.stack || e));
        process.exitCode = 1;
      }
    }
  }
}
