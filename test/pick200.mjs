// 무작위로 진짜 마우스 클릭을 하고, 양쪽 화면 자리와 면 번호를 적어 둔다: node pick200 파일 개수 씨앗 결과.json
import { boot, idle, load } from './pw.mjs';
import fs from 'node:fs';
const [, , f, cnt, seed, out] = process.argv;
const { b, p, logs } = await boot({ w: 1400, h: 820 });
let s = +seed * 7919 + 13;
const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
const rec = [];
const MODE = process.env.MODE || '';
await load(p, f);
if (MODE === 'uv') {
  await p.locator('#tabs button', { hasText: 'UV 도면' }).click();
  await idle(p);
}
if (MODE === 'turn') {
  await p.click('#turn');
  await idle(p);
}
const home = MODE === 'uv' ? 'uv' : 'all';
const box = {};
for (const k of ['L', 'R']) box[k] = await p.locator('#' + k).boundingBox();
if (+seed === 1) {
  const fp = await p.evaluate(async () => {
    const { md, M } = __kok,
      o = new Uint8Array(M.srcF).fill(255);
    for (let i = 0; i < M.nF; i++) o[M.src[i]] = md.facePart[i];
    const u = new Uint8Array(M.nF);
    u.set(md.facePart);
    let s = '';
    for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
    return btoa(s);
  });
  fs.writeFileSync(out + '.part', Buffer.from(fp, 'base64'));
  const sr = await p.evaluate(() => {
    const u = new Uint8Array(__kok.M.src.buffer);
    let s = '';
    for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
    return btoa(s);
  });
  fs.writeFileSync(out + '.src', Buffer.from(sr, 'base64'));
  const tr = await p.evaluate(() => {
    const { M, md } = __kok;
    const F = new Float32Array(M.nF * 9);
    for (let f = 0; f < M.nF; f++) {
      const c = md.corners(f);
      for (let k = 0; k < 9; k++) F[f * 9 + k] = c[Math.floor(k / 3)][k % 3];
    }
    const u = new Uint8Array(F.buffer);
    const parts = [];
    for (let i = 0; i < u.length; i += 3 << 20) {
      let s = '';
      const q = u.subarray(i, i + (3 << 20));
      for (let j = 0; j < q.length; j += 32768) s += String.fromCharCode(...q.subarray(j, j + 32768));
      parts.push(btoa(s));
    }
    return parts;
  });
  fs.writeFileSync(out + '.tri', Buffer.concat(tr.map(t => Buffer.from(t, 'base64'))));
}
const snap = () =>
  p.evaluate(() => {
    const K = __kok,
      it = K.S.items[K.S.items.length - 1];
    if (!it) return null;
    const c = K.cam,
      sh = K.sheet,
      l = K.onModel(it),
      r = K.onSheet(it),
      tile = t => ({ R: t.R, c: t.c, ox: t.ox, oy: t.oy, part: t.part, label: t.label, aw: t.aw, mats: t.tex && [...t.tex.mats] });
    return {
      face: it.face,
      src: K.M.src[it.face],
      P: it.P,
      part: it.part,
      cam: { yaw: c.yaw, pitch: c.pitch, target: c.target, dist: c.dist, tan: c.tan, w: c.w, h: c.h },
      L: { s: l.s, vis: l.vis },
      sheet: { cx: sh.cx, cy: sh.cy, z: sh.z, w: sh.w, h: sh.h },
      page: K.S.page,
      R: r.map(o => ({ s: o.s, vis: o.vis, t: tile(o.t) })),
    };
  });
for (let i = 0; i < +cnt; i++) {
  const k = i % 2 ? 'R' : 'L',
    B = box[k];
  if (k === 'L') {
    const L = box.L;
    await p.mouse.move(L.x + 12, L.y + 60);
    await p.mouse.down();
    await p.mouse.move(L.x + 12 + (rnd() - 0.5) * 700, L.y + 60 + (rnd() - 0.5) * 260, { steps: 2 });
    await p.mouse.up();
    await p.waitForTimeout(60);
    await idle(p);
  }
  if (k === 'R' && MODE === 'turn') {
    const Q = box.R;
    await p.mouse.move(Q.x + 20, Q.y + 100);
    await p.mouse.down();
    await p.mouse.move(Q.x + 20 + (rnd() - 0.5) * 700, Q.y + 100 + (rnd() - 0.5) * 260, { steps: 2 });
    await p.mouse.up();
    await p.waitForTimeout(60);
    await idle(p);
  }
  let hit = null;
  for (let q = 0; q < 200 && !hit; q++) {
    const x = Math.floor(B.width * (0.04 + 0.92 * rnd())),
      y = Math.floor(B.height * (0.09 + 0.8 * rnd()));
    if (
      await p.evaluate(
        ([k, x, y]) => {
          const h = __kok.pick(k, x, y);
          return !!h;
        },
        [k, x, y],
      )
    ) {
      const top = await p.evaluate(
        ([x, y]) => {
          const e = document.elementFromPoint(x, y);
          return e && e.className === 'ov';
        },
        [B.x + x, B.y + y],
      );
      if (top) hit = [x, y];
    }
  }
  const camB = await p.evaluate(() => {
    const c = __kok.cam,
      sh = __kok.sheet;
    return {
      cam: { yaw: c.yaw, pitch: c.pitch, target: c.target, dist: c.dist, tan: c.tan, w: c.w, h: c.h },
      sheet: { cx: sh.cx, cy: sh.cy, z: sh.z, w: sh.w, h: sh.h },
      tiles: sh.tiles.map(t => ({ R: t.R, c: t.c, ox: t.ox, oy: t.oy, part: t.part, aw: t.aw, mats: t.tex && [...t.tex.mats] })),
    };
  });
  await p.mouse.move(B.x + hit[0], B.y + hit[1]);
  await p.mouse.down();
  await p.mouse.up();
  await p.waitForTimeout(k === 'R' ? 480 : 60);
  await idle(p);
  let r = await snap();
  if (!r) {
    rec.push({ k, hit, none: true });
    continue;
  }
  r.k = k;
  r.hit = hit;
  r.before = camB;
  if (!r.R.some(o => o.vis)) {
    await p.evaluate(g => __kok.setPage(g), r.part);
    await p.waitForTimeout(60);
    await idle(p);
    const q = await snap();
    r.R = q.R;
    r.sheet = q.sheet;
    r.page = q.page;
    await p.evaluate(g => __kok.setPage(g), home);
  }
  rec.push(r);
  await p.keyboard.press('Escape');
  await p.keyboard.press('Control+z');
  await p.waitForTimeout(30);
  await idle(p);
}
fs.writeFileSync(out + '_' + seed + '.json', JSON.stringify({ rec, logs: logs.filter(l => !l.includes('ReadPixels')) }));
console.log(seed, rec.length, logs.filter(l => !l.includes('ReadPixels')).length);
await b.close();
