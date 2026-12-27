// 도움말에 적힌 것이 정말 그대로 되는지 하나씩 해 본다: node help.mjs 접두어
import { boot, idle } from './pw.mjs';
import fs from 'node:fs';
const [, , out] = process.argv;
let bad = 0;
const ok = (n, v, x = '') => {
  if (!v) bad++;
  console.log((v ? '됨   ' : '안 됨 ') + n, x);
};
const { b, p, logs } = await boot({ w: 1366, h: 700 });
await idle(p);
const desk = process.env.KOK_ENV === 'desk',
  C = 'Control';
const st = () =>
  p.evaluate(() => {
    const k = __kok,
      c = k.cam,
      s = k.sheet;
    return {
      n: k.S.items.length,
      sel: k.S.sel && k.S.items.indexOf(k.S.sel),
      kinds: k.S.items.map(i => i.kind).join(),
      memo: k.S.items.map(i => i.memo ?? i.text ?? '').join('/'),
      P: k.S.items.map(i => i.P.map(v => +v.toFixed(3)).join()).join('/'),
      yaw: c.yaw,
      dist: c.dist,
      tg: c.target.join(),
      cx: s.cx,
      cy: s.cy,
      z: s.z,
      page: String(k.S.page),
      turn: !!k.S.turn,
      edit: !!k.S.edit,
      tool: k.S.tool,
      br: k.S.brush,
      hid: k.md.hidden || 0,
      help: document.querySelector('#help').open,
      pop: !document.querySelector('#pop').hidden,
      dlg: document.querySelectorAll('dialog[open]').length,
    };
  });
const w = (t = 350) => p.waitForTimeout(t),
  calm = async () => {
    await w();
    await idle(p);
  },
  box = async q => p.locator(q).boundingBox();
const L = await box('#L'),
  R = await box('#R'),
  at = (B, x, y) => [B.x + B.width * x, B.y + B.height * y];
