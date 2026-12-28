import { analyze, quit, how } from './run.js';
import { framed, preview, GET, canFocus, host, hostReady, desk, HERE } from './env.js';
import { both, tr, isEn, setEn, firstLang, keepLang, capture, relabel, partName, koPart, placeWords, TAG, SAMPLE, WORK } from './lang.js';
import { zip, unzip } from './zip.js';
import { Renderer } from './gl.js';
import {
  Camera,
  Sheet,
  Tile,
  boxOf,
  partStats,
  layoutAll,
  layoutPart,
  layoutSpin,
  layoutUV,
  texTargets,
  sideways,
  spotNames,
  nameLine,
  rotFrom,
  dirToYawPitch,
  dot,
  sub,
  add,
  mul,
  norm,
  cross,
  len,
  clamp,
} from './view.js';
import { Model } from './model.js';
import { splitGLB } from './glb.js';
import { UserError } from './codecs.js';
import { openExport } from './exporter.js';
import { PART_COL, autoParts, levelParts } from './parts.js';
import { placeOf, dirsFor, areaSpot, atVertex, coverOf, unturn, sureWords } from './place.js';
import { packWork, unpackWork, autoSave, autoLoad, autoList, autoSwap, sameWork, autoClear, give } from './store.js';
import { makeSample } from './sample.js';
import { openHelp, redrawHelp } from './help.js';
import { cutMap, cutAt, ownAt, cutRect } from './holes.js';

const C = window.CONFIG,
  $ = s => document.querySelector(s),
  el = (t, c, x) => {
    const e = document.createElement(t);
    if (c) e.className = c;
    if (x !== undefined) e.textContent = x;
    return e;
  };
const icon = n => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
    u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  u.setAttribute('href', '#i-' + n);
  s.append(u);
  return s;
};
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

let R = null,
  md = null,
  M = null;
const cam = new Camera(),
  sheet = new Sheet();
const S = {
  tool: 'mark',
  items: [],
  sel: null,
  parts: [],
  page: 'all',
  edit: false,
  editPart: -1,
  level: -1,
  brush: C.brush.start,
  hover: null,
  name: '',
  bytes: null,
  sample: false,
  undo: [],
  redo: [],
  saved: true,
  nextId: 1,
  ghostT: Infinity,
  sizeT: 0,
  sizes: {},
  quiet: false,
  renaming: -1,
};
window.__kok = {
  how,
  tip: () => under.q,
  S,
  cam,
  sheet,
  get md() {
    return md;
  },
  get M() {
    return M;
  },
  get R() {
    return R;
  },
  get panes() {
    return panes;
  },
  onSheet: h => onSheet(h),
  onModel: h => onModel(h),
  setPage: g => setPage(g),
  pick: (k, x, y) => pick(k, x, y),
  pinsOn: k => pinsOn(k),
  headAt: q => headAt(q),
  get inset() {
    return inset;
  },
  cut: () => cutMap(R, cutT, sheet.tiles, md),
  cover: (i, u, o) => coverOf(md, S.items[i], u || goodDir(S.items[i]), M.bb.diag * 0.035, o),
  goodDir: i => goodDir(S.items[i]),
}; // 시험용

// ───────── 화면 두 칸 ─────────
const mkPane = id => ({
  id,
  el: $('#' + id),
  ov: $('#' + id + ' .ov'),
  t: null,
  geom: true,
  over: true,
  motion: 0,
  ids: null,
  view: id === 'L' ? cam : sheet,
  w: 1,
  h: 1,
  rect: null,
});
const panes = { L: mkPane('L'), R: mkPane('R') },
  inset = { t: null, on: false, hit: null, geom: false, x: 14 };
let dpr = 1,
  slow = false,
  tFull = 0,
  raf = 0,
  H = 0;
const rgbOf = c => 'rgb(' + c.slice(0, 3).map(v => Math.round(v * 255)) + ')',
  BG = { L: [0.812, 0.835, 0.871, 1], R: [1, 1, 1, 1] },
  now = () => performance.now();
function kick() {
  if (!raf) raf = requestAnimationFrame(frame);
}
const dirty = (p, geom) => {
  for (const k of p ? [p] : ['L', 'R']) {
    panes[k].over = true;
    if (geom) {
      panes[k].geom = true;
    }
  }
  kick();
};
const moving = k => {
  panes[k].motion = now();
  panes[k].geom = true;
  kick();
};

let mineOf = null;
const lumpMax = () => 0.013 * Math.pow(S.brush / 8, 3); // 크기 8이면 전체 넓이의 1.3%까지, 20이면 20%까지 한 덩어리로 고를 수 있다

function resize() {
  if (!R) return;
  dpr = Math.min(2, window.devicePixelRatio || 1);
  if (R.soft) dpr = 1;
  const g = $('#gl'),
    w = $('#work').getBoundingClientRect();
  // 목록 밑으로는 그리지 않는다. 좁은 창에서 목록이 아래를 덮으면 어떤 크롬은 캔버스의 위쪽을 잘라 버린다
  const ends = Object.values(panes).map(p => p.el.getBoundingClientRect()),
    gw = Math.max(...ends.map(r => r.right)) - w.left,
    gh = Math.max(...ends.map(r => r.bottom)) - w.top;
  g.style.width = gw + 'px';
  g.style.height = gh + 'px';
  g.width = Math.round(gw * dpr);
  g.height = Math.round(gh * dpr);
  H = g.height;
  for (const k in panes) {
    const p = panes[k],
      r = p.el.getBoundingClientRect(),
      W = Math.max(8, Math.round(r.width * dpr)),
      HH = Math.max(8, Math.round(r.height * dpr)),
      oldW = p.view.w,
      oldH = p.view.h;
    p.x = r.left - w.left;
    p.y = r.top - w.top;
    p.w = r.width;
    p.h = r.height;
    p.rect = [Math.round(p.x * dpr), H - Math.round(p.y * dpr) - HH, W, HH];
    p.t ||= {};
    R.ensure(p.t, W, HH);
    p.view.w = W / dpr;
    p.view.h = HH / dpr;
    p.ov.width = W;
    p.ov.height = HH;
    p.ids = null;
    if (k === 'L' && md && oldW > 1 && (oldW !== p.view.w || oldH !== p.view.h)) {
      const f = (w, h) => {
        const c = new Camera();
        c.fit(M.bb, w, h);
        return c.dist;
      };
      const q = f(p.view.w, p.view.h) / f(oldW, oldH);
      cam.dist *= q;
      if (cam.home) cam.home.dist *= q;
    } // 칸이 좁아져도 보이던 만큼 보이게
    if (k === 'R' && md && (oldW !== p.view.w || oldH !== p.view.h)) {
      const r2 = sheet.z / (sheet.fitZ || sheet.z),
        x = sheet.cx,
        y = sheet.cy,
        own = x !== sheet.fx || y !== sheet.fy;
      fitSheet();
      sheet.z *= r2;
      if (own) {
        sheet.cx = x;
        sheet.cy = y;
      }
    } // 키우거나 밀어 놓았으면 보던 곳을 그대로 둔다
  }
  if (md && S.page === 'all' && !S.turn && !S.edit && sheet.tiles.length && Math.abs(sheet.z / (sheet.fitZ || sheet.z) - 1) < 0.02) {
    const a = (sheet.w - 150) / Math.max(200, sheet.h - 130);
    if (Math.abs(a / (sheet.asp || a) - 1) > 0.02) setPage('all');
  } // 좁혔다가 되돌리면 앞뒤도 다시 나란히
  inset.t ||= {};
  R.ensure(inset.t, Math.round(186 * dpr), Math.round(186 * dpr));
  fitHint();
  for (const m of document.querySelectorAll('#items textarea')) tall(m);
  dirty(null, true);
}

const ALL = new Uint32Array(8).fill(0xffffffff);
const hiPart = hl => {
  const i = hl ? made(S.hover, hl) : -1;
  return i < 0 || allOf(i) ? i : i + 256;
};
function frame() {
  raf = 0;
  if (!R || !md) return;
  const t = now();
  let again = false;
  const gl = R.gl;
  for (const k in panes) {
    const p = panes[k];
    if (!p.geom) continue;
    const mv = t - p.motion < (slow ? 220 : 90) || (drag && drag.nav === k);
    if (k === 'R' && uvOn()) {
      const v = sheet.uvViews(),
        q = !(mv && slow);
      R.uvPage(p.t, v, BG.R, q, M.uvInfo.overlap > 0.001 && S.items.some(i => i.slot));
      p.ids = null;
      p.pinVis = null;
      p.moved = mv;
      p.plain = !q;
      p.over = true;
      if (mv) again = true;
      else p.geom = false;
      continue;
    }
    const views = k === 'L' ? [cam.view()] : sheet.views();
    p.ids = null;
    p.plain = mv;
    if (mv) {
      R.color(p.t, views, {
        lod: slow,
        bake: true,
        edge: dpr,
        bg: BG[k],
        cap: k === 'R' || md.hidden > 0,
        under: k === 'R' && underR(false),
      });
      p.moved = true;
      again = true;
    } else {
      const un = k === 'R' && underR(true),
        t0 = now();
      if (k === 'R') views.forEach(v => (v.wall = !!sheet.tiles[v.tile].wall));
      /* 벽은 방금 쟀다 */ R.color(p.t, views, { bg: BG[k], cap: k === 'R' || md.hidden > 0, under: un });
      R.ids(p.t, views);
      p.geom = false;
      p.moved = false;
      p.pinVis = null;
      if (!tFull && k === 'L') {
        gl.bindFramebuffer(gl.FRAMEBUFFER, p.t.fb);
        R.finish();
        tFull = now() - t0;
        slow = tFull > 45;
      }
    }
    p.over = true;
  }
  if (inset.geom && inset.on) {
    const v = insetView();
    R.color(inset.t, [v], { lod: slow, bake: true, bg: [0.95, 0.96, 0.975, 1], cap: true, under: insetCut(), cut: R.tCutI });
    inset.geom = false;
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, $('#gl').width, H);
  gl.clearColor(0.83, 0.85, 0.88, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  const hl =
    S.hover && !S.stroke && !S.quiet && !S.pinHot && (S.edit ? S.editPart >= 0 : S.tool === 'hide')
      ? md.lumpSet(S.hover.lump, lumpMax(), !S.edit, S.edit ? mine() : null)
      : null;
  const eye = S.eye >= 0 && !S.edit && !S.stroke ? S.eye : -1; // 눈 단추에 마우스를 올린 부위
  for (const k in panes) {
    const p = panes[k];
    R.show(p.t, null, p.rect, {
      plain: p.plain,
      uv: k === 'R' && uvOn(),
      line: uvLine(),
      isl: uvOn() && S.hover && !S.stroke && !S.quiet && S.tool !== 'hide' && md.hasUV(S.hover.face) ? md.isl[M.tri[S.hover.face * 3]] : -1,
      tint: S.edit ? 0.74 : 0,
      hi: eye < 0 ? hl : ALL,
      hiP: eye < 0 ? hiPart(hl) : eye,
      edge: dpr,
      hiCol: S.edit && S.editPart >= 0 ? hex(S.parts[S.editPart].color).map(v => v / 255) : [0.95, 0.35, 0.2],
    });
  }
  if (inset.on) {
    const p = panes.R,
      s = inset.t.w;
    R.show(inset.t, null, [p.rect[0] + Math.round(inset.x * dpr), p.rect[1] + Math.round(58 * dpr), s, s], { plain: true });
  }
  placeLabels();
  for (const k in panes) drawOver(panes[k]);
  placePop();
  if (again) kick();
}

// ───────── 자리 찾기 ─────────
function idsOf(k) {
  const p = panes[k];
  if (p.geom) {
    p.motion = 0;
    p.geom = true;
    const d = drag;
    if (d && d.nav === k) return null;
    frame();
  }
  if (!p.t.hasID) return null;
  return (p.ids ||= R.readIDs(p.t));
}
const pixAt = (k, x, y) => {
  const t = panes[k].t,
    px = Math.floor(x * dpr),
    py = Math.floor(y * dpr);
  return px < 0 || py < 0 || px >= t.w || py >= t.h ? -1 : (t.h - 1 - py) * t.w + px;
};
const pc = v => (Math.floor(v * dpr) + 0.5) / dpr;
export function pick(k, x, y) {
  const ids = idsOf(k);
  if (!ids) return null;
  const i = pixAt(k, x, y);
  if (i < 0) return null;
  const q = ids[i];
  if (!q) return null;
  const tile = k === 'R' ? sheet.tiles[q >>> 25] : null;
  if (k === 'R' && !tile) return null;
  if (tile && tile.tex) return uvPick(q, tile, x, y);
  const ray = panes[k].view.ray(pc(x), pc(y), tile),
    f = md.exact((q & 33554431) - 1, ray, tile ? tile.part : -1),
    h = md.hitFace(f, ray);
  h.k = k;
  h.tile = tile;
  h.part = md.facePart[f];
  h.lump = md.faceLump[f];
  h.x = x;
  h.y = y;
  return h;
}
// ───────── UV 도면 ─────────
const uvOn = () => S.page === 'uv',
  turnOn = () => S.turn && !uvOn(),
  uvLine = () => {
    const n = md.islN || 1;
    return clamp((Math.sqrt((sheet.tiles.length * sheet.z * sheet.z) / n) - 5) / 30, 0.1, 0.62);
  }; // 조각이 화면에서 아주 작을 때는 선을 옅게
function uvPick(q, t, x, y) {
  const u = ((pc(x) - sheet.w / 2) / sheet.z + sheet.cx - t.ox) / t.aw,
    v = 1 - ((sheet.h / 2 - pc(y)) / sheet.z + sheet.cy - t.oy),
    h = md.uvHit((q & 33554431) - 1, u, v);
  return Object.assign(h, { k: 'R', tile: t, uv: [u, v], part: md.facePart[h.face], lump: md.faceLump[h.face], x, y });
}
function uvSpot(h) {
  // 모델의 한 점이 도면 어디인지
  if (!md.hasUV(h.face)) return [];
  const m = md.matOf(h.face),
    t = sheet.tiles.find(q => q.tex.mats.has(m));
  if (!t) return [];
  let [u, v] = md.uvSpot(h);
  if (u < 0 || u > 1) u -= Math.floor(u);
  if (v < 0 || v > 1) v -= Math.floor(v);
  const s = [sheet.w / 2 + (t.ox + u * t.aw - sheet.cx) * sheet.z, sheet.h / 2 - (t.oy + 1 - v - sheet.cy) * sheet.z, 0],
    ins = s[0] >= 0 && s[1] >= 0 && s[0] < sheet.w && s[1] < sheet.h;
  return [{ t, s, f: 1, ins, vis: ins }];
}
const unitR = h =>
  uvOn()
    ? md.hasUV(h.face)
      ? md.uvScale(h.face, (sheet.tiles.find(q => q.tex.mats.has(md.matOf(h.face))) || sheet.tiles[0]).aw) / sheet.z
      : 1
    : sheet.px();
// 지금 화면에서 그 점이 보이는지
function visFn(k, tile, ids, slack = 0) {
  const p = panes[k],
    v = p.view,
    tIdx = tile ? sheet.tiles.indexOf(tile) : 0,
    W = p.t.w,
    HH = p.t.h,
    base0 = M.bb.diag * 0.0012,
    cache = new Map();
  const R2 = tile ? tile.R[2] : cam.R[2],
    plane = f => {
      let c = cache.get(f);
      if (!c) {
        const [a, b, d] = md.corners(f),
          n = cross(sub(b, a), sub(d, a)),
          l = len(n) || 1;
        cache.set(f, (c = { a, n: mul(n, 1 / l) }));
      }
      return c;
    };
  const rim = V => {
    const s = v.project(V, tile),
      d = Math.max(3, Math.round(5 * dpr));
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [0.7, 0.7],
      [-0.7, 0.7],
      [0.7, -0.7],
      [-0.7, -0.7],
    ]) {
      const X = Math.floor(s[0] * dpr + dx * d),
        Y = Math.floor(s[1] * dpr + dy * d);
      if (X < 0 || Y < 0 || X >= W || Y >= HH) continue;
      const q = ids[(HH - 1 - Y) * W + X];
      if (!q || (tile && q >>> 25 !== tIdx)) return true;
    }
    return false;
  }; // 그림의 가장자리인가
  return Object.assign(
    (V, nv) => {
      // nv: 점이 보는 쪽을 향한 정도. 등진 점은 뒷면이 보일 때만
      const s = v.project(V, tile),
        px = Math.floor(s[0] * dpr),
        py = Math.floor(s[1] * dpr),
        one = (tile ? v.px() : v.px(V)) / dpr,
        tol = Math.min(base0, one * 4) + slack + (one * 2.2) / Math.max(Math.abs(nv), 0.12);
      for (const [dx, dy] of [
        [0, 0],
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const X = px + dx,
          Y = py + dy;
        if (X < 0 || Y < 0 || X >= W || Y >= HH) continue;
        const q = ids[(HH - 1 - Y) * W + X];
        if (!q || (tile && q >>> 25 !== tIdx)) continue;
        const pl = plane((q & 33554431) - 1),
          r = v.ray((X + 0.5) / dpr, (Y + 0.5) / dpr, tile),
          dn = dot(pl.n, r.d);
        if (nv < 0.02 && dn < 0) continue;
        let Q;
        if (Math.abs(dn) < 0.03) Q = pl.a;
        else Q = add(r.o, r.d, dot(sub(pl.a, r.o), pl.n) / dn);
        if (Math.abs(dot(sub(V, Q), R2)) < tol) return true;
        if (dx === 0 && dy === 0 && dot(sub(V, Q), R2) < -tol * 4) return false;
      }
      return false;
    },
    { rim },
  );
}
// 3D의 한 점이 펼친 그림 어디에 보이는지. 잘 보이는 차례
function onSheet(h) {
  if (uvOn()) return uvSpot(h);
  const n = md.smoothN(h),
    o = [],
    pr = panes.R,
    ids = S.turn && pr.t.hasID && !pr.geom ? (pr.ids ||= R.readIDs(pr.t)) : null; // 돌려 보는 동안에는 다른 부위 뒤로 갈 수 있다
  for (const t of sheet.tiles) {
    if (t.part !== h.part) continue;
    const f = dot(t.R[2], n),
      s = sheet.project(h.P, t),
      ins = s[0] >= 0 && s[1] >= 0 && s[0] < sheet.w && s[1] < sheet.h;
    o.push({
      t,
      s,
      f,
      ins,
      vis: ins && !md.gone(h) && md.open(h, t.R[2], undefined, t.part) && (!ids || sheet.tiles[ids[pixAt('R', s[0], s[1])] >>> 25] === t),
    });
  }
  const at = q => q.f + (0.9 * dot(q.t.R[2], sub(h.P, q.t.c))) / (len([q.t.box.x1 - q.t.box.x0, q.t.box.y1 - q.t.box.y0, 0]) || 1);
  return o.sort((a, b) => b.vis - a.vis || (a.vis ? b.f - a.f : at(b) - at(a))); // 안 보이는 자리는 가까운 쪽 그림에
}
function onModel(h) {
  const s = cam.project(h.P),
    ins = s[0] >= 0 && s[1] >= 0 && s[0] < cam.w && s[1] < cam.h;
  return { s, vis: ins && !md.gone(h) && md.seenFrom(h, cam.eye), ins };
}

// ───────── 그 자리가 보이게 돌리기 ─────────
let anim = null;
function goodDir(h, tg = cam.target, dist = cam.dist) {
  // 지금 방향에서 가장 조금 돌려서 잘 보이는 방향. 정말 안 막히는지 광선으로 확인한다. tg, dist: 가서 볼 자리와 거리
  const n = md.smoothN(h),
    cur = cam.R[2],
    eye = d => add(tg, d, dist),
    c = [];
  if (dot(cur, n) > 0.45 && md.seenFrom(h, eye(cur))) return cur;
  for (let i = 0; i <= 10; i++) c.push(norm(add(mul(cur, 1 - i / 10), n, i / 10)));
  const u = norm(cross(n, Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])),
    v = cross(n, u);
  for (const r of [0.3, 0.6, 0.9, 1.15, 1.35])
    for (let a = 0; a < 12; a++)
      c.push(norm(add(add(n, u, Math.tan(r) * Math.cos((a * Math.PI) / 6)), v, Math.tan(r) * Math.sin((a * Math.PI) / 6))));
  const L = [];
  for (const d of c) {
    const f = dot(d, n);
    if (f < 0.12 || dot(d, h.n) < 0.06) continue;
    L.push({ d, s: Math.min(f, 0.8) * 1.5 + dot(d, cur) * 0.55 - Math.max(0, Math.abs(d[1]) - 0.3) * 1.1 });
  }
  L.sort((a, b) => b.s - a.s);
  for (const { d } of L) if (md.seenFrom(h, eye(d))) return d;
  if (L.length) L[0].d.shut = true;
  return L.length ? L[0].d : n;
}
const canSee = h => !aimAt(h).d.shut;
let paintVer = 0;
const reach = new WeakMap();
function reachOf(it) {
  // 칠한 곳이 어디까지인지. 번호가 그 위를 덮지 않게, 목록에서 누르면 알맞게 다가가게
  if (it.kind !== 'area' || !it.slot) return null;
  const e = reach.get(it);
  if (e && e.v === paintVer) return e;
  const l = [],
    P = md.pos,
    lo = [1e30, 1e30, 1e30],
    hi = [-1e30, -1e30, -1e30];
  for (let w = 0; w < md.nW; w++) if (md.slot[w] === it.slot && md.wt[w] > 127) l.push(w);
  if (!l.length) return null;
  const st = Math.ceil(l.length / 300),
    pts = [];
  l.forEach((w, i) => {
    for (let k = 0; k < 3; k++) {
      const v = P[w * 3 + k];
      if (v < lo[k]) lo[k] = v;
      if (v > hi[k]) hi[k] = v;
    }
    if (i % st === 0) pts.push([P[w * 3], P[w * 3 + 1], P[w * 3 + 2]]);
  });
  const o = { v: paintVer, pts, d: len(sub(hi, lo)) };
  reach.set(it, o);
  return o;
}
function aimAt(h, near, own) {
  // 어디를, 어느 쪽에서, 얼마나 떨어져 볼지. near: 목록에서 고른 것이라 그 자리가 잘 보이는 거리로 간다. 칠한 곳이면 화면의 4분의 1쯤
  const H = cam.home.dist,
    D = cam.dist,
    e = reachOf(h),
    F = clamp(e ? e.d / (0.56 * cam.tan * Math.min(1, cam.w / cam.h)) : H * 0.3, H * 0.16, H),
    far = near ? D > F * 1.15 : false,
    close = D < F * (near ? 0.6 : 0.3);
  let dist = far || close ? F : D;
  const whole = dist > H * 0.85;
  let tg = whole ? cam.home.target : near || close ? h.P : cam.target;
  const pickDir = () => {
    const g = goodDir(h, tg, dist),
      back = own && own.dir && dot(own.dir, md.smoothN(h)) > 0.15 && md.seenFrom(h, add(tg, own.dir, dist));
    return back && (own.by || g !== cam.R[2]) ? own.dir : g;
  }; // own: 찍을 때 보던 쪽이 막히지 않으면 그쪽에서 본다. 흠이 드러나던 각도라서
  const turned = d => {
    const [yaw, pitch] = dirToYawPitch(d, cam.yaw);
    let dy = yaw - cam.yaw;
    dy -= Math.round(dy / 2 / Math.PI) * 2 * Math.PI;
    return Object.assign(new Camera(), cam, { yaw: cam.yaw + dy, pitch: clamp(pitch, -1.5, 1.5), target: tg, dist });
  };
  if (whole && !near && D > H * 0.85) tg = cam.target;
  let d = pickDir(),
    c = turned(d);
  if (near && d.shut && dist < H * 0.7) {
    dist = H * 0.7;
    d = pickDir();
    c = turned(d);
  }
  /* 어디서도 안 보이는 자리는 모델 속으로 들어가지 않게 밖에서 본다 */ const s = c.project(h.P),
    m = whole ? 0.02 : 0.16,
    out =
      s[0] < cam.w * m || s[0] > cam.w * (1 - m) || s[1] < cam.h * m || s[1] > cam.h * (1 - m) || s[2] < dist * 0.4 || s[2] > dist * 2.5;
  if (out && tg !== h.P) {
    tg = whole ? cam.home.target : h.P;
    d = pickDir();
    c = turned(d);
  }
  return { d, c }; // 모델이 다 보이는 크기면 가운데에 둔 채로 돌리기만 한다
}
function lookAt(h, near, own) {
  const { c } = aimAt(h, near, own);
  const a = { yaw: cam.yaw, pitch: cam.pitch, t: cam.target, d: cam.dist },
    b = { yaw: c.yaw, pitch: c.pitch, t: [...c.target], d: c.dist };
  if (Math.abs(a.yaw - b.yaw) + Math.abs(a.pitch - b.pitch) + len(sub(a.t, b.t)) / cam.rad + Math.abs(a.d - b.d) / cam.rad < 0.01) return;
  const t0 = now(),
    T = tFull > 400 ? 1 : 380;
  anim = () => {
    const u = clamp((now() - t0) / T, 0, 1),
      e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
    cam.yaw = a.yaw + (b.yaw - a.yaw) * e;
    cam.pitch = a.pitch + (b.pitch - a.pitch) * e;
    cam.target = add(a.t, sub(b.t, a.t), e);
    cam.dist = a.d + (b.d - a.d) * e;
    if (u < 1) {
      moving('L');
      requestAnimationFrame(() => anim && anim());
    } else {
      anim = null;
      panes.L.motion = 0;
      dirty('L', true);
      if (S.hover && hvArg) setTimeout(() => !drag && !anim && S.hover && hover(...hvArg), 60);
    }
  };
  anim();
  return c;
}
function showOnSheet(h) {
  // 펼친 그림에서 그 자리가 보이게
  if (uvOn()) {
    const o = onSheet(h)[0];
    if (o && !o.ins) {
      sheet.cx += (o.s[0] - sheet.w / 2) / sheet.z;
      sheet.cy -= (o.s[1] - sheet.h / 2) / sheet.z;
      panes.R.motion = 0;
      dirty('R', true);
    }
    return;
  }
  if (S.page !== 'all' && S.page !== h.part) setPage(h.part);
  let o = onSheet(h)[0];
  if (!o) return;
  if (o.vis) return;
  if (!o.ins || o.s[0] < 0) {
    const x = o.t.ox + dot(o.t.R[0], sub(h.P, o.t.c)),
      y = o.t.oy + dot(o.t.R[1], sub(h.P, o.t.c));
    sheet.cx = x;
    sheet.cy = y;
    panes.R.motion = 0;
    dirty('R', true);
  }
}

