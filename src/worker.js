// 무거운 계산은 여기서. 화면은 멈추지 않는다.
// scope는 바깥에서 넣어 준다: 보통은 일꾼(Worker)의 self, 일꾼을 못 켜는 창에서는 화면 쪽에서 만든 것(rest가 있음)
/* global scope */
import { parseGLB, UserError, dataBytes } from './glb.js';
import { bounds, weld, refine, weldedNormals, faceGrid } from './mesh.js';
import * as S from './seg.js';

const rest = async () => {
  if (scope.rest) await scope.rest();
}; // 화면 쪽에서 돌 때만 잠깐씩 비켜 준다
const say = (text, p) => {
  scope.postMessage({ type: 'progress', text, p });
  return rest();
};

scope.onmessage = async ev => {
  const { buf, id, raw } = ev.data;
  try {
    await run(buf, id, raw);
  } catch (e) {
    let msg = e instanceof UserError ? e.message : null;
    if (!msg && (e instanceof RangeError || /memory|allocation/i.test(String(e && e.message))))
      msg = '모델이 너무 커서 메모리가 모자라요. 다른 탭을 닫고 다시 하거나, 삼각형 수를 줄인 GLB를 넣어 주세요.';
    scope.postMessage({
      type: 'error',
      id,
      message: msg || '이 파일을 읽지 못했어요. 3D 프로그램에서 glTF 2.0(.glb)로 다시 내보낸 뒤 넣어 주세요.',
      detail: String((e && e.stack) || e),
    });
  }
};

export function octPack(x, y, z, c) {
  // 법선 12+12비트, 음영 8비트
  const s = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
  let u = x / s,
    v = y / s;
  if (z < 0) {
    const a = (1 - Math.abs(v)) * (u >= 0 ? 1 : -1),
      b = (1 - Math.abs(u)) * (v >= 0 ? 1 : -1);
    u = a;
    v = b;
  }
  return (Math.round((u * 0.5 + 0.5) * 4095) | (Math.round((v * 0.5 + 0.5) * 4095) << 12) | (c << 24)) >>> 0;
}

// 점마다 텍스처 색을 하나씩 뽑는다. 덩어리를 색으로도 가르고, 돌리는 동안 가벼운 모양을 칠할 때 쓴다
function vertexColors(g, m, images) {
  const px = images.map(i => {
    if (!i.bmp || typeof OffscreenCanvas === 'undefined') return null;
    try {
      const s = Math.min(1, 2048 / Math.max(i.w, i.h)),
        w = Math.max(1, Math.round(i.w * s)),
        h = Math.max(1, Math.round(i.h * s)),
        x = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
      x.drawImage(i.bmp, 0, 0, w, h);
      return { w, h, d: x.getImageData(0, 0, w, h).data };
    } catch (e) {
      return null;
    }
  });
  if (!m.uv || !g.mats.some(t => t.image >= 0 && px[t.image])) return null;
  const nV = m.pos.length / 3,
    o = new Uint8Array(nV * 4),
    nF = m.tri.length / 3,
    U = m.uv;
  for (let f = 0; f < nF; f++) {
    const a = m.tri[f * 3],
      b = m.tri[f * 3 + 1],
      c = m.tri[f * 3 + 2];
    if (o[a * 4 + 3] && o[b * 4 + 3] && o[c * 4 + 3]) continue;
    const mi = g.prims[g.facePrim[m.src[f]]].material,
      t = mi >= 0 ? g.mats[mi] : null,
      p = t && t.image >= 0 ? px[t.image] : null,
      cu = (U[a * 2] + U[b * 2] + U[c * 2]) / 3,
      cv = (U[a * 2 + 1] + U[b * 2 + 1] + U[c * 2 + 1]) / 3;
    for (const v of [a, b, c]) {
      if (o[v * 4 + 3]) continue;
      let r = 255,
        q = 255,
        l = 255;
      if (p) {
        let x = U[v * 2] * 0.7 + cu * 0.3,
          y = U[v * 2 + 1] * 0.7 + cv * 0.3;
        x -= Math.floor(x);
        y -= Math.floor(y);
        const k = (Math.min(p.h - 1, Math.floor(y * p.h)) * p.w + Math.min(p.w - 1, Math.floor(x * p.w))) * 4;
        r = p.d[k];
        q = p.d[k + 1];
        l = p.d[k + 2];
      }
      if (t) {
        r *= Math.pow(t.color[0], 1 / 2.2);
        q *= Math.pow(t.color[1], 1 / 2.2);
        l *= Math.pow(t.color[2], 1 / 2.2);
      }
      if (m.col) {
        r *= m.col[v * 4] / 255;
        q *= m.col[v * 4 + 1] / 255;
        l *= m.col[v * 4 + 2] / 255;
      }
      o[v * 4] = r;
      o[v * 4 + 1] = q;
      o[v * 4 + 2] = l;
      o[v * 4 + 3] = 255;
    }
  }
  return o;
}
function nodeColors(vc, map, area, co, nV) {
  const o = new Float32Array(co.n * 3),
    a = new Float32Array(co.n);
  for (let v = 0; v < nV; v++) {
    const w = map[v],
      c = co.node[w],
      s = area[w];
    a[c] += s;
    for (let d = 0; d < 3; d++) o[c * 3 + d] += vc[v * 4 + d] * s;
  }
  for (let c = 0; c < co.n; c++) for (let d = 0; d < 3; d++) o[c * 3 + d] /= a[c] || 1;
  return o;
}

