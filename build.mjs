// 소스를 모아 HTML 파일 하나(index.html)로 만든다: npm install 뒤 npm run build
import esbuild from 'esbuild';
import fs from 'fs';
const dev = process.argv.includes('--dev'),
  o = {
    bundle: true,
    write: false,
    minify: !dev,
    target: 'chrome100',
    loader: { '.wasm': 'binary', '.glb': 'binary' },
    define: { 'process.env.NODE_ENV': '"production"' },
  };
const node = {
  name: 'node',
  setup(b) {
    b.onResolve({ filter: /^(node:)?(fs|path|crypto)$/ }, a => ({ path: a.path, namespace: 'empty' }));
    b.onLoad({ filter: /.*/, namespace: 'empty' }, () => ({ contents: 'module.exports={}' }));
  },
};
const w = await esbuild.build({ ...o, entryPoints: ['src/worker.js'], format: 'iife', plugins: [node] });
const a = await esbuild.build({ ...o, entryPoints: ['src/app.js'], format: 'iife', plugins: [node] });
const c = await esbuild.build({
  bundle: true,
  write: false,
  minify: !dev,
  legalComments: 'none',
  platform: 'node',
  target: 'node18',
  format: 'cjs',
  charset: 'utf8',
  entryPoints: ['src/claude/cli.js'],
}); // 클로드가 명령으로 쓰는 엔진
const l = await esbuild.build({
  write: false,
  minify: !dev,
  legalComments: 'none',
  platform: 'node',
  target: 'node18',
  charset: 'utf8',
  entryPoints: ['src/claude/launch.js'],
});
const f = n =>
  'data:font/woff2;base64,' +
  fs.readFileSync('node_modules/pretendard/dist/web/static/woff2-subset/Pretendard-' + n + '.subset.woff2').toString('base64');
const css = (
  await esbuild.transform(fs.readFileSync('src/style.css', 'utf8'), { loader: 'css', minify: true, charset: 'utf8', target: 'chrome100' })
).code
  .replace('FONT_MEDIUM', f('Medium'))
  .replace('FONT_BOLD', f('Bold'));
const html = fs
  .readFileSync('src/index.html', 'utf8')
  .replace('/*CSS*/', () => css)
  .replace('/*LICENSES*/', () =>
    [
      'Pretendard (글꼴, 일부 글자만 담음)|pretendard',
      'Draco (압축된 모델 읽기)|draco',
      'meshoptimizer (압축된 모델 읽기)|meshoptimizer',
      'jpeg-js (명령으로 쓸 때 JPEG 읽기)|jpegjs',
    ]
      .map(x => {
        const [t, n] = x.split('|');
        return '===== ' + t + ' =====\n' + fs.readFileSync('licenses/' + n + '-LICENSE.txt', 'utf8').trim();
      })
      .join('\n\n')
      .replace(/<\/script/gi, ''),
  )
  .replace('/*WORK*/', () => 'window.kokWork = function (scope) {\n' + w.outputFiles[0].text.replace(/<\/script/gi, '<\\/script') + '\n};') // 일꾼에서도, 화면 쪽에서도 돌리는 계산
  .replace('/*NODE*/', () => c.outputFiles[0].text.replace(/<\/script/gi, '<\\/script').replace(/\*\//g, '*@@/')) // 주석 끝 표시는 켤 때 되돌린다
  .replace('/*JS*/', () => a.outputFiles[0].text.replace(/<\/script/gi, '<\\/script'));
// 맨 앞에는 사용법과 켜는 코드를 둔다. 브라우저에는 주석 하나로, Node에는 프로그램으로 보인다
const usage = fs.readFileSync('src/claude/usage.txt', 'utf8').trim(),
  run = l.outputFiles[0].text.trim(),
  body = html;
if (body.includes('*/')) throw new Error('본문에 주석 끝 표시가 있어요: ' + body.slice(body.indexOf('*/') - 80, body.indexOf('*/') + 2));
for (const [n, t] of [
  ['사용법', usage],
  ['켜는 코드', run],
])
  if (/--!?>/.test(t) || (n === '사용법' && t.includes('*/'))) throw new Error(n + '에 쓸 수 없는 글자가 있어요');
const out =
  '<!-- 3D 콕: 3D 모델(GLB)에서 고칠 곳을 번호로 짚는 도구. AI도 명령으로 쓸 수 있어요 (AI agents: read the first 60 lines, then run it with node)\n/*\n' +
  usage +
  '\n*/\n' +
  run +
  '\n/* 여기부터 브라우저가 읽는 화면\n-->\n' +
  body.trim() +
  '\n<!-- */ -->\n';
fs.writeFileSync('index.html', out);
console.log('index.html', (Buffer.byteLength(out) / 1048576).toFixed(2) + 'MB');
