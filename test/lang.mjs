// 말 고르기: node lang.mjs 접두어 모델.glb [너비 높이]. 영어 화면에 한국어가 남는지, 글이 넘치거나 겹치는지, 다시 한국어로 바꾸면 처음과 똑같은지
process.env.KOK_LANG ||= 'en-US';
const KO = /^ko/.test(process.env.KOK_LANG); // KOK_LANG=ko-KR이면 한국어 화면의 배치만 잰다 (견줄 때)
const { boot, idle, load } = await import('./pw.mjs');
const fs = await import('node:fs');
const [, , out, model, W = 1440, H = 820] = process.argv;
let bad = 0;
const ok = (n, v, x = '') => {
  if (!v) bad++;
  console.log((v ? '됨   ' : '안 됨 ') + n, x);
};
const { b, ctx, p, logs } = await boot({ w: +W, h: +H });
await ctx.addInitScript(() => {
  window.__drawn = new Set();
  for (const C of [CanvasRenderingContext2D, window.OffscreenCanvasRenderingContext2D].filter(Boolean))
    for (const f of ['fillText', 'strokeText']) {
      const o = C.prototype[f];
      C.prototype[f] = function (t, ...a) {
        if (/[가-힣ㄱ-ㅎ]/.test(t)) __drawn.add(String(t));
        return o.call(this, t, ...a);
      };
    }
});
await p.reload();
await idle(p);
const w = (t = 350) => p.waitForTimeout(t),
  calm = async () => {
    await w();
    await idle(p);
  };
// 화면 글과 단추 설명에 남은 한국어
const korean = () =>
  p.evaluate(() => {
    const l = new Set(__drawn),
      K = /[가-힣ㄱ-ㅎ]/,
      see = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = see.nextNode());)
      if (K.test(n.data) && !/^(SCRIPT|STYLE)$/.test(n.parentNode.nodeName) && !n.parentNode.closest('.lang'))
        l.add(n.data.trim().slice(0, 90));
    for (const e of document.querySelectorAll('*'))
      for (const a of e.attributes)
        if (/^(title|aria-label|placeholder|alt|value|download)$/.test(a.name) && K.test(a.value))
          l.add(a.name + ': ' + a.value.slice(0, 90));
    for (const t of document.querySelectorAll('textarea,input')) if (K.test(t.value)) l.add('값: ' + t.value.slice(0, 90));
    if (K.test(document.title)) l.add('제목: ' + document.title);
    __drawn.clear();
    return [...l];
  });
// 넘치거나 잘리거나 겹치는 글
const layout = () =>
  p.evaluate(() => {
    const o = [],
      vis = e => {
        const r = e.getBoundingClientRect();
        return r.width > 1 && r.height > 1 && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
      },
      name = e => (e.id ? '#' + e.id : e.className || e.tagName) + ' "' + e.textContent.trim().slice(0, 40) + '"',
      top = document.querySelector('dialog[open]') || document.body;
    const T = [
      ...top.querySelectorAll('button,.hint,.cap,.tag,#uvnote,#cutnote,#labels *,#sizebox,.ttl,h2,h3,h4,dt,kbd,.lang,#foot .end>*'),
    ].filter(e => vis(e) && (e.textContent.trim() || e.tagName === 'BUTTON'));
    for (const e of T) {
      const r = e.getBoundingClientRect();
      if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline')
        o.push('넘침 ' + name(e) + ' ' + e.scrollWidth + '>' + e.clientWidth);
      if (
        r.left < -1 ||
        r.right > innerWidth + 1 ||
        (r.bottom > innerHeight + 1 && !top.matches('dialog') && !e.closest('#items,#empty,#foot'))
      )
        o.push('창 밖 ' + name(e));
      if (e.tagName === 'BUTTON' && !e.closest('#items')) {
        const g = document.createRange();
        g.selectNodeContents(e);
        const ys = new Set([...g.getClientRects()].filter(q => q.width > 2 && q.height > 8).map(q => Math.round(q.bottom / 9)));
        if (ys.size > 1 && !e.querySelector('svg,b,small,img,canvas,i')) o.push('두 줄 ' + name(e));
      }
    }
    const flat = T.filter(e => !T.some(q => q !== e && q.contains(e)));
    for (let i = 0; i < flat.length; i++)
      for (let j = i + 1; j < flat.length; j++) {
        const a = flat[i],
          c = flat[j];
        if ((a.closest('#labels') && c.closest('#labels')) || (a.parentNode === c.parentNode && c.matches('.pen'))) continue;
        const q = a.getBoundingClientRect(),
          r = c.getBoundingClientRect(),
          x = Math.min(q.right, r.right) - Math.max(q.left, r.left),
          y = Math.min(q.bottom, r.bottom) - Math.max(q.top, r.top);
        if (x > 1 && y > 1 && !(a.closest('#pop') || c.closest('#pop')))
          o.push('겹침 ' + name(a) + ' / ' + name(c) + ' ' + x.toFixed(0) + 'x' + y.toFixed(0));
      }
    return o;
  });
