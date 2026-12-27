// 화면 쪽에서 들고 있는 모델: 부위, 칠, 숨김, 자리 찾기
import { dot, sub, add, mul, norm, cross, len, clamp } from './view.js';

const LUMP = (ext, area, max) => ext * Math.pow(area, 0.1) * (area < max * 0.02 ? 1.6 : 1); // 덩어리 점수. 바깥과 가늘게 이어질수록 낮고, 비슷하면 작은 쪽을 고른다

export class Model {
  constructor(M, R) {
    this.M = M;
    this.R = R;
    Object.assign(this, { nW: M.nW, nF: M.nF, bb: M.bb });
    const n = M.nW;
    this.slot = new Uint8Array(n);
    this.wt = new Uint8Array(n);
    this.hide = new Uint8Array(n);
    this.label = new Uint8Array(n);
    this.hidden = 0;
    this.pos = M.wpos;
    this.nrm = M.wnrm;
    // 가까운 점 찾기용 칸
    const c = (this.cell = M.bb.diag / 110),
      mn = M.bb.min;
    this.gx = Math.floor((M.bb.max[0] - mn[0]) / c) + 1;
    this.gy = Math.floor((M.bb.max[1] - mn[1]) / c) + 1;
    this.gz = Math.floor((M.bb.max[2] - mn[2]) / c) + 1;
    const G = this.gx * this.gy * this.gz,
      id = new Uint32Array(n),
      st = (this.gs = new Uint32Array(G + 1)),
      P = this.pos;
    for (let i = 0; i < n; i++) {
      const q =
        clamp(Math.floor((P[i * 3] - mn[0]) / c), 0, this.gx - 1) +
        this.gx *
          (clamp(Math.floor((P[i * 3 + 1] - mn[1]) / c), 0, this.gy - 1) +
            this.gy * clamp(Math.floor((P[i * 3 + 2] - mn[2]) / c), 0, this.gz - 1));
      id[i] = q;
      st[q + 1]++;
    }
    for (let i = 0; i < G; i++) st[i + 1] += st[i];
    const cur = st.slice();
    this.gl = new Uint32Array(n);
    for (let i = 0; i < n; i++) this.gl[cur[id[i]]++] = i;
    let e = 0,
      ec = 0;
    const T = M.tri,
      W = M.wmap,
      step = Math.max(1, Math.floor(M.nF / 20000));
    for (let f = 0; f < M.nF; f += step) {
      const a = W[T[f * 3]] * 3,
        b = W[T[f * 3 + 1]] * 3;
      e += Math.hypot(P[a] - P[b], P[a + 1] - P[b + 1], P[a + 2] - P[b + 2]);
      ec++;
    }
    this.edge = Math.max(e / ec, M.bb.diag * 2e-4);
  }
  push(w) {
    // 점 상태를 그림 쪽으로
    const { vStart, vList } = this.M,
      S = this.R.state;
    for (let k = vStart[w]; k < vStart[w + 1]; k++) {
      const v = vList[k],
        o = v * 4;
      S[o] = this.slot[w];
      S[o + 1] = this.wt[w];
      S[o + 2] = this.hide[w];
      this.R.touch(v);
    }
  }
  pend(w, p) {
    const { vStart, vList } = this.M,
      S = this.R.state;
    for (let k = vStart[w]; k < vStart[w + 1]; k++) {
      const v = vList[k];
      S[v * 4 + 3] = p;
      this.R.touch(v);
    }
  }
  pendAll() {
    const { vStart, vList } = this.M,
      S = this.R.state;
    for (let w = 0; w < this.nW; w++) {
      const p = this.label[w] === this.base[w] ? 0 : this.label[w] + 1;
      for (let k = vStart[w]; k < vStart[w + 1]; k++) {
        const v = vList[k];
        if (S[v * 4 + 3] !== p) {
          S[v * 4 + 3] = p;
          this.R.touch(v);
        }
      }
    }
  } // 펼친 그림은 그대로 두고 바뀐 부위의 색만
  pushAll() {
    for (let w = 0; w < this.nW; w++) {
      const { vStart, vList } = this.M,
        S = this.R.state;
      for (let k = vStart[w]; k < vStart[w + 1]; k++) {
        const o = vList[k] * 4;
        S[o] = this.slot[w];
        S[o + 1] = this.wt[w];
        S[o + 2] = this.hide[w];
        S[o + 3] = 0;
      }
    }
    for (let r = 0; r < this.R.state.length / 16384; r++) this.R.dirtyRows.add(r);
  }

  // ---- 숨긴 모습 찍어 두기 ----
  hideSnap() {
    const o = [],
      H = this.hide,
      n = this.nW;
    for (let i = 0; i < n;) {
      if (H[i] < 128) {
        i++;
        continue;
      }
      let j = i;
      while (j < n && H[j] > 127) j++;
      o.push(i, j - i);
      i = j;
    }
    return Uint32Array.from(o);
  }
  withHide(snap, fn) {
    // 잠깐 그때 숨긴 모습으로
    const old = this.hide,
      cnt = this.hidden,
      any = this.R.anyHide,
      h = new Uint8Array(this.nW);
    let n = 0;
    if (snap)
      for (let i = 0; i < snap.length; i += 2) {
        h.fill(255, snap[i], snap[i] + snap[i + 1]);
        n += snap[i + 1];
      }
    const swap = a => {
      const b = this.hide;
      this.hide = a;
      for (let w = 0; w < this.nW; w++) if (a[w] !== b[w]) this.push(w);
    };
    swap(h);
    this.hidden = n;
    this.R.anyHide = n > 0;
    try {
      return fn();
    } finally {
      swap(old);
      this.hidden = cnt;
      this.R.anyHide = any;
    }
  }