// ───────── 오른쪽 작은 창: 펼친 그림에 바로 안 보이는 자리 ─────────
function insetView() {
  const h = inset.hit,
    n0 = md.smoothN(h),
    seen = h.look !== undefined ? h.look : (h.look = dirsFor(n0).find(d => dot(d, h.n) > 0.15 && md.open(h, d, undefined, h.part)) || null),
    n = seen || n0,
    up = Math.abs(n[1]) > 0.93 ? [0, 0, n[1] > 0 ? -1 : 1] : [0, 1, 0],
    r = norm(cross(up, n)),
    u = cross(n, r),
    Rr = [r, u, n],
    s = 1 / (M.bb.diag * 0.12),
    eps = M.bb.diag * (seen ? 0.6 : 0.012),
    far = M.bb.diag * 0.6,
    m = new Float32Array(16); // 보이는 방향이 있으면 앞을 잘라 내지 않는다
  for (let k = 0; k < 3; k++) {
    m[k * 4] = r[k] * s;
    m[k * 4 + 1] = u[k] * s;
    m[k * 4 + 2] = (-n[k] * 2) / (far + eps);
  }
  m[12] = -dot(r, h.P) * s;
  m[13] = -dot(u, h.P) * s;
  m[14] = (dot(n, h.P) * 2) / (far + eps) + ((2 * eps) / (far + eps) - 1);
  m[15] = 1;
  inset.R = Rr;
  return { mvp: m, nrm: new Float32Array([r[0], u[0], n[0], r[1], u[1], n[1], r[2], u[2], n[2]]), parts: [h.part], tile: 0 };
}
function insetCut() {
  // 작은 창에서도 떼어 낸 자리를 하늘색으로 채운다. 재는 데 시간이 드니 마우스가 멈춘 뒤에 한다
  const h = inset.hit,
    Q = inset.R,
    s = stats.S[h.part],
    k = [h.part, ...Q[2].map(v => v.toFixed(2)), hidVer].join(),
    c = inset.cut;
  clearTimeout(inset.wait);
  if (!s || !s.nodes.length) return null;
  if (!c || c.k !== k || c.p !== md.facePart) {
    inset.wait = setTimeout(() => {
      if (!inset.on || inset.hit !== h || !md) return;
      const b = boxOf(M, s, Q, s.c, M.grid.h * 0.8),
        t = new Tile(h.part, Q, s.c, null, 'in');
      t.box = { hw: Math.max(-b.x0, b.x1), hh: Math.max(-b.y0, b.y1), ...b };
      t.zr = b.zr;
      const m = cutMap(R, (inset.cutT ||= {}), [t], md);
      R.setCut(m, 'tCutI');
      inset.cut = { k, p: md.facePart, map: m, c: s.c, R: Q };
      inset.geom = true;
      dirty();
    }, 130);
    return null;
  }
  const d = sub(h.P, c.c);
  return c.map && c.map.cls ? cutRect(c.map, { w: 186, h: 186, z: 93 / (M.bb.diag * 0.12), cx: dot(c.R[0], d), cy: dot(c.R[1], d) }) : null;
}
let insetT = 0;
const lateInset = h => {
  if (uvOn()) h = null;
  clearTimeout(insetT);
  if (!h || inset.on) return setInset(h);
  insetT = setTimeout(() => {
    if (S.hover === h && !drag) setInset(h);
  }, 260);
}; // 스쳐 지나갈 때는 띄우지 않는다
function setInset(h) {
  const on = !!h;
  if (on) {
    inset.hit = h;
    inset.geom = true;
    $('#inset span').textContent = both(
      (S.page !== 'all' && !uvOn() && !sheet.tiles.some(t => t.part === h.part)
        ? '지금 펼친 부위가 아닌 자리: '
        : '펼친 그림에서 가려진 자리: ') +
        placeOf(S.parts, h.part, { kind: 'point', n: md.smoothN(h), P: h.P, face: h.face, part: h.part }, md),
      (S.page !== 'all' && !uvOn() && !sheet.tiles.some(t => t.part === h.part)
        ? 'Not in the part shown here: '
        : 'Hard to see from here: ') +
        placeWords(
          placeOf(S.parts, h.part, { kind: 'point', n: md.smoothN(h), P: h.P, face: h.face, part: h.part }, md),
          S.parts[h.part].name,
        ),
    );
  }
  if (inset.on !== on) {
    inset.on = on;
    if (on) {
      inset.x = insetX();
      $('#inset').style.left = inset.x - 2 + 'px';
    }
    $('#R').classList.toggle('inr', on && inset.x > 14);
    $('#inset').hidden = !on;
    dirty();
  }
}
function insetX() {
  // 아래 왼쪽과 오른쪽 가운데 번호와 그림을 덜 가리는 쪽
  const a = 14,
    b = Math.max(14, sheet.w - 200);
  if (b < 230 || !panes.R.ids) return a;
  const y0 = sheet.h - 272,
    T = panes.R.t,
    cost = x => {
      let c = 0;
      for (const q of pinsOn('R')) {
        const [hx, hy] = headAt(q);
        if (hx > x - 12 && hx < x + 198 && hy > y0 && hy < y0 + 226) c += q.small ? 40 : 100;
      }
      for (let j = 4; j < 186; j += 13)
        for (let i = 4; i < 186; i += 13) {
          const X = Math.round((x + i) * dpr),
            Y = Math.round((sheet.h - 244 + j) * dpr);
          if (X < T.w && Y < T.h && panes.R.ids[(T.h - 1 - Y) * T.w + X]) c++;
        }
      return c;
    };
  return cost(b) < cost(a) - 20 ? b : a;
}

