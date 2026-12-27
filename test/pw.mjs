// 시험에 쓸 창을 띄운다. 기본은 크로미움에서 index.html을 두 번 눌러 연 것처럼, KOK_ENV=desk면 윈도우 프로그램(일렉트론)으로
import { chromium, _electron } from 'playwright';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { basename } from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
export const ENV = process.env.KOK_ENV || 'file',
  LOC = process.env.KOK_LANG || 'ko-KR', // 화면 말. 영어로 볼 때는 KOK_LANG=en-US
  UTF = { LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' }, // 한글 파일 이름을 받을 때 깨지지 않게
  ROOT = fileURLToPath(new URL('..', import.meta.url));
export async function boot({ w = 1600, h = 900 } = {}) {
  const logs = [],
    watch = p => {
      p.on('console', m => {
        if (m.type() === 'error' || m.type() === 'warning') logs.push(m.type() + ': ' + m.text());
      });
      p.on('pageerror', e => logs.push('PAGEERROR ' + e.stack));
    };
  if (ENV === 'desk') {
    const a = await _electron.launch({
        executablePath: createRequire(ROOT + 'desktop/')('electron'),
        args: [ROOT + 'desktop', '--no-sandbox', '--lang=' + LOC, '--use-angle=swiftshader', '--ignore-gpu-blocklist'],
        env: { ...process.env, ...UTF, XDG_CONFIG_HOME: fs.mkdtempSync(os.tmpdir() + '/kok-') },
      }),
      p = await a.firstWindow();
    watch(p);
    await a.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [w, h]);
    return { b: { close: () => a.evaluate(({ app }) => app.exit(0)).catch(() => {}) }, p, logs };
  }
  const b = await chromium.launch({
      executablePath: process.env.KOK_CHROME || undefined, // 비워 두면 npx playwright install chromium으로 받은 것을 쓴다
      env: { ...process.env, ...UTF },
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'],
    }),
    ctx = await b.newContext({ viewport: { width: w, height: h }, acceptDownloads: true, locale: LOC }),
    p = await ctx.newPage();
  watch(p);
  await p.goto(new URL('../index.html', import.meta.url).href);
  return { b, ctx, p, logs };
}
export const idle = async (p, t = 45000) => {
  await p.waitForFunction(
    () =>
      document.querySelector('dialog[open]') ||
      (window.__kok && __kok.md && !__kok.S.busy && __kok.panes.L.t.hasID && !__kok.panes.L.geom && !__kok.panes.R.geom),
    null,
    { timeout: t },
  );
  const d = await p.evaluate(() => document.querySelector('dialog[open]')?.innerText);
  if (d) throw new Error('DIALOG ' + d);
};

// 파일을 넣고 다 열릴 때까지
export async function load(p, f) {
  await idle(p);
  await p.setInputFiles('#file', f);
  const n = basename(f);
  await p.waitForFunction(
    n => document.querySelector('#msg').open || (!__kok.S.busy && (__kok.S.name === n || (n.endsWith('.kok') && !__kok.S.sample))),
    n,
    { timeout: 60000 },
  );
  await idle(p);
}