let n = 0;
const look = async t => {
  const k = await korean(),
    l = await layout();
  KO || ok(t + ': 한국어가 없다', !k.length, k.slice(0, 6).join(' ┃ '));
  ok(t + ': 넘치거나 겹치지 않는다', !l.length, l.slice(0, 6).join(' ┃ '));
  await p.screenshot({ path: out + '_' + String(++n).padStart(2, '0') + '.png' });
};
const box = async q => p.locator(q).boundingBox(),
  at = (B, x, y) => [B.x + B.width * x, B.y + B.height * y];
let L = await box('#L'),
  R = await box('#R');
const drag = async (a, c, o = {}) => {
  await p.mouse.move(...a);
  await p.mouse.down(o);
  await p.mouse.move((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, { steps: 5 });
  await p.mouse.move(...c, { steps: 5 });
  await p.mouse.up(o);
  await calm();
};
const spot = (k, f = 0.3) =>
  p.evaluate(
    ([k, f]) => {
      const g = document.querySelector('#' + k).getBoundingClientRect();
      for (let y = g.height * f; y < g.height * 0.85; y += 9)
        for (let x = 40; x < g.width - 60; x += 9) {
          const a = __kok.pick(k, x, y),
            c = __kok.pick(k, x + 22, y + 6);
          if (a && c && a.part === c.part) return [g.x + x, g.y + y];
        }
    },
    [k, f],
  );
const noDlg = async () => {
  for (let i = 0; i < 3 && (await p.evaluate(() => !!document.querySelector('dialog[open]'))); i++) {
    await p.keyboard.press('Escape');
    await w(200);
  }
};
// 1. 켜자마자
ok('브라우저 말로 열린다', (await p.evaluate(() => document.documentElement.lang)) === (KO ? 'ko' : 'en'));
await look('처음');
await p.keyboard.press('F1');
await w();
await look('도움말');
await p.keyboard.press('Escape');
await w();
for (const k of ['2', '3', '4', '1']) {
  await p.keyboard.press(k);
  await w(200);
  await look('도구 ' + k);
}
// 2. 예시에 찍고 칠하기
await p.mouse.move(...at(L, 0.5, 0.5));
await w(500);
await p.mouse.click(...at(L, 0.5, 0.5));
await calm();
await look('찍기');
await p.keyboard.type('the button is off center');
await p.keyboard.press('Enter');
await calm();
await p.keyboard.press('Escape');
const r0 = await spot('R');
await drag(r0, [r0[0] + 22, r0[1] + 6]);
await p.keyboard.type('red smear');
await p.keyboard.press('Enter');
await calm();
await look('칠하기');
await p.keyboard.press('Control+z');
await w(200);
await look('되돌리기');
await p.keyboard.press('Control+y');
await w(200);
await p.evaluate(() => document.activeElement?.blur?.());
await p
  .locator('#items li')
  .first()
  .click({ position: { x: 12, y: 12 } });
await calm();
await p.keyboard.press('Escape');
await p.evaluate(() => document.activeElement?.blur?.());
await p.keyboard.press('4');
await p.mouse.click(...at(L, 0.5, 0.3));
await calm();
await look('숨기기');
await p.mouse.click(...at(L, 0.5, 0.3));
await w();
await look('숨긴 속');
await p.click('#unhide');
await calm();
await p.keyboard.press('1');
await p.mouse.click(...at(L, 0.05, 0.9));
await w();
await look('빈 곳');
await p.keyboard.press('3');
await p.mouse.click(...at(L, 0.05, 0.9));
await w();
await p.keyboard.press('1');
// 3. 부위, 돌리기, 나누기
const tabs = p.locator('#tabs button[data-i]');
await tabs.nth(1).click();
await w(900);
await calm();
await look('부위 하나');
await p.click('#turn');
await calm();
await look('부위를 돌림');
await p.locator('#tabs button').first().click();
await calm();
await look('전체를 돌림');
await p.click('#turn');
await calm();
await p.locator('#tabs .fix').last().click();
await calm();
await look('부위 나누기');
await p.locator('#partbar .chip .nm').nth(1).click();
await w();
await look('부위를 고름');
const pl = await spot('R', 0.5);
await p.mouse.click(...pl);
await calm();
await look('부위에 넣음');
await p.locator('#partbar .chip .nm').nth(0).click();
await w();
await p.locator('#partbar .row .btn').last().click();
await calm();
await look('옆에 합침');
await p.keyboard.press('Control+z');
await calm();
await p.locator('#partbar .new').click();
await calm();
await look('새 부위');
await p.keyboard.type('buckle');
await p.keyboard.press('Enter');
await calm();
await look('이름을 적음');
const btn = p.locator('#partbar .row .btn');
for (const i of [1, 0, 2])
  if (await btn.nth(i).isEnabled()) {
    await btn.nth(i).click();
    await calm();
    await look('다시 나누기 ' + i);
  }
await p.locator('#partbar .btn.main').click();
await calm();
// 4. 저장, 다른 파일, 물음, 못 여는 파일
const dl = p.waitForEvent('download', { timeout: 20000 }).catch(() => 0);
await p.keyboard.press('Control+s');
const kok = await dl;
const kf = out + '_en.kok';
ok('작업 파일 이름이 영어', kok && (KO || !/[가-힣]/.test(kok.suggestedFilename())), kok && kok.suggestedFilename());
await kok.saveAs(kf);
await w();
await look('저장');
const drop = async (name, data) => {
  await p.evaluate(
    ({ d, n }) => {
      const dt = new DataTransfer();
      dt.items.add(new File([Uint8Array.from(atob(d), c => c.charCodeAt(0))], n));
      const o = { dataTransfer: dt, bubbles: true, cancelable: true };
      document.body.dispatchEvent(new DragEvent('dragenter', o));
      document.body.dispatchEvent(new DragEvent('drop', o));
    },
    { d: data.toString('base64'), n: name },
  );
  await w(900);
  await p.waitForFunction(() => !__kok.S.busy, null, { timeout: 90000 });
  await w(300);
};
const glb = fs.readFileSync(model),
  cut = glb.subarray(0, glb.length >> 1),
  old = Buffer.from(glb);
old.writeUInt32LE(1, 4);
const js = o => {
  const s = Buffer.from(JSON.stringify(o).padEnd(Math.ceil(JSON.stringify(o).length / 4) * 4)),
    h = Buffer.alloc(20);
  h.write('glTF');
  h.writeUInt32LE(2, 4);
  h.writeUInt32LE(20 + s.length, 8);
  h.writeUInt32LE(s.length, 12);
  h.write('JSON', 16);
  return Buffer.concat([h, s]);
};
for (const [nm, d] of [
  ['empty.glb', Buffer.alloc(0)],
  ['tiny.glb', Buffer.from('abc')],
  ['fake.glb', Buffer.alloc(900, 65)],
  ['old.glb', old],
  ['cut.glb', cut],
  ['none.glb', js({ asset: { version: '2.0' } })],
  [
    'ext.glb',
    js({
      asset: { version: '2.0' },
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
      bufferViews: [{ buffer: 0, byteLength: 36 }],
      buffers: [{ uri: 'body.bin', byteLength: 36 }],
    }),
  ],
  ['a.obj', Buffer.from('v 0 0 0')],
  ['a.txt', Buffer.from('hello')],
  ['bad.zip', Buffer.alloc(600, 66)],
  ['bad.kok', Buffer.alloc(600, 67)],
]) {
  await drop(nm, d);
  const m = await p.evaluate(() => document.querySelector('#msg').open && document.querySelector('#msg').innerText.replace(/\n+/g, ' | '));
  ok('못 여는 파일 ' + nm, !!m, m || '');
  await look('못 여는 파일 ' + nm);
  await noDlg();
}
await drop('my model.glb', glb);
await look('다른 파일을 여는 물음');
if (await p.evaluate(() => document.querySelector('#msg').open)) {
  await p.locator('#msg button').nth(1).click();
  await p.waitForFunction(() => __kok.S.name === 'my model.glb' && !__kok.S.busy, null, { timeout: 90000 });
}
await calm();
await look('다른 모델');
L = await box('#L');
const ln = await spot('L', 0.4);
await p.mouse.click(...ln);
await calm();
await p.keyboard.type('fix this');
await p.keyboard.press('Enter');
await calm();
await p.keyboard.press('Escape');
await p.keyboard.press('2');
const lp = await spot('L', 0.55);
await drag(lp, [lp[0] + 20, lp[1] + 5]);
await p.keyboard.type('and this');
await p.keyboard.press('Enter');
await calm();
await p.keyboard.press('Escape');
await p.keyboard.press('1');
const uv = p.locator('#tabs .fix');
if ((await uv.count()) > 1) {
  await uv.first().click();
  await w(900);
  await calm();
  const u = await spot('R');
  await p.mouse.move(...u);
  await w();
  await look('UV 도면');
  await p.locator('#tabs button').first().click();
  await calm();
}
await w(1200);
await p
  .locator('#foot button', { hasText: KO ? '지우기' : 'Delete' })
  .click()
  .catch(() => {});
await w();
await look('저장된 것 지우기');
await noDlg();
await drop('my model.glb', glb);
await look('같은 파일을 다시');
await noDlg();
await drop('w.kok', fs.readFileSync(kf));
await look('작업 파일을 열 때');
await noDlg();
// 5. 내보내기
await p.click('#export');
await p.waitForFunction(
  () => {
    const q = document.querySelector('#out .go .big');
    return q && !q.disabled;
  },
  null,
  { timeout: 150000 },
);
await w(600);
await look('내보내기');
const it = p.locator('#out .nav button'),
  nt = await it.count();
for (let i = 0; i < nt; i++) {
  await it.nth(i).click();
  await w(500);
  await look('내보내기 ' + (i + 1));
}
const zd = p.waitForEvent('download', { timeout: 60000 }).catch(() => 0);
await p.locator('#out .go .big').click();
const z = await zd;
if (z) {
  await z.saveAs(out + '_en.zip');
  ok('묶음 이름이 영어', KO || !/[가-힣]/.test(z.suggestedFilename()), z.suggestedFilename());
} else ok('묶음을 받는다', false);
await w(600);
await look('내보낸 뒤');
await noDlg();
// 6. 말을 바꿔 가며
if (KO) {
  console.log(bad ? '안 된 것 ' + bad + '가지' : '모두 됨');
  await b.close();
  process.exit();
}
const words = shown =>
  p.evaluate(shown => {
    const o = [],
      t = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = t.nextNode());)
      if (
        !/^(SCRIPT|STYLE)$/.test(n.parentNode.nodeName) &&
        !n.parentNode.closest('#toast,.lang') &&
        n.data.trim() &&
        (!shown || n.parentNode.checkVisibility())
      )
        o.push(n.data.trim());
    for (const e of document.querySelectorAll('[title],[aria-label],[placeholder]'))
      if (!shown || e.checkVisibility()) o.push([e.title, e.getAttribute('aria-label'), e.placeholder].join('|'));
    return [document.title, ...o].join('\n');
  }, shown);