const drag = async (a, c, o = {}) => {
  await p.mouse.move(...a);
  await p.mouse.down(o);
  await p.mouse.move((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, { steps: 5 });
  await p.mouse.move(...c, { steps: 5 });
  await p.mouse.up(o);
  await calm();
};
const clear = async () => {
  await p.evaluate(() => {
    document.activeElement?.blur?.();
  });
  for (let i = 0; i < 12 && (await st()).n; i++) {
    await p.keyboard.press(C + '+z');
    await w(80);
  }
  await p.keyboard.press('Escape');
  await calm();
};
// 열고 닫기
await p.click('#ask');
await w();
ok('"?"를 누르면 열린다', (await st()).help);
const fit = await p.evaluate(() => {
  const d = document.querySelector('#help');
  return [d.scrollHeight - d.clientHeight, d.scrollWidth - d.clientWidth];
});
ok('1366x700에서 한 화면에 다 보인다', fit[0] <= 0 && fit[1] <= 0, fit.join());
await p.screenshot({ path: out + '_열림.png' });
await p.keyboard.press('2');
ok('열린 동안 글쇠가 뒤쪽에 안 먹는다', (await st()).tool === 'mark');
await p.keyboard.press('Escape');
await w();
ok('Esc로 닫힌다', !(await st()).help);
await p.keyboard.press('F1');
await w();
ok('F1로 열린다', (await st()).help);
await p.keyboard.press('F1');
await w();
ok('F1로 다시 닫힌다', !(await st()).help);
await p.keyboard.press('?');
await w();
ok('?로 열린다', (await st()).help);
await p.click('#help .head .x');
await w();
ok('닫기로 닫힌다', !(await st()).help);
await p.click('#ask');
await w();
await p.mouse.click(20, 400);
await w();
ok('바깥을 누르면 닫히고 번호는 안 찍힌다', !(await st()).help && !(await st()).n);
await p.click('#ask');
await w();
await p.mouse.click(700, 400);
await w();
ok('안쪽을 누르면 그대로 있다', (await st()).help);
await p.keyboard.press('Escape');
await w();
// 단추 이름이 화면과 같은가
const names = await p.evaluate(() => {
  const t = [...document.querySelectorAll('#help dt')].map(e => e.firstChild.textContent),
    all = [...document.querySelectorAll('#top button, #L button, #R button')].map(b => b.textContent.trim());
  return [
    '찍기',
    '칠하기',
    '지우개',
    '앞에 있는 것 숨기기',
    '처음 모습',
    '펼친 그림 돌리기',
    '부위 나누기',
    'UV 도면',
    '파일 열기',
    '작업 저장',
    '내보내기',
  ].map(n => [n, t.includes(n), all.includes(n)]);
});
for (const [n, a, c] of names) ok('화면에 있는 이름: ' + n, a && (c || n === 'UV 도면'), c ? '' : '예시 모델에는 없음');
// 표시하기
const eye = at(L, 0.5, 0.5);
await p.mouse.click(...eye);
await calm();
let s = await st();
ok('찍기: 클릭하면 번호와 메모 칸', s.n === 1 && s.pop);
await p.keyboard.type('메모?1[2]');
ok('메모에 ?와 숫자를 적어도 도움말이 안 열린다', !(await st()).help);
await p.keyboard.press('F1');
await w();
s = await st();
ok('메모를 적다가 F1을 눌러도 글이 남는다', s.help && s.memo === '메모?1[2]', s.memo);
await p.keyboard.press('Escape');
await calm();
s = await st();
ok('닫아도 번호와 글이 그대로', s.n === 1 && s.memo === '메모?1[2]' && !s.help);
// 옮기기, 찾아가기, 지우기
const pin = await p.evaluate(() => {
  const g = document.querySelector('#L').getBoundingClientRect(),
    q = __kok.headAt(__kok.pinsOn('L')[0]);
  return [g.x + q[0], g.y + q[1]];
});
const P0 = s.P;
await drag(pin, [pin[0] + 25, pin[1] + 60]);
s = await st();
ok('옮기기: 번호를 끌면 자리가 바뀐다', s.n === 1 && s.P !== P0, pin.map(Math.round).join());
await p.mouse.click(...at(L, 0.5, 0.36));
await calm();
await p.keyboard.type('둘');
await p.keyboard.press('Enter');
await calm();
await p.click('#home');
await calm();
const d0 = (await st()).dist;
await p
  .locator('#items li')
  .nth(0)
  .click({ position: { x: 12, y: 12 } });
await w(900);
await calm();
s = await st();
ok('찾아가기: 목록을 누르면 가까이 간다', s.dist < d0 * 0.95 && s.sel === 0, (d0 / s.dist).toFixed(2) + '배');
await p.keyboard.press('Escape');
await w();
const li = async i => p.locator('#items li').nth(i).boundingBox(),
  a0 = await li(0),
  a1 = await li(1);
await drag([a0.x + 14, a0.y + a0.height / 2], [a1.x + 14, a1.y + a1.height - 3]);
s = await st();
ok('목록에서 끌면 순서가 바뀐다', s.memo === '둘/메모?1[2]', s.memo);
await p.keyboard.press('Escape');
await w();
await p.keyboard.press('Escape');
await w();
ok('Esc: 고른 것 풀기', (await st()).sel == null || (await st()).sel < 0, String((await st()).sel));
await p
  .locator('#items li')
  .nth(0)
  .click({ position: { x: 12, y: 12 } });
await calm();
await p.evaluate(() => document.activeElement?.blur?.());
await p.keyboard.press('Delete');
await calm();
ok('Delete: 고른 번호 지우기', (await st()).n === 1);
await p.keyboard.press(C + '+z');
await calm();
ok('Ctrl+Z: 되돌리기', (await st()).n === 2);
await p.keyboard.press(C + '+y');
await calm();
ok('Ctrl+Y: 다시 하기', (await st()).n === 1);
await p.click('#home');
await calm();
await p.keyboard.press('Escape');
await clear();
ok('다 되돌리면 비어 있다', (await st()).n === 0);
// 칠하기, 붓 크기, 지우개
await p.keyboard.press('2');
s = await st();
ok('2: 칠하기', s.tool === 'paint');
const b0 = s.br;
await p.keyboard.press(']');
await p.keyboard.press(']');
const b1 = (await st()).br;
await p.keyboard.press('[');
const b2 = (await st()).br;
ok('[ ]: 붓 크기', b1 > b0 && b2 < b1, [b0, b1, b2].map(v => v.toFixed(1)).join(' '));
await drag(at(L, 0.47, 0.5), at(L, 0.53, 0.52));
s = await st();
ok('칠하기: 드래그하면 번호가 생긴다', s.n === 1 && s.kinds === 'area');
await p.keyboard.type('칠');
await p.keyboard.press('Enter');
await calm();
let y0 = (await st()).yaw;
await drag(at(L, 0.05, 0.15), at(L, 0.2, 0.15));
s = await st();
ok('칠할 때 빈 곳을 드래그하면 돈다', Math.abs(s.yaw - y0) > 0.05 && s.n === 1);
await p.click('#home');
await calm();
await p.keyboard.press('3');
ok('3: 지우개', (await st()).tool === 'erase');
for (const y of [0.46, 0.49, 0.52, 0.55]) await drag(at(L, 0.43, y), at(L, 0.57, y + 0.01));
s = await st();
ok('지우개: 칠을 드래그해서 지운다', s.n === 0, s.n + '개');
await clear();
await p.keyboard.press('1');
await p.mouse.click(...eye);
await calm();
await p.keyboard.type('하나');
await p.keyboard.press('Enter');
await calm();
await p.keyboard.press('Escape');
await p.keyboard.press('3');
await p.mouse.click(...eye);
await calm();
ok('지우개: 번호를 클릭해서 지운다', (await st()).n === 0);
await clear();
await p.keyboard.press('1');
await p.click('#homeR');
await calm();
const q = await p.evaluate(() => {
  const k = __kok,
    r = k.panes.R.rect || {};
  const g = document.querySelector('#R').getBoundingClientRect();
  for (let y = g.height * 0.3; y < g.height * 0.8; y += 12)
    for (let x = 40; x < g.width - 60; x += 12) {
      const a = k.pick('R', x, y),
        c = k.pick('R', x + 24, y + 6);
      if (a && c && a.part === c.part && a.tile === c.tile) return [g.x + x, g.y + y];
    }
});
await drag(q, [q[0] + 24, q[1] + 6]);
s = await st();
ok('펼친 그림은 "찍기"에서도 드래그하면 칠해진다', s.n === 1 && s.kinds === 'area' && s.tool === 'mark', q.map(Math.round).join());
await clear();
// 숨기기
await p.keyboard.press('4');
ok('4: 숨기기', (await st()).tool === 'hide');
await p.mouse.click(...at(L, 0.5, 0.3));
await calm();
s = await st();
ok('숨기기: 클릭하면 안 보인다', s.hid > 0, s.hid + '점');
await p.screenshot({ path: out + '_숨김.png' });
await p.click('#unhide');
await calm();
ok('다시 보이게 한다', (await st()).hid === 0);
await p.keyboard.press('1');
// 보기
y0 = (await st()).yaw;
await drag(eye, [eye[0] + 90, eye[1]]);
s = await st();
ok('돌리기: 3D 모델을 드래그', Math.abs(s.yaw - y0) > 0.1 && s.n === 0);
let z = s.dist;
const m0 = [eye[0] + 40, eye[1] - 70],
  hp = await p.evaluate(([x, y]) => {
    const g = document.querySelector('#L').getBoundingClientRect();
    return __kok.pick('L', x - g.x, y - g.y)?.P;
  }, m0);
await p.mouse.move(...m0);
await p.mouse.wheel(0, -300);
await calm();
s = await st();
const mv = await p.evaluate(
  ([P, x, y]) => {
    const g = document.querySelector('#L').getBoundingClientRect(),
      q = __kok.cam.project(P);
    return Math.hypot(q[0] + g.x - x, q[1] + g.y - y);
  },
  [hp, ...m0],
);
ok('확대: 휠 (3D 모델)', s.dist < z);
ok('마우스가 있는 쪽으로 가까이 간다', mv < 12, mv.toFixed(1) + '픽셀 어긋남');
let tg = s.tg;
await drag(eye, [eye[0] + 60, eye[1] + 20], { button: 'middle' });
s = await st();
ok('밀기: 3D 모델은 휠을 누른 채', s.tg !== tg);
await p.click('#home');
await w(900);
await calm();
s = await st();
ok('처음 모습 (3D 모델)', Math.abs(s.yaw - y0) < 0.01 && Math.abs(s.dist / d0 - 1) < 0.02, (s.yaw - y0).toFixed(3));
z = s.z;
await p.mouse.move(...q);
await p.mouse.wheel(0, -300);
await calm();
s = await st();
ok('확대: 휠 (펼친 그림)', s.z > z);
let cx = s.cx;
await drag(q, [q[0] + 70, q[1] + 10], { button: 'right' });
s = await st();
ok('밀기: 펼친 그림은 오른쪽 버튼', Math.abs(s.cx - cx) > 1e-4 && s.n === 0);
await p.click('#homeR');
await w(900);
await calm();
s = await st();
ok('처음 모습 (펼친 그림)', Math.abs(s.z / z - 1) < 0.01);
const tab = p.locator('#tabs button', { hasText: '머리' }).first();
await tab.click();
await w(900);
await calm();
s = await st();
ok('부위만 보기: 이름을 누르면 그 부위만', s.page !== 'all', s.page);
await p.screenshot({ path: out + '_부위.png' });
await p.locator('#tabs button').first().click();
await w(900);
await calm();
await p.click('#turn');
await calm();
const R0 = await p.evaluate(() =>
  __kok.sheet.tiles[0].R.flat()
    .map(v => +v.toFixed(3))
    .join(),
);
await drag(q, [q[0] + 80, q[1]]);
s = await st();
const R1 = await p.evaluate(() =>
  __kok.sheet.tiles[0].R.flat()
    .map(v => +v.toFixed(3))
    .join(),
);
ok('펼친 그림 돌리기: 드래그로 돈다', s.turn && R0 !== R1 && s.n === 0);
await p.click('#homeR');
await w(900);
await calm();
await p.locator('#tabs button', { hasText: '부위 나누기' }).first().click();
await calm();
ok('부위 나누기가 열린다', (await st()).edit);
await p.keyboard.press('F1');
await w();
ok('부위를 나누다가도 도움말이 열린다', (await st()).help);
await p.keyboard.press('Escape');
await w();
ok('도움말만 닫히고 부위 나누기는 그대로', (await st()).edit && !(await st()).help);
await p.keyboard.press('Escape');
await calm();
// 끌고 있는 중에는 안 열린다
await p.keyboard.press('2');
await p.mouse.move(...eye);
await p.mouse.down();
await p.mouse.move(eye[0] + 12, eye[1] + 4, { steps: 3 });
await p.keyboard.press('F1');
await w();
const mid = (await st()).help;
await p.mouse.up();
await calm();
s = await st();
ok('칠하는 중에는 F1이 안 먹고 칠은 그대로 된다', !mid && !s.help && s.n === 1);
await p.keyboard.press('Escape');
await clear();
await p.keyboard.press('1');
// 파일
if (!desk) {
  let fc = p.waitForEvent('filechooser', { timeout: 5000 });
  await p.keyboard.press(C + '+o');
  ok('Ctrl+O: 파일 열기', !!(await fc.catch(() => 0)));
  await p.mouse.click(...eye);
  await calm();
  await p.keyboard.type('저장');
  await p.keyboard.press('Enter');
  await calm();
  let dl = p.waitForEvent('download', { timeout: 20000 }).catch(() => 0);
  await p.keyboard.press(C + '+s');
  dl = await dl;
  ok('Ctrl+S: 작업 저장', dl && /\.kok$/.test(dl.suggestedFilename()), dl && dl.suggestedFilename());
  await w(600);
} else {
  await p.mouse.click(...eye);
  await calm();
  await p.keyboard.type('저장');
  await p.keyboard.press('Enter');
  await calm();
}
await p.click('#export');
await w(1500);
const ex = await p.evaluate(() => document.querySelector('#out').innerText);
ok(
  '내보내기에 적힌 것들이 있다',
  ['전체 그림', '확대', 'AI 채팅', '사람'].every(t => ex.includes(t)),
  ex.slice(0, 160).replace(/\n+/g, ' | '),
);
await p.keyboard.press('F1');
await w();
ok('내보내기가 열려 있으면 도움말이 겹치지 않는다', (await st()).dlg === 1 && !(await st()).help);
await p.keyboard.press('Escape');
await w();
// 텍스처가 있는 모델: 도면과 도움말을 연 채 파일 놓기
if (process.argv[3]) {
  const f = process.argv[3],
    data = fs.readFileSync(f).toString('base64');
  await p.keyboard.press('F1');
  await w();
  await p.evaluate(
    ({ data, n }) => {
      const u = Uint8Array.from(atob(data), c => c.charCodeAt(0)),
        dt = new DataTransfer();
      dt.items.add(new File([u], n));
      const o = { dataTransfer: dt, bubbles: true, cancelable: true };
      const t = document.querySelector('#help');
      t.dispatchEvent(new DragEvent('dragenter', o));
      t.dispatchEvent(new DragEvent('drop', o));
    },
    { data, n: '질감.glb' },
  );
  await w(500);
  ok('도움말을 연 채 파일을 놓으면 닫히고 열린다', !(await st()).help);
  const m = p.locator('#msg button').last();
  if (await p.evaluate(() => document.querySelector('#msg').open)) {
    console.log('물음:', await p.evaluate(() => document.querySelector('#msg').innerText.replace(/\n+/g, ' | ')));
    await m.click();
  }
  await p.waitForFunction(() => __kok.S.name === '질감.glb' && !__kok.S.busy, null, { timeout: 90000 });
  await calm();
  const uv = p.locator('#tabs button', { hasText: 'UV 도면' }).first();
  ok('UV 도면 단추가 나온다', await uv.count());
  await uv.click();
  await w(900);
  await calm();
  const u = await p.evaluate(() => {
    const g = document.querySelector('#R').getBoundingClientRect();
    for (let y = g.height * 0.3; y < g.height * 0.8; y += 9)
      for (let x = 40; x < g.width - 60; x += 9) if (__kok.pick('R', x, y)) return [g.x + x, g.y + y];
  });
  await p.mouse.click(...u);
  await calm();
  s = await st();
  ok('UV 도면: 텍스처 위에 찍는다', s.n === 1 && s.page === 'uv');
  await p.screenshot({ path: out + '_도면.png' });
}
const e = logs.filter(l => !/ReadPixels|GPU stall|swiftshader|fallback/i.test(l));
ok('에러 0개', !e.length, e.slice(0, 3).join(' / '));
console.log(bad ? '안 된 것 ' + bad + '가지' : '모두 됨');
await b.close();
