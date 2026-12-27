// 명령으로 켰을 때: 이 HTML 안에 든 엔진을 꺼내 돌린다
if (typeof process === 'undefined' || !process.versions || !process.versions.node) throw new Error('node only');
if (parseInt(process.versions.node, 10) < 18) {
  console.error('Node 18 이상이 있어야 해요. 지금은 ' + process.version + '이에요.');
  process.exit(1);
}
const oops = e => {
  const s = String((e && e.stack) || e)
    .split('\n')
    .map(l => l.slice(0, 200));
  console.error('도구 안에서 에러가 났어요. 3D 콕의 문제이니 사용자에게 그대로 알려 주세요.\n' + s.slice(0, 6).join('\n'));
  process.exit(1);
};
process.on('uncaughtException', oops);
process.on('unhandledRejection', oops);
const fs = require('fs'),
  path = require('path'),
  me = __filename,
  args = process.argv.slice(2);
const big = args.some(a => {
  try {
    return fs.statSync(a).size > 3e7;
  } catch (e) {
    return false;
  }
});
if (big && !process.env.KOK_BIG) {
  // 큰 모델은 메모리를 넉넉히 잡고 다시 켠다
  const r = require('child_process').spawnSync(process.execPath, ['--max-old-space-size=8192', me, ...args], {
    stdio: 'inherit',
    env: { ...process.env, KOK_BIG: '1' },
  });
  process.exit(r.status === null ? 1 : r.status);
}
const all = fs.readFileSync(me, 'utf8'),
  cut = (a, b) => {
    const i = all.lastIndexOf(a);
    return i < 0 ? '' : all.slice(i + a.length, all.indexOf(b, i + a.length));
  };
const work = cut('<script id="kok-work">', '</scr' + 'ipt>'),
  code = cut('<script type="text/plain" id="kok-node">', '</scr' + 'ipt>'),
  shown = path.relative(process.cwd(), me) || me,
  name = shown.length < me.length ? shown : me;
const m = { exports: {} };
new Function('module', 'exports', 'require', code.split('@@/').join('/'))(m, m.exports, require);
m.exports
  .main(args, {
    work,
    me: 'node ' + (/[\s"'()&;]/.test(name) ? '"' + name + '"' : name),
    usage: all.slice(all.indexOf('/*') + 2, all.indexOf('*/')).trim(),
  })
  .catch(oops);
