// SVG를 크기마다 새로 그려 .ico로 묶는다
import fs from 'fs';
import { chromium } from 'playwright';
const b = await chromium.launch(),
  p = await b.newPage();
const draw = async (svg, n) => {
  await p.setViewportSize({ width: n, height: n });
  await p.setContent('<style>*{margin:0}svg{display:block;width:' + n + 'px;height:' + n + 'px}</style>' + fs.readFileSync(svg, 'utf8'));
  return p.screenshot({ omitBackground: true });
};
const ico = l => {
  const h = Buffer.alloc(6 + 16 * l.length);
  h.writeUInt16LE(1, 2);
  h.writeUInt16LE(l.length, 4);
  let at = h.length;
  l.forEach(([n, d], i) => {
    const o = 6 + 16 * i;
    h[o] = h[o + 1] = n & 255;
    h.writeUInt16LE(1, o + 4);
    h.writeUInt16LE(32, o + 6);
    h.writeUInt32LE(d.length, o + 8);
    h.writeUInt32LE(at, o + 12);
    at += d.length;
  });
  return Buffer.concat([h, ...l.map(x => x[1])]);
};
for (const [name, big, small] of [
  ['icon', 'icon/icon.svg', 'icon/small.svg'],
  ['kok', 'icon/file.svg', 'icon/file.svg'],
]) {
  const l = [];
  for (const n of [16, 20, 24, 32, 40, 48, 64, 128, 256]) l.push([n, await draw(n <= 40 ? small : big, n)]);
  fs.writeFileSync('build/' + name + '.ico', ico(l));
  for (const [n, d] of l) fs.writeFileSync('icon/out_' + name + n + '.png', d);
}
fs.writeFileSync('build/icon.png', await draw('icon/icon.svg', 512));
await b.close();