const pick = async v => {
  await p.locator('#foot .lang button').nth(v).click();
  await calm();
};
const en0 = await words(),
  v0 = await p.evaluate(() => JSON.stringify([__kok.cam, __kok.sheet.z, __kok.S.items.length, __kok.S.page]));
await pick(0);
ok('한국어로 바뀐다', (await p.evaluate(() => document.documentElement.lang)) === 'ko');
const ko0 = await words(true),
  left = ko0.split('\n').filter(l => /[a-z]{3,}/i.test(l) && !/[가-힣]/.test(l));
ok('한국어 화면에 영어가 안 남는다', !left.filter(l => !/fix this|and this|\.glb|^UV|^\|/.test(l)).length, left.join(' ┃ ').slice(0, 300));
await p.screenshot({ path: out + '_ko.png' });
await pick(1);
ok('다시 영어로 바꾸면 처음과 똑같다', (await words()) === en0);
ok(
  '말을 바꿔도 보던 자리와 번호가 그대로',
  v0 === (await p.evaluate(() => JSON.stringify([__kok.cam, __kok.sheet.z, __kok.S.items.length, __kok.S.page]))),
);
await p.locator('#tabs .fix').last().click();
await calm();
await p.locator('#partbar .chip .nm').nth(1).click();
await w();
const e1 = await words();
await pick(0);
const k1 = await words();
await pick(1);
ok('부위를 나누다 바꿔도 그대로', (await words()) === e1 && /다 고쳤어요/.test(k1));
await p.locator('#partbar .btn.main').click();
await calm();
await p.keyboard.press('F1');
await w();
await p.locator('#help .lang button').first().click();
await w();
ok('도움말에서 바꾸면 도움말도 바뀐다', /찍은 번호/.test(await p.evaluate(() => document.querySelector('#help').innerText)));
await p.screenshot({ path: out + '_ko_help.png' });
await p.keyboard.press('Escape');
await w();
await p.reload();
await p.waitForFunction(() => document.querySelector('#msg').open || (window.__kok && __kok.md && !__kok.S.busy), null, { timeout: 60000 });
await w(1500);
await noDlg();
await w(1500);
await noDlg();
ok('다시 열어도 고른 말을 기억한다', (await p.evaluate(() => document.documentElement.lang)) === 'ko');
const e = logs.filter(l => !/ReadPixels|GPU stall|swiftshader|fallback/i.test(l));
ok('에러 0개', !e.length, e.slice(0, 3).join(' / '));
console.log(bad ? '안 된 것 ' + bad + '가지' : '모두 됨');
await b.close();