// 뼈대가 든 모델이 뒤나 옆을 보고 있으면 앞을 보게 90도씩 돌린다. 내보낼 때는 원래 방향으로 되돌린다
function faceFront(g) {
  const t = !g.jnt || !g.skinned ? namedFront(g) : limbFront(g);
  if (!t) return 0;
  const [c, n] = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ][t];
  for (const A of [g.pos, g.nrm])
    for (let i = 0; i < A.length; i += 3) {
      const u = A[i],
        v = A[i + 2];
      A[i] = c * u + n * v;
      A[i + 2] = -n * u + c * v;
    }
  return t;
}
function namedFront(g) {
  // 자동차처럼 조각 이름에 앞뒤가 적힌 물건 (wheel_fl, RearLight)
  const F = /^(front|fl|fr|headlights?|headlamps?|hood|bonnet|grille?)$/,
    B = /^(rear|back|rl|rr|bl|br|taillights?|trunk|exhausts?)$/,
    a = [0, 0, 0],
    b = [0, 0, 0],
    P = g.pos;
  g.prims.forEach(p => {
    const w = [];
    for (let i = p.node, k = 0; i >= 0 && k < 4; i = g.nodes[i].parent, k++) {
      const s = g.nodes[i].name || '';
      w.push(
        ...s
          .replace(/([a-z])([A-Z])/g, '$1 $2')
          .toLowerCase()
          .split(/[^a-z]+/),
      );
      if (w.some(x => F.test(x) || B.test(x))) break;
    }
    const f = w.some(x => F.test(x)),
      r = w.some(x => B.test(x));
    if (f === r) return;
    const o = f ? a : b;
    let x = 0,
      z = 0,
      n = 0;
    for (let i = p.faceStart * 3; i < (p.faceStart + p.faceCount) * 3; i += 3) {
      const v = g.tri[i] * 3;
      x += P[v];
      z += P[v + 2];
      n++;
    }
    if (n) {
      o[0] += x / n;
      o[1] += z / n;
      o[2]++;
    }
  });
  if (!a[2] || !b[2]) return 0;
  const x = a[0] / a[2] - b[0] / b[2],
    z = a[1] / a[2] - b[1] / b[2];
  if (Math.hypot(x, z) < bounds(P).diag * 0.15) return 0;
  return Math.abs(z) >= Math.abs(x) ? (z >= 0 ? 0 : 2) : x >= 0 ? 3 : 1;
}
function limbFront(g) {
  const cls = S.boneClasses(g.joints, g.nodes),
    a = { L: [0, 0, 0], R: [0, 0, 0] },
    P = g.pos;
  for (let i = 0; i < g.nV; i++) {
    const c = g.jnt[i] ? cls[g.jnt[i] - 1] : null;
    if (!c || !c.d || (c.k !== 'arm' && c.k !== 'leg')) continue;
    const o = a[c.d];
    o[0] += P[i * 3];
    o[1] += P[i * 3 + 2];
    o[2]++;
  }
  if (!a.L[2] || !a.R[2]) return 0;
  const x = a.L[0] / a.L[2] - a.R[0] / a.R[2],
    z = a.L[1] / a.L[2] - a.R[1] / a.R[2];
  if (Math.hypot(x, z) < bounds(P).diag * 0.02) return 0;
  return Math.abs(x) >= Math.abs(z) ? (x >= 0 ? 0 : 2) : z >= 0 ? 1 : 3; // 캐릭터의 왼쪽이 +x로 오게
}

