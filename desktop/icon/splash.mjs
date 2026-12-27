// 설치 없이 쓰는 파일이 풀리는 동안 보일 그림
import fs from 'fs';
import { execFileSync } from 'child_process';
import { chromium } from 'playwright';
const html = fs.readFileSync('app.html', 'utf8'),
  font = html.match(/@font-face\{[^}]*\}/g).join(''),
  b = await chromium.launch(),
  p = await b.newPage({ viewport: { width: 560, height: 330 } });
await p.setContent(
  '<style>' +
    font +
    '*{margin:0}body{width:560px;height:330px;box-sizing:border-box;border:1px solid #c3cad6;background:#fff;color:#1b2130;font:500 15px P,sans-serif;display:grid;place-content:center;justify-items:center;gap:4px}svg{width:148px;height:148px}b{font-size:28px;font-weight:700;margin-top:6px}span{color:#5d6678}</style>' +
    fs.readFileSync('icon/icon.svg', 'utf8') +
    '<b>3D 콕</b><span>여는 중이에요 · Opening, please wait</span>',
);
await p.evaluate(() => document.fonts.ready);
await p.screenshot({ path: 'icon/splash.png' });
await b.close();
execFileSync('convert', ['icon/splash.png', '-alpha', 'off', '-type', 'TrueColor', 'BMP3:build/splash.bmp']);