  // ---- 부위 ----
  adj() {
    // 묶은 점의 이웃
    if (this._adj) return this._adj;
    const { tri, wmap, nF } = this.M,
      n = this.nW,
      st = new Uint32Array(n + 1);
    for (let i = 0; i < nF * 3; i++) st[wmap[tri[i]] + 1]++;
    for (let i = 0; i < n; i++) st[i + 1] += st[i];
    const cur = st.slice(),
      li = new Uint32Array(nF * 3);
    for (let f = 0; f < nF; f++) for (let k = 0; k < 3; k++) li[cur[wmap[tri[f * 3 + k]]]++] = f;
    return (this._adj = { st, li });
  }
  nodeRing() {
    // 큰 점마다 둘레 두 겹, 그리고 큰 점의 바깥 방향
    if (this._ring) return this._ring;
    const { nodeE: E, nNode: n, node } = this.M,
      st = new Uint32Array(n + 1);
    for (let e = 0; e < E.length; e++) st[E[e] + 1]++;
    for (let i = 0; i < n; i++) st[i + 1] += st[i];
    const cur = st.slice(),
      li = new Uint32Array(E.length);
    for (let e = 0; e < E.length; e += 2) {
      li[cur[E[e]]++] = E[e + 1];
      li[cur[E[e + 1]]++] = E[e];
    }
    const N = new Float32Array(n * 3);
    for (let w = 0; w < this.nW; w++) for (let d = 0; d < 3; d++) N[node[w] * 3 + d] += this.nrm[w * 3 + d];
    for (let i = 0; i < n; i++) {
      const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1;
      for (let d = 0; d < 3; d++) N[i * 3 + d] /= l;
    }
    return (this._ring = { st, li, N });
  }
  // 큰 점 라벨 -> 점 라벨. 경계 둘레의 점은 가까운 큰 점들의 라벨을 거리와 방향으로 저울질해 정한다. 톱니가 사라지고 꺾인 골에 붙는다
  fromNodes(L) {
    const { node, tri, wmap, nF, nNode, nodePos: Q, grid } = this.M,
      n = this.nW,
      lab = new Uint8Array(n),
      { st, li, N } = this.nodeRing(),
      P = this.pos,
      V = this.nrm;
    for (let i = 0; i < n; i++) lab[i] = L[node[i]];
    const near = new Uint8Array(nNode),
      seen = new Int32Array(nNode).fill(-1);
    for (let a = 0; a < nNode; a++)
      for (let k = st[a]; k < st[a + 1]; k++)
        if (L[li[k]] !== L[a]) {
          near[a] = 1;
          break;
        }
    const at2 = new Uint8Array(nNode);
    for (let a = 0; a < nNode; a++)
      if (near[a]) {
        at2[a] = 1;
        for (let k = st[a]; k < st[a + 1]; k++) at2[li[k]] = 1;
      }
    const s2 = 1 / (2 * (grid.h * 1.15) ** 2),
      acc = new Float32Array(256),
      touched = [],
      ring = [];
    const byNode = new Uint32Array(nNode + 1);
    for (let i = 0; i < n; i++) byNode[node[i] + 1]++;
    for (let i = 0; i < nNode; i++) byNode[i + 1] += byNode[i];
    const cur = byNode.slice(),
      vs = new Uint32Array(n);
    for (let i = 0; i < n; i++) vs[cur[node[i]]++] = i;
    for (let a = 0; a < nNode; a++) {
      if (!at2[a]) continue;
      ring.length = 0;
      ring.push(a);
      seen[a] = a;
      for (let r = 0, s = 0; r < 3; r++) {
        const e = ring.length;
        for (; s < e; s++)
          for (let k = st[ring[s]]; k < st[ring[s] + 1]; k++)
            if (seen[li[k]] !== a) {
              seen[li[k]] = a;
              ring.push(li[k]);
            }
      }
      for (let q = byNode[a]; q < byNode[a + 1]; q++) {
        const w = vs[q],
          x = P[w * 3],
          y = P[w * 3 + 1],
          z = P[w * 3 + 2];
        touched.length = 0;
        for (const b of ring) {
          const d = (Q[b * 3] - x) ** 2 + (Q[b * 3 + 1] - y) ** 2 + (Q[b * 3 + 2] - z) ** 2,
            c = V[w * 3] * N[b * 3] + V[w * 3 + 1] * N[b * 3 + 1] + V[w * 3 + 2] * N[b * 3 + 2],
            l = L[b];
          if (acc[l] === 0) touched.push(l);
          acc[l] += Math.exp(-d * s2 - 1.6 * (1 - c)) + 1e-20;
        }
        let m = L[a],
          mv = acc[m];
        for (const l of touched)
          if (acc[l] > mv) {
            mv = acc[l];
            m = l;
          }
        for (const l of touched) acc[l] = 0;
        lab[w] = m;
      }
    }
    return lab;
  }
  faceLabels(lab) {
    const { tri, wmap, nF } = this.M,
      o = new Uint8Array(nF);
    for (let f = 0; f < nF; f++) {
      const a = lab[wmap[tri[f * 3]]],
        b = lab[wmap[tri[f * 3 + 1]]],
        c = lab[wmap[tri[f * 3 + 2]]];
      o[f] = a === b || a === c ? a : b === c ? b : a;
    }
    return o;
  }
  trim(o, lab) {
    // 부위 가장자리를 고른다. 면 하나하나의 라벨로 자르면 톱니가 남으므로, 두 변이 옆 부위에 붙은 작은 면은 옆 부위로 넘긴다
    const { tri, wmap, nF } = this.M,
      { st, li } = this.adj(),
      P = this.pos,
      lim = (this.M.bb.diag * 0.025) ** 2,
      L = [],
      far = (a, b) => (P[a * 3] - P[b * 3]) ** 2 + (P[a * 3 + 1] - P[b * 3 + 1]) ** 2 + (P[a * 3 + 2] - P[b * 3 + 2]) ** 2 > lim;
    for (let f = 0; f < nF; f++) {
      const a = wmap[tri[f * 3]],
        b = wmap[tri[f * 3 + 1]],
        c = wmap[tri[f * 3 + 2]];
      if ((lab[a] === lab[b] && lab[b] === lab[c]) || far(a, b) || far(b, c) || far(c, a)) continue;
      L.push(f);
    }
    const has = (g, w) => wmap[tri[g * 3]] === w || wmap[tri[g * 3 + 1]] === w || wmap[tri[g * 3 + 2]] === w,
      on = (f, a, b, q) => {
        let n = 0,
          y = 0;
        for (let k = st[a]; k < st[a + 1]; k++) {
          const g = li[k];
          if (g !== f && has(g, b)) {
            n++;
            if (o[g] === q) y++;
          }
        }
        return n > 0 && y === n ? 1 : 0;
      };
    for (const up of [true, false])
      for (const f of L) {
        const v = [wmap[tri[f * 3]], wmap[tri[f * 3 + 1]], wmap[tri[f * 3 + 2]]],
          p = o[f];
        for (const w of v) {
          const q = lab[w];
          if (q === p || q > p !== up) continue;
          if (on(f, v[0], v[1], q) + on(f, v[1], v[2], q) + on(f, v[2], v[0], q) > 1) {
            o[f] = q;
            break;
          }
        }
      }
    return o;
  }
  nodeLabels(lab, k) {
    // 배치 계산용
    const { node, nNode } = this.M,
      c = new Map(),
      o = new Int32Array(nNode).fill(-1),
      best = new Uint32Array(nNode);
    for (let i = 0; i < this.nW; i++) {
      const q = node[i] * 256 + lab[i],
        v = (c.get(q) || 0) + 1;
      c.set(q, v);
      if (v > best[node[i]]) {
        best[node[i]] = v;
        o[node[i]] = lab[i];
      }
    }
    for (let i = 0; i < nNode; i++) if (o[i] < 0) o[i] = 0;
    return o;
  }
  setLumps() {
    // 제일 잘게 나눈 덩어리 하나만 들고, 굵은 덩어리는 잘은 것의 묶음으로 본다
    const T = this.M.lumps,
      n = T.par.length;
    this.lump = this.fromNodes(T.L);
    this.faceLump = this.faceLabels(this.lump);
    this.lumpIn = Array.from({ length: n }, () => new Uint32Array(8));
    for (let i = 0; i < T.k; i++) for (let a = i; a >= 0; a = T.par[a]) this.lumpIn[a][i >> 5] |= 1 << (i & 31);
    this.objIn = T.share.map((s, o) => {
      const q = new Uint32Array(8);
      for (let i = 0; i < T.k; i++) if (T.obj[i] === o) q[i >> 5] |= 1 << (i & 31);
      return q;
    });
  }
  objSet(l) {
    const T = this.M.lumps,
      o = T.obj[l];
    return T.share.length > 1 && o >= 0 && T.share[o] < 0.75 ? this.objIn[o] : null;
  } // 파일 안에 따로 든 물체면 그 물체 통째로
  lumpSet(l, max, whole, mine = null) {
    const c = this._pick || (this._pick = new Map()),
      key = l + ' ' + max + (whole ? ' w' : '') + (mine ? ' ' + mine.join() : '');
    let s = c.get(key);
    if (!s) {
      if (c.size > 4000) c.clear();
      c.set(key, (s = this.lumpPick(l, max, whole, mine)));
    }
    return s;
  }
  partLumps(p) {
    // 이 부위에 든 조각들. 큰 부위는 옆 부위를 통째로 삼키지 않게 쓰지 않는다
    const k = this.M.lumps.k,
      a = new Float64Array(k),
      b = new Float64Array(k),
      A = this.areas(),
      o = [];
    let s = 0,
      t = 0;
    for (let w = 0; w < this.nW; w++) {
      const l = this.lump[w];
      b[l] += A[w];
      t += A[w];
      if (this.label[w] === p) {
        a[l] += A[w];
        s += A[w];
      }
    }
    if (!s || s > t * 0.15) return null;
    for (let i = 0; i < k; i++) if (a[i] > b[i] * 0.5) o.push(i);
    return o.length ? o : null;
  }
  lumpExt(q) {
    const N = this.lumpNear(),
      T = this.M.lumps,
      on = new Set(q);
    let c = 0,
      a = 0;
    for (const i of on) {
      a += T.size[i];
      for (const [b, w] of N[i]) if (!on.has(b)) c += w;
    }
    return c / Math.sqrt(Math.min(a, 1 - a) + 1e-4);
  } // 바깥과 이어진 굵기
  lumpClose(l, m) {
    const N = this.lumpNear(),
      s = new Set(m);
    let q = [l];
    for (let h = 0; h < 3; h++) {
      q = [...new Set(q.flatMap(a => N[a].map(e => e[0])))];
      if (q.some(a => s.has(a))) return true;
    }
    return false;
  } // 세 칸 안에 있는가
  lumpNear() {
    // 조각마다 옆 조각과 이어진 세기
    if (this._near) return this._near;
    const T = this.M.lumps,
      q = Array.from({ length: T.k }, () => []);
    for (let i = 0; i < T.link.length; i += 3) {
      q[T.link[i]].push([T.link[i + 1], T.link[i + 2]]);
      q[T.link[i + 1]].push([T.link[i], T.link[i + 2]]);
    }
    this._sum = q.map(l => l.reduce((s, e) => s + e[1], 0));
    return (this._near = q);
  }
  lumpGrow(l, max, best, mine) {
    // 나무에 얽매이지 않고, 누른 조각에서 옆 조각을 하나씩 더해 가며 바깥과 제일 가늘게 이어진 묶음을 찾는다. 가늘게만 닿은 조각은 더하지 않는다
    const T = this.M.lumps,
      N = this.lumpNear(),
      F = this._sum,
      A = T.size,
      on = new Uint8Array(T.k),
      W = new Map(),
      own = T.share.length > 1 ? T.obj[l] : -2,
      log = [],
      hot = new Uint8Array(T.k);
    let cut = 0,
      area = 0,
      n = 0,
      had = 0;
    const put = a => {
        on[a] = 1;
        area += A[a];
        log.push(a);
        W.delete(a);
        for (const [b, w] of N[a]) {
          if (on[b]) cut -= w;
          else {
            cut += w;
            if (!mine || had) hot[b] = 1;
            if (own === -2 || T.obj[b] === own) W.set(b, (W.get(b) || 0) + w);
          }
        }
      },
      score = (c, a) => LUMP(c / Math.sqrt(Math.min(a, 1 - a) + 1e-4), a - had, max);
    if (mine) {
      mine.forEach(put);
      had = area;
    }
    put(l); // mine: 지금 고치는 부위에 이미 든 조각
    for (;;) {
      const v = score(cut, area);
      if (v < best) {
        best = v;
        n = log.length;
      }
      let to = -1,
        s = Infinity,
        top = 0;
      for (const [b, w] of W) top = Math.max(top, w / Math.sqrt(Math.min(area, A[b])));
      for (const [b, w] of W) {
        if ((!hot[b] && w < F[b] * 0.4) || area + A[b] - had > max || w < F[b] * 0.22 || w / Math.sqrt(Math.min(area, A[b])) < top * 0.35)
          continue;
        const c = score(cut + F[b] - 2 * w, area + A[b]);
        if (c < s) {
          s = c;
          to = b;
        }
      }
      if (to < 0) break;
      put(to);
    }
    return n ? log.slice(0, n) : null;
  }
  lumpFill(l) {
    // 고른 묶음에 빙 둘러싸인 작은 조각은 함께 고른다. 발바닥이나 단추가 점처럼 남지 않게
    const T = this.M.lumps,
      N = this.lumpNear(),
      on = new Uint8Array(T.k),
      seen = new Int32Array(T.k),
      o = new Uint32Array(8);
    let area = 0,
      id = 0;
    for (const a of l) {
      on[a] = 1;
      area += T.size[a];
    }
    const out = [...l];
    for (const a of l)
      for (const [b] of N[a]) {
        if (on[b] || seen[b]) continue;
        const q = [b];
        seen[b] = ++id;
        let s = 0,
          shut = true;
        for (let i = 0; i < q.length; i++) {
          s += T.size[q[i]];
          if (s > area * 0.25) {
            shut = false;
            break;
          }
          for (const [c] of N[q[i]])
            if (!on[c]) {
              if (!seen[c]) {
                seen[c] = id;
                q.push(c);
              } else if (seen[c] !== id) shut = false;
            }
        }
        if (shut && (T.share.length < 2 || q.every(c => T.obj[c] === T.obj[l[0]]))) {
          q.forEach(c => {
            on[c] = 1;
            out.push(c);
          });
        }
      }
    for (const a of out) o[a >> 5] |= 1 << (a & 31);
    return o;
  }
  lumpPick(l, max, whole, mine) {
    // 이 조각을 품은 묶음 가운데 max보다 작고, 바깥과 제일 가늘게 이어진 것
    const T = this.M.lumps,
      all = whole && this.objSet(l);
    if (all) return all;
    let b = l,
      bs = Infinity;
    for (let a = l; a >= 0 && (a === l || (T.area[a] <= max && T.obj[a] === T.obj[l])); a = T.par[a]) {
      const s = LUMP(T.ext[a], T.area[a], max);
      if (s < bs) {
        bs = s;
        b = a;
      }
    }
    const g = this.lumpGrow(l, max, bs * 0.85),
      q = this.lumpIn[b],
      o = [];
    for (let i = 0; i < T.k; i++) if ((q[i >> 5] >>> (i & 31)) & 1) o.push(i);
    const one = g || o;
    if (!mine || mine.includes(l)) return this.lumpFill(one);
    const had = new Set(mine),
      sum = q => q.reduce((s, a) => s + (had.has(a) ? 0 : T.size[a]), 0),
      both = this.lumpClose(l, mine) ? this.lumpGrow(l, max, Infinity, mine) : null,
      ex = this.lumpExt(one),
      p = this.lumpFill(
        both && ex > 4 && this.lumpExt(both) < this.lumpExt([...new Set([...mine, ...one])]) ? both : [...new Set([...mine, ...one])],
      );
    for (const a of mine) p[a >> 5] &= ~(1 << (a & 31));
    return p; // 이미 든 곳과 이어 보고, 덜 번지는 쪽을 쓴다
  }
  labelAt(f) {
    const { tri, wmap } = this.M,
      a = this.label[wmap[tri[f * 3]]],
      b = this.label[wmap[tri[f * 3 + 1]]],
      c = this.label[wmap[tri[f * 3 + 2]]];
    return a === b || a === c ? a : b === c ? b : a;
  }
  applyParts(k) {
    this.base = this.label.slice();
    this.facePart = this.trim(this.faceLabels(this.label), this.label);
    this.R.setParts(this.facePart, k, this.faceLump);
  }