async function run(buf, id, raw) {
  const t0 = performance.now(),
    times = {};
  let tl = t0;
  const mark = k => {
    const t = performance.now();
    times[k] = Math.round(t - tl);
    tl = t;
  };
  await say('파일 읽는 중', 0.03);
  const g = await parseGLB(buf, p => say('파일 읽는 중', 0.03 + p * 0.12));
  mark('parse');
  const turn = faceFront(g),
    bb0 = bounds(g.pos);
  await say('모양 정리하는 중', 0.18);
  const m = refine(g, bb0.diag),
    nV = m.pos.length / 3,
    nF = m.tri.length / 3;
  mark('refine');
  await rest();
  const w = weld(m.pos, bb0.diag),
    nW = w.n;
  const wpos = new Float32Array(nW * 3);
  for (let i = 0; i < nW; i++) {
    const s = w.first[i] * 3;
    wpos[i * 3] = m.pos[s];
    wpos[i * 3 + 1] = m.pos[s + 1];
    wpos[i * 3 + 2] = m.pos[s + 2];
  }
  mark('weld');
  const { N: wnrm, A: warea, any: wany } = weldedNormals(m.pos, m.tri, w.map, nW);
  // 쓰이는 점만으로 크기 다시 재기
  const used = new Uint8Array(nW);
  for (let i = 0; i < m.tri.length; i++) used[w.map[m.tri[i]]] = 1;
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < nW; i++)
    if (used[i])
      for (let k = 0; k < 3; k++) {
        const v = wpos[i * 3 + k];
        if (v < lo[k]) lo[k] = v;
        if (v > hi[k]) hi[k] = v;
      }
    else {
      wpos[i * 3] = NaN;
    }
  const bb = {
    min: lo,
    max: hi,
    center: lo.map((v, k) => (v + hi[k]) / 2),
    diag: Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1,
  };
  for (let i = 0; i < nW; i++)
    if (!used[i]) {
      wpos[i * 3] = lo[0];
      wpos[i * 3 + 1] = lo[1];
      wpos[i * 3 + 2] = lo[2];
    }
  mark('normals');
  await say('부위 나누는 중', 0.32);
  const co = S.buildCoarse(wpos, wnrm, warea, m.tri, w.map, nW, bb);
  mark('coarse');
  await rest();
  S.buildSolid(co, wpos, m.tri, w.map);
  mark('solid');
  await rest();
  let cost = S.edgeCosts(co),
    E = co.E;
  const cc = S.components(co);
  // 재질이 바뀌는 곳은 부위도 바뀌기 쉽다
  const nodeMat = new Int32Array(co.n).fill(-1);
  for (let f = 0; f < nF; f++) {
    const c = co.node[w.map[m.tri[f * 3]]];
    if (nodeMat[c] < 0) nodeMat[c] = g.facePrim[m.src[f]];
  }
  if (g.prims.length > 1) for (let e = 0; e < cost.length; e++) if (nodeMat[E[e * 2]] !== nodeMat[E[e * 2 + 1]]) cost[e] *= 0.6;
  // 텍스처 풀기
  const need = new Set();
  for (const x of g.mats) for (const k of ['image', 'normal', 'emissiveImage', 'map']) if (x[k] >= 0) need.add(x[k]);
  const images = [];
  for (let i = 0; i < g.images.length; i++) {
    const im = g.images[i],
      o = { name: im.name, w: 0, h: 0, bmp: null, bad: false };
    images.push(o);
    if (!need.has(i)) continue;
    try {
      const blob = im.bytes ? new Blob([im.bytes], { type: im.mime || sniff(im.bytes) }) : new Blob([dataBytes(im.uri)]);
      o.bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      o.w = o.bmp.width;
      o.h = o.bmp.height;
      o.blob = blob;
    } catch (e) {
      o.bad = true;
    }
  }
  const vcol = vertexColors(g, m, images),
    ncol = vcol && nodeColors(vcol, w.map, warea, co, nV);
  mark('images');
  if (ncol)
    for (let e = 0; e < cost.length; e++) {
      const a = E[e * 2] * 3,
        b = E[e * 2 + 1] * 3,
        d = Math.hypot(ncol[a] - ncol[b], ncol[a + 1] - ncol[b + 1], ncol[a + 2] - ncol[b + 2]);
      cost[e] *= 1 - 0.55 * Math.min(1, Math.max(0, d - 18) / 80);
    } // 색이 확 바뀌는 곳도 갈라지기 쉽다
  let pieces = null;
  if (cc.n > 1) {
    const l = S.linkIslands(co, cc.comp),
      E2 = new Uint32Array(E.length + l.E.length);
    E2.set(E);
    E2.set(l.E, E.length);
    const c2 = new Float32Array(cost.length + l.W.length);
    c2.set(cost);
    c2.set(l.W, cost.length);
    E = E2;
    cost = c2;
    pieces = S.keepPieces(co, E, cost, cc.comp, cc.n);
  }
  await say('부위 나누는 중', 0.45);
  let ag = S.agglomerate(co, cost);
  mark('agglomerate');
  await say('부위 이름 붙이는 중', 0.7);
  let bones = null,
    rig = null;
  if (m.jnt && g.joints.length) {
    const nj = new Int32Array(co.n).fill(-1);
    for (let i = 0; i < nW; i++)
      if (used[i]) {
        const c = co.node[i];
        if (nj[c] < 0) nj[c] = m.jnt[w.first[i]] - 1;
      }
    rig = nj;
    bones = S.boneParts(co, E, nj, S.boneClasses(g.joints, g.nodes), !g.skinned);
    if (bones) rig = nj.map((j, c) => (j >= 0 ? bones.L[c] : -1));
  }
  const fo = S.fileObjects(g.prims, g.mats, nodeMat, co),
    thing =
      S.namedThing(fo) ||
      /(wheel|tire|tyre|\brims?\b|engine|propell|chassis|bumper|headlight|windshield|car.?paint|바퀴)/i.test(
        [...g.nodes, ...g.mats].map(o => o.name || '').join(' '),
      ); // 이름에 바퀴가 있으면 사람으로 보지 않는다
  const split = (cost, ag, pieces) => {
    const a = S.autoParts(co, E, cost, ag.merges, bb, bones, cc.n, thing),
      o = a.names.includes('몸통') ? null : S.objParts(co, E, cost, fo);
    return o || S.finishParts(co, E, cost, a, ag.merges, bb.diag, cc.n, pieces);
  };
  let auto = null;
  if (pieces && !bones) {
    const g2 = S.agglomerate(co, pieces.cost),
      a = split(pieces.cost, g2, pieces),
      man = a.names.includes('몸통');
    if (!man) auto = split(cost, ag, null);
    if (man ? S.evenLimbs(co, a) : !auto.names.includes('몸통')) {
      auto = a;
      ag = g2;
      cost = pieces.cost;
    }
  }
  if (!auto) auto = split(cost, ag, null);
  if (bones)
    for (let c = 0; c < co.n; c++) {
      const p = g.prims[nodeMat[c]];
      if (p && !p.skin && rig[c] >= 0) auto.L[c] = rig[c];
    }
  mark('cuts'); // 뼈에 통째로 붙은 조각은 그 뼈의 부위 그대로
  await rest(); // 덩어리(한 번에 숨기거나 옮기는 단위)와 굵기 단계
  const mk = (K, min) => {
    let r = S.labelsAt(co, ag.merges, Math.max(0, co.n - K));
    r = S.mergeSmall(co, E, cost, r.L, r.k, min);
    return r;
  };
  const lumps = S.lumpTree(co, E, cost, ag.merges, ncol, auto, auto.names.includes('몸통') ? null : fo, bb.diag);
  if (!bones) auto = S.mendParts(co, E, lumps, auto, ncol);
  let bright = 0;
  if (ncol) {
    let s = 0;
    for (let i = 0; i < co.n; i++) {
      s += co.A[i];
      if (ncol[i * 3] * 0.3 + ncol[i * 3 + 1] * 0.59 + ncol[i * 3 + 2] * 0.11 > 200) bright += co.A[i];
    }
    bright /= s || 1;
  } // 흰 모델이면 배경을 조금 어둡게
  let objW = null;
  if (lumps.share.length > 1 && fo.n < 256) {
    objW = new Uint8Array(nW).fill(255);
    for (let f = 0; f < nF; f++) {
      const o = fo.of[g.facePrim[m.src[f]]];
      for (let k = 0; k < 3; k++) {
        const q = w.map[m.tri[f * 3 + k]];
        if (objW[q] === 255) objW[q] = o;
      }
    }
  } // 점마다 어느 물체인지. 맞닿은 물체끼리 섞이지 않게
  const levels = S.levelChain(co, E, cost, auto, mk);
  mark('parts');
  await say('그림 준비하는 중', 0.8);

  // 오목한 곳은 어둡게, 튀어나온 곳은 밝게 (텍스처 없는 모델도 알아보게)
  const shade = cavity(wpos, wnrm, m.tri, w.map, nW, bb.diag);
  mark('shade');
  await rest();
  const vtx = new Uint32Array(nV * 4),
    fb = new Float32Array(vtx.buffer);
  const hasN = new Uint8Array(nV); // 파일에 법선이 없으면 계산한 것을 쓴다
  for (let i = 0; i < nV; i++) {
    fb[i * 4] = m.pos[i * 3];
    fb[i * 4 + 1] = m.pos[i * 3 + 1];
    fb[i * 4 + 2] = m.pos[i * 3 + 2];
    let x = m.nrm[i * 3],
      y = m.nrm[i * 3 + 1],
      z = m.nrm[i * 3 + 2];
    const k = w.map[i];
    if (x * x + y * y + z * z < 0.25) {
      x = wnrm[k * 3];
      y = wnrm[k * 3 + 1];
      z = wnrm[k * 3 + 2];
    }
    vtx[i * 4 + 3] = octPack(x, y, z, shade[k]);
  }
  // 묶음 -> 점 목록
  const vStart = new Uint32Array(nW + 1);
  for (let i = 0; i < nV; i++) vStart[w.map[i] + 1]++;
  for (let i = 0; i < nW; i++) vStart[i + 1] += vStart[i];
  const vList = new Uint32Array(nV),
    cur = vStart.slice();
  for (let i = 0; i < nV; i++) vList[cur[w.map[i]]++] = i;
  // 움직일 때 쓰는 가벼운 모양: 큰 점 그래프를 그대로 쓴다
  const rep = new Int32Array(co.n).fill(-1),
    rd = new Float32Array(co.n).fill(Infinity);
  for (let i = 0; i < nW; i++)
    if (used[i]) {
      const c = co.node[i],
        d = (wpos[i * 3] - co.P[c * 3]) ** 2 + (wpos[i * 3 + 1] - co.P[c * 3 + 1]) ** 2 + (wpos[i * 3 + 2] - co.P[c * 3 + 2]) ** 2;
      if (d < rd[c]) {
        rd[c] = d;
        rep[c] = w.first[i];
      }
    }
  let lod = null;
  if (nF > 260000) {
    const seen = new Set(),
      o = [],
      ob = [];
    for (let f = 0; f < nF; f++) {
      const a = co.node[w.map[m.tri[f * 3]]],
        b = co.node[w.map[m.tri[f * 3 + 1]]],
        c = co.node[w.map[m.tri[f * 3 + 2]]];
      if (a === b || b === c || a === c) continue;
      const lo = Math.min(a, b, c),
        hi = Math.max(a, b, c),
        md = a + b + c - lo - hi;
      const k2 = lo + ',' + md + ',' + hi;
      if (seen.has(k2)) continue;
      seen.add(k2);
      o.push(rep[a], rep[b], rep[c]);
      ob.push(f);
    }
    lod = { tri: Uint32Array.from(o), src: Uint32Array.from(ob) };
  }
  mark('pack');
  await say('그림 준비하는 중', 0.9);
  const fgrid = faceGrid(m.pos, m.tri, bb);
  mark('grid');
  const uvInfo = checkUV(g, m, nF, images);
  mark('uv');
  times.total = Math.round(performance.now() - t0);

  const out = {
    type: 'done',
    id,
    times,
    nV,
    nF,
    nW,
    srcF: g.nF,
    srcV: g.nV,
    vtx,
    uv: m.uv,
    col: m.col,
    tri: m.tri,
    src: m.src,
    facePrim: g.facePrim,
    wmap: w.map,
    vStart,
    vList,
    wpos,
    wnrm,
    wany,
    node: co.node,
    nNode: co.n,
    auto: { L: Uint8Array.from(auto.L), k: auto.k, names: auto.names, score: auto.score, ofObj: (objW && auto.ofObj) || null },
    objW,
    levels: levels.map(l => ({ L: Uint8Array.from(l.L), k: l.k })),
    lumps: { ...lumps, L: Uint8Array.from(lumps.L) },
    vcol: lod ? vcol : null,
    nodeE: E,
    nodePos: co.P,
    nodeArea: co.A,
    vox: co.vox,
    grid: co.grid,
    lod,
    fgrid,
    bb,
    mats: g.mats,
    prims: g.prims,
    images,
    uvInfo,
    warn: g.warn,
    generator: g.generator,
    islands: cc.n,
    turn,
    humanoid: auto.names.includes('몸통'),
    bright,
    refined: m.refined,
  };
  const tr = [
    vtx.buffer,
    fgrid.st.buffer,
    fgrid.li.buffer,
    m.tri.buffer,
    m.src.buffer,
    g.facePrim.buffer,
    w.map.buffer,
    vStart.buffer,
    vList.buffer,
    wpos.buffer,
    wnrm.buffer,
    wany.buffer,
    co.node.buffer,
    co.vox.buffer,
    E.buffer,
    co.P.buffer,
    co.A.buffer,
  ];
  if (raw) out.raw = { badPos: g.badPos, pos: g.pos, nrm: g.nrm, uv: g.uv, tri: g.tri }; // 클로드가 검수할 때는 다듬기 전 모양도 본다
  if (lod && vcol) tr.push(vcol.buffer);
  if (m.uv) tr.push(m.uv.buffer);
  if (objW) tr.push(objW.buffer);
  if (m.col) tr.push(m.col.buffer);
  if (lod) tr.push(lod.tri.buffer, lod.src.buffer);
  for (const i of images) if (i.bmp) tr.push(i.bmp);
  scope.postMessage(out, [...new Set(tr)]);
}
scope.postMessage({ type: 'ready' });
const sniff = b => (b[0] === 0x89 ? 'image/png' : b[0] === 0xff ? 'image/jpeg' : b[8] === 0x57 ? 'image/webp' : 'image/png');

