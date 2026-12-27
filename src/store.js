import { host, preview, desk } from './env.js';
// 저장: 작업 파일 하나에 모델과 번호, 칠, 부위를 모두 담는다. 자동 저장은 이 브라우저 안에만.
const MAGIC = 0x314b4f4b; // "KOK1"
export async function give(blob, name) {
  // 1: 건넸다, 0: 창이 막았을 수 있다, -1: 받지 않겠다고 했다
  if (desk) {
    const r = (give.last = await desk.save(new Uint8Array(await blob.arrayBuffer()), { name, near: give.near }));
    return r.ok;
  } // near: 저장 창이 처음 보여 줄 폴더를 정하는 파일
  if (!host.files) {
    download(blob, name);
    return preview ? 0 : 1;
  }
  try {
    await host.files.save({ filename: name, data: blob });
    return 1;
  } catch (e) {
    console.info('파일 받기', e && e.code);
    return e && e.code === 'declined' ? -1 : 0;
  }
}
function download(blob, name) {
  const a = document.createElement('a'),
    u = URL.createObjectURL(blob);
  a.href = u;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 60000);
}

function pack(w) {
  // 바뀐 점만 담는다
  const pw = [],
    pv = [],
    hw = [],
    hv = [];
  for (let i = 0; i < w.nW; i++) {
    if (w.slot[i]) {
      pw.push(i);
      pv.push(w.slot[i] | (w.wt[i] << 8));
    }
    if (w.hide[i]) {
      hw.push(i);
      hv.push(w.hide[i]);
    }
  }
  const lab = [];
  for (let i = 0, s = 0; i <= w.nW; i++)
    if (i === w.nW || w.label[i] !== w.label[s]) {
      if (i > s) lab.push(w.label[s], i - s);
      s = i;
    }
  return {
    json: {
      app: '3d-kok',
      v: 1,
      name: w.name,
      workName: w.workName || '',
      shell: w.shell,
      edited: !!w.edited,
      nW: w.nW,
      nF: w.nF,
      items: w.items,
      parts: w.parts,
      ...(w.no && w.no.length ? { no: w.no } : {}) /* 재서 찾았지만 흠이 아니라고 지운 것 */,
    },
    bins: [
      Uint32Array.from(pw),
      Uint16Array.from(pv),
      Uint32Array.from(hw),
      Uint8Array.from(hv),
      Uint32Array.from(lab),
      ...(w.hides || []),
    ],
  };
}
function unpack(j, b) {
  const label = new Uint8Array(j.nW);
  for (let i = 0, p = 0; i < b[4].length; i += 2) {
    label.fill(b[4][i], p, p + b[4][i + 1]);
    p += b[4][i + 1];
  }
  return { ...j, paintW: b[0], paintV: b[1], hideW: b[2], hideV: b[3], label, hides: b.slice(5) };
}

export function packWork(w, glb) {
  const { json, bins } = pack(w),
    js = new TextEncoder().encode(JSON.stringify({ ...json, glb: glb.byteLength, bins: bins.map(b => [b.constructor.name, b.length]) })),
    pad = n => (8 - (n % 8)) % 8;
  const head = new Uint32Array([MAGIC, js.length]),
    parts = [head, js, new Uint8Array(pad(js.length))];
  for (const b of bins) parts.push(b, new Uint8Array(pad(b.byteLength)));
  parts.push(glb);
  return new Blob(parts, { type: 'application/octet-stream' });
}
export function unpackWork(buf) {
  const h = new Uint32Array(buf, 0, 2);
  if (h[0] !== MAGIC) throw new Error('bad');
  const j = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, h[1]))),
    pad = n => (8 - (n % 8)) % 8;
  let o = 8 + h[1] + pad(h[1]);
  const T = { Uint32Array, Uint16Array, Uint8Array },
    b = [];
  for (const [t, n] of j.bins) {
    const a = new T[t](buf, o, n);
    b.push(a);
    o += a.byteLength + pad(a.byteLength);
  }
  if (buf.byteLength < o + j.glb) throw new Error('cut');
  return { ...unpack(j, b), glb: buf.slice(o, o + j.glb) };
}