  // ---- 면과 자리 ----
  corners(f) {
    const { tri, vtx } = this.M,
      F = this._f || (this._f = new Float32Array(vtx.buffer)),
      g = i => {
        const v = tri[f * 3 + i] * 4;
        return [F[v], F[v + 1], F[v + 2]];
      };
    return [g(0), g(1), g(2)];
  }
  hitFace(f, ray) {
    // 면과 시선이 만나는 자리
    const [a, b, c] = this.corners(f),
      e1 = sub(b, a),
      e2 = sub(c, a),
      n = cross(e1, e2),
      l = len(n);
    if (l < 1e-30) return { P: a, n: [0, 0, 1], bary: [1, 0, 0], face: f };
    const nn = mul(n, 1 / l),
      dn = dot(nn, ray.d);
    let P;
    if (Math.abs(dn) < 1e-6) P = mul(add(add(a, b), c), 1 / 3);
    else P = add(ray.o, ray.d, dot(sub(a, ray.o), nn) / dn);
    let v = dot(cross(sub(c, P), sub(a, P)), nn) / l,
      w = dot(cross(sub(a, P), sub(b, P)), nn) / l,
      u = 1 - v - w;
    if (u < 0 || v < 0 || w < 0) {
      u = Math.max(0.02, u);
      v = Math.max(0.02, v);
      w = Math.max(0.02, w);
      const s = u + v + w || 1;
      u /= s;
      v /= s;
      w /= s;
      P = add(add(mul(a, u), b, v), c, w);
    }
    return { P, n: nn, bary: [u, v, w], face: f };
  }
  // 광선을 쏘아 가장 가까운 면을 찾는다. any면 막는 것이 있는지만 본다. 칸을 따라가며 그 칸의 면만 본다
  cast(o, d, { part = -1, any = false, from = 0, far = Infinity, back = false } = {}) {
    // back: 뒷면도 센다 (클로드용 그림은 뒷면까지 그린다)
    const { tri, vtx, wmap, facePrim, src, prims, mats, fgrid: G } = this.M,
      F = this._f || (this._f = new Float32Array(vtx.buffer)),
      hid = this.hidden > 0,
      fp = this.facePart,
      n = [G.nx, G.ny, G.nz],
      [dx, dy, dz] = d;
    let t0 = from,
      t1 = far;
    for (let k = 0; k < 3; k++) {
      const a = G.mn[k],
        b = a + n[k] * G.h;
      if (Math.abs(d[k]) < 1e-12) {
        if (o[k] < a || o[k] > b) return -1;
        continue;
      }
      let u = (a - o[k]) / d[k],
        v = (b - o[k]) / d[k];
      if (u > v) [u, v] = [v, u];
      if (u > t0) t0 = u;
      if (v < t1) t1 = v;
    }
    if (t0 > t1) return -1;
    const c = [0, 0, 0],
      sp = [0, 0, 0],
      nx = [Infinity, Infinity, Infinity],
      dt = [Infinity, Infinity, Infinity];
    for (let k = 0; k < 3; k++) {
      const q = (o[k] + d[k] * t0 - G.mn[k]) / G.h;
      c[k] = clamp(Math.floor(q), 0, n[k] - 1);
      if (Math.abs(d[k]) < 1e-12) continue;
      sp[k] = d[k] > 0 ? 1 : -1;
      dt[k] = G.h / Math.abs(d[k]);
      nx[k] = (G.mn[k] + (c[k] + (d[k] > 0 ? 1 : 0)) * G.h - o[k]) / d[k];
    }
    let best = -1,
      bt = far;
    const [ox, oy, oz] = o;
    for (;;) {
      const q = c[0] + n[0] * (c[1] + n[1] * c[2]),
        out = Math.min(nx[0], nx[1], nx[2]);
      for (let g = G.st[q]; g < G.st[q + 1]; g++) {
        const f = G.li[g],
          k = f * 3;
        if (part >= 0 && fp[f] !== part) continue;
        const a = tri[k] * 4,
          b = tri[k + 1] * 4,
          e = tri[k + 2] * 4,
          ax = F[a],
          ay = F[a + 1],
          az = F[a + 2],
          e1x = F[b] - ax,
          e1y = F[b + 1] - ay,
          e1z = F[b + 2] - az,
          e2x = F[e] - ax,
          e2y = F[e + 1] - ay,
          e2z = F[e + 2] - az;
        const hx = dy * e2z - dz * e2y,
          hy = dz * e2x - dx * e2z,
          hz = dx * e2y - dy * e2x,
          det = e1x * hx + e1y * hy + e1z * hz;
        if (det === 0) continue;
        const i = 1 / det,
          sx = ox - ax,
          sy = oy - ay,
          sz = oz - az,
          u = (sx * hx + sy * hy + sz * hz) * i;
        if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y,
          qy = sz * e1x - sx * e1z,
          qz = sx * e1y - sy * e1x,
          v = (dx * qx + dy * qy + dz * qz) * i;
        if (v < 0 || u + v > 1) continue;
        const t = (e2x * qx + e2y * qy + e2z * qz) * i;
        if (t <= from || t >= bt) continue;
        if (det < 0 && !back) {
          const m = prims[facePrim[src[f]]].material;
          if (!(m >= 0 && mats[m].double)) continue;
        }
        if (hid && this.hide[wmap[tri[k]]] * (1 - u - v) + this.hide[wmap[tri[k + 1]]] * u + this.hide[wmap[tri[k + 2]]] * v > 127.5)
          continue;
        bt = t;
        best = f;
        if (any) return f;
      }
      if (bt <= out || out > t1) break;
      const ax = nx[0] <= nx[1] && nx[0] <= nx[2] ? 0 : nx[1] <= nx[2] ? 1 : 2;
      c[ax] += sp[ax];
      if (c[ax] < 0 || c[ax] >= n[ax]) break;
      nx[ax] += dt[ax];
    }
    return best;
  }
  gone(h) {
    if (!this.hidden) return false;
    const { tri, wmap } = this.M;
    let v = 0;
    for (let k = 0; k < 3; k++) v += this.hide[wmap[tri[h.face * 3 + k]]] * h.bary[k];
    return v > 127;
  } // 숨긴 면 위인지
  seenFrom(h, eye) {
    const d = sub(eye, h.P),
      l = len(d);
    return this.open(h, mul(d, 1 / l), l);
  } // 그 자리에서 눈까지 막히지 않았는지
  open(h, u, l = this.bb.diag * 3, part = -1) {
    // u는 그 자리에서 보는 사람 쪽. 보는 쪽에서 되쏘아 앞면만 센다
    let n = h.fn;
    if (!n || h.fnf !== h.face) {
      const [a, b, c] = this.corners(h.face);
      n = h.fn = norm(cross(sub(b, a), sub(c, a)));
      h.fnf = h.face;
    }
    let f = dot(u, n);
    if (f < 0) {
      const m = this.M.prims[this.M.facePrim[this.M.src[h.face]]].material;
      if (!(m >= 0 && this.M.mats[m].double) && !h.rear) return false;
      n = mul(n, -1);
      f = -f;
    }
    if (f < 0.02) return false; // rear: 뒤집힌 면의 바깥쪽에 찍은 번호
    const e = this.bb.diag * 3e-5;
    return this.cast(add(add(h.P, n, e), u, l), mul(u, -1), { part, any: true, far: l - e }) < 0;
  }
  exact(f, ray, part = -1) {
    // 그림에서 고른 면은 점 하나보다 작은 삼각형이면 옆 면일 수 있다. 광선이 정말 지나는 면으로 바로잡는다
    const { mats, prims, facePrim, src } = this.M,
      m = prims[facePrim[src[f]]].material;
    if ((this.seeThrough ??= mats.some(q => q.alpha !== 'OPAQUE'))) {
      if (m >= 0 && mats[m].alpha !== 'OPAQUE') return f;
      const [a, b, c] = this.corners(f),
        n = cross(sub(b, a), sub(c, a)),
        t = dot(sub(a, ray.o), n) / (dot(ray.d, n) || 1e-30),
        g = this.cast(ray.o, ray.d, { part, from: Math.max(0, t - this.bb.diag * 0.004) });
      return g < 0 ? f : g;
    }
    const g = this.cast(ray.o, ray.d, { part });
    return g < 0 ? f : g;
  }
  smoothN(h) {
    // 그 자리의 부드러운 바깥 방향
    const { tri, wmap } = this.M,
      N = this.nrm;
    let o = [0, 0, 0];
    for (let k = 0; k < 3; k++) {
      const w = wmap[tri[h.face * 3 + k]];
      o = add(o, [N[w * 3], N[w * 3 + 1], N[w * 3 + 2]], h.bary[k]);
    }
    if (len(o) < 0.2) return h.n;
    o = norm(o);
    return dot(o, h.n) < 0.72 ? h.n : o; // 각진 모서리에서는 옆 면 방향이 섞이지 않게 그 면의 방향을 쓴다
  }
  srcBary(h) {
    // 원래 파일의 삼각형 번호와 그 안의 위치
    const M = this.M,
      f = M.src[h.face],
      p = M.prims[M.facePrim[f]];
    return { prim: p, tri: f - p.faceStart, face: f };
  }
  uvAt(h) {
    const M = this.M;
    if (!M.uv || !M.prims[M.facePrim[M.src[h.face]]].hasUV) return null;
    let u = 0,
      v = 0;
    for (let k = 0; k < 3; k++) {
      const i = M.tri[h.face * 3 + k];
      u += M.uv[i * 2] * h.bary[k];
      v += M.uv[i * 2 + 1] * h.bary[k];
    }
    return [u, v];
  }
  // ---- UV 도면 ----
  islands() {
    // 텍스처에서 이어진 조각마다 번호. 같은 자리 같은 UV면 한 점으로 본다
    if (this.isl) return this.isl;
    const { nV, nF, tri, uv, vStart, vList } = this.M,
      p = new Int32Array(nV);
    for (let i = 0; i < nV; i++) p[i] = i;
    const root = i => {
        while (p[i] !== i) i = p[i] = p[p[i]];
        return i;
      },
      join = (a, b) => {
        a = root(a);
        b = root(b);
        if (a !== b) p[a] = b;
      };
    for (let w = 0; w < this.nW; w++)
      for (let i = vStart[w] + 1; i < vStart[w + 1]; i++)
        for (let j = Math.max(vStart[w], i - 24); j < i; j++) {
          const a = vList[i],
            b = vList[j];
          if (Math.abs(uv[a * 2] - uv[b * 2]) < 1e-5 && Math.abs(uv[a * 2 + 1] - uv[b * 2 + 1]) < 1e-5) {
            join(a, b);
            break;
          }
        }
    for (let f = 0; f < nF; f++) {
      join(tri[f * 3], tri[f * 3 + 1]);
      join(tri[f * 3], tri[f * 3 + 2]);
    }
    const id = new Uint32Array(nV),
      no = new Int32Array(nV).fill(-1);
    let n = 0;
    for (let f = 0; f < nF; f++) {
      if (!this.hasUV(f)) continue;
      const r = root(tri[f * 3]);
      if (no[r] < 0) no[r] = n++;
    }
    for (let i = 0; i < nV; i++) id[i] = Math.max(0, no[root(i)]);
    this.isl = id;
    this.islN = n;
    return id;
  }
  hasUV(f) {
    const M = this.M;
    return M.uv && M.prims[M.facePrim[M.src[f]]].hasUV;
  }
  matOf(f) {
    const M = this.M;
    return M.prims[M.facePrim[M.src[f]]].material;
  }
  uvTri(f) {
    const { tri, uv } = this.M,
      q = [0, 1, 2].map(k => {
        const v = tri[f * 3 + k] * 2;
        return [uv[v], uv[v + 1]];
      }),
      a = Math.floor((q[0][0] + q[1][0] + q[2][0]) / 3),
      b = Math.floor((q[0][1] + q[1][1] + q[2][1]) / 3);
    return q.map(v => [v[0] - a, v[1] - b]);
  }
  uvSpot(h) {
    const q = this.uvTri(h.face),
      b = h.bary;
    return [0, 1].map(k => q[0][k] * b[0] + q[1][k] * b[1] + q[2][k] * b[2]);
  }
  shared(q) {
    // q: [{ f, P, uv }]. 같은 텍스처 자리를 쓰는, 모델에서 떨어진 다른 곳의 수를 센다
    const { nF, tri, uv } = this.M,
      G = 64,
      cell = new Map(),
      D = this.bb.diag,
      w1 = v => v - Math.floor(v),
      out = q.map(() => []);
    if (!uv) return out.map(() => 0);
    q.forEach((a, i) => {
      a.u = w1(a.uv[0]);
      a.v = w1(a.uv[1]);
      a.m = (this.M.mats[this.matOf(a.f)] || {}).map ?? -1;
      const k = Math.floor(a.u * G) + G * Math.floor(a.v * G);
      cell.has(k) ? cell.get(k).push(i) : cell.set(k, [i]);
    });
    for (let f = 0; f < nF; f++) {
      const i = tri[f * 3] * 2,
        j = tri[f * 3 + 1] * 2,
        k = tri[f * 3 + 2] * 2,
        su = Math.floor((uv[i] + uv[j] + uv[k]) / 3),
        sv = Math.floor((uv[i + 1] + uv[j + 1] + uv[k + 1]) / 3),
        ax = uv[i] - su,
        ay = uv[i + 1] - sv,
        bx = uv[j] - su,
        by = uv[j + 1] - sv,
        cx = uv[k] - su,
        cy = uv[k + 1] - sv,
        d = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
      if (Math.abs(d) < 1e-14) continue;
      let ok = null;
      const x0 = clamp(Math.floor(Math.min(ax, bx, cx) * G), 0, G - 1),
        x1 = clamp(Math.floor(Math.max(ax, bx, cx) * G), 0, G - 1),
        y0 = clamp(Math.floor(Math.min(ay, by, cy) * G), 0, G - 1),
        y1 = clamp(Math.floor(Math.max(ay, by, cy) * G), 0, G - 1);
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const l = cell.get(x + G * y);
          if (l)
            for (const n of l) {
              const a = q[n],
                s = ((a.u - ax) * (cy - ay) - (cx - ax) * (a.v - ay)) / d,
                t = ((bx - ax) * (a.v - ay) - (a.u - ax) * (by - ay)) / d;
              if (s < 0 || t < 0 || s + t > 1) continue;
              ok ??= this.hasUV(f) && ((this.M.mats[this.matOf(f)] || {}).map ?? -1);
              if (ok === false || ok !== a.m || (a.slot && this.slot[this.M.wmap[tri[f * 3]]] === a.slot)) continue;
              const [p, b, c] = this.corners(f),
                P = [0, 1, 2].map(z => p[z] * (1 - s - t) + b[z] * s + c[z] * t);
              if (len(sub(P, a.P)) > D * 0.012 && out[n].length < 99 && !out[n].some(o => len(sub(P, o)) < D * 0.012)) out[n].push(P);
            }
        }
    }
    return out.map(l => l.length);
  }
  uvScale(f, aw) {
    const [a, b, c] = this.uvTri(f),
      [p, q, r] = this.corners(f),
      u = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) * aw,
      s = len(cross(sub(q, p), sub(r, p)));
    return Math.sqrt(s / Math.max(u, 1e-14));
  } // 도면에서 1만큼이 모델에서 얼마인지
  uvHit(f, u, v) {
    // 도면의 한 점에 있는 면과 모델에서의 자리
    const [a, b, c] = this.uvTri(f),
      d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]) || 1e-20;
    let y = ((u - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (v - a[1])) / d,
      z = ((b[0] - a[0]) * (v - a[1]) - (u - a[0]) * (b[1] - a[1])) / d,
      x = 1 - y - z;
    if (x < 0 || y < 0 || z < 0) {
      x = Math.max(0.02, x);
      y = Math.max(0.02, y);
      z = Math.max(0.02, z);
      const s = x + y + z;
      x /= s;
      y /= s;
      z /= s;
    }
    const [p, q, r] = this.corners(f);
    return { P: add(add(mul(p, x), q, y), r, z), n: norm(cross(sub(q, p), sub(r, p))), bary: [x, y, z], face: f };
  }
  uvGrid(t) {
    // 도면에서 붓 둘레의 점을 빨리 찾는 칸
    if (t.grid) return t.grid;
    const { nV, nF, tri, uv } = this.M,
      G = 256,
      on = new Uint8Array(nV),
      at = new Float32Array(nV * 2),
      id = new Uint32Array(nV),
      st = new Uint32Array(G * G + 1);
    let e = 0,
      n = 0;
    for (let f = 0; f < nF; f++) {
      if (!t.tex.mats.has(this.matOf(f)) || !this.hasUV(f)) continue;
      const q = this.uvTri(f);
      for (let k = 0; k < 3; k++) {
        const v = tri[f * 3 + k];
        if (!on[v]) {
          on[v] = 1;
          at[v * 2] = q[k][0];
          at[v * 2 + 1] = q[k][1];
        }
      }
      if (f % 37 === 0) {
        e += Math.hypot((q[0][0] - q[1][0]) * t.aw, q[0][1] - q[1][1]);
        n++;
      }
    }
    for (let v = 0; v < nV; v++)
      if (on[v]) {
        const c = clamp(Math.floor(at[v * 2] * G), 0, G - 1) + G * clamp(Math.floor(at[v * 2 + 1] * G), 0, G - 1);
        id[v] = c;
        st[c + 1]++;
      }
    for (let i = 0; i < G * G; i++) st[i + 1] += st[i];
    const cur = st.slice(),
      li = new Uint32Array(st[G * G]);
    for (let v = 0; v < nV; v++) if (on[v]) li[cur[id[v]]++] = v;
    return (t.grid = { G, st, li, at, edge: e / (n || 1) });
  }
  uvBrush(t, A, B, r, fn) {
    // A, B는 [u, v], r은 도면 높이를 1로 본 크기
    const { G, st, li, at, edge } = this.uvGrid(t),
      h = Math.max(edge * 0.9, r * 0.03),
      R = r + h,
      X = [A[0], B[0]],
      Y = [A[1], B[1]],
      c = v => clamp(Math.floor(v * G), 0, G - 1),
      dx = (B[0] - A[0]) * t.aw,
      dy = B[1] - A[1],
      dd = dx * dx + dy * dy,
      W = this.M.wmap;
    for (let y = c(Math.min(...Y) - R); y <= c(Math.max(...Y) + R); y++)
      for (let x = c(Math.min(...X) - R / t.aw); x <= c(Math.max(...X) + R / t.aw); x++)
        for (let i = st[x + G * y]; i < st[x + G * y + 1]; i++) {
          const v = li[i],
            ax = (at[v * 2] - A[0]) * t.aw,
            ay = at[v * 2 + 1] - A[1],
            q = dd > 0 ? clamp((ax * dx + ay * dy) / dd, 0, 1) : 0,
            d = Math.hypot(ax - dx * q, ay - dy * q);
          if (d <= R) fn(W[v], clamp(0.5 + (r - d) / (2 * h), 0, 1), v);
        }
  }
  seam(w) {
    // 이 점이 걸쳐 있는 텍스처 조각들
    const { vStart, vList } = this.M,
      isl = this.islands(),
      o = new Set();
    for (let i = vStart[w]; i < vStart[w + 1]; i++) o.add(isl[vList[i]]);
    return o;
  }
  areas() {
    // 점마다 둘레 넓이. 덩어리와 부위의 크기를 견줄 때 쓴다
    if (this._area) return this._area;
    const { tri, wmap, nF } = this.M,
      A = new Float32Array(this.nW),
      P = this.pos;
    for (let f = 0; f < nF; f++) {
      const a = wmap[tri[f * 3]],
        b = wmap[tri[f * 3 + 1]],
        c = wmap[tri[f * 3 + 2]],
        ux = P[b * 3] - P[a * 3],
        uy = P[b * 3 + 1] - P[a * 3 + 1],
        uz = P[b * 3 + 2] - P[a * 3 + 2],
        vx = P[c * 3] - P[a * 3],
        vy = P[c * 3 + 1] - P[a * 3 + 1],
        vz = P[c * 3 + 2] - P[a * 3 + 2],
        s = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
      A[a] += s;
      A[b] += s;
      A[c] += s;
    }
    return (this._area = A);
  }
  near(P, r, fn) {
    const c = this.cell,
      mn = this.bb.min,
      a = [0, 1, 2].map(k => Math.floor((P[k] - r - mn[k]) / c)),
      b = [0, 1, 2].map(k => Math.floor((P[k] + r - mn[k]) / c)),
      { gx, gy, gz, gs, gl } = this;
    for (let z = Math.max(0, a[2]); z <= Math.min(gz - 1, b[2]); z++)
      for (let y = Math.max(0, a[1]); y <= Math.min(gy - 1, b[1]); y++)
        for (let x = Math.max(0, a[0]); x <= Math.min(gx - 1, b[0]); x++) {
          const q = x + gx * (y + gy * z);
          for (let i = gs[q]; i < gs[q + 1]; i++) fn(gl[i]);
        }
  }
  // 붓자국 안에서 지금 화면에 보이는 점만. pick(px,py)->면, proj(P)->[x,y], ray(x,y,면)
  brush(A, B, r, eyeAt, vis, fn, deep = 0) {
    // deep: 안 보여도 이만큼 안쪽까지는 알려 준다. 주름 옆면을 메울 때 쓴다
    const P = this.pos,
      N = this.nrm,
      h = Math.max(this.edge * 1.1, r * 0.03),
      D = sub(B, A),
      dd = dot(D, D),
      mid = mul(add(A, B), 0.5),
      R = r + h,
      seg = Math.sqrt(dd) / 2;
    const seen = this._seen || (this._seen = new Uint32Array(this.nW));
    this._gen = (this._gen || 0) + 1;
    const cr = this.anyDouble,
      any = this.M.wany;
    this.near(mid, R + seg, w => {
      const x = P[w * 3],
        y = P[w * 3 + 1],
        z = P[w * 3 + 2],
        ax = x - A[0],
        ay = y - A[1],
        az = z - A[2];
      let t = dd > 0 ? (ax * D[0] + ay * D[1] + az * D[2]) / dd : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(ax - D[0] * t, ay - D[1] * t, az - D[2] * t);
      if (d > R) return;
      const V = [x, y, z],
        e = eyeAt(V),
        nv = any[w] ? 0.5 : N[w * 3] * e[0] + N[w * 3 + 1] * e[1] + N[w * 3 + 2] * e[2];
      const seen = (cr || nv >= 0.02) && vis(V, nv);
      if (!seen && !(deep && nv > -0.35 && d < deep)) return;
      fn(w, clamp(0.5 + (r - d) / (2 * h), 0, 1), seen);
    });
  }
}