// 주변을 부드럽게 편 면보다 들어간 만큼 어둡게
function cavity(P, N, tri, map, n, diag) {
  const S = Float32Array.from(P),
    out = new Uint8Array(n).fill(128);
  let edge = 0,
    ec = 0;
  const step = Math.max(3, Math.floor(tri.length / 3 / 20000) * 3);
  for (let f = 0; f + 2 < tri.length; f += step) {
    const a = map[tri[f]] * 3,
      b = map[tri[f + 1]] * 3;
    edge += Math.hypot(P[a] - P[b], P[a + 1] - P[b + 1], P[a + 2] - P[b + 2]);
    ec++;
  }
  edge /= ec || 1;
  const it = Math.max(4, Math.min(9, Math.round(((diag * 0.0045) / edge) ** 2))),
    acc = new Float32Array(n * 3),
    cnt = new Float32Array(n);
  for (let k = 0; k < it; k++) {
    acc.fill(0);
    cnt.fill(0);
    for (let f = 0; f < tri.length; f += 3) {
      const a = map[tri[f]],
        b = map[tri[f + 1]],
        c = map[tri[f + 2]],
        a3 = a * 3,
        b3 = b * 3,
        c3 = c * 3;
      for (let d = 0; d < 3; d++) {
        const s = S[a3 + d] + S[b3 + d] + S[c3 + d];
        acc[a3 + d] += s;
        acc[b3 + d] += s;
        acc[c3 + d] += s;
      }
      cnt[a] += 3;
      cnt[b] += 3;
      cnt[c] += 3;
    }
    for (let i = 0; i < n; i++)
      if (cnt[i]) {
        S[i * 3] = acc[i * 3] / cnt[i];
        S[i * 3 + 1] = acc[i * 3 + 1] / cnt[i];
        S[i * 3 + 2] = acc[i * 3 + 2] / cnt[i];
      }
  }
  const sc = Math.sqrt(it) * edge * 0.42;
  for (let i = 0; i < n; i++) {
    const d =
      ((S[i * 3] - P[i * 3]) * N[i * 3] + (S[i * 3 + 1] - P[i * 3 + 1]) * N[i * 3 + 1] + (S[i * 3 + 2] - P[i * 3 + 2]) * N[i * 3 + 2]) / sc;
    out[i] = Math.max(0, Math.min(255, Math.round(128 - d * 150)));
  }
  return out;
}

