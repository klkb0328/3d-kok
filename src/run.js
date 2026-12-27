// 무거운 계산 돌리기. 일꾼(Worker)을 먼저 쓰고, 창이 일꾼을 막아 두었으면 화면 쪽에서 잠깐씩 쉬어 가며 한다
const code = window.kokWork,
  src = () => '(' + code.toString() + ')(self);';
const urls = [
  () => {
    const u = URL.createObjectURL(new Blob([src()], { type: 'text/javascript' }));
    return u.startsWith('blob:') ? u : null;
  }, // 주소를 바꿔치기하는 창이면 건너뛴다
  () => 'data:text/javascript;charset=utf-8,' + encodeURIComponent(src()),
];
const tiny = "data:text/javascript,postMessage({type:'ready'})"; // data 일꾼이 되는 창인지 작은 것으로 먼저 본다
export const how = {
  i: 0,
  get name() {
    return ['blob', 'data', 'page'][this.i];
  },
}; // 한 번 막힌 길은 다시 가지 않는다
let worker = null,
  drop = null;
export const quit = () => {
  if (worker && drop) {
    worker.terminate();
    worker = null;
    drop(null);
  }
}; // 그만두기. 결과로 null을 준다

function hire(make) {
  // 켜지면 일꾼, 막혀 있으면 null
  return new Promise(ok => {
    let w = null,
      t = 0;
    const end = v => {
      clearTimeout(t);
      if (!v && w) w.terminate();
      ok(v);
    };
    try {
      const u = make();
      if (!u) return ok(null);
      w = new Worker(u);
      if (u.startsWith('blob:')) w.addEventListener('message', () => URL.revokeObjectURL(u), { once: true });
    } catch (e) {
      return ok(null);
    }
    t = setTimeout(() => end(null), 8000);
    w.onerror = e => {
      e.preventDefault();
      end(null);
    };
    w.onmessage = e => {
      if (e.data.type === 'ready') end(w);
    };
  });
}
const rest = () =>
  new Promise(ok => {
    let d = false;
    const go = () => {
      if (!d) {
        d = true;
        setTimeout(ok, 0);
      }
    };
    requestAnimationFrame(go);
    setTimeout(go, 80);
  });

export async function analyze(bytes, onProgress) {
  if (worker) {
    worker.terminate();
    worker = null;
  }
  let w = null;
  while (how.i < urls.length) {
    if (how.i === 1) {
      const t = await hire(() => tiny);
      if (!t) {
        how.i++;
        break;
      }
      t.terminate();
    }
    if ((w = await hire(urls[how.i]))) break;
    how.i++;
  }
  const buf = bytes.slice(0);
  return new Promise((ok, no) => {
    drop = ok;
    const bad = (m, detail) =>
      no(
        Object.assign(new Error(m || '이 파일을 읽지 못했어요. 3D 프로그램에서 glTF 2.0(.glb)로 다시 내보낸 뒤 넣어 주세요.'), { detail }),
      );
    const got = d => {
      if (d.type === 'progress') onProgress(d.text, d.p);
      else if (d.type === 'error') bad(d.message, d.detail);
      else if (d.type === 'done') {
        if (w) {
          w.terminate();
          worker = null;
        }
        ok(d);
      }
    };
    if (w) {
      worker = w;
      w.onmessage = e => got(e.data);
      w.onerror = e => bad('', e.message);
      w.postMessage({ buf }, [buf]);
    } else {
      const scope = { postMessage: got, rest };
      code(scope);
      scope.onmessage({ data: { buf } });
    }
  });
}