// ───────── 겹쳐 그리기: 번호, 마우스 자리 ─────────
function pinsOn(k) {
  // [{it, s, ghost, small}]
  const p = panes[k];
  if (p.pinVis && !p.moved) return p.pinVis;
  const o = [];
  for (const it of S.items) {
    if (k === 'L') {
      const v = onModel(it);
      o.push({ it, s: v.s, ghost: !v.vis });
    } else
      onSheet(it).forEach((x, i) => {
        if (i === 0 || x.vis) o.push({ it, s: x.s, ghost: !x.vis, small: i > 0, t: x.t });
      });
  }
  const q = !uvOn() && !(drag && drag.pin) && o.find(q => q.it === S.sel && !q.ghost && !q.small),
    e = q && reachOf(q.it);
  if (e)
    q.over = e.pts.map(P => {
      const s = k === 'L' ? cam.project(P) : sheet.project(P, q.t);
      return [s[0] - q.s[0], s[1] - q.s[1]];
    });
  if (q && R.peek) {
    const r = e ? Math.min(90, Math.max(...q.over.map(s => Math.hypot(...s)))) : 30,
      far = s => Math.hypot(s[0] - q.s[0], s[1] - q.s[1]) > r + 12;
    for (let i = o.length; i--;) if (o[i].ghost && !(far(o[i].s) && far(headAt(o[i])))) o.splice(i, 1);
  } /* 고른 번호를 살펴볼 때는 그 위에 겹치는, 뒤쪽에 있는 번호를 잠깐 걷는다 */
  fan(o, 1, [13, (k === 'R' ? sheet.topH || 0 : 0) + 13, p.w - 13, p.h - 13]);
  if (!p.moved && p.t.hasID) p.pinVis = o;
  return o;
}
const GAP = 6; // 번호 끝과 짚은 자리 사이. 작은 얼룩을 번호가 덮지 않게
function gapOf(q, a) {
  // 고른 번호는 칠한 곳 바깥에 세운다. 칠한 곳이 번호보다 훨씬 크면 덮는 것이 거의 없으니 다시 붙인다
  let m = 0;
  const x = Math.sin(a),
    y = -Math.cos(a);
  for (const p of q.over) {
    const t = p[0] * x + p[1] * y;
    if (t > m && Math.abs(p[0] * y - p[1] * x) < 14) m = t;
  }
  return Math.max(GAP, m < 48 ? m + 4 : 100 - m);
}
export function drawPin(g, x, y, it, n, o = {}) {
  // o.a만큼 기울인다
  const k = o.scale || 1,
    r = (o.small ? 8.5 : 12.5) * k * (o.ghost ? 0.86 : 1),
    c = colorOf(it),
    a = o.a || 0;
  g.save();
  g.translate(x, y);
  g.globalAlpha = o.ghost ? 0.9 : 1;
  if (!o.small) {
    for (const [w, q] of [
      [4.2, '#ffffffd9'],
      [1.9, c],
    ]) {
      g.lineWidth = w * k;
      g.strokeStyle = q;
      if (o.ghost) g.setLineDash([2.5 * k, 2.5 * k]);
      g.beginPath();
      g.arc(0, 0, 4.2 * k, 0, 7);
      g.stroke();
    }
    g.setLineDash([]);
  }
  g.rotate(a);
  const gap = o.gap || GAP;
  if (gap > GAP + 2)
    for (const [w, q] of [
      [4.6, '#ffffffd9'],
      [1.9, c],
    ]) {
      g.lineWidth = w;
      g.strokeStyle = q;
      g.beginPath();
      g.moveTo(0, -5);
      g.lineTo(0, -gap - 3);
      g.stroke();
    }
  if (!o.small) g.translate(0, -gap * k);
  const cy = -r * 1.75;
  g.beginPath();
  if (it.kind === 'area') {
    const q = r * 0.95;
    g.moveTo(0, 0);
    g.lineTo(-r * 0.45, cy + q);
    g.lineTo(-q, cy + q);
    g.arcTo(-q - 1, cy + q, -q - 1, cy - q, r * 0.4);
    g.arcTo(-q - 1, cy - q, q, cy - q, r * 0.4);
    g.arcTo(q + 1, cy - q, q + 1, cy + q, r * 0.4);
    g.arcTo(q + 1, cy + q, 0, cy + q, r * 0.4);
    g.lineTo(r * 0.45, cy + q);
    g.closePath();
  } else {
    g.moveTo(0, 0);
    g.quadraticCurveTo(-r * 0.35, cy + r * 1.05, -r * 0.8, cy + r * 0.6);
    g.arc(0, cy, r, Math.PI * 0.795, Math.PI * 0.205);
    g.quadraticCurveTo(r * 0.35, cy + r * 1.05, 0, 0);
    g.closePath();
  }
  if (o.ghost) {
    g.fillStyle = '#fff';
    g.fill();
    g.lineWidth = 2 * k;
    g.strokeStyle = o.sel ? '#1b2130' : c;
    g.setLineDash([3 * k, 2.5 * k]);
    g.stroke();
    g.setLineDash([]);
  } else {
    g.lineWidth = (o.sel ? 5 : 3) * k;
    g.strokeStyle = o.sel ? '#1b2130' : '#fff';
    g.stroke();
    g.fillStyle = c;
    g.fill();
    if (o.sel) {
      g.lineWidth = 1.6;
      g.strokeStyle = '#fff';
      g.stroke();
    }
  }
  g.translate(0, cy);
  g.rotate(-a);
  g.fillStyle = o.ghost ? c : '#fff';
  g.font = `700 ${Math.round(r * (n > 99 ? 0.85 : n > 9 ? 1.05 : 1.25))}px P, "Malgun Gothic", sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(n, 0, r * 0.06);
  g.restore();
}
export const headAt = (q, sc = 1) => {
  const d = ((q.small ? 8.5 : 12.5) * 1.75 + (q.small ? 0 : q.gap || GAP)) * sc,
    a = q.a || 0;
  return [q.s[0] + Math.sin(a) * d, q.s[1] - Math.cos(a) * d];
};
export function fan(list, sc = 1, box = null) {
  // 번호가 겹치면 부채처럼 벌린다. 앞에 보이는 번호가 먼저 자리를 잡고, 가려진 번호는 비켜 선다. box: 번호 머리가 잘리지 않을 네모
  const done = [],
    R0 = [0, 0.55, -0.55, 1.1, -1.1, 1.65, -1.65, 2.3, -2.3, 3.1],
    seg = (p, a, b) => {
      const x = b[0] - a[0],
        y = b[1] - a[1],
        t = clamp(((p[0] - a[0]) * x + (p[1] - a[1]) * y) / (x * x + y * y || 1), 0, 1);
      return Math.hypot(p[0] - a[0] - x * t, p[1] - a[1] - y * t);
    };
  for (const q of [...list].sort((a, b) => !!a.ghost - !!b.ghost)) {
    let best = 0,
      bs = -1e9;
    const in0 = box && q.s[0] > 0 && q.s[1] > box[1] - 13 && q.s[0] < box[2] + 13 && q.s[1] < box[3] + 13;
    for (const a of R0) {
      q.a = a;
      if (q.over) q.gap = gapOf(q, a);
      const h = headAt(q, sc);
      let d = 1e9;
      for (const { p, k } of done) {
        d = Math.min(d, Math.hypot(h[0] - k[0], h[1] - k[1]) - (q.small || p.small ? 4 : 0));
        if (!q.small && !p.small) d = Math.min(d, seg(k, h, q.s) + 9 * sc, seg(h, k, p.s) + 9 * sc);
      } // 다른 번호의 머리가 내 목을, 내 머리가 다른 번호의 목을 덮지 않게
      for (const p of list)
        if (p !== q && !p.small && Math.hypot(p.s[0] - q.s[0], p.s[1] - q.s[1]) > 6 * sc)
          d = Math.min(d, Math.hypot(h[0] - p.s[0], h[1] - p.s[1]) + 6 * sc);
      if (in0 && (h[0] < box[0] || h[1] < box[1] || h[0] > box[2] || h[1] > box[3])) d = Math.min(d, 24) - 1e3;
      if (d >= 25 * sc) {
        best = a;
        break;
      }
      if (d > bs) {
        bs = d;
        best = a;
      }
    }
    q.a = best;
    if (q.over) q.gap = gapOf(q, best);
    done.push({ p: q, k: headAt(q, sc) });
  }
  return list;
}
export const colorOf = it => C.colors[it.col % C.colors.length];
function ring(g, x, y, ghost, label) {
  g.save();
  g.translate(x, y);
  g.lineWidth = 5;
  g.strokeStyle = '#ffffffe0';
  g.beginPath();
  g.arc(0, 0, 11, 0, 7);
  g.stroke();
  g.lineWidth = 2.6;
  g.strokeStyle = '#dc2f1e';
  if (ghost) g.setLineDash([4, 4]);
  g.beginPath();
  g.arc(0, 0, 11, 0, 7);
  g.stroke();
  g.setLineDash([]);
  for (const [w, c] of [
    [4.5, '#ffffffe0'],
    [2.2, '#dc2f1e'],
  ]) {
    g.lineWidth = w;
    g.strokeStyle = c;
    g.beginPath();
    for (const [a, b] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      g.moveTo(a * 11, b * 11);
      g.lineTo(a * 19, b * 19);
    }
    g.stroke();
  }
  if (!ghost) {
    g.fillStyle = '#dc2f1e';
    g.beginPath();
    g.arc(0, 0, 3, 0, 7);
    g.fill();
  }
  if (label) {
    g.font = '700 12.5px P, "Malgun Gothic", sans-serif';
    const w = g.measureText(label).width + 22,
      lx = panes.L.w / 2 - w / 2 - x,
      ly = panes.L.h - 82 - y;
    g.fillStyle = '#dc2f1e';
    g.beginPath();
    g.roundRect(lx, ly, w, 26, 8);
    g.fill();
    g.fillStyle = '#fff';
    g.textBaseline = 'middle';
    g.fillText(label, lx + 11, ly + 14);
  }
  g.restore();
}
function drawOver(p) {
  const g = p.ov.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, p.w + 2, p.h + 2);
  if (p.id === 'R' && sheet.heads) {
    g.fillStyle = '#e3e7ee';
    if (sheet.col) g.fillRect(0, Math.round(p.h / 2 - (sheet.heads[1].y - sheet.cy) * sheet.z - 42), p.w, 1);
    else g.fillRect(Math.round(p.w / 2 - sheet.cx * sheet.z), 48, 1, p.h);
  }
  if (p.id === 'R' && S.page === 'all' && !(drag && drag.nav === 'R' && turnOn())) {
    const x = v => sheet.w / 2 + (v - sheet.cx) * sheet.z,
      y = v => sheet.h / 2 - (v - sheet.cy) * sheet.z;
    for (const t of sheet.tiles)
      if (t.tip && t.dom && t.dom.style.visibility !== 'hidden')
        nameLine(g, x(t.ox) + t.lx * sheet.z, y(t.oy) + t.ly * sheet.z, (t.lw || 40) / 2, 9, [
          x(t.ox) + t.tip[0] * sheet.z,
          y(t.oy) + t.tip[1] * sheet.z,
        ]);
  }
  const ins = p.id === 'R' && inset.on,
    IB = [inset.x, p.h - 58 - 186, 186, 186],
    IC = [IB[0] + 93, IB[1] + 93],
    cut = () => {
      g.save();
      g.beginPath();
      g.rect(0, 0, p.w, p.h);
      g.rect(...IB);
      g.clip('evenodd');
    }; // 작은 창 위로 뒤의 표시가 비치지 않게
  const hv = S.hover,
    same = hv && hv.k === p.id,
    bt = S.stroke || S.tool === 'paint' || S.tool === 'erase' || S.tool === 'hide' || S.edit;
  if (hv && !S.pinHot) {
    if (same) {
      if (bt) circle(g, hv.x, hv.y, S.brush);
    } else if (S.edit && S.editPart < 0) {
      /* 부위 색을 고르는 중 */
    } else if (p.id === 'R') {
      const o = hv.sheet;
      if (o) {
        const m = o[0];
        if (ins) cut();
        if (m && m.vis) {
          for (const q of o.slice(1)) if (q.vis) ring(g, q.s[0], q.s[1], true);
          ring(g, m.s[0], m.s[1]);
          if (bt) circle(g, m.s[0], m.s[1], (S.brush * hv.unit) / unitR(hv));
        }
        if (ins) g.restore();
      }
    } else {
      const o = hv.model;
      if (o) {
        ring(
          g,
          o.s[0],
          o.s[1],
          !o.vis,
          o.vis || now() - S.ghostT < 260
            ? null
            : S.tool === 'mark' || S.tool === 'paint'
              ? (hv.can ??= canSee(hv))
                ? both(
                    '지금은 안 보이는 쪽이에요. 찍으면 모델이 돌아가요',
                    'On the far side of the model. Click and it turns to show this spot',
                  )
                : both('다른 것에 가려진 자리예요. 찍을 수는 있어요', 'Something is in front of this spot. You can still pin it')
              : both('지금은 안 보이는 쪽이에요', 'On the far side of the model'),
        );
        if (bt && o.vis) circle(g, o.s[0], o.s[1], (S.brush * hv.unit) / cam.px(hv.P));
      }
    }
  }
  if (ins) cut();
  for (const q of [...pinsOn(p.id)].sort((a, b) => (a.it === S.sel) - (b.it === S.sel) || b.ghost - a.ghost))
    drawPin(g, q.s[0], q.s[1], q.it, S.items.indexOf(q.it) + 1, {
      ghost: q.ghost,
      small: q.small,
      a: q.a,
      gap: q.gap,
      sel: q.it === S.sel,
    });
  if (ins) {
    g.restore();
    g.save();
    g.beginPath();
    g.rect(...IB);
    g.clip();
    const m = insetView().mvp,
      n0 = md.smoothN(inset.hit);
    for (const it of S.items)
      if (it.part === inset.hit.part && dot(it.n, n0) > 0.3) {
        const P = it.P,
          c = i => m[i] * P[0] + m[4 + i] * P[1] + m[8 + i] * P[2] + m[12 + i];
        if (Math.abs(c(0)) < 1.1 && Math.abs(c(1)) < 1.2 && Math.abs(dot(n0, sub(P, inset.hit.P))) < M.bb.diag * 0.04)
          drawPin(g, IB[0] + (c(0) + 1) * 93, IB[1] + (1 - c(1)) * 93, it, S.items.indexOf(it) + 1, { sel: it === S.sel });
      }
    if (hv && !S.pinHot && !S.quiet) {
      if (S.tool === 'paint') circle(g, ...IC, (S.brush * hv.unit) / ((M.bb.diag * 0.12) / 93));
      ring(g, ...IC);
    }
    g.restore();
  } // 번호는 늘 창 한가운데 자리에 찍힌다
  if (now() - S.sizeT < 900) {
    circle(g, p.w / 2, p.h / 2, S.brush);
    setTimeout(dirty, 300);
  }
  const ph = S.pinHot;
  let tip = null;
  if (ph && ph.k === p.id && !drag && !pop) {
    const q = pinsOn(p.id).find(v => v.it === ph.it && v.t === ph.t);
    if (q) {
      const [x, y] = headAt(q);
      tip = tag(
        g,
        x,
        y - 13,
        S.tool === 'erase'
          ? both('클릭하면 이 번호를 지워요', 'Click to remove this mark')
          : q.ghost
            ? p.id === 'R'
              ? both('여기서는 가려진 번호예요. 클릭하면 3D에서 보여 줘요', 'Hidden behind the model here. Click to see it in 3D')
              : (ph.can ??= canSee(q.it))
                ? both('가려진 번호예요. 클릭하면 보이게 돌아가요', 'On the far side of the model. Click to turn to it')
                : both('다른 것에 가려진 번호예요. 클릭하면 메모', 'Behind something else. Click for its note')
            : S.tool === 'mark'
              ? both('클릭하면 메모, 끌면 옮기기', 'Click for the note, drag to move')
              : both('클릭하면 메모', 'Click for the note'),
        p.w,
        p.id === 'R' ? (sheet.topH || 40) + 2 : 6,
      );
    }
  }
  if (p.id === 'R') under(tip);
}
function under(q) {
  // 말풍선이 떠 있는 동안 그 밑의 이름표를 감춘다
  under.q = q;
  if (!q && !under.on) return;
  under.on = !!q;
  const o = $('#R').getBoundingClientRect();
  for (const e of document.querySelectorAll('#labels>*,#uvnote,#cutnote')) {
    const r = q && e.getBoundingClientRect();
    e.classList.toggle(
      'under',
      !!q &&
        r.width > 0 &&
        r.right - o.left > q[0] - 3 &&
        r.left - o.left < q[0] + q[2] + 3 &&
        r.bottom - o.top > q[1] - 2 &&
        r.top - o.top < q[1] + q[3] + 2,
    );
  }
}
function tag(g, x, y, t, W, top = 6) {
  g.font = '700 12px P, "Malgun Gothic", sans-serif';
  const w = g.measureText(t).width + 16,
    lx = clamp(x - w / 2, 4, W - w - 4),
    ly = y - 28 > top ? y - 28 : y + 34;
  g.fillStyle = '#1b2130f0';
  g.beginPath();
  g.roundRect(lx, ly, w, 23, 6);
  g.fill();
  g.fillStyle = '#fff';
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.fillText(t, lx + 8, ly + 12);
  return [lx, ly, w, 23];
}
function circle(g, x, y, r) {
  g.lineWidth = 3.5;
  g.strokeStyle = '#ffffffc0';
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.stroke();
  g.lineWidth = 1.5;
  g.strokeStyle = '#1b2130';
  g.stroke();
}

// ───────── 되돌리기 ─────────
function act(a) {
  a.redo();
  S.undo.push(a);
  if (S.undo.length > 300) S.undo.shift();
  S.redo.length = 0;
  after();
}
function record(a) {
  S.undo.push(a);
  if (S.undo.length > 300) S.undo.shift();
  S.redo.length = 0;
  after();
}
const calm = () => {
  closePop();
  setHover(null);
  S.pinHot = null;
  S.quiet = true;
  lateInset(null);
}; // 되돌린 뒤에 예전 마우스 자리 표시가 남지 않게
const quietly = (q, back) => {
  // 무엇이 바뀌었는지 말로도 알린다. 화면 밖에서 바뀐 것은 봐서는 모른다
  const B = S.items.map(i => ({ i, m: i.memo, f: i.face, x: i.P[0] })),
    h0 = md.hidden;
  (back ? q.undo : q.redo)();
  const A = S.items,
    no = i => A.indexOf(i) + 1,
    w = back ? both('되돌렸어요.', 'undone.') : both('다시 바꿨어요.', 'redone.'),
    gone = B.filter(b => !A.includes(b.i)),
    add = A.filter(i => !B.some(b => b.i === i)),
    say = t => toast(t, null, null, 1800);
  if (add.length)
    say(
      both(add.map(no).join(', ') + '번을 다시 넣었어요.', '#' + add.map(no).join(', #') + (add.length > 1 ? ' are back.' : ' is back.')),
    );
  else if (gone.length) {
    const n = gone.map(b => B.indexOf(b) + 1).join(', ');
    say(
      back
        ? both(
            n + '번 ' + (gone[0].i.kind === 'area' ? '칠한 것을' : '찍은 것을') + ' 되돌렸어요.',
            'Undone: ' + (gone[0].i.kind === 'area' ? 'painted area' : 'pin') + ' #' + n + ' removed.',
          )
        : both(n + '번을 다시 지웠어요.', 'Removed #' + n + ' again.'),
    );
  } else if (B.some((b, k) => A[k] !== b.i)) say(both('번호 순서를 ' + w, 'Reordering ' + w));
  else {
    const m = B.find(b => b.m !== b.i.memo),
      p = B.find(b => b.f !== b.i.face || b.x !== b.i.P[0]),
      a = q.slot && A.find(i => i.slot === q.slot);
    if (m) say(both(no(m.i) + '번 메모를 ' + w, 'Note on #' + no(m.i) + ' ' + w));
    else if (q.hide)
      say(
        md.hidden > h0
          ? both('다시 숨겼어요.', 'Hidden again.')
          : md.hidden
            ? both('마지막에 숨긴 것만 다시 보이게 했어요.', 'Brought back only the last thing you hid.')
            : both('숨긴 것을 다시 보이게 했어요.', 'Everything hidden is showing again.'),
      );
    else if (q.what) say(both(q.what + (back ? ' 되돌렸어요.' : ' 다시 했어요.'), (back ? 'Undone: ' : 'Redone: ') + tr(q.what) + '.'));
    else if (a)
      say(both(no(a) + '번에 이어 칠한 것을 ' + (back ? '되돌렸어요.' : '다시 칠했어요.'), 'Painting added to #' + no(a) + ' ' + w));
    else if (p) say(both(no(p.i) + '번 자리를 ' + w, 'Move of #' + no(p.i) + ' ' + w));
  }
};
function undo() {
  const a = S.undo.pop();
  if (!a) return;
  calm();
  hideToast();
  quietly(a, true);
  S.redo.push(a);
  after();
}
function redo() {
  const a = S.redo.pop();
  if (!a) return;
  calm();
  hideToast();
  quietly(a, false);
  S.undo.push(a);
  after();
}
let saveT = 0;
function after() {
  paintVer++;
  if (toastMiss) hideToast();
  $('#undo').disabled = !S.undo.length;
  $('#redo').disabled = !S.redo.length;
  for (const k in panes) panes[k].pinVis = null;
  renderList();
  dirty();
  if (uvOn() && M.uvInfo.overlap > 0.001) dirty('R', true);
  S.saved = false;
  if (toastFor && S.undo.at(-1) !== toastFor[0]) {
    toastFor = null;
    hideToast();
  }
  if (!S.sample) {
    clearTimeout(saveT);
    saveT = setTimeout(doAutoSave, C.autosaveDelay * 1000);
  }
}
const setSel = (it, peek = false) => {
  for (const k in panes) panes[k].pinVis = null;
  S.sel = it;
  R.sel = it && it.slot ? it.slot : -1;
  R.peek = peek;
  renderList();
  dirty();
}; // peek: 번호를 눌러 볼 때는 칠을 걷고 테두리만 남긴다
const addItem = it => {
    S.items.push(it);
  },
  delItem = it => {
    const i = S.items.indexOf(it);
    if (i >= 0) S.items.splice(i, 1);
    if (S.sel === it) setSel(null);
  };
function freeSlot() {
  const u = new Set(S.items.map(i => i.slot));
  for (let i = 1; i < 256; i++) if (!u.has(i) && !S.undo.some(a => a.slot === i) && !S.redo.some(a => a.slot === i)) return i;
  for (let i = 1; i < 256; i++) if (!u.has(i)) return i;
  return 0;
}
function palette() {
  const c = [];
  for (const it of S.items) if (it.slot) c[it.slot] = hex(colorOf(it));
  if (S.stroke && S.stroke.item) c[S.stroke.item.slot] = hex(colorOf(S.stroke.item));
  R.setPalette('area', c);
}
function nextCol(h) {
  // 덜 쓴 색부터. 그 자리의 모델 색과 비슷하면 다음 색으로
  const n = C.colors.length,
    c = new Array(n).fill(0);
  for (const i of S.items) c[i.col % n]++;
  const p = panes[h.k],
    i = h.x === undefined ? -1 : pixAt(h.k, h.x, h.y);
  if (i < 0 || !p.t.fb) return c.indexOf(Math.min(...c));
  const X = i % p.t.w,
    Y = Math.floor(i / p.t.w),
    r = Math.round(S.brush * dpr * 0.8),
    at = [
      [0, 0],
      [r, 0],
      [-r, 0],
      [0, r],
      [0, -r],
    ]
      .map(([u, v]) => [clamp(X + u, 0, p.t.w - 1), clamp(Y + v, 0, p.t.h - 1)])
      .map(([u, v]) => R.pixel(p.t, u, v)),
    far = C.colors.map(q => {
      const b = hex(q);
      return Math.min(...at.map(a => Math.hypot((a[0] - b[0]) * 0.9, (a[1] - b[1]) * 1.2, (a[2] - b[2]) * 0.8)));
    }),
    least = Math.min(...c),
    o = [...c.keys()].filter(q => c[q] === least);
  return o.find(q => far[q] > 100) ?? o.reduce((a, b) => (far[b] > far[a] ? b : a)); // 안 쓴 색이 남아 있으면 같은 색을 두 번 쓰지 않는다
}
const anchor = (it, h) => {
  it.P = h.P;
  it.n = md.smoothN(h);
  it.face = h.face;
  it.bary = h.bary;
  it.part = md.facePart[h.face];
  if (h.k) it.dir = [...(h.k === 'R' ? (h.uv ? it.n : h.tile.R[2]) : norm(sub(cam.eye, h.P)))];
}; // 찍을 때 보던 방향. 확대 그림을 그 방향에서 그린다
const mkItem = (kind, h) => {
  const it = { id: S.nextId++, kind, memo: '', col: nextCol(h), slot: 0, from: h.k, cam: { yaw: cam.yaw, pitch: cam.pitch } };
  anchor(it, h);
  if (md.hidden) it.hid = hideNow();
  return it;
};
let hidVer = 0,
  hidSnap = null;
const hideNow = () => {
  if (!hidSnap || hidSnap.ver !== hidVer) {
    hidSnap = md.hideSnap();
    hidSnap.ver = hidVer;
  }
  return hidSnap;
}; // 숨기고 찍은 번호는 그때 모습을 기억해 확대 그림에 쓴다

function addMark(h) {
  const it = mkItem('point', h);
  act({ undo: () => delItem(it), redo: () => addItem(it) });
  setSel(it);
  if (h.k === 'R') lookAt(h);
  else showOnSheet(h);
  openPop(it, h.k, h, true);
}
const made = (h, q) => {
  // 사용자가 떼어 낸 부위, 또는 덩어리가 여러 부위에 걸칠 때는 그 부위 안에서만 숨긴다
  if (S.tool !== 'hide' || S.edit || !S.parts[h.part]) return -1;
  if (S.parts[h.part].made) return h.part;
  if (md.objSet(h.lump)) return -1;
  const c = (md._mix ||= {});
  if (c.q !== q || c.b !== md.base) {
    c.q = q;
    c.b = md.base;
    const A = md.areas();
    c.n = new Float64Array(S.parts.length);
    c.all = new Float64Array(S.parts.length);
    c.tot = 0;
    for (let w = 0; w < md.nW; w++) {
      const a = A[w],
        l = md.label[w];
      c.all[l] += a;
      c.tot += a;
      if ((q[md.lump[w] >> 5] >>> (md.lump[w] & 31)) & 1) c.n[l] += a;
    }
    const on = [];
    for (let i = 0; i < M.lumps.k; i++) if ((q[i >> 5] >>> (i & 31)) & 1) on.push(i);
    c.poor = md.lumpExt(on) >= 3;
  }
  c.whole = c.poor && c.all[h.part] < c.tot * 0.06;
  if (c.whole) return h.part; // 작은 부위의 매끈한 면을 아무렇게나 자른 조각이면 부위째 숨긴다. 문이 비스듬히 잘려 사라지지 않게
  if (c.n.some((n, k) => k !== h.part && n > c.all[k] * 0.25)) return h.part; // 몸통을 눌렀는데 옆의 팔까지 함께 사라지지 않게
  const tot = c.n.reduce((a, b) => a + b, 0),
    mine = c.n[h.part];
  return mine > c.all[h.part] * 0.5 && (mine < tot * 0.8 || c.all[h.part] < c.tot * 0.6) ? h.part : -1; // 모자를 눌렀는데 꼭지만 남지 않게, 부위의 반을 넘으면 부위째
};
const allOf = i => S.parts[i].made || md._mix.whole || md._mix.n[i] > md._mix.all[i] * 0.5; // 그 부위를 통째로 숨기나, 덩어리와 겹치는 곳만 숨기나
function hideLump(h) {
  if (!S.parts[h.part].made && M.objW && md.objSet(h.lump)) {
    const o = M.objW[M.wmap[M.tri[h.face * 3]]];
    S.quiet = true;
    return hideWhere(w => M.objW[w] === o);
  }
  const q = md.lumpSet(h.lump, lumpMax(), true),
    own = made(h, q);
  S.quiet = true;
  if (own >= 0) return hideWhere(w => md.label[w] === own && (allOf(own) || (q[md.lump[w] >> 5] >>> (md.lump[w] & 31)) & 1));
  hideWhere(w => (q[md.lump[w] >> 5] >>> (md.lump[w] & 31)) & 1);
}
function removeItem(it) {
  closePop();
  const i = S.items.indexOf(it);
  if (i < 0) return;
  const nope =
      it.by === 'check' && it.at
        ? { what: it.what, at: it.at, size: it.size || 0, box: [unturn(M, M.bb.center), M.bb.diag], n: M.srcF }
        : null,
    no = on => {
      if (nope) S.no = on ? [...S.no, nope] : S.no.filter(q => q !== nope);
    };
  /* 클로드가 재서 찍은 것을 사람이 지웠다: 다시 검수할 때 또 찍지 않게 적어 둔다 */ toast(
    both(
      i + 1 + '번을 지웠어요.' + (i < S.items.length - 1 ? ' 뒤 번호는 하나씩 당겨졌어요.' : ''),
      'Removed #' + (i + 1) + '.' + (i < S.items.length - 1 ? ' The numbers after it went down by one.' : ''),
    ),
    both('되돌리기', 'Undo'),
    undo,
    5000,
  );
  S.delT = now();
  if (it.kind === 'area') {
    const w = [],
      a = [];
    for (let q = 0; q < md.nW; q++)
      if (md.slot[q] === it.slot) {
        w.push(q);
        a.push(md.wt[q]);
      }
    act({
      slot: it.slot,
      undo: () => {
        no(false);
        S.items.splice(i, 0, it);
        w.forEach((q, j) => {
          md.slot[q] = it.slot;
          md.wt[q] = a[j];
          md.push(q);
        });
        palette();
      },
      redo: () => {
        no(true);
        delItem(it);
        for (const q of w) {
          md.slot[q] = 0;
          md.wt[q] = 0;
          md.push(q);
        }
      },
    });
  } else
    act({
      undo: () => {
        no(false);
        S.items.splice(i, 0, it);
      },
      redo: () => {
        no(true);
        delItem(it);
      },
    });
}

// ───────── 붓 ─────────
function strokeStart(h, mode) {
  const k = h.k,
    ids = idsOf(k),
    v = h.uv ? null : visFn(k, h.tile, ids),
    s = (S.stroke = {
      k,
      mode,
      tile: h.tile,
      A: h,
      last: h,
      vis: v,
      old: new Map(),
      on: new Set(),
      maybe: new Map(),
      item: null,
      isNew: false,
      unit: k === 'L' ? cam.px(h.P) : unitR(h),
    });
  if (mode === 'paint') {
    const own = ownerAt(h);
    if (own) s.item = own;
    else {
      const it = mkItem('area', h);
      it.slot = freeSlot();
      if (!it.slot) {
        toast(
          both(
            '칠한 영역은 255개까지예요. 필요 없는 번호를 지워 주세요.',
            'You can have up to 255 painted areas. Please remove marks you do not need.',
          ),
        );
        S.stroke = null;
        return;
      }
      s.item = it;
      s.isNew = true;
      if (h.uv) it.uv = 1;
    }
    palette();
    R.sel = s.item.slot;
    R.peek = false;
  }
  stamp(h);
}
function ownerAt(h) {
  const { tri, wmap } = M;
  const c = {};
  for (let j = 0; j < 3; j++) {
    const w = wmap[tri[h.face * 3 + j]],
      s = md.slot[w];
    if (s) c[s] = (c[s] || 0) + md.wt[w] * h.bary[j];
  }
  for (const s in c) if (c[s] > 127) return S.items.find(i => i.slot === +s);
  return null;
}
function stamp(h) {
  const s = S.stroke;
  s.y1 = Math.max(s.y1 || 0, h.y + S.brush);
  s.y0 = Math.min(s.y0 ?? 1e9, h.y - S.brush);
  const r = S.brush * s.unit,
    ey = cam.eye,
    eye =
      s.k === 'L'
        ? V => {
            const x = ey[0] - V[0],
              y = ey[1] - V[1],
              z = ey[2] - V[2],
              l = Math.sqrt(x * x + y * y + z * z) || 1;
            return [x / l, y / l, z / l];
          }
        : () => s.tile.R[2];
  md.anyDouble = M.mats.some(m => m.double) || !M.mats.length;
  const far = len(sub(h.P, s.last.P)) > r * 6,
    A = far ? h.P : s.last.P;
  let hitOther = 0;
  const keep = w => {
    if (!s.old.has(w)) s.old.set(w, s.mode === 'hide' ? md.hide[w] : s.mode === 'part' ? md.label[w] : md.slot[w] | (md.wt[w] << 8));
  };
  const list = [],
    ink = s.mode === 'paint' || s.mode === 'erase',
    own = s.k === 'R' && s.mode !== 'part' ? s.tile.part : -1;
  s.on.add(h.part); // 붓이 옆 부위로 번지지 않게, 마우스가 지나간 부위에만 칠한다
  if (h.uv)
    md.uvBrush(h.tile, s.last.uv, h.uv, S.brush / sheet.z, (w, a, v) => {
      // 도면에서는 도면 위의 붓 모양 그대로. 조각 가장자리의 점은 다른 조각과 함께 쓰므로, 붓이 그쪽에 안 닿았으면 옆 조각으로 번지지 않을 만큼만 칠한다
      if (s.mode === 'paint' && a > C.seamInk) {
        let q = (s.seam ||= new Map()).get(w);
        if (!q) s.seam.set(w, (q = md.seam(w)));
        q.delete(md.isl[v]);
        if (q.size) a = C.seamInk;
      }
      list.push(w, a);
    });
  else
    md.brush(
      A,
      h.P,
      r,
      eye,
      s.vis,
      (w, a, seen) => {
        if (own < 0 ? ink && !s.on.has(md.label[w]) : md.label[w] !== own) return;
        if (seen) list.push(w, a);
        else if (s.old.get(w) === undefined && !(s.maybe.get(w) >= a) && !s.vis.rim([md.pos[w * 3], md.pos[w * 3 + 1], md.pos[w * 3 + 2]]))
          s.maybe.set(w, a);
      },
      ink ? r * 0.7 : 0,
    );
  if (s.mode === 'paint')
    for (let i = 0; i < list.length; i += 2) {
      const q = md.slot[list[i]];
      if (q && q !== s.item.slot && md.wt[list[i]] > 127 && list[i + 1] > 0.5) {
        hitOther = q;
        break;
      }
    }
  if (hitOther && (h.uv || S.items.some(i => i.slot === hitOther && i.uv))) {
    const o = ownerAt(h);
    hitOther = o && o !== s.item ? o.slot : 0;
  } // 도면에서 칠하면 모델 여기저기에 흩어지므로, 마우스가 바로 닿았을 때만 잇는다
  if (hitOther && s.isNew) {
    // 이미 칠한 곳에 닿으면 그 번호로 이어진다
    const it = S.items.find(i => i.slot === hitOther);
    if (it) {
      for (const w of s.old.keys())
        if (md.slot[w] === s.item.slot) {
          md.slot[w] = it.slot;
          md.push(w);
        }
      s.item = it;
      s.isNew = false;
      s.joined = true;
      R.sel = it.slot;
      palette();
    }
  }
  for (let i = 0; i < list.length; i += 2) {
    const w = list[i],
      a = Math.round(list[i + 1] * 255);
    if (s.mode === 'paint') {
      const q = md.slot[w];
      if (q && q !== s.item.slot && md.wt[w] > 127) continue;
      if (q === s.item.slot && md.wt[w] >= a) continue;
      if (a < 2) continue;
      keep(w);
      md.slot[w] = s.item.slot;
      md.wt[w] = a;
      md.push(w);
    } else if (s.mode === 'erase') {
      if (!md.slot[w]) continue;
      const n = Math.min(md.wt[w], 255 - a);
      if (n === md.wt[w]) continue;
      keep(w);
      md.wt[w] = n;
      if (!n) md.slot[w] = 0;
      md.push(w);
    } else if (s.mode === 'hide') {
      if (md.hide[w] >= Math.min(a, BRUSHED)) continue;
      keep(w);
      md.hide[w] = Math.min(a, BRUSHED);
      md.push(w);
    } else if (s.mode === 'part') {
      if (a < 128 || md.label[w] === S.editPart) continue;
      keep(w);
      md.label[w] = S.editPart;
      md.pend(w, S.editPart + 1);
    }
  }
  s.last = h;
  if (s.mode === 'hide') {
    R.anyHide = true;
    dirty(null, true);
    if (slow) for (const k in panes) panes[k].motion = now();
  } else dirty(panes.R.t.hasID ? null : null);
}
function fillFolds(s) {
  // 주름 옆면처럼 칠한 곳과 이어져 있는데 이 방향에서 안 보여 빠진 틈을 메운다
  if (!s.maybe.size || !s.old.size) return;
  const { st, li } = md.adj(),
    { tri, wmap } = M,
    q = [...s.old.keys()];
  for (let i = 0; i < q.length; i++)
    for (let k = st[q[i]]; k < st[q[i] + 1]; k++)
      for (let j = 0; j < 3; j++) {
        const w = wmap[tri[li[k] * 3 + j]],
          a = s.maybe.get(w);
        if (a === undefined) continue;
        s.maybe.delete(w);
        const v = Math.round(a * 255),
          c = md.slot[w];
        if (s.mode === 'paint') {
          if ((c && c !== s.item.slot) || (c && md.wt[w] >= v) || v < 2) {
            if (c === s.item.slot) q.push(w);
            continue;
          }
          s.old.set(w, c | (md.wt[w] << 8));
          md.slot[w] = s.item.slot;
          md.wt[w] = v;
        } else {
          if (!c) {
            q.push(w);
            continue;
          }
          const n = Math.min(md.wt[w], 255 - v);
          s.old.set(w, c | (md.wt[w] << 8));
          md.wt[w] = n;
          if (!n) md.slot[w] = 0;
        }
        md.push(w);
        q.push(w);
      }
}
function strokeEnd(quiet) {
  const s = S.stroke;
  if (s && (s.mode === 'paint' || s.mode === 'erase')) fillFolds(s);
  S.stroke = null;
  if (s && !s.old.size && s.mode === 'erase' && !quiet) toast(both('여기에는 지울 칠이 없어요.', 'There is no paint to erase here.'));
  if (!s || !s.old.size) {
    if (s && s.mode === 'paint') {
      R.sel = (S.sel && S.sel.slot) || -1;
    }
    return;
  }
  const W = Uint32Array.from(s.old.keys()),
    a = Uint16Array.from(s.old.values());
  if (s.mode === 'hide') return finishHide(W, a);
  if (s.mode === 'part') return finishPart(W, a);
  const b = Uint16Array.from(W, w => md.slot[w] | (md.wt[w] << 8)),
    put = v =>
      W.forEach((w, i) => {
        md.slot[w] = v[i] & 255;
        md.wt[w] = v[i] >> 8;
        md.push(w);
      });
  const it = s.item,
    isNew = s.isNew,
    touched = new Set([...a, ...b].map(v => v & 255).filter(Boolean)),
    old = new Map(S.items.filter(i => touched.has(i.slot)).map(i => [i, spotOf(i)]));
  if (s.mode === 'paint') {
    if (isNew) S.items.push(it);
    recenter(it);
    const an = spotOf(it);
    record({
      slot: it.slot,
      undo: () => {
        put(a);
        if (isNew) delItem(it);
        else Object.assign(it, old.get(it));
        palette();
      },
      redo: () => {
        if (isNew) S.items.push(it);
        put(b);
        Object.assign(it, an);
        palette();
      },
    });
    setSel(it);
    const h = { ...s.last, below: s.y1, above: s.y0 };
    if (s.k === 'R') lookAt(it);
    else showOnSheet(it);
    if (isNew) openPop(it, s.k, h, true);
    else if (s.joined)
      toast(
        both(
          S.items.indexOf(it) + 1 + '번에 이어 칠했어요. 새 번호로 하려면 칠한 곳에 안 닿게 칠하세요.',
          'Added to #' + (S.items.indexOf(it) + 1) + '. For a new number, paint without touching the painted area.',
        ),
      );
  } else {
    // 지우개: 다 지워진 번호는 없앤다
    const cnt = new Map();
    for (let w = 0; w < md.nW; w++) if (touched.has(md.slot[w]) && md.wt[w] > 127) cnt.set(md.slot[w], (cnt.get(md.slot[w]) || 0) + 1);
    const gone = S.items.filter(i => touched.has(i.slot) && !cnt.get(i.slot)),
      idx = gone.map(i => S.items.indexOf(i));
    for (const i of gone) delItem(i);
    const left = [...old.keys()].filter(i => !gone.includes(i));
    left.forEach(recenter);
    const an = new Map(left.map(i => [i, spotOf(i)]));
    record({
      what: '지우개로 지운 것을',
      undo: () => {
        put(a);
        gone.forEach((i, j) => S.items.splice(idx[j], 0, i));
        for (const [i, o] of old) Object.assign(i, o);
        palette();
      },
      redo: () => {
        put(b);
        gone.forEach(delItem);
        for (const [i, o] of an) Object.assign(i, o);
      },
    });
    if (gone.length)
      toast(
        both(
          '칠이 다 지워져서 ' + idx.map(i => i + 1).join(', ') + '번이 없어졌어요.',
          'All of its paint was erased, so ' + idx.map(i => '#' + (i + 1)).join(', ') + (idx.length > 1 ? ' are' : ' is') + ' gone.',
        ),
        both('되돌리기', 'Undo'),
        undo,
      );
  }
}
const recenter = it => {
  const h = areaSpot(md, it);
  if (h) anchor(it, h);
}; // 번호는 칠한 곳 한가운데에
export const hitAtVertex = (w, d) => atVertex(md, w, d);

// ───────── 숨기기 ─────────
// md.hide 값: 붓으로 숨긴 것은 253까지, 클릭이나 눈 단추로 숨긴 것은 255, 그 가장자리를 매끈하게 하려고 옆 부위에서 함께 감춘 것은 254
const BRUSHED = 253,
  RIM = 254,
  CLICKED = 255;
function finishHide(W, a) {
  const b = Uint8Array.from(W, w => md.hide[w]),
    put = v => {
      W.forEach((w, i) => {
        md.hide[w] = v[i];
        md.push(w);
      });
      countHide();
      dirty(null, true);
    };
  countHide();
  dirty(null, true);
  record({ hide: true, undo: () => put(a), redo: () => put(b) });
}
function countHide() {
  hidVer++;
  let n = 0;
  for (let w = 0; w < md.nW; w++) if (md.hide[w] > 127) n++;
  md.hidden = n;
  R.anyHide = n > 0 || md.hide.some(v => v > 0);
  eyeStates();
  renderEyes();
  renderGone();
  cutWords();
}
// 부위마다 0 다 보임, 1 일부 숨김, 2 통째로 숨김
function eyeStates() {
  const left = new Uint32Array(256),
    off = new Uint32Array(256);
  for (let w = 0; w < md.nW; w++) {
    const v = md.hide[w];
    if (v <= 127) left[md.label[w]]++;
    else if (v !== RIM) off[md.label[w]]++;
  }
  md.left = left;
  md.eye = S.parts.map((_, i) => (!off[i] ? 0 : left[i] ? 1 : 2));
}
// 3D 모델 위의 눈 단추. 숨기기 도구에서는 부위를 모두, 다른 도구에서는 숨긴 것만 늘어놓는다
let eyeKey = '';
function renderEyes() {
  const e = $('#eyes'),
    st = md.eye,
    all = S.tool === 'hide' && !S.edit,
    any = md.hidden > 0,
    key = S.parts.map(p => partName(p.name)).join('\n');
  $('#unhide span').textContent = both('모두 보이기', 'Show all');
  $('#unhide').title = both('숨긴 것을 모두 다시 보여요', 'Show everything you hid');
  $('#hideall span').textContent = both('모두 숨기기', 'Hide all');
  $('#hideall').title = both(
    '모두 숨긴 다음 볼 부위만 켜면 그것만 볼 수 있어요',
    'Hide everything, then turn on just the parts you want to see',
  );
  $('#unhide').hidden = !any && !all;
  $('#unhide').disabled = !any;
  $('#unhide').classList.toggle('dark', any);
  $('#hideall').hidden = !all;
  $('#hideall').disabled = st.length > 0 && st.every(v => v === 2);
  if (key !== eyeKey || e.querySelectorAll('.eye').length !== S.parts.length) {
    eyeKey = key;
    S.eye = -1;
    e.querySelectorAll('.eye').forEach(q => q.remove());
    S.parts.forEach((p, i) => {
      const b = el('button', 'eye');
      b.dataset.i = i;
      b.append(icon('eye'), el('span', '', partName(p.name)), el('small'));
      b.onclick = () => {
        if (S.busy || S.stroke) return;
        S.eye = -1; // 다시 켠 부위가 제 색으로 보이게. 비추는 것은 마우스를 다시 올릴 때
        if (md.eye[i]) showPart(i);
        else hidePart(i);
      };
      b.onpointerenter = () => {
        S.eye = i;
        dirty();
      };
      b.onpointerleave = () => {
        if (S.eye === i) S.eye = -1;
        dirty();
      };
      e.append(b);
    });
  }
  e.querySelectorAll('.eye').forEach((b, i) => {
    const v = st[i],
      n = S.parts[i].name;
    b.hidden = S.edit || (!all && !v);
    if (b.hidden && S.eye === i) S.eye = -1;
    b.classList.toggle('off', v === 2);
    b.classList.toggle('some', v === 1);
    b.querySelector('use').setAttribute('href', v ? '#i-peel' : '#i-eye');
    b.querySelector('small').textContent = v === 1 ? both('일부', 'partly') : '';
    b.title = v ? both(n + ' 다시 보이기', 'Show ' + partName(n)) : both(n + ' 숨기기', 'Hide ' + partName(n));
    b.setAttribute('aria-pressed', !v);
  });
  e.hidden = !any && !all;
  $('#L').classList.toggle('low', !e.hidden);
  eyeRoom();
}
const eyeRoom = () => {
  const e = $('#eyes');
  e.classList.toggle('many', !e.hidden && e.scrollHeight > e.clientHeight + 2);
  $('#L').style.setProperty('--eyes', 54 + e.offsetHeight + 'px');
}; // 알림이 눈 단추를 덮지 않게, 단추가 많으면 굴려 볼 수 있게
// 펼친 그림에서 숨긴 부위가 있던 자리. 그냥 비워 두면 고장 난 것처럼 보인다
function renderGone() {
  const st = md.eye,
    pg = S.page,
    one = !uvOn() && pg !== 'all' && st[pg] === 2,
    all = st.length > 0 && st.every(v => v === 2),
    g = $('#gone');
  for (const q of sheet.gone || []) q.dom.remove();
  sheet.gone = [];
  g.hidden = S.edit || !(one || all);
  g.querySelector('b').textContent = one
    ? both('숨겨 둔 부위예요', 'This part is hidden')
    : both('모두 숨겨 두었어요', 'Everything is hidden');
  g.querySelector('button span').textContent = one
    ? both(S.parts[pg].name + ' 다시 보이기', 'Show ' + partName(S.parts[pg].name))
    : both('모두 보이기', 'Show all');
  g.querySelector('button').onclick = () => (one ? showPart(pg) : unhideAll());
  if (g.hidden && pg === 'all' && !S.edit)
    for (const t of sheet.tiles || [])
      if (st[t.part] === 2) {
        const b = el('button', 'off'),
          n = S.parts[t.part].name;
        b.append(icon('peel'), partName(n));
        b.title = both(n + ' 다시 보이기', 'Show ' + partName(n));
        through(b, () => showPart(t.part));
        $('#labels').append(b);
        sheet.gone.push({ dom: b, t });
      }
  document.querySelectorAll('#tabs button[data-i]').forEach(b => b.classList.toggle('gone', st[b.dataset.i] === 2));
}
const goneAt = (q, x, y) => {
  const b = q.t.box,
    a = x(q.t.ox + (b.x0 + b.x1) / 2),
    c = y(q.t.oy + (b.y0 + b.y1) / 2),
    w = (q.w ||= q.dom.offsetWidth) / 2;
  return [a - w, c - 13, a + w, c + 13];
};
function cutWords() {
  $('#cutnote b').textContent = md.hidden
    ? both('하늘색은 떼어 내거나 숨긴 자리', 'Light blue: where parts were separated or hidden')
    : both('하늘색은 부위를 떼어 낸 자리', 'Light blue: where parts were separated');
  noteW = 0;
}
// on에 1로 적힌 점을 숨길 때 함께 감출 가장자리를 on에 더 적는다
function trimHide(on) {
  for (let f = 0; f < M.nF; f++) {
    const a = M.wmap[M.tri[f * 3]],
      b = M.wmap[M.tri[f * 3 + 1]],
      c = M.wmap[M.tri[f * 3 + 2]];
    if ((on[a] & 1) + (on[b] & 1) + (on[c] & 1) === 2) ((on[a] |= 2), (on[b] |= 2), (on[c] |= 2));
  } // 가장자리 면의 나머지 한 점까지 숨겨야 점 부스러기가 안 남는다
  {
    // 숨긴 자리 가장자리에 외따로 남은 아주 작은 조각도 함께 숨긴다. 옷을 숨겼는데 옷단 부스러기가 떠 있지 않게
    const up = new Int32Array(md.nW).map((_, i) => i),
      root = w => {
        while (up[w] !== w) w = up[w] = up[up[w]];
        return w;
      },
      off = w => on[w] || md.hide[w] > 127,
      near = new Uint8Array(md.nW),
      A = md.areas(),
      sum = new Float64Array(md.nW),
      hit = new Uint8Array(256);
    let tot = 0;
    for (let w = 0; w < md.nW; w++) if (on[w]) hit[md.label[w]] = 1;
    for (let f = 0; f < M.nF; f++) {
      const a = M.wmap[M.tri[f * 3]],
        b = M.wmap[M.tri[f * 3 + 1]],
        c = M.wmap[M.tri[f * 3 + 2]],
        x = off(a),
        y = off(b),
        z = off(c);
      if (x && y && z) continue;
      if (x || y || z) {
        if (!x) near[a] = 1;
        if (!y) near[b] = 1;
        if (!z) near[c] = 1;
      }
      const L = md.label;
      if (!x && !y && L[a] === L[b]) up[root(a)] = root(b);
      if (!y && !z && L[b] === L[c]) up[root(b)] = root(c);
      if (!x && !z && L[a] === L[c]) up[root(a)] = root(c);
    }
    for (let w = 0; w < md.nW; w++) {
      tot += A[w];
      if (!off(w)) {
        const r = root(w);
        sum[r] += A[w];
        if (near[w]) near[r] |= 2;
      }
    }
    for (let w = 0; w < md.nW; w++)
      if (!off(w)) {
        const r = root(w);
        if (near[r] & 2 && hit[md.label[w]] && sum[r] < tot * 0.0015) on[w] = 4;
      }
    const e = (md.bb.diag * 0.02) ** 2,
      far = (a, b) =>
        (md.pos[a * 3] - md.pos[b * 3]) ** 2 + (md.pos[a * 3 + 1] - md.pos[b * 3 + 1]) ** 2 + (md.pos[a * 3 + 2] - md.pos[b * 3 + 2]) ** 2 >
        e,
      rim = []; // 숨긴 부위의 가장자리 면이 옆 부위 점에 걸려 뾰족하게 남는 것. 면이 큰 모델에서는 옆 부위가 파이므로 그냥 둔다
    for (let f = 0; f < M.nF; f++) {
      const p = md.facePart[f];
      if (!hit[p]) continue;
      const v = [M.wmap[M.tri[f * 3]], M.wmap[M.tri[f * 3 + 1]], M.wmap[M.tri[f * 3 + 2]]];
      if (!v.some(w => on[w])) continue;
      const l = v.filter(w => !off(w));
      if (l.length && l.every(w => md.label[w] !== p) && !far(v[0], v[1]) && !far(v[1], v[2])) rim.push(...l);
    }
    for (const w of rim) on[w] = 8;
  }
}
// 1.1.0까지는 가장자리도 255로 저장했다. 다 보이는 부위가 "일부 숨김"으로 보이지 않게 254로 고쳐 읽는다
function oldRims() {
  if (md.hide.includes(RIM) || !md.hide.includes(CLICKED)) return;
  eyeStates();
  const { label: L, hide: h } = md,
    rim = h.map(() => 0);
  for (let k = 0; k < 3; k++)
    for (let f = 0; f < M.nF; f++) {
      const v = [M.wmap[M.tri[f * 3]], M.wmap[M.tri[f * 3 + 1]], M.wmap[M.tri[f * 3 + 2]]];
      for (const a of v)
        if (h[a] === CLICKED && !rim[a] && md.eye[L[a]] === 1 && v.some(b => h[b] === CLICKED && (rim[b] || md.eye[L[b]] === 2)))
          rim[a] = 1;
    }
  const all = new Uint32Array(256),
    off = new Uint32Array(256);
  for (let w = 0; w < md.nW; w++) {
    all[L[w]]++;
    if (h[w] === CLICKED && !rim[w]) off[L[w]]++;
  }
  for (let w = 0; w < md.nW; w++) if (h[w] === CLICKED && md.eye[L[w]] === 1 && (rim[w] || off[L[w]] < all[L[w]] * 0.01)) h[w] = RIM;
}
function setHide(fn) {
  const W = [],
    a = [];
  for (let w = 0; w < md.nW; w++) {
    const o = md.hide[w],
      v = fn(w, o);
    if (v === o) continue;
    W.push(w);
    a.push(o);
    md.hide[w] = v;
    md.push(w);
  }
  if (W.length) finishHide(W, a);
}
function hideWhere(fn0) {
  const on = new Uint8Array(md.nW);
  for (let w = 0; w < md.nW; w++) if (fn0(w)) on[w] = 1;
  trimHide(on);
  setHide((w, o) => Math.max(o, on[w] & 1 ? CLICKED : on[w] && o <= 127 ? RIM : 0));
}
const hidePart = i => {
  S.quiet = true;
  hideWhere(w => md.label[w] === i);
};
// 부위 하나만 다시 보인다. 다른 부위를 숨기며 다듬은 가장자리는 남은 것에 맞춰 새로 잰다
function showPart(i) {
  const old = md.hide,
    left = old.map((v, w) => (v === RIM || md.label[w] === i ? 0 : v)),
    on = left.map(v => (v === CLICKED ? 1 : 0));
  S.quiet = true;
  if (on.includes(1)) {
    md.hide = left;
    trimHide(on);
    md.hide = old;
  }
  setHide(w => (on[w] && left[w] <= 127 ? RIM : left[w]));
}
const unhideAll = () => setHide(() => 0);

// ───────── 부위 ─────────
function setPartsFrom(lab, parts, keepPage) {
  md.label = lab;
  S.parts = parts;
  refreshParts(keepPage);
}
let stats = null;
function refreshParts(keepPage) {
  const used = new Set(md.label);
  if (used.size !== S.parts.length || Math.max(...used) >= S.parts.length) {
    // 빈 부위 정리
    const map = new Map(),
      np = [];
    S.parts.forEach((p, i) => {
      if (used.has(i) || (p.keep && !p.gone)) {
        map.set(i, np.length);
        np.push(p);
      }
    });
    for (let w = 0; w < md.nW; w++) md.label[w] = map.get(md.label[w]) || 0;
    if (S.editPart >= 0) S.editPart = map.get(S.editPart) ?? -1;
    if (S.page !== 'all' && !uvOn()) S.page = map.get(S.page) ?? 'all';
    S.parts = np;
  }
  S.fz = {};
  mineOf = null;
  owner = null;
  md.applyParts(S.parts.length);
  lab0 = md.label.slice();
  area0 = [...partAreas(lab0)];
  for (let w = 0; w < R.state.length; w += 4)
    if (R.state[w + 3]) {
      R.state[w + 3] = 0;
      R.dirtyRows.add((w / 4) >> 12);
    }
  R.setPalette(
    'part',
    S.parts.map(p => hex(p.color)),
  );
  stats = partStats(M, md.nodeLabels(md.label, S.parts.length), S.parts.length);
  md.stats = stats;
  for (const it of S.items) it.part = md.facePart[it.face];
  if (S.page !== 'all' && !uvOn() && !S.parts[S.page]) S.page = 'all';
  eyeStates();
  setPage(keepPage ? S.page : 'all');
  renderPartbar();
  renderList();
  if (S.edit) fitSheet();
  dirty(null, true);
}
const snapParts = () => ({ lab: md.label.slice(), parts: S.parts.map(p => ({ ...p })), ep: S.editPart, lv: S.level, fz: S.fz });
const usePartSnap = s => {
  S.editPart = s.ep;
  S.level = s.lv;
  S.renaming = -1;
  const lab = s.lab.slice(),
    parts = s.parts.map(p => ({ ...p }));
  if (S.edit && s.fz === S.fz) {
    md.label = lab;
    S.parts = parts;
    tintParts();
  } else setPartsFrom(lab, parts, true);
};
const mine = () => {
  if (!mineOf || mineOf.p !== S.editPart) mineOf = { p: S.editPart, l: S.editPart < 0 ? null : md.partLumps(S.editPart) };
  return mineOf.l;
}; // 고치는 부위에 이미 든 덩어리
let owner = null; // 고치는 동안 떼어 놓은 조각마다 지금 가장 넓은 부위. 이름표가 화면의 색과 같은 이름이 되게
function ownParts() {
  const k = S.parts.length,
    A = md.areas(),
    o = new Float64Array(k * k);
  for (let w = 0; w < md.nW; w++) o[lab0[w] * k + md.label[w]] += A[w];
  owner = S.parts.map((p, i) => {
    let b = i;
    for (let j = 0; j < k; j++) if (o[i * k + j] > o[i * k + b]) b = j;
    return b;
  });
}
function tintParts() {
  mineOf = null;
  ownParts();
  md.pendAll();
  R.setPalette(
    'part',
    S.parts.map(p => hex(p.color)),
  );
  renderPartbar();
  tileNames();
  dirty();
} // 고치는 동안 펼친 그림은 움직이지 않고 색만 바뀐다. 다 고치면 새로 펼친다
function partAct(before, fn) {
  S.partEdit = true;
  fn();
  const b = snapParts();
  record({ what: '부위 고친 것을', undo: () => usePartSnap(before), redo: () => usePartSnap(b) });
}
function finishPart(W, a) {
  S.quiet = true;
  const cur = md.label.slice();
  W.forEach((w, i) => (md.label[w] = a[i]));
  const before = snapParts();
  md.label = cur;
  sweep(before);
  partAct(before, tintParts);
}
let lab0 = null,
  area0 = []; // 펼친 그림을 놓을 때의 부위와 그 넓이
const partAreas = lab => {
  const A = md.areas(),
    o = new Float64Array(S.parts.length);
  for (let w = 0; w < md.nW; w++) o[lab[w]] += A[w];
  return o;
};
function sweep(before) {
  // 거의 다 옮긴 부위에 눈에 안 띄는 부스러기만 남으면 그것까지 옮긴다. 안 그러면 옛 이름과 빈 부위가 남는다
  const was = partAreas(before.lab),
    now = partAreas(md.label),
    e = S.editPart,
    done = [];
  S.parts.forEach((p, i) => {
    if (i === e || p.gone || !was[i] || now[i] >= was[i]) return;
    const all = (area0[i] = Math.max(area0[i] || 0, was[i]));
    if (now[i] < all * 0.02) {
      done.push(i);
      p.gone = true;
      p.keep = false;
      p.into = e;
    }
  });
  if (!done.length) return;
  for (let w = 0; w < md.nW; w++) if (done.includes(md.label[w])) md.label[w] = e;
  toast(
    both(
      done.map(i => '"' + S.parts[i].name + '"').join(', ') + ' 부위가 모두 "' + S.parts[e].name + '"에 들어갔어요.',
      done.map(i => '"' + partName(S.parts[i].name) + '"').join(', ') +
        (done.length > 1 ? ' are' : ' is') +
        ' now fully inside "' +
        partName(S.parts[e].name) +
        '".',
    ),
    both('되돌리기', 'Undo'),
    undo,
    5000,
  );
}
function assignLump(l) {
  const before = snapParts(),
    q = md.lumpSet(l, lumpMax(), false, mine());
  let n = 0;
  for (let w = 0; w < md.nW; w++)
    if ((q[md.lump[w] >> 5] >>> (md.lump[w] & 31)) & 1 && md.label[w] !== S.editPart) {
      md.label[w] = S.editPart;
      n++;
    }
  S.quiet = true;
  if (n) {
    sweep(before);
    partAct(before, tintParts);
  }
}
let ptr = null,
  barLate = false;
addEventListener(
  'pointerdown',
  e => {
    ptr = e.target;
    document.documentElement.classList.remove('kb');
  },
  true,
);
addEventListener(
  'keydown',
  e => {
    if (e.key === 'Tab') document.documentElement.classList.add('kb');
  },
  true,
);
/* 파란 테두리는 Tab으로 옮겨 다닐 때만 */ for (const t of ['pointerup', 'pointercancel'])
  addEventListener(
    t,
    () => {
      ptr = null;
    },
    true,
  );
function renderPartbar() {
  const b = $('#partbar');
  if (ptr && S.edit && b.contains(ptr)) {
    if (!barLate) {
      barLate = true;
      addEventListener(
        'pointerup',
        () =>
          setTimeout(() => {
            barLate = false;
            ptr = null;
            renderPartbar();
          }),
        { once: true },
      );
    }
    return;
  } // 이름을 적다가 다른 단추를 눌렀을 때 단추가 다시 만들어지며 눌림이 사라지지 않게
  b.hidden = !S.edit;
  $('#tabs').hidden = S.edit;
  if (!S.edit) return;
  $('#sizebox').classList.toggle('on', S.editPart >= 0);
  hints();
  b.textContent = '';
  const p = el('p'),
    tx = el('span', 'tx');
  p.append(tx);
  tx.append(
    el(
      'b',
      '',
      S.editPart < 0
        ? both('1. 넓히거나 고칠 부위를 고르세요', '1. Choose a part to edit')
        : both(
            '2. ' + S.parts[S.editPart].name + '에 넣을 곳을 클릭하거나 드래그하세요',
            '2. Click or drag over what belongs to "' + partName(S.parts[S.editPart].name) + '"',
          ),
    ),
    S.editPart < 0
      ? ''
      : el('small', '', both('너무 많이 들어가면 위의 크기를 줄이세요', 'If too much is added, lower the size at the top')),
  );
  const ok = el('button', 'btn main');
  ok.append(icon('check'), both('다 고쳤어요', 'Done'));
  ok.onclick = () => setEdit(false);
  p.append(ok);
  b.append(p);
  const c = el('div', 'chips');
  S.parts.forEach((q, i) => {
    if (q.gone) return;
    const x = el('div', 'chip' + (i === S.editPart ? ' on' : '')),
      nm = el('button', 'nm');
    x.style.setProperty('--c', q.color);
    nm.append(el('i'));
    if (S.renaming === i) {
      const n = el('input');
      n.value = partName(q.name);
      n.maxLength = 20;
      n.setAttribute('aria-label', both('부위 이름', 'Part name'));
      const done = () => {
        if (S.renaming !== i) return;
        S.renaming = -1;
        const o = q.name;
        let v = n.value.trim();
        v = v === partName(o) ? o : koPart(v);
        if (v && v !== o && S.parts.some((z, j) => j !== i && !z.gone && z.name === v)) {
          let c = 2;
          while (S.parts.some((z, j) => j !== i && !z.gone && z.name === v + ' ' + c)) c++;
          toast(
            both(
              '같은 이름이 있어서 "' + v + ' ' + c + '" 이름으로 했어요.',
              'That name is taken, so it is now "' + partName(v + ' ' + c) + '".',
            ),
          );
          v += ' ' + c;
        }
        if (v && v !== o) S.partEdit = true;
        const set = t => {
          S.parts[i] && (S.parts[i].name = t);
          renderPartbar();
          tileNames();
        };
        if (v && v !== o) act({ what: '부위 이름을', undo: () => set(o), redo: () => set(v) });
        else renderPartbar();
      };
      n.onkeydown = e => {
        e.stopPropagation();
        if (e.isComposing) return;
        if (e.key === 'Escape') {
          S.renaming = -1;
          renderPartbar();
        } else if (e.key === 'Enter') done();
      };
      n.onblur = done;
      x.append(el('i'), n);
      queueMicrotask(() => {
        n.focus();
        n.select();
      });
    } else {
      nm.append(partName(q.name));
      nm.onclick = e => {
        S.editPart = i;
        if (e.detail === 2) S.renaming = i;
        renderPartbar();
        dirty();
      };
      x.append(nm);
      if (i === S.editPart) {
        const e = el('button', 'pen');
        e.append(icon('pen'));
        e.title = both('이름 바꾸기', 'Rename');
        e.setAttribute('aria-label', both(q.name + ' 이름 바꾸기', 'Rename ' + partName(q.name)));
        e.onclick = () => {
          S.renaming = i;
          renderPartbar();
        };
        x.append(e);
      }
    }
    c.append(x);
  });
  const live = S.parts.filter(q => !q.gone).length,
    add2 = el('button', 'chip new', both('+ 새 부위', '+ New part'));
  add2.onclick = () => {
    if (S.parts.length >= 60) return toast(both('부위는 60개까지 만들 수 있어요.', 'You can have up to 60 parts.'));
    let n = 1;
    while (S.parts.some(q => q.name === '새 부위 ' + n)) n++;
    const before = snapParts(),
      nc = PART_COL[S.parts.length % PART_COL.length];
    S.parts.push({ name: '새 부위 ' + n, color: nc, role: '', keep: true, made: true });
    S.editPart = S.parts.length - 1;
    partAct(before, tintParts);
    S.renaming = S.editPart;
    renderPartbar();
  };
  c.append(add2);
  const r = el('div', 'row'),
    less = el('button', 'btn sm', both('적게', 'Fewer')),
    more = el('button', 'btn sm', both('많이', 'More')),
    re = el('button', 'btn sm', both('처음 나눔으로', 'Reset parts')),
    cap = (e, a, b, c = '') => {
      const w = el('span');
      w.append(el('em', '', a), b, el('em', '', c));
      e.append(w);
      return e;
    },
    mg = cap(el('button', 'btn sm'), both('고른 부위를 ', ''), both('옆에 합치기', 'Merge'), both('', ' into neighbor')); // 좁은 창에서는 앞말을 뺀다
  const ks = M.levels.map(l => l.k),
    at = S.level >= 0 ? ks[S.level] : live,
    up = ks.findIndex(k => k > Math.max(live, at)),
    dn = ks.findLastIndex(k => k < Math.min(live, at));
  less.disabled = dn < 0;
  more.disabled = up < 0;
  less.title = both('몇 덩어리로 크게 다시 나눠요', 'Split the model into fewer, bigger parts');
  more.title = both('더 잘게 다시 나눠요', 'Split the model into more, smaller parts');
  const go = i => {
    const before = snapParts();
    S.level = i;
    S.editPart = -1;
    let kept = 0;
    const own = before.parts.some(q => q.made && !q.gone);
    partAct(before, () => {
      const q = levelParts(M, md, i);
      if (i >= 0)
        before.parts.forEach((p, j) => {
          if (!p.made || p.gone || q.parts.length >= 60) return;
          const t = q.parts.length;
          let n = 0;
          for (let w = 0; w < md.nW; w++)
            if (before.lab[w] === j) {
              q.lab[w] = t;
              n++;
            }
          if (n) {
            kept++;
            q.parts.push({ ...p, color: PART_COL[t % PART_COL.length] });
          }
        });
      setPartsFrom(q.lab, q.parts, false);
    });
    toast(
      both(
        '전체를 새로 나눴어요.' + (!own ? '' : kept ? ' 직접 만든 부위는 그대로 뒀어요.' : ' 직접 만든 부위는 사라졌어요.'),
        'Split the whole model again.' + (!own ? '' : kept ? ' The parts you made were kept.' : ' The parts you made are gone.'),
      ),
      both('되돌리기', 'Undo'),
      undo,
      5000,
    );
  };
  less.onclick = () => go(dn);
  more.onclick = () => go(up);
  re.onclick = () => go(-1);
  mg.hidden = S.editPart < 0 || live < 2;
  mg.title = both('가장 넓게 붙은 옆 부위에 합쳐요', 'Merge into the neighbor it touches the most'); // 적게, 많이는 직접 만든 부위를 남긴다. "처음 나눔으로"는 모두 처음대로
  mg.onclick = () => {
    const i = S.editPart,
      before = snapParts(),
      w = [...partStats(M, md.nodeLabels(md.label, S.parts.length), S.parts.length).W[i]];
    let j = w.indexOf(Math.max(...w));
    if (!w[j] || j === i) j = S.parts.findIndex((q, k) => k !== i && !q.gone);
    for (let q = 0; q < md.nW; q++) if (md.label[q] === i) md.label[q] = j;
    S.parts[i].keep = false;
    S.parts[i].gone = true;
    S.parts[i].into = j;
    const nm = S.parts[j].name,
      o = S.parts[i].name;
    S.editPart = -1;
    partAct(before, tintParts);
    toast(
      both('"' + o + '" 부위를 "' + nm + '"에 합쳤어요.', 'Merged "' + partName(o) + '" into "' + partName(nm) + '".'),
      both('되돌리기', 'Undo'),
      undo,
      5000,
    );
  };
  r.append(cap(el('span'), both('자동으로 ', ''), both('다시 나누기', 'Split into')), less, more, re, el('span', 'sp'), mg);
  b.append(r, c); // 부위가 늘고 줄어도 단추 자리가 움직이지 않게 위에 둔다
}
const partNow = i => {
  let n = 0;
  if (S.edit && owner && owner[i] >= 0) i = owner[i];
  while (S.parts[i] && S.parts[i].gone && S.parts[i].into >= 0 && n++ < 60) i = S.parts[i].into;
  return i;
}; // 고치는 동안 합쳐진 부위는 합쳐진 이름으로
const tileNames = () => {
  for (const b of document.querySelectorAll('#tabs button[data-i]'))
    if (S.parts[b.dataset.i]) b.textContent = partName(S.parts[b.dataset.i].name);
  for (const t of sheet.tiles)
    if (t.dom && S.page === 'all' && S.parts[t.part]) {
      const n = partName(S.parts[partNow(t.part)].name);
      if (t.dom.textContent !== n) {
        t.dom.textContent = n;
        t.lw = 0;
        sheet.lz = 0;
      }
    }
  renderList();
}; // 이름이 길어지면 이름표 자리를 새로 잡아 번호를 덮지 않는다
function setEdit(on) {
  S.edit = on;
  S.turn = false;
  S.editPart = -1;
  S.renaming = -1;
  S.quiet = true;
  if (!on) {
    for (const p of S.parts) {
      p.keep = p.gone = false;
      delete p.into;
    }
    refreshParts(false);
  } else {
    closePop();
    renderPartbar();
    setPage('all');
  }
  renderPartbar();
  hints();
  setTool(S.tool);
  fitSheet();
  renderList();
  dirty(null, true);
}

// ───────── 펼친 그림 쪽 ─────────
function setPage(pg) {
  if (pg === 'uv' && R.islOf !== md) {
    R.setIslands(md.islands());
    R.islOf = md;
  }
  S.page = pg;
  const asp = (sheet.asp = (sheet.w - 150) / Math.max(200, sheet.h - 130)),
    l =
      pg === 'uv'
        ? layoutUV(uvTexs())
        : pg === 'all'
          ? layoutAll(M, stats, S.parts, asp, sheet.h - (topOf() || 40) - 128)
          : S.turn
            ? layoutSpin(M, stats, pg, asp)
            : layoutPart(M, stats, pg, asp, sheet.h - 130);
  sheet.tiles = l.tiles;
  sheet.heads = l.heads && l.heads.length ? l.heads : null;
  sheet.col = l.col;
  sheet.lab = l.lab;
  sheet.b = sheet.b0 = l.b;
  if (S.turn && pg !== 'uv') {
    sheet.turn(M, sheet.yaw || 0, sheet.pitch || 0);
    sheet.b = wider(sheet.b0);
  } else if (!S.turn) sheet.yaw = sheet.pitch = 0;
  sheet.lz = 0;
  fitSheet();
  const n = $('#tabs');
  n.textContent = '';
  const a = el('button', pg === 'all' ? 'on' : '', both('전체', 'All'));
  a.onclick = () => setPage('all');
  n.append(el('b', 'ttl', both('펼친 그림', 'Parts view')), a);
  S.parts.forEach((p, i) => {
    const b = el('button', pg === i ? 'on' : '', partName(p.name));
    b.dataset.i = i;
    b.title = both(p.name + '만 크게 봐요. 두 번 누르면 이름을 바꿔요', 'Show only ' + partName(p.name) + '. Double-click to rename');
    b.onclick = e => {
      if (e.detail !== 2) return setPage(i);
      setEdit(true);
      S.editPart = S.renaming = i;
      renderPartbar();
    };
    n.append(b);
  });
  const f = el('button', 'fix');
  f.append(icon('split'), both('부위 나누기', 'Edit parts'));
  f.title = both('부위가 잘못 나뉘었으면 여기서 옮기고 이름도 바꿔요', 'If a part was split wrong, move pieces or rename it here');
  f.onclick = () => setEdit(true);
  const rt = el('span', 'end');
  if (M.uvInfo.has && M.uvInfo.img) {
    const u = el('button', 'fix' + (pg === 'uv' ? ' on' : ''));
    u.append(icon('uv'), both('UV 도면', 'UV map'));
    u.title = both(
      '원래 텍스처를 펼친 그림이에요. 여기서도 찍고 칠할 수 있어요',
      'The original texture laid flat. You can pin and paint here too',
    );
    u.setAttribute('aria-pressed', pg === 'uv');
    u.onclick = () => setPage(uvOn() ? 'all' : 'uv');
    rt.append(u);
  }
  rt.append(f);
  n.append(rt);
  $('#turn').hidden = pg === 'uv' || S.edit;
  $('#turn').classList.toggle('on', !!S.turn);
  $('#turn').setAttribute('aria-pressed', !!S.turn);
  n.className = '';
  {
    const low = () => n.offsetHeight * 100 + [...n.querySelectorAll('[data-i]')].filter(e => e.offsetTop > a.offsetTop + 9).length,
      h = low();
    if (h > 5000) {
      n.className = 'tight';
      if (low() >= h) n.className = '';
    }
  }
  hints(); // 단추가 다음 줄로 밀리면 조금 촘촘하게 놓아 본다
  $('#uvnote').hidden = pg !== 'uv';
  $('#uvnote').textContent =
    pg !== 'uv'
      ? ''
      : both(
          '텍스처 조각 ' + md.islN.toLocaleString() + '개' + (M.uvInfo.overlap > 0.02 ? ', 여러 면이 같은 자리를 나눠 써요' : ''),
          md.islN.toLocaleString('en') +
            (md.islN === 1 ? ' UV island' : ' UV islands') +
            (M.uvInfo.overlap > 0.02 ? ', some faces share the same spot' : ''),
        );
  $('#uvnote').dataset.t = $('#uvnote').textContent;
  $('#uvnote').style.top = ($('#tabs').offsetHeight || 30) + 18 + 'px';
  cutNote();
  const L = $('#labels');
  L.textContent = '';
  const seen = new Set();
  if (pg === 'all') {
    for (const t of sheet.tiles) {
      const b = el('button', '', partName(S.parts[t.part].name));
      b.title = S.edit ? both('이 부위 고치기', 'Fix this part') : both('누르면 이 부위만 크게 봐요', 'Click to see only this part');
      through(b, () => {
        if (S.edit) {
          S.editPart = partNow(t.part);
          renderPartbar();
          dirty();
        } else setPage(t.part);
      });
      L.append(b);
      t.dom = b;
    }
  } else if (pg === 'uv') {
    if (sheet.tiles.length > 1)
      for (const t of sheet.tiles) {
        t.dom = el('span', '', tr(t.tex.name));
        L.append(t.dom);
      }
  } else if (!S.turn)
    for (const t of sheet.tiles) {
      t.dom = el(
        'span',
        '',
        {
          front: both('앞', 'Front'),
          back: both('뒤', 'Back'),
          left: both('왼쪽', 'Left'),
          right: both('오른쪽', 'Right'),
          top: both('위', 'Top'),
          bottom: both('아래', 'Bottom'),
        }[t.label],
      );
      L.append(t.dom);
    }
  if (sheet.heads)
    for (const h of sheet.heads) {
      h.dom = el('span', '', tr(h.name));
      L.append(h.dom);
    }
  turnHeads();
  renderEyes();
  sheet.gone = [];
  renderGone();
  panes.R.motion = 0;
  dirty('R', true);
  requestAnimationFrame(() => {
    const h = topOf();
    if (h !== sheet.topH) {
      fitSheet();
      dirty('R', true);
    }
    if (uvOn()) $('#uvnote').style.top = h + 18 + 'px';
  });
}
// 떼어 낸 자리와 구멍을 가려 둔 그림. 부위, 숨긴 것, 돌린 각도가 바뀔 때만 새로 만든다
let cuts = null;
const cutT = {};
function underR(still) {
  if (uvOn()) return null;
  const k = [sheet.tiles, sheet.yaw || 0, sheet.pitch || 0, md.facePart, hidVer],
    n = !cuts ? 0 : k.findIndex((v, i) => v !== cuts.k[i]);
  if (!cuts || (n >= 0 && n < 3) || (n >= 0 && still && !S.stroke)) {
    if (!still) return null;
    cuts = { k, map: cutMap(R, cutT, sheet.tiles, md) };
    R.setCut(cuts.map);
    cutNote();
  }
  return cuts.map && cuts.map.cls ? cutRect(cuts.map, sheet) : null;
}
function cutNote() {
  const c = cuts && cuts.map,
    hole = !!c && c.n[2] > 5,
    many = S.page === 'all' ? new Set(sheet.tiles.map(t => t.part)).size > 1 : S.parts.length > 1,
    e = $('#cutnote');
  e.hidden = uvOn() || S.edit || (!many && !hole);
  [...e.children].forEach((q, i) => (q.hidden = i < 2 ? !many : !hole));
  noteW = 0;
}
let noteW = 0; // 그림을 돌리거나 키워서 설명 자리까지 오면 테두리를 두른다. 바탕만 있으면 그림이 잘린 것처럼 보인다
let noteAt = 0; // 0 오른쪽, 1 왼쪽, 2 감춤. 설명이 번호를 덮으면 왼쪽으로 옮기고, 거기도 번호가 있으면 감춘다
function noteSide() {
  if ($('#cutnote').hidden || (!panes.R.pinVis && !panes.R.t.hasID)) return (noteAt = 0);
  const w = (noteW ||= $('#cutnote').offsetWidth),
    l = pinsOn('R'),
    on = x =>
      l.some(q => {
        const h = headAt(q);
        return [h, q.s].some(([a, b], i) => {
          const r = i ? 6 : 14;
          return a > x - r && a < x + w + r && b > sheet.h - 74 - r && b < sheet.h - 46 + r;
        });
      });
  return (noteAt = !on(sheet.w - 9 - w) ? 0 : !inset.on && sheet.w > w * 2 + 40 && !on(9) ? 1 : 2);
}
function placeNote() {
  const e = $('#cutnote');
  if (e.hidden) return;
  noteW ||= e.offsetWidth;
  const m = cuts && cuts.map;
  let on = false;
  for (let i = 0; i <= 14 && !on; i++)
    for (const y of [sheet.h - 76, sheet.h - 61, sheet.h - 46])
      if (
        ownAt(m, (sheet.w - 12 - noteW + (i * (noteW + 6)) / 14 - sheet.w / 2) / sheet.z + sheet.cx, (sheet.h / 2 - y) / sheet.z + sheet.cy)
      )
        on = true;
  e.classList.toggle('over', on || noteAt === 1);
  e.classList.toggle('left', noteAt === 1);
  e.classList.toggle('away', noteAt === 2);
}
const uvTexs = () => {
  const a = texTargets(M),
    b = a.filter(t => t.image >= 0);
  return b.length ? b : a;
};
const TURN = [0.55, 0.2]; // 켰을 때 살짝 돌려 보이는 각도
function setTurn(on) {
  S.turn = on;
  sheet.yaw = sheet.pitch = 0;
  setPage(S.page);
  hints();
  if (!on) return;
  if (!uvOn() && sheet.tiles.length) {
    sheet.turn(M, ...TURN);
    const b = wider(sheet.b);
    sheet.turn(M, 0, 0);
    sheet.b = sheet.b0 = b;
    fitSheet();
  } // 돌리면 발이나 귀가 더 뻗으니 그만큼 자리를 남긴다
  const t0 = now(),
    T = tFull > 400 ? 1 : 450,
    me = (turnRun = {});
  const go = () => {
    if (turnRun !== me || !S.turn || drag || uvOn()) return;
    const u = clamp((now() - t0) / T, 0, 1),
      e = u * u * (3 - 2 * u);
    turnTo(TURN[0] * e, TURN[1] * e);
    if (u < 1) {
      moving('R');
      requestAnimationFrame(go);
    } else {
      panes.R.motion = 0;
      dirty('R', true);
    }
  };
  go();
}
const wider = b => {
  const r = sheet.reach();
  return { x0: Math.min(b.x0, r.x0), x1: Math.max(b.x1, r.x1), y0: Math.min(b.y0, r.y0), y1: Math.max(b.y1, r.y1) };
};
function turnTo(yaw, pitch) {
  const at = sheet.fx === sheet.cx && sheet.fy === sheet.cy && sheet.z === sheet.fitZ;
  sheet.turn(M, yaw, pitch);
  turnHeads();
  if (at) {
    sheet.b = wider(sheet.b0);
    fitSheet();
  }
} // 키우거나 밀지 않았으면, 돌려서 커진 만큼 그림이 다 보이게 맞춘다
let turnRun = null; // 켜면 펼친 그림도 왼쪽처럼 드래그로 돌린다
const turnedR = () => S.turn && !!(sheet.yaw || sheet.pitch);
function turnHeads() {
  if (sheet.heads)
    sheet.heads.forEach((h, i) => {
      h.dom.textContent = turnedR() ? [both('돌린 모습', 'Rotated view'), both('그 반대쪽', 'Opposite side')][i] : tr(h.name);
      h.w = 0;
    });
}
const topOf = () => (S.edit ? $('#partbar').offsetHeight + 9 : $('#tabs').offsetHeight); // 펼친 그림 위를 덮은 단추 판의 아래 끝
function fitSheet() {
  const h = (sheet.topH = topOf());
  sheet.fit(
    sheet.b,
    S.page === 'all' ? 34 : 30,
    h + (S.page === 'all' ? 34 : uvOn() ? (sheet.tiles.length > 1 ? 40 : 22) : 14),
    S.edit || uvOn() ? 26 : 46,
  );
  sheet.fx = sheet.cx;
  sheet.fy = sheet.cy;
}
function placeLabels() {
  const zo = sheet.z > (sheet.fitZ || sheet.z) * 1.15;
  if (zo !== !!sheet.zo) {
    sheet.zo = zo;
    hints();
  }
  const x = v => sheet.w / 2 + (v - sheet.cx) * sheet.z,
    y = v => sheet.h / 2 - (v - sheet.cy) * sheet.z;
  noteSide();
  let ps = null;
  const aside = (a, b, hw, lo = -1e9, hi = 1e9) => {
    ps ||= pinsOn('R').map(q => headAt(q));
    const hit = c => ps.some(p => Math.abs(p[0] - c) < hw && p[1] - 13 < b + 9 && p[1] + 26 > b - 9);
    let c = a;
    for (let k = 1; k < 17 && (hit(c) || c < lo || c > hi); k++) c = a + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * 22;
    return hit(c) || c < lo || c > hi ? ((aside.no = true), a) : ((aside.no = false), c);
  }; // 번호가 제목을 덮으면 옆으로 비킨다. lo와 hi 밖으로는 안 나간다. 비킬 데가 없으면 aside.no
  sheet.headY = h => Math.max(y(h.y) - (S.page === 'all' && !sheet.col ? 48 : 24), (sheet.topH || 40) + 26);
  sheet.headX = h => {
    const l = sheet.heads.map(q => q.x),
      i = sheet.heads.indexOf(h),
      hw = (h.w ||= h.dom.offsetWidth) / 2 + 6,
      a = i && !sheet.col ? Math.max(0, x((l[i - 1] + l[i]) / 2)) : 0,
      b = i < l.length - 1 && !sheet.col ? Math.min(sheet.w, x((l[i] + l[i + 1]) / 2)) : sheet.w;
    h.lo = a + hw;
    h.hi = b - hw;
    h.off = h.hi < h.lo;
    return h.off ? x(h.x) : clamp(x(h.x), a + hw, b - hw);
  }; // 키우거나 밀어도 제목이 제 쪽의 보이는 자리를 따라온다. 제 쪽이 거의 안 보이면 감춘다
  const spin = drag && drag.nav === 'R' && turnOn() && !drag.pan;
  $('#labels').classList.toggle('spin', !!spin); // 돌리는 동안에는 이름을 감춘다
  if (S.page === 'all') {
    // 이름은 다른 부위를 덮지 않는 자리에
    const ts = sheet.tiles.filter(t => t.dom);
    if (
      sheet.lz !== sheet.z ||
      (sheet.lk !== undefined &&
        panes.R.pinVis &&
        (pinKey(panes.R.pinVis) !== sheet.lk ||
          sheet.lh !== hidVer ||
          sheet.nw !== noteWide() ||
          sheet.na !== noteAt ||
          panned(ts, x, y)) &&
        !drag)
    )
      placeNames(ts, x, y);
    for (const t of ts) {
      t.dom.style.left = x(t.ox) + t.lx * sheet.z + 'px';
      t.dom.style.top = y(t.oy) + t.ly * sheet.z + 'px';
    }
  } else
    for (const t of sheet.tiles)
      if (t.dom) {
        const b = t.box;
        const ly = Math.max(y(t.oy + b.y1) - 13, (sheet.topH || 40) + 26);
        t.dom.style.left =
          aside(x(t.ox + (b.x0 + b.x1) / 2), ly, (t.lw ||= t.dom.offsetWidth) / 2 + 16, t.lw / 2 + 6, sheet.w - t.lw / 2 - 6) + 'px';
        t.dom.style.top = ly + 'px';
      }
  const heads = S.page === 'all' && panes.R.pinVis && !drag ? panes.R.pinVis.map(q => headAt(q)) : [];
  /* 번호를 덮는 이름표는 감춘다 */ const ib = inset.on ? [inset.x - 14, sheet.h - 280, inset.x + 202, sheet.h] : null;
  for (const t of sheet.tiles)
    if (t.dom) {
      const a = parseFloat(t.dom.style.left),
        b = parseFloat(t.dom.style.top);
      const o = t.box,
        ax = x(t.ox + o.x0),
        bx = x(t.ox + o.x1),
        ay = y(t.oy + o.y1),
        by = y(t.oy + o.y0),
        w = Math.min(bx, sheet.w) - Math.max(ax, 0),
        h = Math.min(by, sheet.h - 50) - Math.max(ay, sheet.topH || 40);
      t.dom.style.visibility =
        (t.lost && S.page === 'all') ||
        ((md.hidden || turnedR()) && t.none) ||
        (md.hidden && md.left && !md.left[t.part]) ||
        (S.page === 'all' && b < (sheet.topH || 40) + 20) ||
        (ib && a < ib[2] + 24 && a > ib[0] - 24 && b > ib[1]) ||
        w < Math.min(14, (bx - ax) * 0.6) ||
        h < Math.min(14, (by - ay) * 0.6) ||
        (S.page === 'all' && !t.tip && (a < ax - 70 || a > bx + 70 || b < ay - 45 || b > by + 45)) ||
        (sheet.heads || []).some(h => Math.abs(sheet.headX(h) - a) < 34 + (t.lw || 40) / 2 && Math.abs(sheet.headY(h) - b) < 19) ||
        onNote(a, b, t) ||
        (b > (sheet.ht ?? sheet.h - 47) - 10 && (a - (t.lw || 40) / 2 < (sheet.hb ?? sheet.w) || a + (t.lw || 40) / 2 > (sheet.rb ?? 0))) ||
        b > sheet.h - 14 ||
        heads.some(h => Math.abs(h[0] - a) < (t.lw || 40) / 2 + 8 && h[1] - 10 < b + 9 && h[1] + 12 > b - 9)
          ? 'hidden'
          : '';
    }
  const put = [];
  for (const q of sheet.gone || []) {
    const c = goneAt(q, x, y),
      no =
        c[0] < 2 ||
        c[2] > sheet.w - 2 ||
        c[1] < (sheet.topH || 40) + 2 ||
        c[3] > sheet.h - 46 ||
        put.some(o => c[0] < o[2] + 4 && c[2] > o[0] - 4 && c[1] < o[3] + 2 && c[3] > o[1] - 2);
    q.dom.style.left = (c[0] + c[2]) / 2 + 'px';
    q.dom.style.top = (c[1] + c[3]) / 2 + 'px';
    q.dom.style.visibility = no ? 'hidden' : '';
    if (!no) put.push(c);
  }
  placeNote();
  if (sheet.heads)
    for (const h of sheet.heads) {
      const b = sheet.headY(h),
        c = sheet.headX(h);
      h.dom.style.left = aside(c, b, h.w / 2 + 16, h.lo, h.hi) + 'px';
      h.dom.style.top = b + 'px';
      h.dom.style.visibility = h.off || aside.no ? 'hidden' : '';
    }
}
const noteWide = () => ($('#cutnote').hidden ? 0 : (noteW ||= $('#cutnote').offsetWidth) + 15),
  onNote = (a, b, t) =>
    b + 11 > sheet.h - 77 &&
    noteAt < 2 &&
    (noteAt ? a - (t.lw || 40) / 2 < noteWide() : a + (t.lw || 40) / 2 > sheet.w - Math.max(175, noteWide())); // 아래 오른쪽 '하늘색은 …' 줄의 자리
const inView = (a, b, t) =>
  !onNote(a, b, t) &&
  a > 4 + t.lw / 2 &&
  a < sheet.w - 4 - t.lw / 2 &&
  b > (sheet.topH || 40) + 20 &&
  b < sheet.h - (a - t.lw / 2 < (sheet.hb ?? sheet.w) || a + t.lw / 2 > (sheet.rb ?? 0) ? sheet.h - (sheet.ht ?? sheet.h - 47) + 11 : 16);
const panned = (ts, x, y) =>
  Math.hypot(sheet.sx - sheet.cx, sheet.sy - sheet.cy) * sheet.z > 40
    ? 2
    : (sheet.sx !== sheet.cx || sheet.sy !== sheet.cy) && ts.some(t => !inView(x(t.ox) + t.lx * sheet.z, y(t.oy) + t.ly * sheet.z, t))
      ? 1
      : 0; // 그림을 밀었나. 많이 밀면(2) 보이는 부위가 달라지니 이름표 자리를 모두 새로 정하고, 조금 밀면(1) 화면 밖으로 나간 것만 옮긴다
const pinKey = l => l.map(q => q.it.id + ':' + q.it.face).join();
function placeNames(ts, x, y) {
  const p = panes.R;
  if (!p.t.hasID || p.geom) {
    for (const t of ts)
      if (t.lx === undefined) {
        t.lx = 0;
        t.ly = -t.box.y1 - 13 / sheet.z;
      }
    return;
  }
  p.ids ||= R.readIDs(p.t);
  const same = sheet.lz === sheet.z;
  sheet.lz = sheet.z;
  for (const t of ts) t.lw ||= t.dom.offsetWidth;
  const pins = pinsOn('R').map(q => {
    const [a, b] = headAt(q);
    return [a - 13, b - 13, a + 13, b + 24];
  });
  sheet.lk = pinKey(pinsOn('R'));
  sheet.lh = hidVer;
  {
    const o = $('#labels').getBoundingClientRect(),
      hb = $('#hintR').getBoundingClientRect(),
      rb = $($('#turn').hidden ? '#homeR' : '#turn').getBoundingClientRect();
    sheet.hb = hb.width ? hb.right - o.left + 6 : 0;
    sheet.rb = rb.left - o.left - 6;
    sheet.ht = Math.min(rb.top, hb.width ? hb.top : rb.top) - o.top - 4;
  }
  const slid = same && panned(ts, x, y) === 2;
  sheet.nw = noteWide();
  sheet.na = noteAt;
  pins.push(
    noteAt === 1 ? [0, sheet.h - 77, sheet.nw, sheet.h, 300] : [sheet.w - Math.max(175, sheet.nw), sheet.h - 77, sheet.w, sheet.h, 300],
    [0, sheet.ht, sheet.hb, sheet.h, 300],
    [sheet.rb, sheet.ht, sheet.w, sheet.h, 300],
  );
  for (const q of sheet.gone || []) pins.push(goneAt(q, x, y)); // 숨긴 부위 자리의 눈 단추
  /* 아래의 안내 띠와 단추 자리 */ const keep =
    same && ts.every(t => t.lx !== undefined)
      ? sheet.tiles.map(t => {
          const a = x(t.ox) + t.lx * sheet.z,
            b = y(t.oy) + t.ly * sheet.z;
          return inView(a, b, t) ? [a, b] : null;
        })
      : null;
  sheet.sx = sheet.cx;
  sheet.sy = sheet.cy; // 번호가 늘어도 이름표는 덮인 것만 옮긴다
  const top = Math.max(...ts.map(t => t.oy + t.box.y1)),
    low = Math.min(...ts.map(t => t.oy + t.box.y0)),
    tiny = S.page === 'all' && (top - low) * sheet.z < (sheet.col ? 300 : 150); // 그림이 아주 작으면 이름이 서로 엉키니 숨긴다
  const cm = cuts && cuts.k[0] === sheet.tiles && cuts.map;
  spotNames(sheet, p.ids, dpr, sheet.topH || 40, 11, pins, {
    keep: slid ? null : keep,
    bot: 16,
    moved: sheet.z > (sheet.fitZ || sheet.z) * 1.02 || sheet.cx !== sheet.fx || sheet.cy !== sheet.fy,
    own: cm && ((a, b) => ownAt(cm, a, b)),
  }).forEach((b, i) => {
    const t = sheet.tiles[i],
      k = slid && keep && !t.tip && !b[2] && keep[i];
    if (k && Math.hypot(k[0] - b[0], k[1] - b[1]) < 14) {
      b[0] = k[0];
      b[1] = k[1];
    }
    /* 밀 때마다 조금씩 떨리지 않게 */ t.lx = (b[0] - x(t.ox)) / sheet.z;
    t.ly = (b[1] - y(t.oy)) / sheet.z;
    t.none = tiny || b[3];
    t.lost = b[4];
    t.tip = b[2] && [(b[2][0] - x(t.ox)) / sheet.z, (b[2][1] - y(t.oy)) / sheet.z];
  });
}

// ───────── 마우스 ─────────
let drag = null,
  space = false,
  tapped = null;
function through(b, fn) {
  // 그림 위에 뜬 이름표. 누르면 fn, 거기서 끌거나 휠을 굴리면 아래 그림을 쓴 것과 같다
  const o = panes.R.ov;
  b.onclick = e => {
    if (!e.detail) fn();
  };
  b.onpointerdown = e => {
    e.preventDefault();
    tapped = fn;
    o.dispatchEvent(new PointerEvent('pointerdown', e));
    tapped = null;
  };
  b.onwheel = e => {
    e.preventDefault();
    e.stopPropagation();
    o.dispatchEvent(new WheelEvent('wheel', e));
  };
}
function emptyClick(k, d) {
  // 모델이 없는 곳을 눌렀을 때
  const open = !!pop;
  closePop();
  setSel(null);
  const t = panes[k].t,
    i = pixAt(k, d.x0, d.y0);
  if (i < 0 || !t.fb) return;
  if (k === 'R' && uvOn())
    return open
      ? 0
      : toast(
          both('조각 사이의 빈 곳이에요. 그림이 있는 조각 위를 클릭하세요.', 'This is the gap between UV islands. Click on an island.'),
          null,
          null,
          1800,
          k,
        );
  const ray = k === 'L' && cam.ray(pc(d.x0), pc(d.y0)),
    v =
      k === 'R'
        ? cutAt(cuts && cuts.map, (d.x0 - sheet.w / 2) / sheet.z + sheet.cx, (sheet.h / 2 - d.y0) / sheet.z + sheet.cy)
        : !md.hidden && md.cast(ray.o, ray.d, { back: true }) >= 0
          ? 2
          : 0,
    c = R.pixel(t, i % t.w, Math.floor(i / t.w)),
    b = BG[k],
    cut = Math.abs(c[0] - b[0] * 255) + Math.abs(c[1] - b[1] * 255) + Math.abs(c[2] - b[2] * 255) > 14;
  if (v === 2)
    toast(
      both(
        '모델에 뚫린 구멍이에요. 구멍 가장자리를 ' + (S.edit ? '클릭해' : S.tool === 'mark' ? '찍어' : '드래그해') + ' 주세요.',
        'This is a hole in the model. ' + (S.edit || S.tool === 'mark' ? 'Click' : 'Drag') + ' on the rim of the hole.',
      ),
      null,
      null,
      0,
      k,
    );
  else if (cut || v) {
    const [no, go] = S.edit
      ? [both('넣을 수 없어요', 'nothing can be added'), both('클릭', 'Click')]
      : {
          mark: [both('찍을 수 없어요', 'it cannot be pinned'), both('클릭', 'Click')],
          paint: [both('칠할 수 없어요', 'it cannot be painted'), both('드래그', 'Drag')],
          erase: [both('지울 칠이 없어요', 'there is no paint to erase'), both('드래그', 'Drag')],
          hide: [both('숨길 것이 없어요', 'there is nothing to hide'), both('클릭', 'Click')],
        }[S.tool];
    toast(
      md.hidden
        ? both(
            '숨긴 자리의 빈 속이라 ' + no + '. 겉면을 ' + go + '하거나 "모두 보이기"를 누르세요.',
            'This is the empty inside of something you hid, so ' + no + '. ' + go + ' on the outer surface, or press "Show all".',
          )
        : k === 'L'
          ? both(
              '모델의 빈 속이라 ' + no + '. 겉면을 ' + go + '해 주세요.',
              'This is the hollow inside of the model, so ' + no + '. ' + go + ' on the outer surface instead.',
            )
          : both(
              '옆 부위를 떼어 낸 자리라 ' + no + '. 그 옆 부위에서 ' + go + '해 주세요.',
              'A neighboring part was separated here, so ' + no + '. ' + go + ' on that part instead.',
            ),
      null,
      null,
      0,
      k,
    );
  } else if (!open)
    toast(
      S.edit || S.tool === 'mark'
        ? both('빈 곳이에요. 모델 위를 클릭하세요.', 'Empty space. Click on the model.')
        : both('빈 곳이에요. 모델 위에서 드래그하세요.', 'Empty space. Drag on the model.'),
      null,
      null,
      1800,
      k,
    );
  toastMiss = true; // 바로 뒤에 제대로 찍으면 이 안내는 거둔다
}
const local = (k, e) => {
  const r = panes[k].el.getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
};
const pinAt = (k, x, y) => {
  let b = null,
    bd = 17;
  for (const q of pinsOn(k)) {
    const r = q.small ? 8.5 : 12.5,
      [hx, hy] = headAt(q),
      d = Math.hypot(x - hx, y - hy);
    if (d < bd && d < r + 4) {
      bd = d;
      b = q;
    }
  }
  return b;
};
for (const k in panes) {
  const p = panes[k],
    o = p.ov;
  o.addEventListener('contextmenu', e => e.preventDefault());
  o.addEventListener('pointerdown', e => {
    if (!md || S.busy) return;
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    o.setPointerCapture(e.pointerId);
    anim = null;
    const [x, y] = local(k, e);
    drag = { k, x, y, x0: x, y0: y, moved: false, btn: e.button, tap: tapped };
    if (e.button === 2 || e.button === 1 || space) return navStart(k, x, y, k === 'R' || e.button === 1 || e.shiftKey);
    if (e.button) return;
    e.preventDefault();
    let pin = !S.edit && !drag.tap && pinAt(k, x, y);
    if (pin && pin.ghost && (S.tool === 'paint' || S.tool === 'hide')) pin = null;
    if (pin) {
      drag.ghost = pin.ghost;
      drag.pin = pin.it;
      drag.off = [pin.s[0] - x, pin.s[1] - y];
      drag.tile = pin.t;
      return;
    }
    const h = drag.tap ? null : pick(k, x, y);
    drag.h = h;
    const mode = S.edit ? (S.editPart >= 0 ? 'part' : null) : { mark: 'paint', paint: 'paint', erase: 'erase', hide: 'hide' }[S.tool];
    if (!h) {
      drag.empty = true;
      if (k === 'R' && mode && !turnOn()) {
        drag.wait = mode;
        closePop();
        return;
      }
      return navStart(k, x, y);
    } // 펼친 그림의 빈 곳에서 시작하면 부위에 닿을 때부터 칠한다
    if (S.edit) {
      if (S.editPart < 0)
        drag.click = () => {
          S.editPart = md.labelAt(h.face);
          renderPartbar();
          dirty();
        };
      else {
        drag.click = () => assignLump(h.lump);
        drag.stroke = 'part';
      }
      if (S.editPart < 0) drag.navLater = true;
      return;
    }
    if (S.tool === 'paint' || S.tool === 'erase') {
      closePop();
      strokeStart(h, S.tool);
      drag.on = true;
      return;
    }
    if (S.tool === 'hide') {
      drag.click = () => hideLump(h);
      drag.stroke = 'hide';
      return;
    }
    drag.click = () => addMark(h);
    if (k === 'R' && !turnOn()) drag.stroke = 'paint';
    else drag.navLater = true;
  });
  o.addEventListener('pointermove', e => {
    if (!md || S.busy) return;
    const [x, y] = local(k, e);
    S.quiet = false;
    if (!drag) return hover(k, x, y);
    if (drag.k !== k) return;
    const d = Math.hypot(x - drag.x0, y - drag.y0);
    if (!drag.moved && d < C.dragStart && !drag.nav && !drag.on) return;
    if (!drag.moved && d >= C.dragStart) drag.moved = true;
    if (drag.nav) {
      if (drag.moved || !drag.empty) nav(k, x, y);
    } else if (drag.pin && drag.ghost) {
      const h = pick(k, drag.x0, drag.y0);
      drag.pin = null;
      if (k === 'R' && !turnOn() && h && S.tool !== 'erase') {
        closePop();
        strokeStart(h, 'paint');
        drag.on = true;
        cont(k, e, x, y);
      } else {
        navStart(k, drag.x0, drag.y0);
        nav(k, x, y);
      }
    } // 흐린 번호는 뒤에 있는 것이라 끌어도 옮기지 않는다
    else if (drag.pin && S.tool !== 'mark' && !drag.from) {
      const h = pick(k, drag.x0, drag.y0);
      drag.pin = null;
      if (h) {
        closePop();
        strokeStart(h, S.tool);
        drag.on = true;
        cont(k, e, x, y);
      } else if (k === 'R' && !turnOn()) {
        drag.empty = true;
        drag.wait = S.tool;
        closePop();
      } else {
        navStart(k, drag.x0, drag.y0);
        nav(k, x, y);
      }
    } // 칠하기, 지우개, 숨기기에서는 번호 위에서 끌어도 그 도구의 일을 한다
    else if (drag.pin) {
      const h = pick(k, x + drag.off[0], y + drag.off[1]);
      drag.lost = !h;
      if (!drag.from) {
        const i = drag.pin;
        closePop();
        drag.from = spotOf(i);
        setSel(i);
      }
      if (h) {
        drag.out = drag.pin.kind === 'area' && ownerAt(h) !== drag.pin;
        if (!drag.out) {
          anchor(drag.pin, h);
          for (const q in panes) panes[q].pinVis = null;
        }
        setHover(h);
        dirty();
      }
    } else if (drag.wait) {
      const h = firstHit(k, x, y);
      if (h) {
        drag.stroke = drag.wait;
        drag.wait = null;
        drag.empty = false;
        drag.h = h;
        strokeStart(h, drag.stroke);
        drag.on = true;
        drag.x = h.x;
        drag.y = h.y;
        cont(k, e, x, y);
      }
    } else if (drag.navLater) {
      navStart(k, drag.x0, drag.y0);
      nav(k, x, y);
    } else if (drag.stroke && !drag.on) {
      closePop();
      strokeStart(drag.h, drag.stroke);
      drag.on = true;
      cont(k, e, x, y);
    } else if (drag.on) cont(k, e, x, y);
    drag.x = x;
    drag.y = y;
  });
  const up = e => {
    const d = drag;
    drag = null;
    if (!d || !md) return;
    if (d.tap && !d.moved && !d.btn && e.type === 'pointerup') {
      if (d.nav) {
        panes[k].motion = 0;
        panes[k].geom = true;
      }
      return d.tap();
    }
    if (d.nav) {
      panes[k].motion = 0;
      panes[k].geom = true;
      if (d.empty && !d.moved && !d.btn) emptyClick(k, d);
      hints();
      kick();
    } else if (d.pin) {
      if (d.from && d.lost) {
        Object.assign(d.pin, d.from);
        for (const q in panes) panes[q].pinVis = null;
        dirty();
        toast(
          both(
            '모델 밖이라 번호를 제자리로 돌려놨어요. 모델 위에 놓아 주세요.',
            'That was outside the model, so the number went back. Drop it on the model.',
          ),
        );
      } else if (d.from) {
        const it = d.pin,
          a = d.from,
          b = spotOf(it);
        if (b.face !== a.face || b.P.some((v, i) => v !== a.P[i])) {
          record({ undo: () => Object.assign(it, a), redo: () => Object.assign(it, b) });
          if (!d.out)
            toast(
              both(S.items.indexOf(it) + 1 + '번을 옮겼어요.', 'Moved #' + (S.items.indexOf(it) + 1) + '.'),
              both('되돌리기', 'Undo'),
              undo,
              3000,
            );
        }
        if (d.out) toast(both('칠한 번호는 칠한 곳 안에서만 옮길 수 있어요.', 'A painted mark can only move inside its painted area.'));
        if (k === 'R') lookAt(it);
        else showOnSheet(it);
      } else if (S.tool === 'erase') removeItem(d.pin);
      else {
        setSel(d.pin, true);
        if (k === 'R' || d.ghost) {
          lookAt(d.pin);
          offerBare(d.pin);
        }
        if (k === 'L') showOnSheet(d.pin);
        openPop(
          d.pin,
          k,
          pinsOn(k).find(q => q.it === d.pin),
        );
      }
    } else if (d.wait) {
      if (!d.moved) emptyClick(k, d);
    } else if (d.on) {
      const q =
        S.tool === 'erase' &&
        !d.moved &&
        !(S.stroke && S.stroke.old.size) &&
        pinsOn(k).find(q => q.it.kind === 'point' && Math.hypot(d.x0 - q.s[0], d.y0 - q.s[1]) < 11);
      strokeEnd(!!q);
      if (q) removeItem(q.it);
    } else if (d.click && !d.moved) d.click();
    const [x, y] = local(k, e);
    if (e.type !== 'pointercancel' && x >= 0 && y >= 0 && x < p.w && y < p.h) setTimeout(() => !drag && !anim && hover(k, x, y), 0);
  };
  o.addEventListener('pointerup', up);
  o.addEventListener('pointercancel', up);
  o.addEventListener('pointerleave', () => {
    if (!drag) {
      if (S.pinHot) {
        S.pinHot = null;
        dirty();
      }
      setHover(null);
    }
  });
  o.addEventListener(
    'wheel',
    e => {
      e.preventDefault();
      if (!md || S.busy) return;
      anim = null;
      const [x, y] = local(k, e),
        f = Math.exp(clamp(e.deltaY * (e.deltaMode ? 30 : 1), -240, 240) * 0.0016);
      if (k === 'L') {
        const [sx, sy] = f < 1 ? zoomTo(x, y) : [x, y],
          px = ((cam.tan * 2) / cam.h) * cam.dist,
          a = (sx - cam.w / 2) * px,
          b = (cam.h / 2 - sy) * px,
          nd = clamp(cam.dist * f, Math.min(cam.dist, cam.rad * 0.1), cam.rad * 14),
          q = 1 - nd / cam.dist,
          r = cam.R;
        cam.target = add(add(cam.target, r[0], a * q), r[1], b * q);
        const off = sub(cam.target, M.bb.center),
          l = len(off);
        if (l > cam.rad * 1.2) cam.target = add(M.bb.center, off, (cam.rad * 1.2) / l);
        cam.dist = nd;
      } else {
        const X = (x - sheet.w / 2) / sheet.z + sheet.cx,
          Y = (sheet.h / 2 - y) / sheet.z + sheet.cy;
        sheet.z = clamp(sheet.z / f, sheet.fitZ * 0.5, sheet.fitZ * 60);
        sheet.cx = X - (x - sheet.w / 2) / sheet.z;
        sheet.cy = Y - (sheet.h / 2 - y) / sheet.z;
      }
      setHover(null);
      moving(k);
      clearTimeout(p.wt);
      p.wt = setTimeout(
        () => {
          p.motion = 0;
          p.geom = true;
          kick();
          hover(k, x, y);
        },
        slow ? 230 : 110,
      );
    },
    { passive: false },
  );
}
function cont(k, e, x, y) {
  // 빠르게 움직여도 끊기지 않게 사이를 채운다
  const s = S.stroke;
  if (!s) return;
  const ev = [[x, y]];
  const x0 = drag.x,
    y0 = drag.y,
    n = Math.min(12, Math.ceil(Math.hypot(x - x0, y - y0) / Math.max(4, S.brush * 0.8)));
  ev.length = 0;
  for (let i = 1; i <= n; i++) ev.push([x0 + ((x - x0) * i) / n, y0 + ((y - y0) * i) / n]);
  for (const [a, b] of ev) {
    const h = pickIn(s, a, b);
    if (h) stamp(h);
  }
  const h = pickIn(s, x, y);
  if (h) {
    h.x = x;
    h.y = y;
    setHover(h, true);
  }
}
function firstHit(k, x, y) {
  const n = Math.min(24, Math.ceil(Math.hypot(x - drag.x, y - drag.y) / 5) || 1);
  for (let i = 1; i <= n; i++) {
    const h = pick(k, drag.x + ((x - drag.x) * i) / n, drag.y + ((y - drag.y) * i) / n);
    if (h) return h;
  }
  return null;
}
function pickIn(s, x, y) {
  // 붓질 시작할 때의 화면 기준. 한 번 문질러 여러 겹이 벗겨지지 않게
  s.ids ||= panes[s.k].ids;
  const i = pixAt(s.k, x, y);
  if (i < 0) return null;
  const q = s.ids[i];
  if (!q) return null;
  const f = (q & 33554431) - 1,
    tile = s.k === 'R' ? sheet.tiles[q >>> 25] : null;
  if (s.k === 'R' && tile !== s.tile) return null;
  if (tile && tile.tex) return uvPick(q, tile, x, y);
  const ray = panes[s.k].view.ray(pc(x), pc(y), tile),
    h = md.hitFace(s.mode === 'hide' ? f : md.exact(f, ray, tile ? tile.part : -1), ray);
  return Object.assign(h, { k: s.k, tile, part: md.facePart[h.face], lump: md.faceLump[h.face], x, y });
}
function zoomTo(x, y) {
  // 확대할 자리. 커서 밑의 겉면까지의 거리로 재서 그 앞에서 멈춘다. 빈 바탕이면 제일 가까운 겉면 쪽으로 가서 모델이 화면 밖으로 사라지지 않는다
  const r = cam.ray(x, y),
    f = md.cast(r.o, r.d, { back: true });
  let P = null,
    at = [x, y];
  if (f >= 0) P = md.hitFace(f, r).P;
  else {
    const N = md.pos,
      st = Math.max(1, Math.floor(md.nW / 20000));
    let b = 1e30;
    for (let w = 0; w < md.nW; w += st) {
      if (md.hide[w] > 127) continue;
      const q = [N[w * 3], N[w * 3 + 1], N[w * 3 + 2]],
        s = cam.project(q),
        d = (s[0] - x) ** 2 + (s[1] - y) ** 2;
      if (s[2] > cam.rad * 0.01 && d < b) {
        b = d;
        P = q;
        at = [s[0], s[1]];
      }
    }
  }
  const z = P && dot(cam.R[2], sub(cam.eye, P));
  if (z > cam.rad * 1e-3) {
    cam.target = add(cam.eye, cam.R[2], -z);
    cam.dist = z;
  }
  return at; // 보는 자리와 방향은 그대로, 가운데 점의 깊이만 겉면에 맞춘다
}
function navStart(k, x, y, pan) {
  drag.nav = k;
  drag.flip =
    k === 'R' &&
    !!sheet.heads &&
    (sheet.col ? y > sheet.h / 2 - (sheet.heads[1].y - sheet.cy) * sheet.z - 42 : x > sheet.w / 2 - sheet.cx * sheet.z);
  drag.pan = pan;
  drag.x = x;
  drag.y = y;
  if (k === 'L') {
    drag.pivot = M.bb.center;
    if (cam.dist < cam.rad * 3.2) {
      const h = panes.L.geom ? drag.h : pick('L', cam.w / 2, cam.h / 2) || drag.h || pick('L', x, y);
      if (h) drag.pivot = h.P;
      else drag.pivot = cam.target;
    }
  }
  setHover(null);
}
function nav(k, x, y) {
  const dx = x - drag.x,
    dy = y - drag.y;
  drag.x = x;
  drag.y = y;
  if (!dx && !dy) return;
  if (k === 'R' && turnOn() && !drag.pan) turnTo(sheet.yaw - dx * 0.0085, clamp(sheet.pitch + (drag.flip ? -dy : dy) * 0.0085, -1.5, 1.5));
  else if (k === 'R') {
    sheet.cx -= dx / sheet.z;
    sheet.cy += dy / sheet.z;
  } else if (drag.pan) {
    const px = ((cam.tan * 2) / cam.h) * cam.dist,
      r = cam.R;
    cam.target = add(add(cam.target, r[0], -dx * px), r[1], dy * px);
  } else {
    const r0 = cam.R,
      q = sub(drag.pivot, cam.target),
      v = r0.map(r => dot(r, q));
    cam.yaw -= dx * 0.0085;
    cam.pitch = clamp(cam.pitch + dy * 0.0085, -1.5, 1.5);
    const r1 = cam.R;
    cam.target = sub(drag.pivot, add(add(mul(r1[0], v[0]), r1[1], v[1]), r1[2], v[2]));
  }
  moving(k);
}
let hvT = 0,
  hvArg = null;
function hover(k, x, y) {
  hvArg = [k, x, y];
  if (hvT) return;
  hvT = requestAnimationFrame(() => {
    hvT = 0;
    const [k, x, y] = hvArg;
    if (drag || !md || anim) return;
    const pin = !S.edit && pinAt(k, x, y);
    const was = S.pinHot;
    S.pinHot = pin ? { it: pin.it, t: pin.t, k } : null;
    if (was && !pin) dirty();
    panes[k].ov.style.cursor = pin ? (S.tool === 'erase' ? 'pointer' : 'grab') : '';
    if (panes[k].geom && slow) return;
    setHover(pick(k, x, y));
  });
}
function setHover(h, quick) {
  if (!h && !S.hover) return;
  S.hover = h;
  let hot = -1;
  if (h) {
    h.unit = h.k === 'L' ? cam.px(h.P) : unitR(h);
    hot = h.part;
    if (h.k === 'L') {
      h.sheet = onSheet(h);
      const b = h.sheet && h.sheet[0];
      lateInset(!S.edit && (S.tool === 'mark' || S.tool === 'paint') && !S.pinHot && !quick && !(b && b.vis && b.f > 0.2) ? h : null);
    } else {
      h.model = onModel(h);
      if (h.model.vis) S.ghostT = Infinity;
      else {
        if (S.ghostT === Infinity) S.ghostT = now();
        setTimeout(() => S.hover === h && dirty(), 270);
      }
      lateInset(null);
    }
  } else {
    S.ghostT = Infinity;
    lateInset(null);
  }
  if (uvOn()) {
    const v = h && md.uvAt(h),
      t = v && sheet.tiles.find(t => t.tex.mats.has(M.prims[M.facePrim[M.src[h.face]]].material));
    $('#uvnote').textContent = t
      ? both(
          '텍스처 왼쪽 위에서 가로 ' +
            Math.floor((v[0] - Math.floor(v[0])) * t.tex.w) +
            ', 세로 ' +
            Math.floor((v[1] - Math.floor(v[1])) * t.tex.h) +
            '픽셀',
          'Texture pixel from the top left: x ' +
            Math.floor((v[0] - Math.floor(v[0])) * t.tex.w) +
            ', y ' +
            Math.floor((v[1] - Math.floor(v[1])) * t.tex.h),
        )
      : $('#uvnote').dataset.t;
  }
  if (S.hot !== hot) {
    S.hot = hot;
    document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('hot', b.dataset.i === String(hot)));
  }
  const empty = !h;
  for (const k in panes)
    if (!S.pinHot)
      panes[k].ov.style.cursor = empty
        ? 'grab'
        : S.tool === 'mark' && !S.edit
          ? 'crosshair'
          : S.edit && S.editPart < 0
            ? 'pointer'
            : 'none';
  if (empty && S.tool === 'mark' && !S.edit) panes.R.ov.style.cursor = turnOn() ? 'grab' : 'crosshair';
  dirty();
}

// ───────── 도구, 글, 목록 ─────────
const sizeKey = () => 'all'; // 붓 크기는 어느 도구에서나 같다
function setTool(t) {
  S.tool = t;
  if (t === 'paint' || t === 'erase') R.peek = false;
  setBrush(S.sizes[sizeKey()] || C.brush.start);
  document.querySelectorAll('.tool').forEach(b => {
    b.classList.toggle('on', b.dataset.tool === t && !S.edit);
  });
  $('#sizebox').classList.toggle('on', S.edit ? S.editPart >= 0 : t !== 'mark');
  hints();
  renderEmpty();
  if (md && md.eye) renderEyes();
  dirty();
}
const fitHint = () => {
  // 단추는 말마다 길이가 다르다. 안내가 그 밑으로 들어가지 않게 자리를 잰다
  $('#L').style.setProperty('--one', Math.max(122, $('#home').offsetWidth + 36) + 'px');
  $('#R').style.setProperty('--two', Math.max(263, $('#R .two').offsetWidth + 36) + 'px');
  for (const id of ['#hintL', '#hintR']) {
    const e = $(id);
    for (const s of e.children) s.hidden = false;
    for (let i = e.children.length - 1; i > 0 && e.scrollWidth > e.clientWidth; i--)
      if (!sheet.zo || !/밀기|pan$/.test(e.children[i].textContent)) e.children[i].hidden = true;
  }
}; // 자리가 모자라면 뒤에서부터 뺀다. 그림을 키워 놓았을 때는 미는 법을 남긴다
function hints() {
  hintText();
  fitHint();
}
function hintText() {
  const h = (id, l) => {
      const e = $(id);
      e.textContent = '';
      for (const [a, b] of l) {
        const s = el('span');
        s.append(el('b', '', a), b);
        e.append(s);
      }
    },
    z = [both('휠', 'Wheel'), both('확대', 'zoom')],
    mv = [both('오른쪽 버튼', 'Right-drag'), both('끌어서 밀기', 'pan')],
    zm = [z, mv];
  const ed =
    S.editPart < 0
      ? [[both('클릭', 'Click'), both('부위 고르기', 'pick a part')]]
      : [
          [both('클릭', 'Click'), both('덩어리째 넣기', 'add a piece')],
          [both('드래그', 'Drag'), both('조금씩 넣기', 'brush to add')],
        ];
  if (S.edit) {
    h('#hintL', [...ed, [both('빈 곳 드래그', 'Drag empty space'), both('돌리기', 'rotate')], z]);
    h('#hintR', [...ed, z]);
    return;
  }
  h(
    '#hintL',
    {
      mark: [[both('클릭', 'Click'), both('번호 찍기', 'add a pin')], [both('드래그', 'Drag'), both('돌리기', 'rotate')], z],
      paint: [[both('드래그', 'Drag'), both('칠하기', 'paint')], [both('빈 곳 드래그', 'Drag empty space'), both('돌리기', 'rotate')], z],
      erase: [
        [both('드래그', 'Drag'), both('칠 지우기', 'erase paint')],
        [both('번호 클릭', 'Click a number'), both('번호 지우기', 'remove it')],
        [both('빈 곳 드래그', 'Drag empty space'), both('돌리기', 'rotate')],
        z,
      ],
      hide: [
        [both('클릭', 'Click'), both('덩어리째 숨기기', 'hide a piece')],
        [both('드래그', 'Drag'), both('조금씩 숨기기', 'brush to hide')],
        [both('빈 곳 드래그', 'Drag empty space'), both('돌리기', 'rotate')],
        z,
      ],
    }[S.tool],
  );
  if (S.turn && !uvOn())
    return h(
      '#hintR',
      S.tool === 'mark'
        ? [[both('클릭', 'Click'), both('번호 찍기', 'add a pin')], [both('드래그', 'Drag'), both('돌리기', 'rotate')], ...zm]
        : {
            paint: [
              [both('드래그', 'Drag'), both('칠하기', 'paint')],
              [both('빈 곳 드래그', 'Drag empty space'), both('돌리기', 'rotate')],
              ...zm,
            ],
            erase: [
              [both('드래그', 'Drag'), both('칠 지우기', 'erase paint')],
              [both('빈 곳 드래그', 'Drag empty space'), both('돌리기', 'rotate')],
              ...zm,
            ],
            hide: [
              [both('클릭', 'Click'), both('덩어리째 숨기기', 'hide a piece')],
              [both('빈 곳 드래그', 'Drag empty space'), both('돌리기', 'rotate')],
              ...zm,
            ],
          }[S.tool],
    );
  h(
    '#hintR',
    {
      mark: [[both('클릭', 'Click'), both('번호 찍기', 'add a pin')], [both('드래그', 'Drag'), both('칠하기', 'paint')], ...zm],
      paint: [[both('드래그', 'Drag'), both('칠하기', 'paint')], ...zm],
      erase: [
        [both('드래그', 'Drag'), both('칠 지우기', 'erase paint')],
        [both('번호 클릭', 'Click a number'), both('번호 지우기', 'remove it')],
        ...zm,
      ],
      hide: [
        [both('클릭', 'Click'), both('덩어리째 숨기기', 'hide a piece')],
        [both('드래그', 'Drag'), both('조금씩 숨기기', 'brush to hide')],
        ...zm,
      ],
    }[S.tool],
  );
}
function setBrush(v) {
  S.brush = clamp(Math.round(v), C.brush.min, C.brush.max);
  $('#size').value = S.brush;
  $('#size').style.setProperty('--v', ((S.brush - C.brush.min) / (C.brush.max - C.brush.min)) * 100 + '%');
  S.sizes[sizeKey()] = S.brush;
  dirty();
}
export const placeName = it => {
  const p = S.edit && md ? md.labelAt(it.face) : it.part;
  return placeWords(placeOf(S.parts, p, it, S.edit ? null : md), S.parts[p].name);
};
function renderList() {
  $('#export').classList.toggle('main', S.items.length > 0); // 빨간 버튼은 지금 할 일 하나에만
  const o = $('#items');
  $('#count').textContent = S.items.length || '';
  const act2 = document.activeElement;
  const dq = S.items.filter(doubt).length,
    db = $('#doubt');
  db.hidden = !dq;
  if (db.dataset.n !== isEn() + '' + dq) {
    db.dataset.n = isEn() + '' + dq;
    db.textContent = both('의심 ' + dq + '곳 보기', 'See ' + dq + ' unsure');
    db.append(icon('next'));
  }
  if (act2 && o.contains(act2) && act2.tagName === 'TEXTAREA' && o.children.length === S.items.length) {
    [...o.children].forEach((li, i) => {
      li.classList.toggle('sel', S.items[i] === S.sel);
    });
    return;
  }
  const sig = JSON.stringify([isEn(), S.edit, S.items.map(it => [it.kind, colorOf(it), placeName(it), (TAG.exec(it.memo) || [''])[0]])]),
    keep =
      o.its &&
      o.its.length === S.items.length &&
      o.children.length === S.items.length &&
      o.sig === sig &&
      S.items.every((it, i) => o.its[i] === it);
  o.sig = sig;
  o.its = [...S.items];
  if (keep)
    [...o.children].forEach((li, i) => {
      const m = li.querySelector('textarea'),
        v = memoText(S.items[i]);
      li.classList.toggle('sel', S.items[i] === S.sel);
      if (m.value !== v) {
        m.value = v;
        tall(m);
      }
    }); // 메모만 바뀌었으면 줄을 새로 만들지 않는다. 새로 만들면 누르던 줄이 사라져 클릭과 글이 버려진다
  const top = o.scrollTop;
  if (!keep) o.textContent = '';
  const checked = S.items.some(it => TAG.test(it.memo));
  /* 클로드가 검수한 목록에서는 네모 번호가 무슨 뜻인지도 보여 준다 */ if (!keep)
    S.items.forEach((it, i) => {
      const li = el('li', it === S.sel ? 'sel' : ''),
        n = el('span', 'num' + (it.kind === 'area' ? ' area' : ''), i + 1);
      n.style.setProperty('--c', colorOf(it));
      const t = el('div', 't'),
        m = el('textarea');
      m.rows = 1;
      m.value = memoText(it);
      m.placeholder = both('메모를 적어 주세요', 'Write a note');
      m.maxLength = 200;
      m.setAttribute('aria-label', both(i + 1 + '번 메모', 'Note for #' + (i + 1)));
      m.onfocus = () => {
        if (S.sel !== it) focusItem(it);
      };
      bindMemo(m, it);
      const area = it.kind === 'area',
        where = el('small'),
        g = TAG.exec(it.memo);
      if (g) {
        const tags = el('span', 'tags'),
          c = el('span', 'tag' + (g[1] === '잰 것' ? '' : ' see'));
        c.append(icon(g[1] === '잰 것' ? 'ruler' : 'eye'), both(g[1], g[1] === '잰 것' ? 'measured' : 'seen by eye'));
        c.title =
          g[1] === '잰 것'
            ? both('클로드가 재어서 찾은 곳이에요.', 'Claude found this by measuring.')
            : both('클로드가 그림을 보고 찾은 곳이에요.', 'Claude found this by looking at the pictures.');
        tags.append(c);
        if (g[2]) {
          const b = el('button', 'tag q', both('의심', 'unsure'));
          b.append(icon('x'));
          b.title = both(
            '클로드가 확실하지 않다고 한 번호예요. 흠이 맞으면 눌러서 의심을 떼세요.',
            'Claude was not sure about this one. If it really is a flaw, click to clear "unsure".',
          );
          b.onclick = e => {
            e.stopPropagation();
            const a = it.memo,
              z = '[' + g[1] + '] ' + sureWords(memoText(it));
            act({ what: '의심 뗀 것을', undo: () => (it.memo = a), redo: () => (it.memo = z) });
            toast(
              both(
                S.items.indexOf(it) + 1 + '번의 "의심"을 뗐어요. 내보내는 글에서도 빠져요.',
                'Cleared "unsure" on #' + (S.items.indexOf(it) + 1) + '. It is left out of the exported text too.',
              ),
              both('되돌리기', 'Undo'),
              undo,
              4000,
            );
          };
          tags.append(b);
        }
        where.append(tags);
      }
      const pl = el('span', area && !checked ? 'at c' : 'at', placeName(it) + (area && !checked ? ',' : '')),
        pt = area && el('span', 'at', both('칠한 곳', 'painted area'));
      if (area && checked) {
        const q = el('i', 'sq');
        q.style.setProperty('--c', colorOf(it));
        pt.prepend(q);
        where.append(pt, ' ', pl);
      } /* 딱지 한 줄, 자리 한 줄. 줄마다 같은 자리에 온다 */ else where.append(pl, ...(area ? [' ', pt] : []));
      t.append(m, where);
      if (S.items.length > 1) t.append(el('small', 'tip', both('번호를 드래그해서 순서 바꾸기', 'Drag the number to change the order')));
      const d = el('button', 'del');
      d.append(icon('trash'));
      d.title = both('지우기', 'Remove');
      d.setAttribute('aria-label', both(i + 1 + '번 지우기', 'Remove #' + (i + 1)));
      d.onclick = e => {
        e.stopPropagation();
        if (now() - (S.delT || -9999) < 700) return;
        removeItem(it);
      }; // 지운 자리에 다음 줄이 올라와 잘못 눌리는 것을 막는다
      n.title = both(
        '끌어서 목록 안에 놓으면 순서가, 모델이나 그림에 놓으면 자리가 바뀌어요',
        'Drag within the list to change the order, or drop it on the model or a picture to move it',
      );
      li.onpointerdown = e => {
        if (!d.contains(e.target) && (e.target === n || (e.pointerType === 'mouse' && document.activeElement !== m)))
          dragFromList(e, it, n);
      };
      m.onmousedown = e => {
        if (e.button || document.activeElement === m) return;
        e.preventDefault();
      };
      m.onclick = () => {
        if (document.activeElement !== m) {
          const again = S.sel === it;
          m.focus({ preventScroll: true });
          m.setSelectionRange(m.value.length, m.value.length);
          if (again) focusItem(it, false); /* 더 가까이 보며 적는 중이면 그대로 둔다 */
        }
      }; // 메모 글자를 끌어도 줄이 움직이게, 글 고치기는 누르고 나서
      li.append(n, t, d);
      li.onclick = e => {
        if (e.target !== m) focusItem(it);
      };
      o.append(li);
    });
  if (!keep) {
    for (const m of o.querySelectorAll('textarea')) tall(m);
    o.scrollTop = top;
  }
  const on = o.querySelector('.sel');
  if (on && S.shown !== S.sel) on.scrollIntoView({ block: 'nearest' });
  S.shown = S.sel;
  renderEmpty();
}
const GUIDE = () => ({
  mark: [
    both('이상한 곳을 클릭하세요.', 'Click what looks wrong.'),
    both(
      '3D 모델과 펼친 그림 어느 쪽이든 돼요. 번호가 생기면 메모를 적을 수 있어요.',
      'Use the 3D model or the parts view, either works. A number appears and you can write a note.',
    ),
  ],
  paint: [
    both('이상한 곳을 드래그해서 칠하세요.', 'Drag to paint what looks wrong.'),
    both('칠한 곳에 번호가 생겨요. 번호가 생기면 메모를 적을 수 있어요.', 'The painted area gets a number, and you can write a note.'),
  ],
  hide: [
    both('앞을 가리는 것을 클릭하세요.', 'Click whatever is in the way.'),
    both(
      '3D 모델 위의 눈 단추로 부위마다 껐다 켤 수 있어요. 숨긴 다음 "찍기"를 고르면 그 안쪽을 찍을 수 있어요.',
      'The eye buttons above the 3D model turn each part off and on. Once something is hidden, choose "Pin" to mark what was behind it.',
    ),
  ],
});
function renderEmpty() {
  // 번호가 없을 때의 첫 안내. 고른 도구가 하는 일을 적는다
  const e = $('#empty'),
    n = S.items.length;
  e.hidden = n > 0 && !S.sample;
  if (e.hidden) return;
  e.textContent = '';
  if (S.edit)
    return e.append(
      el('b', 'big', both('지금은 부위를 고치는 중이에요.', 'You are editing parts now.')),
      both('"다 고쳤어요"를 누르면 다시 이상한 곳을 찍을 수 있어요.', 'Press "Done" to go back to marking what looks wrong.'),
    );
  const [a, b] =
      S.tool === 'erase'
        ? n
          ? [
              both('지울 것을 고르세요.', 'Choose what to remove.'),
              both('칠한 곳은 드래그하고, 번호는 클릭하면 지워져요.', 'Drag over paint to erase it, or click a number to remove it.'),
            ]
          : [
              both('아직 지울 것이 없어요.', 'There is nothing to remove yet.'),
              both(
                '"찍기"나 "칠하기"로 표시한 뒤에 여기서 지울 수 있어요.',
                'Mark something with "Pin" or "Paint" first, then you can remove it here.',
              ),
            ]
        : GUIDE()[S.tool],
    p = el('div');
  if (!S.sample) return e.append(el('b', 'big', a), b);
  p.append(
    el('b', 'big', S.tool === 'mark' ? both('이상한 곳을 클릭해 보세요.', 'Try clicking what looks wrong.') : a),
    S.tool === 'mark'
      ? both('지금 열린 것은 연습용 예시예요. 마음껏 찍어 봐도 돼요.', 'This is a practice model. Mark it as much as you like.')
      : b,
  );
  const q = el('div', 'own'),
    o = el('button', 'btn');
  o.append(icon('open'), both('내 모델 열기', 'Open my model'));
  o.onclick = () => $('#file').click();
  q.append(
    o,
    el(
      'span',
      '',
      both(
        'GLB 파일이나 저장해 둔 작업 파일을 이 창에 끌어다 놓아도 열려요.',
        'You can also drop a GLB file or a saved project file onto this window.',
      ),
    ),
  );
  e.append(p, q);
}
function dragFromList(e, it, n) {
  // 목록 안에 놓으면 순서, 모델이나 그림에 놓으면 자리가 바뀐다
  if (e.button) return;
  const x0 = e.clientX,
    y0 = e.clientY,
    o = $('#items');
  let li = n.closest('li'),
    g = null,
    at = null,
    to = -1,
    last = null,
    roll = 0;
  if (e.target === n) e.preventDefault();
  const inPane = e => {
    for (const k in panes) {
      const [x, y] = local(k, e);
      if (x >= 0 && y >= 0 && x < panes[k].w && y < panes[k].h) return pick(k, x, y);
    }
    return null;
  };
  const slot = e => {
    const r = $('#list').getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return -1;
    const two = getComputedStyle(o).display === 'grid';
    let k = 0;
    for (const l of o.children) {
      const q = l.getBoundingClientRect();
      if (two ? q.bottom < e.clientY || (q.top <= e.clientY && (q.left + q.right) / 2 < e.clientX) : (q.top + q.bottom) / 2 < e.clientY)
        k++;
    }
    return k;
  };
  const line = () => {
    [...o.children].forEach((l, i) => {
      l.classList.toggle('b4', i === to);
      l.classList.toggle('aft', to === o.children.length && i === to - 1);
    });
  };
  const mv = e => {
    if (!g) {
      if (Math.hypot(e.clientX - x0, e.clientY - y0) < 6) return;
      closePop();
      if (document.activeElement) document.activeElement.blur();
      g = el('span', n.className + ' fly', S.items.indexOf(it) + 1);
      g.style.setProperty('--c', colorOf(it));
      document.body.append(g);
      li = o.children[S.items.indexOf(it)] || li;
      li.classList.add('lift');
      o.classList.add('moving');
    }
    g.style.left = e.clientX + 'px';
    g.style.top = e.clientY + 'px';
    last = e;
    if (!roll)
      roll = setInterval(() => {
        const r = o.getBoundingClientRect(),
          y = last.clientY,
          d = to < 0 ? 0 : y < r.top + 26 ? -7 : y > r.bottom - 26 ? 7 : 0;
        if (!d) return;
        const s = o.scrollTop;
        o.scrollTop += d;
        if (o.scrollTop !== s) {
          to = slot(last);
          line();
        }
      }, 16);
    to = slot(e);
    line();
    at = to < 0 ? inPane(e) : null;
    if (at && it.kind === 'area' && ownerAt(at) !== it) at = null;
    g.classList.toggle('no', !at && to < 0);
    S.quiet = true;
    setHover(at, true);
  };
  const end = e => {
    removeEventListener('pointermove', mv);
    removeEventListener('pointerup', end);
    removeEventListener('pointercancel', end);
    removeEventListener('keydown', esc, true);
    clearInterval(roll);
    if (!g) return;
    g.remove();
    o.classList.remove('moving');
    const k = to;
    to = -1;
    line();
    li.classList.remove('lift');
    const eat = e => e.stopPropagation();
    addEventListener('click', eat, { capture: true, once: true });
    setTimeout(() => {
      removeEventListener('click', eat, true);
      setHover(null);
    });
    if (e.type !== 'pointerup') return;
    if (k >= 0) return reorder(it, k);
    setSel(it);
    if (!at)
      return (
        it.kind === 'area' &&
        toast(both('칠한 번호는 칠한 곳 안에서만 옮길 수 있어요.', 'A painted mark can only move inside its painted area.'))
      );
    moveTo(it, at);
  };
  const esc = e => {
    if (e.key !== 'Escape' || !g) return;
    e.preventDefault();
    e.stopPropagation();
    end(e);
  };
  addEventListener('pointermove', mv);
  addEventListener('pointerup', end);
  addEventListener('pointercancel', end);
  addEventListener('keydown', esc, true);
}
function reorder(it, k) {
  // k번째 줄 앞에 놓는다
  const a = [...S.items],
    i = a.indexOf(it),
    j = k > i ? k - 1 : k;
  if (i < 0 || i === j) return;
  const b = a.filter(q => q !== it);
  b.splice(j, 0, it);
  const set = l => S.items.splice(0, S.items.length, ...l);
  S.sel = it;
  R.sel = it.slot || -1;
  act({ undo: () => set(a), redo: () => set(b) });
  toast(
    both(i + 1 + '번이 ' + (j + 1) + '번이 됐어요.', '#' + (i + 1) + ' is now #' + (j + 1) + '.'),
    both('되돌리기', 'Undo'),
    undo,
    5000,
  );
}
const spotOf = i => ({ P: i.P, n: i.n, sn: i.sn, sc: i.sc, face: i.face, bary: i.bary, part: i.part, dir: i.dir });
function moveTo(it, h) {
  const a = { ...spotOf(it), view: it.view };
  anchor(it, h);
  it.view = null;
  const b = { ...spotOf(it), view: null }; // 자리를 옮기면 확대 그림의 각도도 새로 잡는다
  record({ undo: () => Object.assign(it, a), redo: () => Object.assign(it, b) });
  if (h.k === 'R') lookAt(it);
  else showOnSheet(it);
}
const doubt = it => {
  const g = TAG.exec(it.memo);
  return !!(g && g[2]);
};
const tall = m => {
  if (m.tagName !== 'TEXTAREA') return;
  m.style.height = 'auto';
  m.style.height = m.scrollHeight + 'px';
};
const memoText = it => it.memo.replace(TAG, ''); // 클로드가 검수해 붙인 말. 메모 글과 나눠 작은 딱지로 보여 준다
function bindMemo(m, it) {
  let was = it.memo;
  m.addEventListener('focus', () => (was = it.memo));
  m.addEventListener('input', () => {
    if (/[\r\n]/.test(m.value)) m.value = m.value.replace(/[\r\n]+/g, ' ');
    if (m.value.length >= 200) toast(both('메모는 200자까지 적을 수 있어요.', 'Notes can be up to 200 characters.'));
    it.memo = m.value.trim() ? (TAG.exec(it.memo) || [''])[0] + m.value : '';
    tall(m);
    if (m.closest('#pop')) placePop();
    const q = [...document.querySelectorAll('#items textarea')][S.items.indexOf(it)];
    if (q && q !== m) {
      q.value = m.value;
      tall(q);
    }
    const pi = $('#pop textarea');
    if (pop && pop.it === it && pi !== m) pi.value = m.value;
  });
  const done = () => {
    if (it.memo === was) return;
    const a = was,
      b = it.memo;
    was = b;
    record({ undo: () => (it.memo = a), redo: () => (it.memo = b) });
  };
  m.addEventListener('blur', done);
  m.addEventListener('paste', e => {
    const t = ((e.clipboardData && e.clipboardData.getData('text')) || '').replace(/[\r\n]+/g, ' '),
      over = m.value.length - (m.selectionEnd - m.selectionStart) + t.length - 200;
    if (over > 0)
      setTimeout(
        () =>
          toast(
            both(
              '메모는 200자까지라서 뒤의 ' + over + '자는 빠졌어요.',
              'Notes can be up to 200 characters, so the last ' + over + ' were cut off.',
            ),
            null,
            null,
            5000,
          ),
        0,
      );
  });
  m.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.isComposing) return;
    if (e.key === 'Escape' && m.closest('#pop') && pop && pop.fresh && pop.fresh === S.undo.at(-1) && !m.value.trim()) {
      const n = S.items.indexOf(it) + 1;
      undo();
      toast(both(n + '번을 취소했어요.', 'Canceled #' + n + '.'), both('다시 넣기', 'Put it back'), redo);
    } else if (e.key === 'Escape' && it.memo !== was && !(m.closest('#pop') && pop && pop.fresh)) {
      const now = it.memo,
        old = was;
      it.memo = old;
      m.value = memoText(it);
      m.blur();
      if (m.closest('#pop')) closePop();
      renderList();
      toast(both('메모를 고치기 전으로 돌려놨어요.', 'The note is back to how it was.'), both('고친 글로 하기', 'Keep my change'), () => {
        if (S.items.includes(it)) act({ undo: () => (it.memo = old), redo: () => (it.memo = now) });
      });
    } // Esc는 고치던 것을 그만두기
    else if (e.key === 'Enter' || e.key === 'Escape') {
      m.blur();
      if (m.closest('#pop')) closePop();
      requestAnimationFrame(() => {
        const l = $('#items li.sel');
        if (l) l.scrollIntoView({ block: 'nearest' });
      });
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && m.value === '') {
      e.preventDefault();
      m.blur();
      undo();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      m.blur();
      saveFile();
    }
  });
}
function focusItem(it, near = true) {
  closePop();
  setSel(it, true);
  lookAt(it, near, it);
  showOnSheet(it);
  offerBare(it);
}
function offerBare(it) {
  // 제대로 볼 수 있는 쪽이 모두 막힌 자리면 앞을 숨기고 볼 길을 준다
  const n = md.smoothN(it),
    { target, dist } = aimAt(it, true, it).c,
    to = goodDir(it, target, dist),
    u = it.dir && dot(it.dir, n) > 0.2 ? it.dir : n,
    r = M.bb.diag * 0.035;
  if ((dot(to, n) > 0.45 && !to.shut) || !coverOf(md, it, u, r)) return;
  toast(both('다른 것에 가려진 자리예요.', 'Something is in front of this spot.'), both('앞을 숨기고 보기', 'Hide it and look'), () => {
    const g = S.items.includes(it) && coverOf(md, it, u, r);
    if (!g) return;
    setSel(it);
    hideWhere(w => g.hide[w] > 127);
    lookAt(it, true, it);
  });
}
let pop = null;
function openPop(it, k, at, fresh) {
  const p = $('#pop'),
    old = $('#pop textarea'),
    m = old.cloneNode();
  old.replaceWith(m);
  m.placeholder = both('메모를 적어 주세요', 'Write a note');
  m.setAttribute('aria-label', both('메모', 'Note'));
  m.value = memoText(it);
  pop = {
    it,
    k,
    fresh: fresh && S.undo.at(-1),
    t: (at && at.tile) || (at && at.t),
    below: at && at.below,
    above: at && at.above,
    ref: k === 'L' ? cam.project(it.P)[1] : 0,
  };
  const n = $('#pop i');
  n.className = 'num' + (it.kind === 'area' ? ' area' : '');
  n.textContent = S.items.indexOf(it) + 1;
  n.style.setProperty('--c', colorOf(it));
  bindMemo(m, it);
  $('#pop .ok').onclick = () => {
    m.blur();
    closePop();
  };
  $('#pop .del').onclick = () => removeItem(it);
  p.hidden = false;
  tall(m);
  placePop();
  m.focus({ preventScroll: true });
}
function closePop() {
  if (!pop) return;
  pop = null;
  const m = $('#pop textarea');
  if (document.activeElement === m) m.blur();
  $('#pop').hidden = true;
}
function placePop() {
  if (!pop) return;
  if (!S.items.includes(pop.it)) return closePop();
  const p = panes[pop.k],
    v = p.view,
    s =
      pop.k === 'L'
        ? cam.project(pop.it.P)
        : uvOn()
          ? (onSheet(pop.it)[0] || { s: [0, 0] }).s
          : v.project(pop.it.P, sheet.tiles.includes(pop.t) ? pop.t : (pinsOn('R').find(q => q.it === pop.it) || {}).t || sheet.tiles[0]),
    W = $('#work').clientWidth,
    HH = $('#work').clientHeight,
    e = $('#pop'),
    q = pinsOn(pop.k)
      .filter(o => o.it === pop.it && !o.small)
      .find(o => Math.hypot(o.s[0] - s[0], o.s[1] - s[1]) < 40),
    hd = q ? headAt(q)[1] : s[1] - 28,
    last = !(pop.k === 'L' && Math.abs(s[1] - pop.ref) > 2);
  let lo = p.y + Math.max(s[1] + 14, hd + 20),
    hi = p.y + Math.min(s[1] - 14, hd - 20);
  if (last && pop.below) {
    lo = Math.max(lo, p.y + pop.below + 10);
    if (p.y + pop.above - 10 > POP + 6) hi = Math.min(hi, p.y + pop.above - 10);
  }
  const up = lo + POP > HH - 8 && hi - 6 > Math.min(POP, HH - 8 - lo); // 메모가 제일 길어져도 찍은 자리와 번호를 덮지 않는 쪽에 둔다. 위에 둔 창은 위로 자란다
  e.style.left = clamp(p.x + s[0] - 40, 6, (p.w > 390 ? p.x + p.w : W) - 372) + 'px';
  e.style.top = clamp(up ? hi - e.offsetHeight : lo, 6, HH - e.offsetHeight - 8) + 'px';
}
const POP = 132; // 메모 여섯 줄일 때 창의 높이
let toastT = 0,
  toastFor = null,
  toastMiss = false;
const hideToast = () => $('#toast').classList.remove('on'); // 알림의 되돌리기는 그 일이 마지막 일일 때만 남겨 둔다
export function toast(t, btn, fn, ms = 0, k = 'L') {
  toastMiss = false;
  const at = $('#' + k);
  if ($('#toast').parentNode !== at) at.append($('#toast'));
  ms = Math.max(ms || 3200, 1800 + t.length * (isEn() ? 50 : 90));
  const e = $('#toast');
  toastFor = null;
  if (btn) queueMicrotask(() => (toastFor = [S.undo.at(-1)]));
  e.textContent = t;
  if (btn) {
    const b = el('button', '', btn);
    b.onclick = () => {
      e.classList.remove('on');
      fn();
    };
    e.append(b);
    ms = Math.max(ms, 9000);
  }
  e.classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(() => e.classList.remove('on'), ms);
}
let shutAt = -1e9;
function message(title, body, btns = [[both('확인', 'OK')]], safe) {
  // safe: 엔터로는 지워지지 않게 첫 버튼에 둔다
  const d = $('#msg');
  d.textContent = '';
  d.append(el('h3', '', title), el('p', '', tr(body)));
  const r = el('div', 'row');
  btns.forEach(([t, fn, main], i) => {
    const b = el('button', 'btn' + (main ? ' main' : btns.length === 1 ? ' dark' : ''), t);
    b.onclick = () => {
      shutAt = now();
      d.close();
      fn && fn();
    };
    r.append(b);
  });
  d.append(r);
  if (now() - shutAt < 500) {
    r.classList.add('wait');
    setTimeout(() => r.classList.remove('wait'), 900);
  }
  /* 앞 창에서 두 번 누른 것이 바로 뜬 이 창의 단추까지 누르지 않게 */ if (!d.open) d.showModal();
  if (canFocus()) (safe ? r.firstChild : r.querySelector('.main') || r.lastChild).focus();
}
const busy = (t, p) => {
  const b = $('#busy');
  S.busy = !!t;
  $('#top').inert = $('#list').inert = !!t;
  /* 여는 동안 저장이나 지우기가 앞 모델에 닿지 않게 */ b.hidden = !t;
  if (!t) $('#busy small').textContent = '';
  if (t) {
    $('#busy b').textContent = tr(t);
    $('#busy progress').value = p || 0;
  }
};

// ───────── 열기 ─────────
async function openModel(bytes, name, opt = {}) {
  busy(both('파일 읽는 중', 'Reading the file'), 0.01);
  closePop();
  const t0 = now(),
    nm = $('#fname'),
    was = nm.textContent;
  nm.textContent = opt.workName || name;
  let d;
  try {
    d = await analyze(bytes, busy);
    if (!d || (opt.sample && S.first && S.first !== true)) {
      busy(null);
      nm.textContent = was;
      return false;
    }
  } catch (e) {
    busy(null);
    nm.textContent = was;
    console.info(e.detail || e);
    message(both('열 수 없는 파일이에요', 'This file cannot be opened'), e.message);
    return false;
  }
  try {
    busy(both('화면 준비하는 중', 'Getting the screen ready'), 0.95);
    await new Promise(r => setTimeout(r, 20));
    if (M) for (const i of M.images) if (i.bmp) i.bmp.close && i.bmp.close();
    S.items = [];
    S.no = (opt.work && opt.work.no) || [];
    S.sel = null;
    S.undo = [];
    S.redo = [];
    S.hover = null;
    S.stroke = null;
    S.edit = false;
    S.turn = false;
    S.page = 'all';
    S.level = -1;
    S.nextId = 1;
    pop = null;
    $('#pop').hidden = true;
    setInset(null);
    M = d;
    R.sel = -1;
    R.anyHide = false;
    R.setModel(M);
    md = new Model(M, R);
    cuts = null;
    md.setLumps(2);
    const dim = M.bright > 0.3;
    BG.L = dim ? [0.706, 0.741, 0.796, 1] : [0.812, 0.835, 0.871, 1];
    document.documentElement.style.setProperty('--stage', rgbOf(BG.L));
    S.name = name;
    S.workName = opt.workName || (opt.work && opt.work.workName) || '';
    S.bytes = bytes;
    S.key = keyOf(S.workName || name, bytes);
    S.sample = !!opt.sample;
    S.file = opt.file || null;
    if (desk) give.near = opt.near || (opt.file && opt.file.path) || recall(S.key).near || '';
    tFull = 0;
    slow = false;
    md.adj();
    const a = autoParts(M, md);
    md.label = a.lab;
    S.parts = a.parts;
    if (opt.work) applyWork(opt.work);
    md.pushAll();
    countHide();
    refreshParts(false);
    palette();
    cam.yaw = 0.45;
    cam.pitch = 0.16;
    cam.fit(M.bb, cam.w, cam.h);
    if (sideways(M.bb)) cam.yaw = 0.95;
    cam.home = { yaw: cam.yaw, pitch: cam.pitch, dist: cam.dist, target: [...cam.target] };
  } catch (e) {
    busy(null);
    console.warn(e);
    message(
      both('모델을 화면에 올리지 못했어요', 'The model could not be shown'),
      e.message === 'toobig'
        ? both(
            '이 컴퓨터의 그래픽 장치가 다루기에는 모델이 너무 커요. 삼각형 수를 줄인 GLB를 넣어 주세요.',
            'The model is too big for the graphics device in this computer. Please use a GLB with fewer triangles.',
          )
        : both(
            '그래픽 메모리가 모자랄 수 있어요. ' + (desk ? '다른 프로그램을' : '다른 탭을') + ' 닫고 다시 해 보세요.',
            'There may not be enough graphics memory. Close other ' + (desk ? 'programs' : 'tabs') + ' and try again.',
          ),
    );
    return false;
  }
  busy(null);
  fileLabel();
  setTool('mark');
  after();
  S.partEdit = !!(opt.work && opt.work.edited);
  S.saved = !opt.auto;
  clearTimeout(saveT);
  saveT = 0;
  titleBar();
  S.loadMs = Math.round(now() - t0);
  if (M.warn.includes('ktx2') || M.images.some(i => i.bad))
    toast(
      both(
        '이 모델의 텍스처 일부는 읽을 수 없는 형식이라 색 없이 보여요. 찍기와 칠하기는 그대로 돼요.',
        'Some textures in this model use a format that cannot be read, so those areas show without color. Pinning and painting still work.',
      ),
    );
  if (opt.keep) S.autoKey = S.key;
  S.autoOK = !opt.sample && S.autoKey === S.key;
  if (!opt.sample && !opt.auto && !opt.keep) {
    S.autoKey = '';
    saveT = setTimeout(doAutoSave, 60);
  }
  renderFoot();
  return true;
}
function applyWork(w) {
  if (w.nW !== M.nW || w.nF !== M.nF) {
    toast(
      both(
        '이 작업 파일은 다른 버전에서 만든 것이라 칠한 자리를 되살리지 못했어요. 번호와 메모는 그대로예요.',
        'This project file was made with a different version, so painted areas could not be restored. Numbers and notes are intact.',
      ),
    );
  } else {
    const put = (ids, vals, fn) => {
      for (let i = 0; i < ids.length; i++) fn(ids[i], vals[i]);
    };
    put(w.paintW, w.paintV, (q, v) => {
      md.slot[q] = v & 255;
      md.wt[q] = v >> 8;
    });
    put(w.hideW, w.hideV, (q, v) => {
      md.hide[q] = v;
    });
    if (w.label) md.label = w.label;
    S.parts = w.parts;
    oldRims();
  }
  const same = w.nW === M.nW && w.nF === M.nF;
  S.items = w.items.map(i => ({ ...i, hid: same && w.hides ? w.hides[i.hid] : undefined }));
  S.nextId = Math.max(0, ...S.items.map(i => i.id)) + 1;
}
const EXT = '.kok';
const wait1 = f => {
  if (S.first && f) {
    S.first = f;
    $('#busy small').textContent = both('예시 대신 "' + f.name + '" 파일을 열게요.', 'Opening "' + f.name + '" instead of the sample.');
    return quit();
  }
  $('#busy small').textContent = both(
    '지금 여는 중이에요. 끝나면 다시 놓아 주세요.',
    'Still opening a file. Please drop it again when that is done.',
  );
};
async function openFile(f) {
  if (!f) return;
  if (S.busy) return wait1(f);
  if ($('#msg').open) $('#msg').close();
  let n = f.name,
    low = n.toLowerCase();
  if (f.size === 0)
    return message(
      both('빈 파일이에요', 'The file is empty'),
      both('파일 크기가 0이에요. 다시 내려받거나 다시 내보낸 뒤 넣어 주세요.', 'The file size is 0. Please download or export it again.'),
    );
  if (low.endsWith('.zip')) {
    const z = await f
      .arrayBuffer()
      .then(b => unzip(b, EXT))
      .catch(() => null);
    if (z) return openFile(new File([z.data], z.name));
    return message(
      both('이 압축 파일은 열 수 없어요', 'This archive cannot be opened'),
      both(
        '압축을 풀어서 나온 GLB 모델이나 작업 파일(' + EXT + ')을 넣어 주세요.',
        'Unzip it first, then drop the GLB model or project file (' + EXT + ') from inside.',
      ),
    );
  }
  if (!/\.(glb|kok)$/.test(low)) {
    const tip = /\.(fbx|obj|gltf|blend|stl|usdz|ply|dae)$/.test(low)
      ? both(
          '블렌더 같은 3D 프로그램에서 열어 glTF 2.0(.glb)로 내보내면 쓸 수 있어요.',
          'Open it in 3D software such as Blender and export it as glTF 2.0 (.glb), and it will work here.',
        )
      : both(
          'GLB 모델이나 이 도구에서 저장한 작업 파일(' + EXT + ')을 넣어 주세요.',
          'Please use a GLB model or a project file (' + EXT + ') saved from this tool.',
        );
    return message(both('이 형식은 열 수 없어요', 'This format cannot be opened'), tip);
  }
  let b;
  try {
    b = await f.arrayBuffer();
  } catch (e) {
    return message(
      both('파일을 읽지 못했어요', 'The file could not be read'),
      both(
        '파일이 옮겨졌거나 다른 프로그램이 쓰고 있을 수 있어요. 다시 넣어 주세요.',
        'It may have been moved, or another program may be using it. Please try again.',
      ),
    );
  }
  if (low.endsWith('.glb') && new TextDecoder('latin1').decode(new Uint8Array(b, 0, Math.min(4, b.byteLength))) !== 'glTF')
    return message(
      both('열 수 없는 파일이에요', 'This file cannot be opened'),
      both(
        '이름은 .glb인데 안에 든 것이 GLB가 아니에요. 3D 프로그램에서 glTF 2.0(.glb)로 다시 내보내 주세요.',
        'The name ends in .glb, but the content is not a GLB. Please export it again from your 3D software as glTF 2.0 (.glb).',
      ),
    );
  if (low.endsWith('.glb'))
    try {
      splitGLB(b);
    } catch (e) {
      return message(
        both('열 수 없는 파일이에요', 'This file cannot be opened'),
        e instanceof UserError
          ? e.message
          : both(
              '파일이 깨져 있어요. 다시 내려받거나 다시 내보낸 뒤 넣어 주세요.',
              'The file is damaged. Please download or export it again.',
            ),
      );
    }
  let w = null;
  if (low.endsWith(EXT))
    try {
      w = unpackWork(b);
      splitGLB(w.glb);
    } catch (e) {
      return message(
        both('작업 파일이 깨져 있어요', 'The project file is damaged'),
        both(
          '저장한 파일을 다시 골라 주세요. 다른 파일이면 GLB를 넣어 주세요.',
          'Please choose the saved file again. If it is a different file, use the GLB.',
        ),
      );
    }
  await within(flushAuto(), 9000);
  const key = keyOf(n, w ? w.glb : b),
    any = ((await within(autoList(), 3000)) || []).find(m => m.key === key),
    had = any && (any.on || (any.back && !w)) ? any : null,
    old = had && !had.on /* 새로 시작한 뒤 아무것도 안 남긴 파일. 그 전 것만 있다 */,
    again = had && key === S.key,
    more = had && !(w && sameWork(had, w));
  let keep = false,
    kept = ''; // 자동 저장해 둔 것이 있는 파일인가
  if (unsaved() && !again) {
    const what = both(
      '새 파일을 열면 지금 ' +
        (S.items.length ? '번호와 칠은' : '고친 부위는') +
        ' 화면에서 사라져요. ' +
        (S.autoOK ? HERE() + '에 자동으로 저장돼 있어서, 나중에 같은 파일을 열면 이어서 할 수 있어요. ' : ''),
      'Opening a new file clears your current ' +
        (S.items.length ? 'marks' : 'part changes') +
        ' from the screen. ' +
        (S.autoOK ? 'They are saved automatically in ' + HERE() + ', so you can continue when you open the same file again. ' : ''),
    );
    const go = await new Promise(r =>
      preview && !host.files
        ? message(
            both('지금 하던 작업이 있어요', 'You have work in progress'),
            both(
              what +
                '이 미리보기 창에서는 작업을 파일로 저장하는 게 막힐 수 있어요. 남겨야 하면 먼저 "내보내기"에서 글과 그림을 복사해 두세요.',
              what +
                'Saving to a file may be blocked in this preview window. To keep your work, copy the text and pictures from "Export" first.',
            ),
            [
              [both('그래도 새 파일 열기', 'Open the new file anyway'), () => r(1)],
              [both('취소', 'Cancel'), () => r(0), true],
            ],
          )
        : message(
            both('지금 하던 작업이 있어요', 'You have work in progress'),
            both(
              what + (S.autoOK ? '파일로도 남기려면 먼저 저장하세요.' : '먼저 저장해 둘 수 있어요.'),
              what + (S.autoOK ? 'Save first if you want a file too.' : 'You can save first.'),
            ),
            [
              [both('취소', 'Cancel'), () => r(0)],
              [both('저장 안 하고 열기', 'Open without saving'), () => r(1)],
              [
                both('저장하고 열기', 'Save and open'),
                async () => {
                  const k = await saveFile();
                  r(desk && k !== 1 ? 0 : 1);
                },
                true,
              ],
            ],
          ),
    );
    if (!go) return;
  }
  if (more) {
    const two = !w && !old && had.back && had.back.sig !== had.sig,
      go = await new Promise(r =>
        message(
          w
            ? both('이 작업 파일보다 나중에 고친 것이 있어요', 'There is newer work than this project file')
            : old
              ? both('이 파일에 전에 하던 작업이 있어요', 'You worked on this file before')
              : both('이 파일에 하던 작업이 있어요', 'You have work in progress on this file'),
          w
            ? both(
                '이 파일을 연 뒤에 더 고친 것이 ' +
                  HERE() +
                  '에 따로 남아 있어요. 파일에 저장된 대로 열어도 나중에 고친 것은 하나 남겨 둬요.',
                'Changes you made after opening this file are kept separately in ' +
                  HERE() +
                  '. Even if you open the file as saved, one copy of the newer work is kept.',
              )
            : both(
                what4(old ? had.back : had) +
                  (two
                    ? ' 그 전에 하던 것(' + cnt(had.back) + ')도 남아 있어요. 새로 시작하면 하던 것만 남기고, 그 전 것은 지워요.'
                    : ' 새로 시작해도 하던 것은 하나 남겨 둬요.'),
                what4(old ? had.back : had) +
                  (two
                    ? ' The one before it (' +
                      cnt(had.back) +
                      ') is also kept. If you start over, only the latest work is kept and the older one is deleted.'
                    : ' Even if you start over, one copy of your work is kept.'),
              ),
          [
            [both('취소', 'Cancel'), () => r(0)],
            [w ? both('파일에 저장된 대로', 'Open as saved') : both('새로 시작', 'Start over'), () => r(1)],
            ...(two ? [[both('그 전 것 열기', 'Open the older one'), () => r(3)]] : []),
            [both('이어서 하기', 'Continue'), () => r(old ? 3 : 2), true],
          ],
        ),
      );
    if (!go) return;
    if (go === 3) return bringBack(key);
    if (go === 2) return resume(had);
    keep = true;
    if (!old) {
      await within(autoSwap(key), 5000);
      kept = cnt(had);
    }
  }
  const left =
    kept &&
    both(
      (w ? '파일에 저장된 대로 열었어요. 나중에 고친 것(' : '새로 시작했어요. 하던 것(') + kept + ')은 남겨 뒀어요.',
      (w ? 'Opened as saved. The newer work (' : 'Started over. Your earlier work (') + kept + ') is kept.',
    );
  const path = (desk && (f.kokPath || desk.pathOf(f))) || '',
    at = path && { file: w ? { path, mtime: f.lastModified } : null, near: path };
  if (at) remember(keyOf(n, w ? w.glb : b), at);
  if (w) {
    if (await openModel(w.glb, w.name, { work: w, workName: n, keep, ...at }))
      left
        ? toast(left, both('그것 열기', 'Open that'), () => bringBack(key), 9000)
        : toast(both('저장해 둔 작업을 열었어요.', 'Opened your saved project.'));
  } else if ((await openModel(b, n, { keep, ...at })) && left) toast(left, both('그것 열기', 'Open that'), () => bringBack(key), 9000);
}
const keyOf = (name, bytes) => name + '|' + bytes.byteLength,
  what4 = m =>
    both(
      (m.workName || m.name) + (m.n ? '에 번호 ' + m.n + '개를 찍어 뒀어요.' : m.on ? '의 부위를 고쳐 뒀어요.' : '를 열어 뒀어요.'),
      (m.n ? 'You put ' + m.n + (m.n === 1 ? ' mark' : ' marks') + ' on ' : m.on ? 'You edited the parts of ' : 'You had opened ') +
        (m.workName || m.name) +
        '.',
    );
const cnt = m => (m.n ? both('번호 ' + m.n + '개', m.n + (m.n === 1 ? ' mark' : ' marks')) : both('고친 부위', 'part changes'));
async function bringBack(key) {
  // 새로 시작할 때 남겨 둔 것을 다시 연다. 지금 것이 그 자리에 남는다
  await within(flushAuto(), 9000);
  try {
    await autoSwap(key, true);
  } catch (e) {
    console.info(e);
  }
  const m = ((await within(autoList(), 3000)) || []).find(q => q.key === key);
  if (m) return resume(m);
  message(
    both('저장된 작업을 읽지 못했어요', 'The saved work could not be read'),
    both('모델 파일을 다시 넣어 주세요.', 'Please open the model file again.'),
  );
}
async function resume(m) {
  busy(both('하던 작업 불러오는 중', 'Loading your work'), 0.02);
  const w = await autoLoad(m.key).catch(() => null);
  if (!w) busy('');
  if (!w)
    return message(
      both('저장된 작업을 읽지 못했어요', 'The saved work could not be read'),
      both('모델 파일을 다시 넣어 주세요.', 'Please open the model file again.'),
    );
  if (await openModel(w.glb, w.name, { work: w, auto: true, ...recall(m.key) })) {
    S.autoOK = true;
    S.autoKey = m.key;
    S.autoName = w.name;
    renderFoot();
  }
}
const unsaved = () => md && !S.sample && !S.saved && (S.items.length > 0 || S.partEdit); // 파일로 저장하지 않은 일이 있나
const workData = () => ({
  name: S.name,
  edited: !!S.partEdit,
  workName: S.workName,
  no: S.no,
  nW: M.nW,
  nF: M.nF,
  ...packHid(),
  parts: S.parts.map(({ keep, gone, into, ...p }) => p),
  label: md.label,
  slot: md.slot,
  wt: md.wt,
  hide: md.hide,
});
function packHid() {
  const hides = [];
  return {
    items: S.items.map(({ hid, ...i }) => {
      if (hid) {
        let k = hides.indexOf(hid);
        if (k < 0) k = hides.push(hid) - 1;
        i.hid = k;
      }
      return i;
    }),
    hides,
  };
}
export async function saveFile(as) {
  if (!md) return;
  closePop();
  if (desk) return saveHere(as === true);
  let n = S.workName || S.name.replace(/\.glb$/i, '') + WORK() + EXT,
    b = packWork(workData(), S.bytes);
  if (host.files) {
    b = await zip([{ name: n, blob: b }]);
    n = n.slice(0, -EXT.length) + '.zip';
  } // 링크에서는 .kok을 바로 받을 수 없어 묶어서 준다
  const ok = await give(b, n);
  if (ok < 0) return;
  S.saved = ok > 0;
  if (!ok)
    toast(
      both(
        '받은 파일이 없으면 이 미리보기 창이 막은 거예요. 번호와 메모는 내보내기의 "글 복사"로 가져갈 수 있어요. 파일로 저장하려면 ' +
          GET() +
          '.',
        'If no file arrived, this preview window blocked it. You can take the numbers and notes with "Copy text" in Export. To save files, ' +
          GET() +
          '.',
      ),
      null,
      null,
      12000,
    );
  else
    toast(
      both(
        '"' + n + '" 파일로 저장했어요. 다시 열 때는 이 파일을 끌어다 놓으세요.',
        'Saved as "' + n + '". Drop this file here to open it again.',
      ),
      null,
      null,
      5000,
    );
}
// 윈도우 프로그램: 처음 한 번만 자리를 묻고, 그 뒤로는 그 파일에 덮어쓴다
let saving = false,
  asking = false,
  leaving = false;
const ask = (t, b, btns) =>
  new Promise(ok => {
    message(
      t,
      b,
      btns.map(([n, fn, main]) => [n, () => ok(fn ? fn() : -1), main]),
    );
    $('#msg').addEventListener('close', () => setTimeout(() => ok(-1)), { once: true });
  }); // Esc로 닫아도 '취소'로 답한다
async function saveHere(as, force) {
  // 1: 저장했다, 0: 못 했다, -1: 그만뒀다
  if (saving || S.busy) return -1;
  saving = true;
  const was = S.saved,
    to = as ? null : S.file;
  let r;
  S.saved = true; // 쓰는 동안 더 고치면 다시 false가 된다
  try {
    r = await desk.save(new Uint8Array(await packWork(workData(), S.bytes).arrayBuffer()), {
      name: S.workName || S.name.replace(/\.glb$/i, '') + WORK() + EXT,
      near: give.near,
      to: to && to.path,
      mtime: to && !force ? to.mtime : 0,
    });
  } catch (e) {
    console.info(e);
    r = { ok: 0, why: both('저장하다 멈췄어요.', 'Saving stopped partway.') };
  }
  saving = false;
  if (r.ok !== 1) S.saved = was;
  if (r.ok === -2)
    return ask(
      both('이 파일이 그 사이에 바뀌었어요', 'This file was changed in the meantime'),
      both(
        '"' + r.name + '" 파일을 다른 곳에서 고친 것 같아요. 덮어쓰면 그쪽에서 고친 것은 사라져요.',
        '"' + r.name + '" seems to have been changed somewhere else. If you overwrite it, those changes will be lost.',
      ),
      [
        [both('취소', 'Cancel')],
        [both('덮어쓰기', 'Overwrite'), () => saveHere(false, true)],
        [both('다른 이름으로 저장', 'Save as another file'), () => saveHere(true), true],
      ],
    );
  if (r.ok === 0)
    return ask(
      both('저장하지 못했어요', 'Could not save'),
      both(r.why + ' 하던 것은 화면에 그대로 있어요.', r.why + ' Your work is still on the screen.'),
      [[both('취소', 'Cancel')], [both('다른 곳에 저장', 'Save somewhere else'), () => saveHere(true), true]],
    );
  if (r.ok === 1) {
    const first = !to;
    S.file = { path: r.path, mtime: r.mtime };
    give.near = r.path;
    if (S.workName !== r.name || S.sample) {
      S.workName = r.name;
      S.sample = false;
      S.key = keyOf(r.name, S.bytes);
      S.autoKey = '';
      if (S.items.length || S.partEdit) {
        clearTimeout(saveT);
        saveT = setTimeout(doAutoSave, 60);
      }
    }
    remember(S.key, { file: S.file, near: r.path });
    fileLabel();
    titleBar();
    renderList();
    renderFoot();
    toast(
      both(
        '"' + r.name + '"에 저장했어요.' + (first ? ' 다음에는 이 파일을 열면 이어서 할 수 있어요.' : ''),
        'Saved to "' + r.name + '".' + (first ? ' Open this file next time to continue.' : ''),
      ),
      null,
      null,
      first ? 5000 : 0,
    );
  }
  return r.ok;
}
const fileLabel = () => {
  const e = $('#fname'),
    w = S.workName;
  e.textContent = w || S.name;
  e.title = w ? both(w + ' (모델: ' + S.name + ')', w + ' (model: ' + S.name + ')') : S.name;
};
const titleBar = () =>
  (document.title = both(
    (S.sample ? '' : ((desk && S.workName) || S.name) + ' - ') + '3D 콕',
    (S.sample ? '' : ((desk && S.workName) || S.name) + ' - ') + '3D Kok',
  ));
// 자동 저장에서 이어서 할 때도 열었던 파일에 저장하게 자리를 적어 둔다. 자리는 .kok 안에는 넣지 않는다
const PLACES = 'kok-places',
  places = () => {
    try {
      return JSON.parse(localStorage.getItem(PLACES)) || [];
    } catch (e) {
      return [];
    }
  };
const recall = key => (desk && (places().find(p => p[0] === key) || [])[1]) || {};
function remember(key, at) {
  try {
    localStorage.setItem(PLACES, JSON.stringify([[key, at], ...places().filter(p => p[0] !== key)].slice(0, 20)));
  } catch (e) {
    console.info(e);
  }
}
async function leave() {
  // 창을 닫을 때: 자동 저장을 마치고, .kok 파일에 아직 안 담긴 것이 있으면 묻는다
  if (asking) return;
  asking = true;
  if (document.activeElement) document.activeElement.blur();
  closePop();
  await within(flushAuto(), 5000);
  const bye = () => {
    leaving = true;
    desk.close();
    return 1;
  };
  if (
    !unsaved() ||
    (!S.file && S.autoOK) ||
    (await ask(
      both('저장하고 닫을까요?', 'Save before closing?'),
      S.file
        ? both('"' + S.workName + '" 파일에 아직 저장하지 않은 것이 있어요.', '"' + S.workName + '" has changes that are not saved yet.')
        : both('지금 화면의 번호가 아직 저장되지 않았어요.', 'The marks on the screen are not saved yet.'),
      [
        [both('취소', 'Cancel')],
        [both('저장 안 하고 닫기', 'Close without saving'), () => 1],
        [both('저장하고 닫기', 'Save and close'), saveFile, true],
      ],
    )) === 1
  )
    return bye();
  asking = false;
}
const fromDesk = d => {
  const f = new File([d.bytes || ''], d.name, { lastModified: d.mtime || 0 });
  f.kokPath = d.path;
  return f;
};
async function take(d) {
  // 파일을 두 번 눌러 열었을 때
  if (d.why) return message(both('파일을 읽지 못했어요', 'The file could not be read'), d.why);
  const f = fromDesk(d);
  if (S.first) return wait1(f);
  while (S.busy || saving) await new Promise(r => setTimeout(r, 150));
  if ($('#out').open) $('#out').close();
  openFile(f);
}
function scheduleAuto() {
  clearTimeout(saveT);
  saveT = setTimeout(doAutoSave, C.autosaveDelay * 1000);
}
const within = (p, ms) => Promise.race([Promise.resolve(p).catch(() => null), new Promise(r => setTimeout(r, ms, null))]);
const flushAuto = () => {
  if (!saveT || S.sample || !md) return;
  clearTimeout(saveT);
  return doAutoSave();
};
async function doAutoSave() {
  saveT = 0;
  if (!md || S.sample || S.stroke || drag) return S.sample ? 0 : scheduleAuto();
  const k = S.key;
  try {
    await autoSave(k, workData(), S.autoKey !== k ? S.bytes : null);
    if (k === S.key) S.autoKey = k;
    S.autoName = S.name;
    S.autoOK = true;
    S.autoBad = false;
  } catch (e) {
    S.autoOK = false;
    S.autoKey = '';
    S.autoBad = true;
    console.info('자동 저장 안 됨', e);
  }
  renderFoot();
}
function renderFoot() {
  const f = $('#foot');
  f.textContent = '';
  if (S.autoOK) {
    f.append(
      both(
        '하던 작업은 ' + HERE() + '에 자동으로 저장돼요. 밖으로 보내지 않아요. ',
        'Your work is saved automatically in ' + HERE() + '. Nothing is sent anywhere. ',
      ),
    );
    const b = el('button', '', both('저장된 것 지우기', 'Delete saved work'));
    b.onclick = () =>
      message(
        both('저장된 작업을 지울까요?', 'Delete the saved work?'),
        both(
          HERE() +
            '에 자동으로 저장해 둔 작업(최근 파일 5개까지)을 모두 지워요. 되돌릴 수 없어요. ' +
            (preview
              ? ''
              : desk
                ? '남겨 두려면 먼저 "작업 저장"으로 파일에 저장하세요. 이미 저장한 .kok 파일은 그대로 있어요.'
                : '남겨 두려면 먼저 "작업 저장"으로 파일을 받아 두세요.') +
            (S.sample ? '' : ' 지금 화면의 번호는 그대로 있고, 다시 고치면 그때부터 또 저장돼요.'),
          'This deletes all work saved automatically in ' +
            HERE() +
            ' (up to 5 recent files). It cannot be undone. ' +
            (preview
              ? ''
              : desk
                ? 'To keep it, save it to a file with "Save project" first. .kok files you already saved stay as they are.'
                : 'To keep it, get a file with "Save project" first.') +
            (S.sample ? '' : ' The marks on the screen stay, and saving starts again with your next change.'),
        ),
        [
          [both('취소', 'Cancel')],
          [
            both('지우기', 'Delete'),
            async () => {
              clearTimeout(saveT);
              saveT = 0;
              await autoClear();
              S.autoOK = false;
              S.autoKey = '';
              toast(both('자동으로 저장된 작업을 지웠어요.', 'Deleted the automatically saved work.'));
              renderFoot();
            },
            true,
          ],
        ],
        true,
      );
    f.append(b);
  } else if (S.autoBad && !S.sample)
    f.append(
      preview
        ? both(
            '이 미리보기 창에서는 저장이 안 돼서, 닫으면 번호가 사라져요. ' + GET() + '.',
            'This preview window cannot save, so your marks disappear when it closes. To keep them, ' + GET() + '.',
          )
        : both(
            '이 창에서는 자동 저장이 안 돼요. 닫기 전에 "작업 저장"을 누르세요.',
            'Automatic saving does not work in this window. Press "Save project" before closing.',
          ),
    );
  else
    f.append(
      unsaved()
        ? both(
            '지금 화면의 번호는 아직 저장되지 않았어요. 하나라도 더 고치면 다시 자동으로 저장돼요.',
            'The marks on the screen are not saved yet. Your next change turns automatic saving back on.',
          )
        : both('모델은 이 컴퓨터 안에서만 열려요. 밖으로 보내지 않아요.', 'Your model stays on this computer. Nothing is sent anywhere.'),
    );
  const end = el('div', 'end');
  end.append(langPick());
  for (const [t, c] of [
    [both('만든 사람 ', 'Made by '), C.maker],
    ['', C.game],
  ])
    if (c && c.name) {
      const d = el('span'),
        a = el(c.link ? 'a' : 'span', '', c.name);
      if (c.link) {
        a.href = c.link;
        a.target = '_blank';
        a.rel = 'noopener';
      }
      d.append(t, a);
      end.append(d);
    }
  f.append(end);
}

// ───────── 시작 ─────────
// ───────── 말 고르기 ─────────
// 두 말을 그 말로 적어 둔다. 어느 쪽 말만 아는 사람도 알아본다
export function langPick() {
  const d = el('div', 'lang');
  d.setAttribute('role', 'group');
  d.setAttribute('aria-label', both('언어', 'Language'));
  for (const [v, t] of [
    [false, '한국어'],
    [true, 'English'],
  ]) {
    const b = el('button', '', t);
    b.lang = v ? 'en' : 'ko';
    b.setAttribute('aria-pressed', isEn() === v);
    b.onclick = () => setLang(v);
    d.append(b);
  }
  return d;
}
function setLang(v) {
  if (isEn() === v || S.busy || S.stroke) return;
  setEn(v);
  keepLang();
  const at = document.activeElement && document.activeElement.closest('dialog') ? '#help' : '#foot';
  words();
  const b = $(at + ' .lang [aria-pressed="true"]');
  if (b) b.focus();
}
// 화면에 있는 말을 모두 지금 고른 말로 다시 적는다
function words() {
  document.documentElement.lang = isEn() ? 'en' : 'ko';
  if (desk && desk.lang) desk.lang(isEn() ? 'en' : 'ko');
  relabel();
  preNote();
  $('#toast').classList.remove('on');
  if (md) {
    if (S.sample) {
      S.name = SAMPLE();
      S.key = keyOf(S.name, S.bytes);
    }
    fileLabel();
    titleBar();
    const { zo, z, cx, cy } = sheet;
    setPage(S.page);
    if (zo) Object.assign(sheet, { zo, z, cx, cy });
    if (S.edit) renderPartbar();
    cutWords();
  }
  hints();
  renderList();
  renderFoot();
  redrawHelp(langPick);
  dirty(null, true);
}
function bindUI() {
  $('#open').onclick = () => $('#file').click();
  $('#file').onchange = e => {
    const f = e.target.files[0];
    e.target.value = '';
    openFile(f);
  };
  $('#doubt').onclick = () => {
    const l = S.items.filter(doubt),
      i = S.items.indexOf(S.sel),
      n = l.find(q => S.items.indexOf(q) > i) || l[0];
    if (n) focusItem(n);
  };
  $('#undo').onclick = undo;
  $('#redo').onclick = redo;
  $('#save').onclick = saveFile;
  $('#export').onclick = () => {
    if (!md) return;
    closePop();
    if (S.edit) setEdit(false);
    openExport({ S, M, md, R, cam, sheet, stats, hex, touch: after, toast });
  };
  document.querySelectorAll('.tool').forEach(
    b =>
      (b.onclick = () => {
        if (S.edit) setEdit(false);
        closePop();
        setTool(b.dataset.tool);
      }),
  );
  const s = $('#size');
  s.min = C.brush.min;
  s.max = C.brush.max;
  s.oninput = () => {
    S.sizeT = now();
    setBrush(+s.value);
  };
  setBrush(C.brush.start);
  $('#unhide').onclick = unhideAll;
  $('#hideall').onclick = () => {
    S.quiet = true;
    hideWhere(() => true);
  };
  $('#home').onclick = () => {
    if (!md) return;
    anim = null;
    Object.assign(cam, { ...cam.home, target: [...cam.home.target] });
    dirty('L', true);
  };
  $('#homeR').onclick = () => {
    if (!md) return;
    turnRun = null;
    sheet.yaw = sheet.pitch = 0;
    setPage(S.page);
  };
  $('#turn').onclick = () => {
    if (md) setTurn(!S.turn);
  };
  const help = () => {
    if (!$('#help').open && !document.querySelector('dialog[open]')) closePop();
    openHelp(langPick);
  };
  $('#ask').onclick = help;
  addEventListener(
    'keydown',
    e => {
      if (e.key !== 'F1') return;
      e.preventDefault();
      if (!e.repeat && !S.stroke && !drag) help();
    },
    true,
  ); // 메모를 적는 중에도 되게 먼저 받는다
  addEventListener('keydown', e => {
    const t = e.target;
    if ((t.tagName === 'INPUT' && t.type === 'text') || t.tagName === 'TEXTAREA' || document.querySelector('dialog[open]') || !md) return;
    const k = e.key.toLowerCase(),
      c = e.ctrlKey || e.metaKey;
    if (S.busy) {
      if (c && 'soyz'.includes(k)) e.preventDefault();
      return;
    }
    if (c && k === 'z') {
      e.preventDefault();
      e.shiftKey ? redo() : undo();
    } else if (c && k === 'y') {
      e.preventDefault();
      redo();
    } else if (c && k === 's') {
      e.preventDefault();
      saveFile(e.shiftKey);
    } else if (c && k === 'o') {
      e.preventDefault();
      $('#file').click();
    } else if (c || e.altKey) return;
    else if (k >= '1' && k <= '4') {
      if (S.edit) setEdit(false);
      setTool(['mark', 'paint', 'erase', 'hide'][k - 1]);
    } else if (k === '[' || k === ']') ((S.sizeT = S.hover ? 0 : now()), setBrush(S.brush * (k === '[' ? 0.85 : 1.18)));
    else if ((k === 'delete' || k === 'backspace') && S.sel) removeItem(S.sel);
    else if (k === 'escape') {
      closePop();
      if (S.edit) setEdit(false);
      else setSel(null);
    } else if (k === ' ') {
      space = true;
      e.preventDefault();
    } else if (k === '?') help();
  });
  addEventListener('keyup', e => {
    if (e.key === ' ') space = false;
  });
  addEventListener('blur', () => (space = false));
  let dn = 0;
  const files = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  addEventListener('dragenter', e => {
    if (files(e)) {
      e.preventDefault();
      dn++;
      $('#drop').hidden = false;
    }
  });
  addEventListener('dragover', e => {
    if (files(e)) e.preventDefault();
  });
  addEventListener('dragleave', e => {
    if (files(e) && --dn <= 0) {
      dn = 0;
      $('#drop').hidden = true;
    }
  });
  addEventListener('drop', e => {
    if (!files(e)) return;
    e.preventDefault();
    dn = 0;
    $('#drop').hidden = true;
    if (S.busy) return wait1(e.dataTransfer.files[0]);
    for (const q of ['#out', '#help']) if ($(q).open) $(q).close();
    openFile(e.dataTransfer.files[0]);
  });
  const sp = $('#split');
  sp.addEventListener('pointerdown', e => {
    sp.setPointerCapture(e.pointerId);
    const w = $('#work').getBoundingClientRect(),
      mv = q => {
        const s = $('#list').offsetTop ? 0 : $('#list').offsetWidth;
        const all = w.width - s - 9,
          x = clamp(q.clientX - w.left, 260, all - 300);
        $('#work').style.setProperty('--lw', (x / (all - x)).toFixed(4) + 'fr');
      },
      up = () => {
        sp.removeEventListener('pointermove', mv);
        sp.removeEventListener('pointerup', up);
        resize();
      };
    sp.addEventListener('pointermove', mv);
    sp.addEventListener('pointerup', up);
  });
  sp.ondblclick = () => {
    $('#work').style.removeProperty('--lw');
    resize();
  };
  const ro = new ResizeObserver(() => {
    if (R) resize();
  });
  new ResizeObserver(eyeRoom).observe($('#eyes'));
  for (const q of ['#work', '#L', '#R']) ro.observe($(q)); // 목록이 아래에 놓인 창에서는 목록 높이만 바뀌어도 그림 칸이 달라진다
  $('#gl').addEventListener('webglcontextlost', e => {
    e.preventDefault();
    if (desk && !unsaved() && (S.first || S.sample || S.saved)) {
      let n = 0;
      try {
        n = +sessionStorage.getItem('kok-lost') || 0;
        sessionStorage.setItem('kok-lost', n + 1);
      } catch (x) {
        n = 9;
      }
      if (n < 3) {
        leaving = true;
        return location.reload();
      }
    }
    /* 그래픽 카드를 못 쓰는 컴퓨터는 켤 때 한 번 끊기고 다른 방법으로 넘어간다. 잃을 것이 없으면 묻지 않고 다시 연다 */ message(
      both('그래픽 장치가 잠깐 끊겼어요', 'The graphics device was interrupted'),
      preview
        ? both('이 창을 닫았다가 다시 열어 주세요.', 'Please close this window and open it again.')
        : both('하던 작업은 남아 있어요. 다시 열면 이어져요.', 'Your work is safe. Reopen to continue.'),
      preview
        ? [[both('확인', 'OK')]]
        : [
            [
              both('다시 열기', 'Reopen'),
              async () => {
                await doAutoSave();
                leaving = true;
                location.reload();
              },
              true,
            ],
          ],
    );
  });
  const flush = () => {
    if (saveT && !S.sample && md && !S.busy) {
      clearTimeout(saveT);
      doAutoSave();
    }
  };
  addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flush();
  });
  if (desk) {
    desk.onFile(take);
    addEventListener('beforeunload', e => {
      if (leaving || !md || (S.sample && !unsaved())) return;
      e.preventDefault();
      e.returnValue = '';
      leave();
    });
  } else
    addEventListener('beforeunload', e => {
      if (unsaved() && !S.autoOK) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
}
const preOff = () => {
  $('#pre').hidden = true;
  document.body.classList.remove('pre');
};
function preNote() {
  // 앱의 미리보기 창에서 열렸을 때 맨 위에 뜨는 한 줄
  const e = $('#pre'),
    x = el('button', '', both('닫기', 'Close'));
  if (e.hidden) return;
  e.textContent = '';
  x.onclick = preOff;
  e.append(
    el(
      'span',
      '',
      both(
        '미리보기 창에서 열렸어요. 찍고 칠해 볼 수 있지만 파일 받기는 막힐 수 있어요. 제대로 쓰려면 ' + GET() + '.',
        'This opened in a preview window. You can pin and paint, but downloads may be blocked. For full use, ' + GET() + '.',
      ),
    ),
    x,
  );
}
async function start() {
  if (desk)
    $('#save').title = '하던 것을 파일로 저장해요. 열었던 작업 파일이 있으면 거기에 저장해요 (Ctrl+S). 다른 이름으로는 Ctrl+Shift+S';
  capture(document.body); // 화면 틀의 말을 모아 둔다. 무엇이든 그리기 전에
  setEn(firstLang());
  if (preview) {
    $('#pre').hidden = false;
    document.body.classList.add('pre');
    hostReady.then(h => h && preOff());
  }
  bindUI();
  words();
  try {
    R = new Renderer($('#gl'));
  } catch (e) {
    console.info(e);
    return message(
      both('이 창에서는 3D를 켤 수 없어요', '3D cannot be turned on in this window'),
      preview
        ? both(
            '미리보기 창이 막은 것일 수 있어요. ' + GET() + '.',
            'The preview window may be blocking it. To use the tool, ' + GET() + '.',
          )
        : desk
          ? both('그래픽 드라이버를 최신으로 올린 뒤 다시 열어 주세요.', 'Please update your graphics driver and open it again.')
          : both(
              '크롬이나 엣지 최신 버전에서 열어 주세요. 그래도 안 되면 브라우저 설정에서 "그래픽 가속"을 켜 주세요.',
              'Please open it in the latest Chrome or Edge. If it still does not work, turn on "graphics acceleration" in the browser settings.',
            ),
    );
  }
  busy(both('파일 읽는 중', 'Reading the file'), 0.01);
  S.first = true;
  resize();
  const saved = (await within(autoList(), 3000)) || [],
    prev = saved.find(m => m.on) || saved[0],
    show = async () => openModel(await makeSample(), SAMPLE(), { sample: true });
  let lost = '';
  if (desk) {
    const d = await desk.first();
    if (d) d.why ? (lost = d.why) : (S.first = fromDesk(d));
  } // 파일을 두 번 눌러 켰으면 예시 없이 바로 연다
  if (S.first === true) await show();
  if (lost && S.first === true) {
    S.first = false;
    return message(both('파일을 읽지 못했어요', 'The file could not be read'), lost);
  }
  const mine = S.first;
  S.first = false;
  if (mine !== true) {
    busy('');
    await openFile(mine);
    if (desk) desk.got();
    if (!md) await show();
    return;
  } // 예시가 열리는 동안 내 파일을 놓았으면 그것을 연다
  if (prev) {
    S.autoOK = true;
    renderFoot();
    message(
      both('하던 작업이 있어요', 'You have work in progress'),
      both(
        what4(prev) + ' 지금 이어서 하지 않아도, 나중에 같은 파일을 열면 이어서 할 수 있어요.',
        what4(prev) + ' If you do not continue now, you can still continue later by opening the same file.',
      ),
      [[both('예시부터 새로 보기', 'Start with the sample')], [both('이어서 하기', 'Continue'), () => resume(prev), true]],
    );
  }
}
start();