// 텍스처 자리가 있는지, 겹쳐 쓰는지, 몇 조각인지
function checkUV(g, m, nF, images) {
  if (!m.uv) return { has: false };
  const info = {
    has: true,
    img: g.mats.some(t => t.map >= 0),
    base: g.mats.some(t => t.image >= 0),
    kinds: [...new Set(g.mats.filter(t => t.map >= 0 && t.image < 0).map(t => t.mapKind))],
    noUvFaces: 0,
    overlap: 0,
    pieces: 0,
  };
  // 원래 삼각형 기준 겹침: 256칸에 칠해 보고 두 번 넘게 칠해진 비율
  const R = 512,
    byImg = new Map();
  let tot = 0,
    dup = 0;
  const uv = m.uv,
    tri = m.tri,
    step = Math.max(1, Math.floor(nF / 600000));
  for (let f = 0; f < nF; f += step) {
    const p = g.prims[g.facePrim[m.src[f]]];
    if (!p.hasUV) {
      info.noUvFaces++;
      continue;
    }
    const im = p.material >= 0 ? g.mats[p.material].map : -1;
    let o = byImg.get(im);
    if (!o) byImg.set(im, (o = new Int32Array(R * R).fill(-1)));
    const a = tri[f * 3] * 2,
      b = tri[f * 3 + 1] * 2,
      c = tri[f * 3 + 2] * 2;
    let x = (uv[a] + uv[b] + uv[c]) / 3,
      y = (uv[a + 1] + uv[b + 1] + uv[c + 1]) / 3;
    x -= Math.floor(x);
    y -= Math.floor(y);
    const i = Math.min(R - 1, Math.floor(x * R)) + R * Math.min(R - 1, Math.floor(y * R));
    tot++;
    if (o[i] >= 0) {
      // 멀리 떨어진 면이 같은 칸에 있으면 겹침
      const q = o[i] * 3,
        d = Math.hypot(
          m.pos[tri[q] * 3] - m.pos[tri[f * 3] * 3],
          m.pos[tri[q] * 3 + 1] - m.pos[tri[f * 3] * 3 + 1],
          m.pos[tri[q] * 3 + 2] - m.pos[tri[f * 3] * 3 + 2],
        );
      const qa = tri[q] * 2,
        du = Math.hypot(uv[qa] - uv[a], uv[qa + 1] - uv[a + 1]);
      if (du < 0.25 / R && d > 0.02 * bbDiag(m.pos)) dup++;
    } else o[i] = f;
  }
  info.overlap = tot ? dup / tot : 0;
  return info;
}
let _bd = null,
  _bp = null;
function bbDiag(p) {
  if (_bp !== p) {
    _bp = p;
    _bd = bounds(p).diag;
  }
  return _bd;
}
