// 화면 없이 모델 열기. 사람 화면과 똑같은 계산(kokWork)을 그대로 돌려서 점과 면의 번호가 서로 맞는다
import { spawnSync } from 'node:child_process';
import { Model } from '../model.js';
import { autoParts } from '../parts.js';
import { partStats } from '../view.js';
import { packWork, unpackWork } from '../store.js';
import { decodeImage } from './soft.js';
import { bothSides, roomShell } from './check.js';

const shrink = (im, w, h) => {
  if (w === im.width && h === im.height) return im.data;
  const o = new Uint8ClampedArray(w * h * 4),
    sx = im.width / w,
    sy = im.height / h;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (Math.min(im.height - 1, Math.floor((y + 0.5) * sy)) * im.width + Math.min(im.width - 1, Math.floor((x + 0.5) * sx))) * 4,
        q = (y * w + x) * 4;
      for (let k = 0; k < 4; k++) o[q + k] = im.data[i + k];
    }
  return o;
};
class Canvas {
  constructor(w, h) {
    this.width = w;
    this.height = h;
  }
  getContext() {
    const c = this;
    return {
      drawImage(im, x, y, w, h) {
        c.d = shrink(im, w || c.width, h || c.height);
      },
      getImageData() {
        return { width: c.width, height: c.height, data: c.d };
      },
    };
  }
}
const viaPython = b => {
  // WebP, AVIF는 파이썬 그림 도구가 있으면 빌려 쓴다
  const r = spawnSync(
    'python3',
    [
      '-I',
      '-c',
      'import sys,io\nfrom PIL import Image\ni=Image.open(io.BytesIO(sys.stdin.buffer.read())).convert("RGBA")\nsys.stdout.buffer.write(i.width.to_bytes(4,"little")+i.height.to_bytes(4,"little")+i.tobytes())',
    ],
    { input: b, maxBuffer: 2 ** 30 },
  );
  if (r.status !== 0 || !r.stdout || r.stdout.length < 8) throw new Error('image');
  return {
    width: r.stdout.readUInt32LE(0),
    height: r.stdout.readUInt32LE(4),
    data: new Uint8Array(r.stdout.buffer, r.stdout.byteOffset + 8, r.stdout.length - 8),
  };
};
const bitmap = async blob => {
  const b = Buffer.from(await blob.arrayBuffer());
  try {
    return decodeImage(b);
  } catch (e) {
    return viaPython(b);
  }
};

// 압축 풀개(Draco)가 Node로 알아보고 옆 파일을 찾으러 가지 않게 process를 가린다
const veil = win => {
  const own = { process: undefined, window: win };
  return new Proxy(own, { get: (t, k) => (k in t ? t[k] : globalThis[k]), has: (t, k) => k in t || k in globalThis });
};

export async function openModel(bytes, name, kokWork, say = () => {}, work = null) {
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    win = {};
  new Function('window', 'createImageBitmap', 'OffscreenCanvas', 'globalThis', 'process', 'require', 'module', 'exports', kokWork)(
    win,
    bitmap,
    Canvas,
    veil(win),
  );
  const M = await new Promise((ok, no) => {
    const scope = {
      postMessage: d => {
        if (d.type === 'progress') say(d.text, d.p);
        else if (d.type === 'error') no(Object.assign(new Error(d.message), { user: true, detail: d.detail }));
        else if (d.type === 'done') ok(d);
      },
    };
    win.kokWork(scope);
    scope.onmessage({ data: { buf, raw: true } });
  });
  M.images.forEach(i => {
    i.px = i.bmp;
  });
  M._f32 = new Float32Array(M.vtx.buffer);
  M._twin = bothSides(M.raw, M.bb.diag);
  const shell = work && work.shell ? spread(work.shell) : roomShell(M);
  setCull(M, shell);
  const no = (work && work.no) || [];
  const R = { state: new Uint8Array(M.nV * 4), touch() {}, setParts() {}, dirtyRows: new Set(), anyHide: false },
    md = new Model(M, R),
    S = { name, items: [], parts: [], nextId: 1 };
  md.setLumps();
  md.adj();
  const a = autoParts(M, md);
  md.label = a.lab;
  S.parts = a.parts;
  if (work) {
    if (work.nW === M.nW && work.nF === M.nF) {
      work.paintW.forEach((w, i) => {
        md.slot[w] = work.paintV[i] & 255;
        md.wt[w] = work.paintV[i] >> 8;
      });
      work.hideW.forEach((w, i) => {
        md.hide[w] = work.hideV[i];
      });
      md.label = work.label;
      S.parts = work.parts;
    }
    S.items = work.items.map(i => ({ ...i, hid: work.hides ? work.hides[i.hid] : undefined }));
    S.nextId = Math.max(0, ...S.items.map(i => i.id)) + 1;
  }
  md.applyParts(S.parts.length);
  const stats = partStats(M, md.nodeLabels(md.label, S.parts.length), S.parts.length);
  md.stats = stats;
  for (const it of S.items) it.part = md.facePart[it.face];
  return { M, md, S, stats, bytes: buf, shell, no, edited: work ? work.edited : false };
}
export function setCull(M, shell) {
  const s = new Uint8Array(M.raw.tri.length / 3);
  if (M._twin) s.set(M._twin);
  for (const f of shell) s[f] = 1;
  M._cull = M._twin || shell.length ? Uint8Array.from(M.src, f => s[f]) : null;
} // 뒤에서 볼 때 그리지 않을 면
const ranges = l => {
    const a = [...l].sort((p, q) => p - q),
      o = [];
    for (const f of a)
      if (o.length && o[o.length - 2] + o[o.length - 1] === f) o[o.length - 1]++;
      else o.push(f, 1);
    return o;
  },
  spread = r => {
    const o = [];
    for (let i = 0; i < r.length; i += 2) for (let k = 0; k < r[i + 1]; k++) o.push(r[i] + k);
    return o;
  };
export async function saveWork(X) {
  const hides = [],
    items = X.S.items.map(({ hid, ...i }) => {
      if (hid) {
        let k = hides.indexOf(hid);
        if (k < 0) k = hides.push(hid) - 1;
        i.hid = k;
      }
      return i;
    }),
    { M, md, S } = X;
  return Buffer.from(
    await packWork(
      {
        name: S.name,
        shell: X.shell && X.shell.length ? ranges(X.shell) : undefined,
        edited: X.edited,
        no: X.no,
        workName: '',
        nW: M.nW,
        nF: M.nF,
        items,
        hides,
        parts: S.parts,
        label: md.label,
        slot: md.slot,
        wt: md.wt,
        hide: md.hide,
      },
      X.bytes,
    ).arrayBuffer(),
  );
}
export const readWork = b => unpackWork(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