const open = () =>
  new Promise((ok, no) => {
    const r = indexedDB.open('3d-kok', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('w');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
let db = null;
const conn = async () => {
  if (db) return db;
  db = await open();
  db.onclose = db.onversionchange = () => {
    try {
      db && db.close();
    } catch (e) {
      /* 이미 닫힘 */
    }
    db = null;
  };
  return db;
};
const tx = (d, mode, fn) =>
  new Promise((ok, no) => {
    const t = d.transaction('w', mode),
      r = fn(t.objectStore('w'));
    t.oncomplete = () => ok(r && r.result);
    t.onerror = t.onabort = () => no(t.error);
    if (mode === 'readwrite' && t.commit) t.commit();
  });
const run = (mode, fn) =>
  db
    ? tx(db, mode, fn).catch(e => {
        if (e && e.name === 'InvalidStateError') {
          db = null;
          return conn().then(d => tx(d, mode, fn));
        }
        throw e;
      })
    : conn().then(d => tx(d, mode, fn)); // 연결을 열어 두면 창을 닫는 순간에도 바로 적는다
// 자동 저장은 파일마다 따로 둔다. m: 이름과 번호 수, w: 번호와 칠, g: 모델. n과 b: 새로 시작할 때 남겨 둔 바로 전 작업의 m과 w
const all = p => IDBKeyRange.bound(p, p + '\uffff'),
  KEEP = 5;
const sigOf = (items, parts, bins) => JSON.stringify([items, parts.map(p => p.name), bins.map(b => b.length)]);
export const sameWork = (m, w) => m.sig === sigOf(w.items, w.parts, [w.paintW, w.paintV, w.hideW, w.hideV]);
export async function autoSave(key, w, glb) {
  const p = pack(w),
    m = {
      key,
      name: w.name,
      workName: w.workName || '',
      n: w.items.length,
      on: !!(w.items.length || w.edited),
      at: Date.now(),
      sig: sigOf(p.json.items, p.json.parts, p.bins.slice(0, 4)),
    };
  const put = () =>
    run('readwrite', s => {
      if (glb) s.put(glb, 'g:' + key);
      s.put(p, 'w:' + key);
      s.put(m, 'm:' + key);
    });
  for (;;)
    try {
      await put();
      break;
    } catch (e) {
      const old = (await autoList()).filter(q => q.key !== key).pop();
      if (!old || !e || e.name !== 'QuotaExceededError') throw e;
      await autoDrop([old.key]);
    } // 자리가 모자라면 제일 오래된 것부터 비운다
  if (glb) {
    const l = (await autoList()).filter(q => q.key !== key);
    await autoDrop(l.filter((q, i) => (!q.on && !q.back) || i >= KEEP - 1).map(q => q.key));
  }
}
export async function autoList() {
  // 최근 것부터
  const o = await run('readonly', s => s.get('work'));
  if (o) {
    const g = await run('readonly', s => s.get('glb')),
      j = o.json;
    if (g) {
      const key = j.name + '|' + g.byteLength,
        m = {
          key,
          name: j.name,
          workName: j.workName || '',
          n: j.items.length,
          on: !!(j.items.length || j.edited),
          at: Date.now(),
          sig: '',
        };
      await run('readwrite', s => {
        s.put(g, 'g:' + key);
        s.put(o, 'w:' + key);
        s.put(m, 'm:' + key);
        s.delete('work');
        s.delete('glb');
      });
    } else await autoClear();
  } // 예전 판에서 저장한 것
  const back = await run('readonly', s => s.getAll(all('n:')));
  return (await run('readonly', s => s.getAll(all('m:'))))
    .map(m => ({ ...m, back: back.find(b => b.key === m.key) }))
    .sort((a, b) => b.at - a.at);
}
export async function autoLoad(key) {
  const p = await run('readonly', s => s.get('w:' + key)),
    glb = p && (await run('readonly', s => s.get('g:' + key)));
  return glb ? { ...unpack(p.json, p.bins), glb } : null;
}
export const autoDrop = keys =>
  keys.length
    ? run('readwrite', s => {
        for (const k of keys) for (const p of ['m:', 'w:', 'g:', 'n:', 'b:']) s.delete(p + k);
      })
    : 0;
export async function autoSwap(key, bring) {
  // 지금 것을 '바로 전 것' 자리로 옮긴다. bring: 거기 있던 것을 다시 꺼낸다
  const get = k => run('readonly', s => s.get(k + key)),
    [m, w, n, b] = [await get('m:'), await get('w:'), await get('n:'), await get('b:')];
  if (bring && !b) return;
  await run('readwrite', s => {
    if (m && m.on && !(bring && m.sig === n.sig)) {
      s.put(m, 'n:' + key);
      s.put(w, 'b:' + key);
    } else if (bring) {
      s.delete('n:' + key);
      s.delete('b:' + key);
    }
    if (bring) {
      s.put({ ...n, at: Date.now() }, 'm:' + key);
      s.put(b, 'w:' + key);
    }
  });
}
export async function autoClear() {
  await run('readwrite', s => s.clear());
}
