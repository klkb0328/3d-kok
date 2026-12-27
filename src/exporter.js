// 내보내기: 번호 그림, 확대 그림, 텍스처 자리 흑백 그림, 자리 정보, AI 채팅용 글
import {
  Camera,
  Sheet,
  layoutAll,
  FACES,
  dot,
  sub,
  add,
  mul,
  norm,
  cross,
  len,
  clamp,
  spotNames,
  nameLine,
  safe,
  texTargets,
} from './view.js';
import { unturn, describe, dirsFor, manyThings } from './place.js';
import { drawPin, headAt, colorOf, placeName, fan, hitAtVertex } from './app.js';
import { cutMap, cutRect, ownAt } from './holes.js';
import { give } from './store.js';
import { framed, GET, asDataURL, desk } from './env.js';
import { zip, enc } from './zip.js';
import { both, tr, partName, placeWords, sideWords, spotWords, memoWords } from './lang.js';

const C = window.CONFIG,
  F = 'P, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif',
  $ = s => document.querySelector(s);
const el = (t, c, x) => {
  const e = document.createElement(t);
  if (c) e.className = c;
  if (x !== undefined) e.textContent = x;
  return e;
};
const cv = (w, h) => {
  const c = document.createElement('canvas');
  c.width = Math.round(w);
  c.height = Math.round(h);
  return c;
};
const BG = [0.925, 0.937, 0.957, 1],
  DIM = [0.745, 0.776, 0.827, 1],
  rgb = a => `rgb(${a.slice(0, 3).map(v => Math.round(v * 255))})`;
const nap = () => new Promise(r => setTimeout(r, 0));
const png = c => new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('png'))), 'image/png'));

const names = () => ({
  all: both('1_전체_그림.png', '1_overview.png'),
  text: both('2_AI_채팅에_붙일_글.txt', '2_text_for_AI_chat.txt'),
  human: both('3_사람에게_보낼_글.txt', '3_text_for_people.txt'),
  zoom: both('4_번호별_확대/', '4_closeups/'),
  tex: both('5_텍스처_자리/', '5_texture_marks/'),
  json: both('6_자리_정보.json', '6_positions.json'),
}); // 창의 차례와 같은 번호
let NAME; // 창을 열 때 그때의 말로 정한다
let run = 0;
export async function openExport(X) {
  const { S, M, md, R } = X,
    d = $('#out'),
    my = ++run,
    live = () => my === run && d.open,
    base = tr(safe(S.name.replace(/\.glb$/i, ''))),
    its = S.items,
    N = its.length;
  NAME = names();
  let outside = false;
  const away = e => {
    const r = d.getBoundingClientRect();
    return e.target === d && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
  };
  d.onpointerdown = e => {
    outside = away(e);
  };
  d.onclick = e => {
    if (outside && away(e)) d.close();
  }; // 창 바깥의 어두운 곳을 누르면 닫는다
  d.textContent = '';
  if (!N) {
    d.className = 'none';
    d.append(
      el('h3', '', both('아직 찍은 곳이 없어요', 'Nothing is marked yet')),
      el(
        'p',
        '',
        both(
          '이상한 곳을 클릭해서 번호를 찍거나, 드래그해서 칠한 다음 내보내세요.',
          'Click what looks wrong to pin a number, or drag to paint it, then export.',
        ),
      ),
    );
    const b = el('button', 'btn dark', both('확인', 'OK'));
    b.onclick = () => d.close();
    d.append(b);
    d.showModal();
    return;
  }
  d.className = '';
  const files = [],
    T = { shot: {}, id: {} };
  const head = el('div', 'head');
  head.append(el('h3', '', both('내보내기', 'Export')));
  const x = el('button', 'btn x', both('닫기', 'Close'));
  x.onclick = () => d.close();
  head.append(x);
  const nav = el('div', 'nav'),
    view = el('div', 'view'),
    foot = el('div', 'go'),
    all = el('button', 'btn big', desk ? both('모두 저장', 'Save all') : both('모두 받기', 'Download all')),
    st = el('small', '', '');
  const pg = el('progress');
  all.disabled = true;
  pg.max = N + 2;
  pg.value = 0;
  foot.append(pg, all, st);
  st.textContent = both('그림을 그리는 중이에요', 'Rendering the pictures');
  const left = el('div', 'left');
  left.append(nav, foot);
  d.append(head, left, view);
  d.showModal();
  let edit = null; // 각도를 고치는 중인 확대 그림
  d.onclose = () => {
    const l = edit && edit.lost();
    if (l && X.toast) X.toast(l);
    run++;
    R.dropOcc();
    for (const k of ['shot', 'id', 'tex', 'cut']) if (T[k] && T[k].fb) R.freeTarget(T[k]);
  };
  d.oncancel = e => {
    if (edit) {
      e.preventDefault();
      edit.cancel();
    }
  };
  const tabs = {};
  let cur = null;
  const addTab = (id, name, sub) => {
    const b = el('button');
    b.append(el('b', '', name), el('small', '', sub));
    b.onclick = () => open(id);
    nav.append(b);
    return (tabs[id] = { b, imgs: [], text: null, note: '', sub: b.lastChild });
  };
  function open(id) {
    const left = edit && edit.leave();
    cur = id;
    const t = tabs[id];
    for (const k in tabs) tabs[k].b.classList.toggle('on', k === id);
    view.textContent = '';
    const bar = el('div', 'bar');
    if (t.text != null) {
      const c = el('button', 'btn dark', both('글 복사', 'Copy text'));
      c.onclick = () =>
        copyText(
          t.text,
          id === 'human'
            ? both('글을 복사했어요. 메신저나 메일에 붙여 넣으세요.', 'Copied. Paste it into a message or an email.')
            : both('글을 복사했어요. AI 채팅에 붙여 넣으세요.', 'Copied. Paste it into your AI chat.'),
        );
      bar.append(c);
    } else if (id === 'all' && t.imgs[0]) {
      const c = el('button', 'btn dark', both('그림 복사', 'Copy picture'));
      c.onclick = () => copyImage(t.imgs[0].blob);
      bar.append(c);
    }
    if (t.note) bar.append(el('p', '', t.note));
    if (bar.childNodes.length) view.append(bar);
    if (t.text != null) view.append(el('pre', '', t.text));
    for (const im of t.imgs) view.append(figure(id, im));
    if (!t.imgs.length && t.text == null && !t.done && !t.note) view.append(el('p', 'wait', both('그리는 중이에요.', 'Rendering…')));
    view.scrollTop = 0;
    if (left) {
      const m = el('p', 'left2', left.t);
      if (left.use) {
        const u = el('button', 'btn', both('바꾼 각도로 쓰기', 'Use the new angle'));
        u.onclick = async () => {
          u.remove();
          m.textContent = both(left.n + '번 확대 그림에 바꾼 각도를 넣었어요.', 'The new angle is now used in close-up #' + left.n + '.');
          await left.use();
        };
        m.append(u);
      }
      view.prepend(m);
    }
  }
  function figure(id, im) {
    const f = el('figure', id === 'zoom' ? 'fit' : ''),
      g = el('img', id === 'tex' && !im.big ? 'px' : '');
    g.src = im.url;
    g.alt = im.cap || (im.n ? both(im.n + '번 확대 그림', 'Close-up of #' + im.n) : both('전체 그림', 'Overview'));
    if (id === 'all') {
      f.append(g);
      return f;
    }
    const row = el('div', 'row'),
      c = el('button', 'btn dark', both('그림 복사', 'Copy picture'));
    c.onclick = () => copyImage(im.blob, row);
    row.append(c);
    if (im.n) {
      const e = el('button', 'btn', both('각도와 크기 바꾸기', 'Change angle and size'));
      e.onclick = () => adjust(im, f, g, row);
      row.append(e);
      if (its[im.n - 1].view) {
        const o = el('button', 'btn', both('처음 각도로', 'Back to first angle'));
        o.onclick = async () => {
          its[im.n - 1].view = null;
          X.touch();
          await redraw(im, f);
        };
        row.append(o);
      }
    }
    if (im.cap) row.append(el('figcaption', '', im.cap));
    f.append(row, g);
    return f;
  }
  // 확대 그림을 다시 그려 받을 파일과 화면을 함께 바꾼다
  async function redraw(im, f, said) {
    const n = im.n,
      c = await closeup(X, T, its[n - 1], info[n - 1]),
      b = await png(c);
    if (!live()) return;
    im.blob = b;
    im.url = await asDataURL(b);
    files.find(q => q.name === info[n - 1].closeup).blob = b;
    if (!live()) return;
    if (!f.isConnected) {
      if (cur === 'zoom' && !edit) {
        const m = view.querySelector('.left2'),
          y = view.scrollTop;
        open('zoom');
        if (m) view.prepend(m);
        view.scrollTop = y;
      }
      return;
    }
    const g = figure('zoom', im);
    f.replaceWith(g);
    if (said) say(said, g.querySelector('.row'));
  }
  function adjust(im, f, img, row) {
    // 그림 위에서 바로 돌리고 키운다
    if (edit) edit.leave();
    const it = its[im.n - 1],
      inf = info[im.n - 1],
      fr = frameOf(X, it, inf),
      D = M.bb.diag,
      v = { ...inf.eye, off: [...(inf.eye.off || [0, 0, 0])] },
      was = JSON.stringify(v),
      c = cv(img.naturalWidth, img.naturalHeight),
      g = c.getContext('2d'),
      Y = inf.top,
      hid = (v.hide && hidesOf(it, md)[0]) || null;
    g.drawImage(img, 0, 0);
    c.className = 'live';
    img.replaceWith(c);
    f.classList.add('on');
    const ok = el('button', 'btn dark', both('이대로 쓰기', 'Use this')),
      no = el('button', 'btn', both('취소', 'Cancel')),
      hint = el('span', 'how');
    for (const [a, b] of [
      [both('드래그', 'Drag'), both('돌리기', 'rotate')],
      [both('휠', 'Wheel'), both('확대', 'zoom')],
      [both('오른쪽 버튼', 'Right-drag'), both('끌어서 밀기', 'pan')],
    ]) {
      const s = el('span');
      s.append(el('b', '', a), ' ' + b);
      hint.append(s);
    }
    row.textContent = '';
    const warn = el('b', 'warn', both('이 각도에서는 그 자리가 가려져요', 'The spot is hidden from this angle'));
    warn.hidden = true;
    row.append(ok, no, hint, warn);
    let fast = true,
      wait = 0,
      raf = 0,
      slow = false;
    const paint = () => {
      raf = 0;
      if (!live() || !edit) return;
      if (!fast) {
        const a = it.view,
          b = inf.eye;
        it.view = v;
        closeup(X, T, it, inf).then(o => {
          if (edit) g.drawImage(o, 0, 0);
        });
        it.view = a;
        inf.eye = b;
        return;
      }
      const t0 = performance.now(),
        cam = zoomCam(M, fr, v);
      md.withHide(hid, () => {
        const s = zoomShot(X, T, cam, it, !!hid, { q: slow ? 0.5 : 1, lod: slow, alone: v.alone });
        g.imageSmoothingQuality = 'high';
        g.drawImage(s.c, ZC, Y, ZW - ZC, ZH);
        if (it.kind === 'point') {
          const p = cam.project(it.P);
          const no = !sees(md, it, cam, v.alone);
          warn.hidden = !no;
          target(g, it, ZC + p[0], Y + p[1], no);
        }
      });
      g.fillStyle = '#fff';
      g.fillRect(ZC - 2, Y, 4, ZH);
      if (performance.now() - t0 > 60) slow = true;
    };
    const move = () => {
      // 번호가 그림 밖으로 나가지 않게
      const cam = zoomCam(M, fr, v),
        p = cam.project(it.P),
        dx = p[0] - clamp(p[0], 70, ZW - ZC - 70),
        dy = p[1] - clamp(p[1], 70, ZH - 70),
        u = cam.px(it.P) / D;
      if (dx || dy) v.off = add(add(v.off, cam.R[0], dx * u), cam.R[1], -dy * u);
      fast = true;
      if (!raf) raf = requestAnimationFrame(paint);
      clearTimeout(wait);
      wait = setTimeout(() => {
        fast = false;
        if (!raf) raf = requestAnimationFrame(paint);
      }, 220);
    };
    let dr = null;
    c.oncontextmenu = e => e.preventDefault();
    c.onpointerdown = e => {
      c.setPointerCapture(e.pointerId);
      dr = [e.clientX, e.clientY, e.button || e.shiftKey ? 1 : 0];
    };
    c.onpointerup = c.onpointercancel = () => {
      dr = null;
    };
    c.onpointermove = e => {
      if (!dr) return;
      const k = c.width / c.getBoundingClientRect().width,
        dx = e.clientX - dr[0],
        dy = e.clientY - dr[1];
      dr[0] = e.clientX;
      dr[1] = e.clientY;
      if (dr[2]) {
        const cam = zoomCam(M, fr, v),
          u = (cam.px(it.P) * k) / D;
        v.off = add(add(v.off, cam.R[0], -dx * u), cam.R[1], dy * u);
      } else {
        v.yaw -= dx * 0.0085;
        v.pitch = clamp(v.pitch + dy * 0.0085, -1.5, 1.5);
      }
      move();
    };
    c.addEventListener(
      'wheel',
      e => {
        e.preventDefault();
        v.f = clamp(v.f * Math.exp(clamp(e.deltaY * (e.deltaMode ? 30 : 1), -240, 240) * 0.0016), 0.008, 1.3);
        move();
      },
      { passive: false },
    );
    const end = async (take, why) => {
        clearTimeout(wait);
        cancelAnimationFrame(raf);
        edit = null;
        const ch = take && JSON.stringify(v) !== was;
        if (ch) {
          it.view = v;
          X.touch();
        }
        if (!live()) return;
        if (ch) await redraw(im, f, both('이 각도로 바꿨어요.', 'Changed to this angle.'));
        else {
          const g = figure('zoom', im);
          f.replaceWith(g);
          if (why && g.isConnected) say(why, g.querySelector('.row'));
        }
      },
      lost = () =>
        JSON.stringify(v) !== was
          ? both(im.n + '번에서 바꾸던 각도는 쓰지 않았어요.', 'The angle you were changing for #' + im.n + ' was not used.')
          : '';
    // "이대로 쓰기"를 눌러야만 바뀐다. 안 누르고 떠나면 버리되, 그렇다고 알려 주고 되살릴 단추를 준다
    edit = {
      lost,
      leave: () => {
        const t = lost(),
          bad = !warn.hidden;
        end(false);
        return (
          t && {
            t,
            n: im.n,
            use: bad
              ? null
              : async () => {
                  it.view = v;
                  X.touch();
                  await redraw(im, f);
                },
          }
        );
      },
      done: () => end(false, lost()),
      cancel: () => end(false),
    };
    ok.onclick = () => end(true);
    no.onclick = () => end(false);
    f.scrollIntoView({ block: 'nearest' });
  }
  let info = [];
  const put = async (id, name, blob, cap, o = {}) => {
    files.push({ name, blob });
    const im = { url: await asDataURL(blob), cap, blob, n: o.n, big: o.first },
      l = tabs[id].imgs;
    if (o.first) l.unshift(im);
    else l.push(im);
    if (cur !== id || !live()) return;
    const w = view.querySelector('.wait');
    if (w) w.remove();
    if (id === 'all') return open(id);
    const f = figure(id, im),
      a = view.querySelector('figure');
    if (o.first && a) a.before(f);
    else view.append(f);
  };
  const areas = its.filter(i => i.kind === 'area'),
    empty = its.map((i, n) => (i.memo.trim() ? 0 : n + 1)).filter(Boolean);
  const hasUV = M.uvInfo.has;
  addTab('all', both('전체 그림', 'Overview'), both('번호가 찍힌 그림 1장', '1 picture with all the numbers'));
  addTab('text', both('AI 채팅에 붙일 글', 'Text for AI chat'), both('전체 그림과 함께 붙이기', 'Paste it with the overview'));
  addTab(
    'human',
    both('사람에게 보낼 글', 'Text for people'),
    both('동료나 외주에게 보낼 짧은 글', 'A short note for a teammate or contractor'),
  );
  addTab(
    'zoom',
    both('번호별 확대', 'Close-ups'),
    both('번호마다 가까이 본 그림 ' + N + '장', N + (N === 1 ? ' picture' : ' pictures') + ', one per number'),
  );
  const tx = addTab(
    'tex',
    both('텍스처 자리', 'Texture marks'),
    !hasUV
      ? both('이 모델에는 없음', 'None for this model')
      : both('텍스처 어디를 고칠지 보여 주는 그림', 'Pictures that show where to fix the texture'),
  );
  addTab('json', both('자리 정보', 'Positions'), both('프로그램이 읽는 좌표 (JSON)', 'Coordinates for programs (JSON)'));
  open('all');
  try {
    // 글과 자리 정보
    info = its.map((it, n) => worded(S, it, describe(X, it, n + 1)));
    const texs = texTargets(M),
      noTex = !M.uvInfo.has;
    if (texs.length > 1)
      for (const o of info) {
        const t = texs.find(q => q.mats.has(o.src.prim.material));
        o.texName = t ? t.name : '';
      }
    // 같은 텍스처 자리를 다른 면도 함께 쓰는 번호
    if (!noTex) {
      const q = [],
        own = [];
      its.forEach((it, i) => {
        if (it.kind === 'point') {
          if (info[i].uv) {
            q.push({ f: it.face, P: it.P, uv: info[i].uv });
            own.push(i);
          }
          return;
        }
        const F = [];
        for (let f = 0; f < M.nF; f++) {
          let c = 0;
          for (let k = 0; k < 3; k++) {
            const w = M.wmap[M.tri[f * 3 + k]];
            if (md.slot[w] === it.slot && md.wt[w] > 127) c++;
          }
          if (c === 3 && md.hasUV(f)) F.push(f);
        }
        info[i].nq = 0;
        const st = Math.max(1, Math.floor(F.length / 60));
        for (let j = 0; j < F.length; j += st) {
          const f = F[j],
            h = { face: f, bary: [1 / 3, 1 / 3, 1 / 3] },
            c = md.corners(f);
          q.push({ f, P: [0, 1, 2].map(z => (c[0][z] + c[1][z] + c[2][z]) / 3), uv: md.uvAt(h), slot: it.slot });
          own.push(i);
          info[i].nq++;
        }
      });
      md.shared(q).forEach((n, j) => {
        const o = info[own[j]];
        if (its[own[j]].kind === 'point') o.share = n;
        else if (n) o.shareN = (o.shareN || 0) + 1;
      });
      info.forEach((o, i) => {
        if (its[i].kind === 'area' && o.shareN > o.nq * 0.08) o.share = o.shareN / o.nq;
      });
      await nap();
      if (!live()) return;
    }
    const sharedArea = info.filter((o, i) => o.share && its[i].kind === 'area').map(o => o.n);
    // 전체 그림
    const o = await overall(X, T, info);
    if (!live()) return;
    pg.value = 1;
    await put('all', NAME.all, await png(o), '');
    await nap();
    // 텍스처 자리
    let noFace = false,
      raws = 0;
    X.raws = [];
    const masks = [],
      marked = [];
    if (noTex)
      tx.note = both(
        '이 모델에는 텍스처 자리(UV) 정보가 없어서 흑백 그림을 만들 수 없어요. 텍스처가 입혀진 GLB를 넣으면 나와요.',
        'This model has no texture coordinates (UV), so masks cannot be made. Use a GLB with a texture to get them.',
      );
    else {
      const sheets = new Map(),
        sheet = t => {
          let q = sheets.get(t);
          if (!q) sheets.set(t, (q = new TexSheet(X, t)));
          return q;
        };
      info.forEach((o, i) => {
        const t = its[i].kind === 'point' && o.uv && texs.find(q => q.mats.has(o.src.prim.material));
        if (t) sheet(t).point(its[i], o.uv);
      });
      const notes = [
        !areas.length
          ? ''
          : M.uvInfo.img
            ? both(
                '번호 찍힌 텍스처에서 자리를 찾고, 흑백 그림의 흰 곳만 고치면 돼요. 흑백 그림은 원래 텍스처와 크기와 자리가 같아요.',
                'Find the spot on the numbered texture, then fix only the white area of the mask. The mask has the same size and layout as the original texture.',
              )
            : both(
                '번호 찍힌 텍스처에서 자리를 찾고, 흑백 그림의 흰 곳만 고치면 돼요. 이 파일에는 텍스처 그림이 없어서 2048×2048 크기로 만들었어요. 자리는 텍스처 자리(UV) 그대로예요.',
                'Find the spot on the numbered texture, then fix only the white area of the mask. This file has no texture picture, so the masks were made at 2048×2048. Positions follow the UV coordinates.',
              ),
      ];
      if (M.uvInfo.kinds.length)
        notes.push(
          both(
            '색 텍스처가 없는 재질은 ' + M.uvInfo.kinds.join(', ') + ' 텍스처에 맞췄어요.',
            'Materials without a color texture follow the ' + M.uvInfo.kinds.map(tr).join(', ') + ' texture.',
          ),
        );
      if (sharedArea.length)
        notes.push(
          both(
            runs(sharedArea) + '번 자리는 칠하지 않은 다른 면도 함께 써요. 고치면 그 면도 바뀌어요.',
            '#' + runs(sharedArea) + ' shares its texture place with faces you did not paint. Fixing it changes those faces too.',
          ),
        );
      const show = async (ix, slot, name, cap) => {
        let any = 0;
        for (const t of texs) {
          const px = R.mask(t.image, t.w, t.h, slot, t.mats);
          if (!px.some(v => v)) continue;
          any++;
          if (ix) sheet(t).area(its[ix - 1], px);
          const c = cv(t.w, t.h),
            g = c.getContext('2d'),
            im = g.createImageData(t.w, t.h),
            q = new Uint32Array(im.data.buffer);
          for (let i = 0; i < px.length; i++) q[i] = px[i] ? 0xffffffff : 0xff000000;
          g.putImageData(im, 0, 0);
          const f = both(
            NAME.tex + '3_흑백_' + (ix ? name.padStart(both(3, 2), '0') : name) + (texs.length > 1 ? '_' + t.name : '') + '.png',
            NAME.tex + '3_mask_' + (ix ? name.padStart(both(3, 2), '0') : name) + (texs.length > 1 ? '_' + tr(t.name) : '') + '.png',
          );
          await put(
            'tex',
            f,
            await png(c),
            both(
              '흑백 그림, ' + cap + (texs.length > 1 ? ' (' + t.name + ')' : '') + '. 흰색이 칠한 곳이에요. ' + t.w + '×' + t.h,
              'Black and white, ' +
                cap +
                (texs.length > 1 ? ' (' + tr(t.name) + ')' : '') +
                '. White is the painted area. ' +
                t.w +
                '×' +
                t.h,
            ),
          );
          masks.push({ ix, file: f, texture: tr(t.name) });
          if (ix) (info[ix - 1].maskFiles ||= []).push(f);
          await nap();
          if (!live()) return;
        }
        return any;
      };
      let lost = 0;
      if (areas.length > 1) await show(0, 0, both('칠한_곳_모두', 'all_painted'), both('칠한 곳 모두', 'all painted areas'));
      for (const it of areas) {
        const n = its.indexOf(it) + 1;
        if (!live()) return;
        if (!(await show(n, it.slot, both(n + '번', String(n)), both(n + '번 ' + info[n - 1].place, '#' + n + ' ' + info[n - 1].place))))
          lost++;
      }
      if (lost && lost === areas.length) notes.length = 0;
      if (lost)
        notes.push(
          both(
            '칠한 곳 ' + lost + '군데는 텍스처 자리(UV)가 없는 면이라 흑백 그림이 없어요. 전체 그림과 확대 그림에서 봐 주세요.',
            lost +
              (lost === 1 ? ' painted area is' : ' painted areas are') +
              ' on faces without texture coordinates (UV), so there is no mask. See the overview and close-ups.',
          ),
        );
      noFace = lost > 0;
      const dots = info.filter((o, i) => its[i].kind === 'point' && o.uv).map(o => o.n);
      if (dots.length)
        notes.push(
          both(
            '점으로 찍은 ' + runs(dots) + '번은 번호만 있고 흑백 그림은 없어요. 칠하면 흑백 그림도 나와요.',
            '#' +
              runs(dots) +
              (dots.length > 1 ? ' are pins' : ' is a pin') +
              ', so only the number is shown. Paint the area to get a mask.',
          ),
        );
      tx.note = notes.filter(Boolean).join(' ');
      for (const [t, q] of [...sheets].reverse()) {
        q.many = sheets.size > 1;
        const f = both(
          NAME.tex + '1_번호_찍힌_텍스처' + (q.many ? '_' + t.name : '') + '.png',
          NAME.tex + '1_numbered_texture' + (q.many ? '_' + tr(t.name) : '') + '.png',
        );
        await put(
          'tex',
          f,
          await png(q.draw(T, info)),
          both(
            '번호 찍힌 텍스처' + (q.many ? ' (' + t.name + ')' : '') + '. 자리를 알아보는 그림이에요',
            'Numbered texture' + (q.many ? ' (' + tr(t.name) + ')' : '') + '. Use it to find the spot',
          ),
          { first: true },
        );
        marked.push(f);
        const raw = M.images[t.image] && M.images[t.image].blob;
        if (raw) {
          files.push({
            name: both(
              NAME.tex +
                '2_원래_텍스처' +
                (q.many ? '_' + t.name : '') +
                '.' +
                (/jpe?g/.test(raw.type) ? 'jpg' : (/(webp|avif|gif)/.exec(raw.type) || ['png'])[0]),
              NAME.tex +
                '2_original_texture' +
                (q.many ? '_' + tr(t.name) : '') +
                '.' +
                (/jpe?g/.test(raw.type) ? 'jpg' : (/(webp|avif|gif)/.exec(raw.type) || ['png'])[0]),
            ),
            blob: raw,
          });
          raws++;
          X.raws.push(files[files.length - 1].name.slice(NAME.tex.length));
        }
        await nap();
        if (!live()) return;
      }
    }
    if (raws)
      tx.note += both(
        (tx.note ? ' ' : '') + '모두 받기를 누르면 원래 텍스처 그림도 함께 담겨요.',
        (tx.note ? ' ' : '') + 'The original texture picture is included when you download all.',
      );
    tx.done = true;
    tx.sub.textContent = tx.imgs.length
      ? [
          marked.length &&
            both('번호 찍힌 텍스처 ' + marked.length + '장', marked.length + ' numbered ' + (marked.length === 1 ? 'texture' : 'textures')),
          masks.length && both('흑백 그림 ' + masks.length + '장', masks.length + (masks.length > 1 ? ' masks' : ' mask')),
        ]
          .filter(Boolean)
          .join(', ')
      : noTex
        ? both('이 모델에는 없음', 'None for this model')
        : noFace
          ? both('칠한 면에는 없음', 'None for the painted faces')
          : both('칠한 곳 없음', 'Nothing painted');
    if (cur === 'tex') open('tex');
    if (!live()) return;
    pg.value = 2; // 번호별 확대
    for (let n = 0; n < N; n++) {
      st.textContent = both('확대 그림 그리는 중 ' + (n + 1) + ' / ' + N, 'Drawing close-ups ' + (n + 1) + ' / ' + N);
      const c = await closeup(X, T, its[n], info[n]);
      if (!live()) return;
      pg.value = n + 3;
      const f = both(
        NAME.zoom + '확대_' + String(n + 1).padStart(2, '0') + '번.png',
        NAME.zoom + 'closeup_' + String(n + 1).padStart(2, '0') + '.png',
      );
      info[n].closeup = f;
      await put('zoom', f, await png(c), '', { n: n + 1 });
      await nap();
      if (!live()) return;
    }
    X.json = files.some(f => f.name.startsWith(NAME.tex)) ? NAME.json : NAME.json.replace('6_', '5_'); // 텍스처 자리가 없으면 번호가 건너뛰지 않게
    tabs.text.text = aiText(X, info, base, masks, marked);
    tabs.human.text = humanText(X, info, masks, marked);
    tabs.json.text = JSON.stringify(
      toJSON(X, info, texs, masks, base),
      (k, v) => (typeof v === 'number' ? +v.toPrecision(7) : v),
      1,
    ).replace(/\[\s+([-\d.e+,\s]+?)\s+\]/g, (m, a) => '[' + a.replace(/\s+/g, ' ') + ']');
    if (cur === 'text' || cur === 'human' || cur === 'json') open(cur);
    const txt = t => new Blob(['\ufeff' + t.replace(/\n/g, '\r\n')]);
    files.push(
      { name: NAME.text, blob: txt(tabs.text.text) },
      { name: NAME.human, blob: txt(tabs.human.text) },
      { name: X.json, blob: new Blob([tabs.json.text]) },
    );
    pg.hidden = true;
    files.sort((a, b) => (a.name < b.name ? -1 : 1));
    st.className = empty.length ? 'miss' : '';
    st.textContent = empty.length
      ? both(
          empty.slice(0, 6).join(', ') + (empty.length > 6 ? '번 등 ' + empty.length + '개는' : '번은') + ' 메모가 비어 있어요.',
          empty
            .slice(0, 6)
            .map(v => '#' + v)
            .join(', ') +
            (empty.length > 6
              ? ' and more (' + empty.length + ' in all) have no note.'
              : empty.length > 1
                ? ' have no note.'
                : ' has no note.'),
        )
      : both(
          '파일 ' + files.length + '개를 압축 파일 하나로 ' + (desk ? '저장해요.' : '받아요.'),
          (desk ? 'Saves ' : 'Downloads ') + files.length + ' files as one zip.',
        );
    all.disabled = false;
    all.onclick = async () => {
      all.disabled = true;
      try {
        if (edit) await edit.done();
        const ok = await give(await zip(files), both(base + '_고칠곳.zip', base + '_fixes.zip'));
        if (ok < 0) {
          all.disabled = false;
          return;
        }
        st.textContent = '';
        st.className = 'done';
        st.append(
          el(
            'b',
            '',
            desk
              ? ok
                ? both('"' + give.last.name + '"에 저장했어요.', 'Saved to "' + give.last.name + '".')
                : both('저장하지 못했어요.', 'Could not save.')
              : !ok
                ? both('받은 파일이 없으면 이 미리보기 창이 막은 거예요.', 'If no file arrived, this preview window blocked it.')
                : both('내려받기 폴더에 받았어요.', 'Downloaded to your downloads folder.'),
          ),
          el(
            'p',
            '',
            desk && !ok
              ? both(
                  (give.last.why || '') + ' 다른 폴더에 다시 저장해 보세요.',
                  (give.last.why || '') + ' Please try saving to another folder.',
                )
              : !ok
                ? both(
                    '글은 위에서 "글 복사"로, 그림은 오른쪽 클릭으로 복사할 수 있어요. 파일로 받으려면 ' + GET() + '.',
                    'You can copy the text with "Copy text" above, and copy pictures with a right-click. To get files, ' + GET() + '.',
                  )
                : both(
                    '글과 전체 그림을 모델 파일과 함께 보내면 돼요.' +
                      (marked.length ? ' 텍스처를 고칠 사람에게는 "' + NAME.tex.slice(0, -1) + '" 폴더도 보내세요.' : '') +
                      (framed ? ' 파일이 안 보이면 이 도구를 새 창에서 열어 보세요.' : ''),
                    'Send the text and the overview together with the model file.' +
                      (marked.length ? ' Whoever fixes the texture also needs the "' + NAME.tex.slice(0, -1) + '" folder.' : '') +
                      (framed ? ' If you cannot find the file, open this tool in a new window.' : ''),
                  ),
          ),
        );
        if (desk && ok) {
          const b = el('button', 'btn', both('폴더 열기', 'Open folder'));
          b.onclick = () => desk.show(give.last.path);
          st.append(b);
        }
      } catch (e) {
        console.warn(e);
        st.textContent = both('압축 파일을 만들지 못했어요. 다시 눌러 주세요.', 'The zip file could not be made. Please try again.');
      }
      all.disabled = false;
    };
  } catch (e) {
    console.warn(e);
    if (live()) {
      st.textContent = both(
        '그림을 만들다 멈췄어요. 창을 닫고 다시 눌러 주세요.',
        'Making the pictures stopped partway. Close this window and try again.',
      );
    }
  }
}
async function copyText(t, done) {
  let ok = false;
  try {
    await navigator.clipboard.writeText(t);
    ok = true;
  } catch (e) {
    const a = el('textarea');
    a.value = t;
    a.style.cssText = 'position:fixed;opacity:0';
    $('#out').append(a);
    a.select();
    ok = document.execCommand('copy');
    a.remove();
  }
  say(
    ok ? done : both('복사가 막혀 있어요. 글을 끌어서 고른 뒤 Ctrl+C를 누르세요.', 'Copying is blocked. Select the text and press Ctrl+C.'),
  );
}
async function copyImage(b, at) {
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]);
    say(both('그림을 복사했어요. 채팅에 붙여 넣으세요.', 'Picture copied. Paste it into your chat.'), at);
  } catch (e) {
    say(
      both(
        '이 창에서는 그림 복사가 막혀 있어요. 그림을 오른쪽 클릭해서 복사하거나 저장하세요.',
        'Copying pictures is blocked in this window. Right-click the picture to copy or save it.',
      ),
      at,
    );
  }
}
function say(t, b = $('#out .view .bar')) {
  for (const e of document.querySelectorAll('#out .said')) if (e.parentNode !== b) e.remove();
  let m = b.querySelector('.said');
  if (!m) b.append((m = el('span', 'said')));
  m.textContent = t;
}

// ───────── 그리기 ─────────
function shot(
  X,
  T,
  views,
  w,
  h,
  {
    hide = false,
    ids = true,
    bg = X.M.bright > 0.3 ? DIM : BG,
    cap = false,
    fill = 1,
    edge = 1,
    only = 0,
    under = null,
    q: q0 = 2,
    lod = false,
  } = {},
) {
  // 두 배로 그려 줄인다
  const { R } = X,
    q = Math.min(q0, R.maxTex / Math.max(w, h)),
    W = Math.round(w * q),
    H = Math.round(h * q),
    keep = [R.sel, R.anyHide];
  R.sel = -1;
  R.anyHide = hide && R.anyHide;
  R.ensure(T.shot, W, H, 0);
  R.color(T.shot, views, { bake: !lod, lod, bg, cap, fill, edge: edge * q, only, under });
  const gl = R.gl,
    px = new Uint8ClampedArray(W * H * 4);
  gl.bindFramebuffer(gl.FRAMEBUFFER, T.shot.fb);
  gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const im = new ImageData(W, H),
    a = new Uint32Array(px.buffer),
    b = new Uint32Array(im.data.buffer);
  for (let y = 0; y < H; y++) b.set(a.subarray((H - 1 - y) * W, (H - y) * W), y * W);
  for (let i = 0; i < b.length; i++) b[i] |= 0xff000000;
  const c = cv(W, H);
  c.getContext('2d').putImageData(im, 0, 0);
  let I = null;
  if (ids) {
    R.ensure(T.id, Math.round(w), Math.round(h), 0);
    R.ids(T.id, views);
    I = R.readIDs(T.id);
  }
  [R.sel, R.anyHide] = keep;
  return { c, ids: I, w: Math.round(w), h: Math.round(h) };
}
const camAt = (X, w, h, yaw, pitch) => {
  const c = new Camera();
  c.w = w;
  c.h = h;
  c.yaw = yaw;
  c.pitch = pitch;
  c.fit(X.M.bb, w, h);
  return c;
};
const text = (g, t, x, y, size, col = '#1b2130', w = 500, al = 'left') => {
  g.font = `${w} ${size}px ${F}`;
  g.fillStyle = col;
  g.textAlign = al;
  g.textBaseline = 'middle';
  g.fillText(t, x, y);
};
function wrap(g, t, w, size, fw = 500) {
  g.font = `${fw} ${size}px ${F}`;
  const o = [];
  let l = '';
  for (const ch of t) {
    if (g.measureText(l + ch).width > w && l) {
      const sp = l.lastIndexOf(' ');
      if (sp > l.length * 0.5 && ch !== ' ') {
        o.push(l.slice(0, sp));
        l = l.slice(sp + 1) + ch;
      } else {
        o.push(l);
        l = ch === ' ' ? '' : ch;
      }
    } else l += ch;
  }
  if (l) o.push(l);
  return o;
}

// 칠한 곳이 이쪽에서도 꽤 보이면 작은 번호를 하나 더 둔다. see(자리) -> 이쪽에서 보이나, at(자리) -> 그림 위 자리
function alsoAt(X, it, see, at, part = -1) {
  const { md } = X,
    all = (X.spots ||= new Map());
  let l = all.get(it);
  if (!l) {
    l = [];
    for (let w = 0; w < md.nW; w++) if (md.slot[w] === it.slot && md.wt[w] > 127) l.push(w);
    const st = Math.max(1, l.length / 260);
    l = Array.from({ length: Math.min(260, l.length) }, (_, i) => hitAtVertex(l[Math.floor(i * st)]));
    all.set(it, l);
  }
  const s = l.filter(h => (part < 0 || h.part === part) && see(h)).map(h => at(h));
  if (s.length < Math.max(4, l.length * 0.15)) return null;
  const c = [0, 1].map(d => s.reduce((q, p) => q + p[d], 0) / s.length);
  return s.reduce((b, p) => (Math.hypot(p[0] - c[0], p[1] - c[1]) < Math.hypot(b[0] - c[0], b[1] - c[1]) ? p : b));
}
// 그림 아래에 번호와 메모를 두 줄로 나눠 적는다
// 그림 아래의 메모 목록. 화면의 목록처럼 메모가 먼저, 자리는 그 아래. k: 글자 크기 배수
function layRows(g, rows, W, k = 1) {
  const colW = W / 2 - 60;
  for (const r of rows) {
    r.k = k;
    r.lines = wrap(g, memoWords(r.it.memo.trim()) || both('(메모 없음)', '(no note)'), colW - 66 * k, 28 * k, 700);
    r.h = (r.lines.length * 37 + 26 + 26) * k;
  }
  const tot = rows.reduce((s, r) => s + r.h, 0);
  let c = 0,
    cy = 0,
    mh = 0;
  for (const r of rows) {
    if (c === 0 && cy > 0 && cy + r.h / 2 > tot / 2 + 1) {
      c = 1;
      cy = 0;
    }
    r.x = 40 + c * (W / 2 - 10);
    r.y = cy;
    cy += r.h;
    mh = Math.max(mh, cy);
  }
  return mh;
}
function drawRows(g, rows, y, info) {
  for (const r of rows) {
    const k = r.k,
      yy = y + r.y,
      x = r.x + 58 * k;
    badge(g, r.x + 22 * k, yy + 22 * k, 22 * k, r.it, r.n);
    r.lines.forEach((t, i) => text(g, t, x, yy + (22 + i * 37) * k, 28 * k, r.it.memo.trim() ? '#1b2130' : '#5d6678', 700));
    text(
      g,
      both(
        info[r.n - 1].place + (r.it.kind === 'area' ? ', 칠한 곳' : ''),
        info[r.n - 1].place + (r.it.kind === 'area' ? ' (painted area)' : ''),
      ),
      x,
      yy + (18 + r.lines.length * 37) * k,
      22 * k,
      '#5d6678',
    );
  }
}
const runs = a => {
  const o = [];
  for (let i = 0; i < a.length; i++) {
    let j = i;
    while (a[j + 1] === a[j] + 1) j++;
    if (j - i > 1) {
      o.push(a[i] + both('~', '-') + a[j]);
      i = j;
    } else o.push(a[i]);
  }
  return o.join(', ');
}; // 1, 2, 3, 5 → 1~3, 5
// 자리 말을 지금 고른 말로 바꾼다. over에는 안에서 쓰는 부위 이름이 남는다
const worded = (S, it, o) => {
  const p = S.parts[it.part].name;
  o.side = sideWords(o.place.slice(p.length + 1));
  o.place = placeWords(o.place, p);
  o.fine = spotWords(o.fine);
  o.over = o.also;
  o.also = o.also && o.also.map(partName);
  return o;
};
function focus(X, info) {
  // 방처럼 물체가 많은 파일에서 작은 물체에만 번호가 있으면 그 물체만 크게 그린다
  const { S, M, stats: st } = X;
  if (!manyThings(S)) return null;
  const on = new Set(S.items.map(i => i.part));
  info.forEach(o => (o.over || []).forEach(n => on.add(S.parts.findIndex(p => p.name === n))));
  const lo = [1e30, 1e30, 1e30],
    hi = [-1e30, -1e30, -1e30];
  for (const i of on)
    for (const n of st.S[i].nodes)
      for (let d = 0; d < 3; d++) {
        const v = M.nodePos[n * 3 + d];
        if (v < lo[d]) lo[d] = v;
        if (v > hi[d]) hi[d] = v;
      }
  return on.size < S.parts.length && len(sub(hi, lo)) < M.bb.diag * 0.45
    ? { ...st, S: st.S.map((s, i) => (on.has(i) ? s : { ...s, nodes: [] })) }
    : null;
}
async function overall(X, T, info) {
  const { S, M, md } = X,
    bare = fn => {
      const k = md.hidden;
      md.hidden = 0;
      const r = fn();
      md.hidden = k;
      return r;
    },
    W = 2000,
    its = S.items,
    side = M.bb.max.map((v, i) => v - M.bb.min[i]),
    asp = clamp(Math.hypot(side[0], side[2]) / side[1], 0.62, 1.5),
    vw = W / 4,
    vh = Math.round((vw / asp) * 0.98),
    top = 84,
    few = focus(X, info),
    l = layoutAll(M, few || X.stats, S.parts, 1.7),
    SH = Math.round(clamp(((W - 160) * (l.b.y1 - l.b.y0)) / (l.b.x1 - l.b.x0) + 150, 700, 1500)),
    found = new Set();
  const out = cv(W, 100),
    rows = its.map((it, i) => ({ it, n: i + 1 })),
    mh = layRows(out.getContext('2d'), rows, W, 1.3);
  const y1 = top,
    y2 = y1 + vh + 54,
    y3 = y2 + SH + 20;
  out.height = y3 + mh + 40;
  const g = out.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, W, out.height);
  text(g, S.name.replace(/\.glb$/i, ''), 40, 44, 34, '#1b2130', 700);
  text(
    g,
    both(
      '고칠 곳 ' + its.length + '군데. 왼쪽과 오른쪽은 모델 자신을 기준으로 해요.',
      its.length + (its.length === 1 ? ' place' : ' places') + ' to fix. Left and right are the model’s own.',
    ),
    W - 40,
    44,
    25,
    '#5d6678',
    500,
    'right',
  );
  const V = [
      [both('앞모습', 'Front'), 0],
      [both('왼쪽 모습', 'Left side'), Math.PI / 2],
      [both('뒷모습', 'Back'), Math.PI],
      [both('오른쪽 모습', 'Right side'), -Math.PI / 2],
    ],
    shots = [];
  for (let i = 0; i < 4; i++) {
    const cam = camAt(X, vw, vh, V[i][1] + 0.0001, 0.12),
      s = shot(X, T, [cam.view()], vw, vh, { ids: false });
    g.imageSmoothingQuality = 'high';
    g.drawImage(s.c, i * vw, y1, vw, vh);
    const L = [];
    for (const it of its) {
      const p = cam.project(it.P);
      if (dot(cam.toEye(it.P), it.n) > 0.25 && bare(() => md.seenFrom(it, cam.eye))) {
        found.add(it);
        L.push({ it, s: p });
      } else if (it.kind === 'area') {
        const s = alsoAt(
          X,
          it,
          h => dot(cam.toEye(h.P), h.n) > 0.35 && bare(() => md.seenFrom(h, cam.eye)),
          h => cam.project(h.P),
        );
        if (s) {
          found.add(it);
          L.push({ it, s, small: true });
        }
      }
    }
    shots.push({ cam, L, i });
    await nap();
  }
  for (const { it } of rows)
    if (!found.has(it))
      for (const { cam, L } of shots)
        if (!found.has(it) && dot(cam.toEye(it.P), it.n) > 0.05 && bare(() => md.seenFrom(it, cam.eye))) {
          found.add(it);
          L.push({ it, s: cam.project(it.P) });
        } // 비스듬히 살짝 보이는 쪽은 다른 데서 안 보일 때만
  for (const { it } of rows)
    if (!found.has(it)) {
      let b = shots[0],
        bf = -9;
      for (const q of shots) {
        const f = dot(q.cam.R[2], it.n);
        if (f > bf) {
          bf = f;
          b = q;
        }
      }
      b.L.push({ it, s: b.cam.project(it.P), ghost: true });
    }
  for (const { L, i } of shots) {
    fan(L, 1.1);
    g.save();
    g.beginPath();
    g.rect(i * vw, y1 - 20, vw, vh + 20);
    g.clip();
    for (const q of L)
      drawPin(g, i * vw + q.s[0], y1 + q.s[1], q.it, its.indexOf(q.it) + 1, { small: q.small, ghost: q.ghost, scale: 1.1, a: q.a });
    g.restore();
    text(g, V[i][0], (i + 0.5) * vw, y1 + vh + 27, 27, '#5d6678', 700, 'center');
    if (i) {
      g.fillStyle = '#fff';
      g.fillRect(i * vw - 1, y1, 2, vh);
    }
  }
  // 펼친 그림
  const sh = new Sheet();
  sh.w = W;
  sh.h = SH;
  sh.tiles = l.tiles;
  sh.b = l.b;
  sh.heads = l.heads;
  sh.fit(l.b, 60, 52);
  const cm = cutMap(X.R, (T.cut ||= {}), sh.tiles, md, false),
    was = X.R.tCut;
  X.R.tCut = null;
  X.R.setCut(cm);
  const ss = shot(X, T, sh.views(), W, SH, { bg: [1, 1, 1, 1], cap: true, under: cm && cm.cls ? cutRect(cm, sh) : null });
  X.R.setCut(null);
  X.R.tCut = was;
  g.drawImage(ss.c, 0, y2, W, SH);
  g.fillStyle = '#e3e7ee';
  g.fillRect(0, y2 - 1, W, 2);
  const L = [];
  for (const it of its) {
    let b = null;
    sh.tiles.forEach((t, i) => {
      if (t.part !== it.part) return;
      const s = sh.project(it.P, t),
        v0 = bare(() => md.open(it, t.R[2], undefined, t.part)),
        v = v0,
        f = v
          ? dot(t.R[2], it.n) + (t.label === 'front' ? 0.35 : 0)
          : dot(t.R[2], it.n) + (0.9 * dot(t.R[2], sub(it.P, t.c))) / (len([t.box.x1 - t.box.x0, t.box.y1 - t.box.y0, 0]) || 1);
      if (!b || (v - b.v) * 10 + f - b.f > 0) b = { it, s, f, v, t, ghost: !v };
    });
    if (b) L.push(b);
    if (it.kind === 'area')
      sh.tiles.forEach(t => {
        if (b && t === b.t) return;
        const s = alsoAt(
          X,
          it,
          h => dot(t.R[2], h.n) > 0.35 && bare(() => md.open(h, t.R[2], undefined, t.part)),
          h => sh.project(h.P, t),
          t.part,
        );
        if (s) L.push({ it, s, small: true });
      });
  }
  fan(L, 1.2);
  g.font = `700 25px ${F}`;
  for (const t of sh.tiles) t.lw = g.measureText(partName(S.parts[t.part].name)).width + 16;
  const spots = spotNames(
    sh,
    ss.ids,
    1,
    46,
    19,
    L.map(q => {
      const [a, b] = headAt(q, 1.2);
      return [a - 17, b - 17, a + 17, b + 30];
    }).concat([[W - 900, SH - 42, W, SH, 300]]),
    { own: (a, b) => ownAt(cm, a, b) },
  );
  sh.tiles.forEach((t, i) => {
    if (spots[i][2]) nameLine(g, spots[i][0], y2 + spots[i][1], t.lw / 2, 17, [spots[i][2][0], y2 + spots[i][2][1]], 1.5);
    text(g, partName(S.parts[t.part].name), spots[i][0], y2 + spots[i][1], 25, '#475063', 700, 'center');
  });
  for (const h of l.heads)
    text(g, tr(h.name), sh.w / 2 + (h.x - sh.cx) * sh.z, y2 + sh.h / 2 - (h.y - sh.cy) * sh.z - 34, 27, '#5d6678', 700, 'center');
  for (const q of L) drawPin(g, q.s[0], y2 + q.s[1], q.it, its.indexOf(q.it) + 1, { small: q.small, ghost: q.ghost, scale: 1.2, a: q.a });
  // 그림 읽는 법
  {
    let x = W - 40;
    const yy = y2 + SH - 20,
      put = (t, fn) => {
        g.font = `500 22px ${F}`;
        const w = g.measureText(t).width;
        text(g, t, x, yy, 22, '#5d6678', 500, 'right');
        fn(x - w - 16);
        x -= w + 60;
      };
    const dot = (a, b) => X => {
      g.fillStyle = a;
      g.strokeStyle = b;
      g.lineWidth = 1;
      g.beginPath();
      g.arc(X, yy, 9, 0, 7);
      g.fill();
      g.stroke();
    };
    if (cm && cm.n[2] > 5) put(both('회색은 뚫린 구멍', 'Gray: holes in the model'), dot('#7a8599', '#5d6678'));
    if (new Set(l.tiles.map(t => t.part)).size > 1)
      put(both('하늘색은 부위를 떼어 낸 자리', 'Light blue: where parts were separated'), dot('#afcff1', '#86aedb'));
    if (few) put(both('번호가 있는 부위만 크게 그렸어요', 'Only the parts with numbers are drawn large'), () => {});
    if (L.some(q => q.ghost) || shots.some(q => q.L.some(z => z.ghost)))
      put(both('점선은 다른 것에 가려진 번호', 'Dashed: numbers behind something else'), X => {
        g.strokeStyle = '#5d6678';
        g.lineWidth = 2;
        g.setLineDash([3, 3]);
        g.beginPath();
        g.arc(X, yy, 9, 0, 7);
        g.stroke();
        g.setLineDash([]);
      });
  }
  // 메모
  g.fillStyle = '#e3e7ee';
  g.fillRect(0, y3 - 12, W, 2);
  drawRows(g, rows, y3 + 10, info);
  return out;
}
// 텍스처 위에 번호와 색을 얹는다. 칠한 곳은 제 색으로 남기고 나머지는 옅게 한다
class TexSheet {
  constructor(X, t) {
    const k = (t.image < 0 ? 1400 : clamp(Math.max(t.w, t.h), 1200, 2048)) / Math.max(t.w, t.h);
    Object.assign(this, { X, t, k, w: Math.max(1, Math.round(t.w * k)), h: Math.max(1, Math.round(t.h * k)), pins: [], its: new Set() });
    this.ink = cv(this.w, this.h);
    this.all = cv(this.w, this.h);
  }
  area(it, px) {
    // px: 텍스처 크기 그대로인 칠 자리
    const { t, w, h } = this,
      c = cv(t.w, t.h),
      g = c.getContext('2d'),
      im = g.createImageData(t.w, t.h),
      q = new Uint32Array(im.data.buffer),
      m = /(..)(..)(..)$/
        .exec(colorOf(it))
        .slice(1)
        .map(v => parseInt(v, 16)),
      col = (0xff000000 | (m[2] << 16) | (m[1] << 8) | m[0]) >>> 0,
      G = 160,
      s = Math.max(t.w, t.h) / G,
      cell = new Int32Array(G * G).fill(-1),
      num = new Uint32Array(G * G);
    for (let y = 0, i = 0; y < t.h; y++) {
      const cy = Math.floor(y / s) * G;
      for (let x = 0; x < t.w; x++, i++)
        if (px[i]) {
          q[i] = col;
          const j = cy + Math.floor(x / s);
          if (cell[j] < 0) cell[j] = i;
          num[j]++;
        }
    }
    g.putImageData(im, 0, 0);
    const sil = cv(w, h),
      a = sil.getContext('2d');
    a.imageSmoothingQuality = 'high';
    a.drawImage(c, 0, 0, w, h);
    this.all.getContext('2d').drawImage(sil, 0, 0);
    const ring = (r, color) => {
        const o = cv(w, h),
          z = o.getContext('2d');
        for (let i = 0; i < 16; i++) z.drawImage(sil, Math.cos((i * Math.PI) / 8) * r, Math.sin((i * Math.PI) / 8) * r);
        z.globalCompositeOperation = 'destination-out';
        z.drawImage(sil, 0, 0);
        z.globalCompositeOperation = 'source-in';
        z.fillStyle = color;
        z.fillRect(0, 0, w, h);
        return o;
      },
      z = this.ink.getContext('2d');
    const u = Math.max(w, h) / 1200;
    z.drawImage(ring(4 * u, '#fff'), 0, 0);
    z.drawImage(ring(2.4 * u, colorOf(it)), 0, 0);
    z.globalAlpha = 0.14;
    z.drawImage(sil, 0, 0);
    z.globalAlpha = 1;
    // 이어진 덩어리마다 번호를 하나씩. 제일 큰 덩어리에 큰 번호
    const seen = new Uint8Array(G * G),
      lumps = [];
    for (let j = 0; j < G * G; j++)
      if (cell[j] >= 0 && !seen[j]) {
        const l = [j];
        seen[j] = 1;
        for (let i = 0; i < l.length; i++) {
          const x = l[i] % G,
            y = (l[i] - x) / G;
          for (let b = -1; b <= 1; b++)
            for (let a = -1; a <= 1; a++) {
              const u = x + a,
                v = y + b,
                n = v * G + u;
              if (u >= 0 && v >= 0 && u < G && v < G && cell[n] >= 0 && !seen[n]) {
                seen[n] = 1;
                l.push(n);
              }
            }
        }
        const n = l.reduce((p, j) => p + num[j], 0),
          cx = l.reduce((p, j) => p + (j % G) * num[j], 0) / n,
          cy = l.reduce((p, j) => p + Math.floor(j / G) * num[j], 0) / n,
          at = l.reduce((p, j) =>
            Math.hypot((j % G) - cx, Math.floor(j / G) - cy) < Math.hypot((p % G) - cx, Math.floor(p / G) - cy) ? j : p,
          );
        lumps.push({ n, s: [((cell[at] % t.w) + 0.5) * this.k, (Math.floor(cell[at] / t.w) + 0.5) * this.k] });
      }
    const mine = [];
    for (const l of lumps.sort((a, b) => b.n - a.n)) {
      if (mine.length >= 10 || l.n < lumps[0].n * 0.03) break;
      if (mine.every(p => Math.hypot(p.s[0] - l.s[0], p.s[1] - l.s[1]) > Math.max(w, h) * 0.07))
        mine.push({ it, s: l.s, small: mine.length > 0 });
    }
    this.pins.push(...mine);
    this.its.add(it);
  }
  point(it, uv) {
    this.pins.push({ it, s: [(uv[0] - Math.floor(uv[0])) * this.w, (uv[1] - Math.floor(uv[1])) * this.h] });
    this.its.add(it);
  }
  draw(T, info) {
    const { X, t, w, h } = this,
      { R, S, M } = X,
      u = Math.max(w, h) / 1200,
      W = Math.round(Math.max(1200 * u, w + 80 * u)),
      x0 = Math.round((W - w) / 2),
      y0 = Math.round(96 * u),
      rows = S.items.map((it, i) => ({ it, n: i + 1 })).filter(r => this.its.has(r.it)),
      out = cv(W, 100),
      mh = layRows(out.getContext('2d'), rows, W / u) * u;
    out.height = Math.round(y0 + h + 70 * u + mh);
    const g = out.getContext('2d'),
      big = f => {
        g.save();
        g.scale(u, u);
        f();
        g.restore();
      }; // 글자는 그림 크기에 맞춰 함께 커진다
    g.fillStyle = '#fff';
    g.fillRect(0, 0, W, out.height);
    T.tex ||= {};
    R.ensure(T.tex, w, h, 0);
    R.uvPage(T.tex, [{ rect: [2, 2, -1, -1], image: t.image, mats: t.mats, tile: 0 }], [1, 1, 1], t.image < 0, false);
    const base = cv(w, h),
      b = base.getContext('2d'),
      im = b.createImageData(w, h),
      px = new Uint8Array(w * h * 4),
      gl = R.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.tex.fb);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    for (let y = 0; y < h; y++) im.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    if (t.image < 0) {
      const id = R.readIDs(T.tex);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const c = id[(h - 1 - y) * w + x] ? 205 : 246,
            i = (y * w + x) * 4;
          im.data[i] = c;
          im.data[i + 1] = c + 3;
          im.data[i + 2] = c + 8;
        }
    }
    b.putImageData(im, 0, 0); // 텍스처 그림이 없으면 조각 모양만
    big(() => {
      text(g, S.name.replace(/\.glb$/i, '') + (M.images[t.image] && this.many ? ', ' + tr(t.name) : ''), 40, 40, 34, '#1b2130', 700);
      text(
        g,
        t.image < 0
          ? both('텍스처 자리(UV) 위에 고칠 곳을 표시했어요', 'Places to fix, shown on the texture coordinates (UV)')
          : both(
              '원래 텍스처 ' + t.w + '×' + t.h + ' 위에 고칠 곳을 표시했어요',
              'Places to fix, shown on the original texture ' + t.w + '×' + t.h,
            ),
        W / u - 40,
        42,
        24,
        '#5d6678',
        500,
        'right',
      );
    });
    const veil = [...this.its].some(i => i.kind === 'area');
    g.drawImage(base, x0, y0);
    if (veil) {
      g.fillStyle = '#ffffff8c';
      g.fillRect(x0, y0, w, h);
      const c = this.all,
        z = c.getContext('2d');
      z.globalCompositeOperation = 'source-in';
      z.drawImage(base, 0, 0);
      g.drawImage(c, x0, y0);
      g.drawImage(this.ink, x0, y0);
    }
    g.strokeStyle = '#c9d0db';
    g.lineWidth = 2;
    g.strokeRect(x0 - 1, y0 - 1, w + 2, h + 2);
    const k = Math.max(w, h) / 1050,
      L = this.pins.sort((a, b) => !!a.small - !!b.small);
    fan(L, k);
    for (const q of [...L].reverse())
      drawPin(g, x0 + q.s[0], y0 + q.s[1], q.it, S.items.indexOf(q.it) + 1, { small: q.small, scale: k, a: q.a });
    big(() => drawRows(g, rows, (y0 + h) / u + 34, info));
    return out;
  }
}
function badge(g, x, y, r, it, n) {
  g.fillStyle = colorOf(it);
  g.beginPath();
  if (it.kind === 'area') g.roundRect(x - r, y - r, r * 2, r * 2, r * 0.45);
  else g.arc(x, y, r, 0, 7);
  g.fill();
  text(g, String(n), x, y + 1, Math.round(r * (n > 99 ? 0.8 : 1.1)), '#fff', 700, 'center');
}

const ZW = 1400,
  ZH = 760,
  ZC = 520; // 확대 그림의 크기. 왼쪽 ZC만큼은 전체 모습
function frameOf(X, it, inf) {
  const { M } = X,
    D = M.bb.diag,
    o = { n: it.n, room: manyThings(X.S) };
  return it.kind === 'area' && inf.box.size
    ? { ...o, ctr: inf.box.min.map((v, i) => (v + inf.box.max[i]) / 2), field: Math.min(D * 0.9, Math.max(D * 0.12, inf.box.size * 1.45)) }
    : { ...o, ctr: it.P, field: D * 0.17 };
}
// 확대 그림을 보는 방향과 크기. v = { yaw, pitch, f: 보이는 크기, off: 가운데에서 비킨 만큼 } (크기는 모델에 견준 값)
function zoomCam(M, fr, v) {
  const c = new Camera(),
    D = M.bb.diag;
  c.w = ZW - ZC;
  c.h = ZH;
  c.rad = D / 2;
  c.yaw = v.yaw;
  c.pitch = v.pitch;
  c.target = v.off ? add(fr.ctr, v.off, D) : fr.ctr;
  c.dist = ((v.f * D) / 2 / c.tan) * Math.max(1, ZH / (ZW - ZC));
  if (v.off && (!fr.room || dot(c.R[2], fr.n) < 0.1)) {
    let far = 0;
    for (let i = 0; i < 8; i++)
      far = Math.max(
        far,
        dot(
          c.R[2],
          sub(
            [0, 1, 2].map(k => ((i >> k) & 1 ? M.bb.max[k] : M.bb.min[k])),
            c.target,
          ),
        ),
      );
    far += D * 0.05;
    if (far > c.dist) {
      c.tan *= c.dist / far;
      c.dist = far;
    }
  } // 크게 키운 채 돌려도 눈이 모델 속으로 들어가지 않게, 밖으로 물러나 망원으로 본다
  return c;
}
const sees = (md, it, c, alone) => (alone ? md.open(it, norm(sub(c.eye, it.P)), undefined, it.part) : md.seenFrom(it, c.eye)); // alone: 다른 부위를 빼고 볼 때
const zoomShot = (X, T, c, it, hide, { alone, ...o } = {}) =>
  shot(X, T, [alone ? { ...c.view(), parts: [it.part] } : c.view()], ZW - ZC, ZH, {
    hide,
    cap: hide,
    ids: false,
    fill: 0,
    edge: 2.3,
    only: it.kind === 'area' ? it.slot : -1,
    ...o,
  }); // 확대 그림에는 그 번호의 칠만
function target(g, it, x, y, ghost) {
  g.save();
  g.translate(x, y);
  for (const [w, col] of [
    [7, '#fff'],
    [3.5, colorOf(it)],
  ]) {
    g.lineWidth = w;
    g.strokeStyle = col;
    if (ghost) g.setLineDash([11, 9]);
    g.beginPath();
    g.arc(0, 0, 34, 0, 7);
    g.stroke();
  }
  g.setLineDash([]);
  if (!ghost) {
    g.fillStyle = colorOf(it);
    g.beginPath();
    g.arc(0, 0, 4.5, 0, 7);
    g.fill();
    g.strokeStyle = '#fff';
    g.lineWidth = 1.5;
    g.stroke();
  }
  g.restore();
}
const hidesOf = (it, md) => [it.hid, md.hidden ? md.hideSnap() : null].filter(Boolean);
async function closeup(X, T, it, inf) {
  const { S, M, md } = X,
    n = S.items.indexOf(it) + 1,
    W = ZW,
    H = ZH,
    cw = ZC,
    zw = W - cw,
    D = M.bb.diag,
    fr = frameOf(X, it, inf),
    { ctr } = fr;
  let { field } = fr;
  const room =
    manyThings(S) &&
    !dirsFor(it.n).some(d => d[1] < -0.3 && dot(d, it.n) > 0.15 && md.cast(add(it.P, it.n, D * 1e-4), d, { any: true }) < 0);
  let got = null,
    /* 밑이 트여 있으면 밑에서 올려다봐도 된다. 바닥이 막고 있을 때만 안 된다 */ ghost = false;
  const only = it.kind === 'area' ? it.slot : -1,
    make = d =>
      zoomCam(M, fr, {
        yaw: Math.hypot(d[0], d[2]) < 0.02 ? 0 : Math.atan2(d[0], d[2]),
        pitch: clamp(Math.asin(clamp(d[1], -1, 1)), -1.5, 1.5),
        f: field / D,
      });
  const mid = M.bb.min.map((v, i) => (v + M.bb.max[i]) / 2),
    away = [it.P[0] - mid[0], 0, it.P[2] - mid[2]],
    out0 = len(away) > D * 0.02 ? norm(away) : [0, 0, 1]; // 모델 한가운데에서 바깥쪽
  const L = dirsFor(it.n)
      .map(d => ({
        d,
        s:
          Math.min(dot(d, it.n), 0.85) * 1.5 -
          Math.max(0, Math.abs(d[1]) - 0.75) * 1.6 -
          Math.max(0, -d[1] - 0.25) * 0.9 +
          0.2 * dot(d, out0),
      }))
      .concat(it.dir && dot(it.dir, it.n) > 0.3 && Math.abs(it.dir[1]) < 0.9 ? [{ d: it.dir, s: 9 }] : [])
      .sort((a, b) => b.s - a.s), // 찍을 때 보던 방향이 먼저
    full = c =>
      camAt(
        X,
        cw,
        H,
        Math.hypot(c[0], c[2]) < 0.05 ? 0 : Math.atan2(c[0], c[2]),
        clamp(Math.asin(clamp(c[1], -1, 1)), room ? 0.12 : -0.9, 0.9),
      ),
    round = c => {
      // 전체 모습에서도 그 자리가 보여야 한다. 안 보이면 가까운 다른 방향에서 본다
      const a = full(c);
      if (md.seenFrom(it, a.eye)) return a;
      let best = null,
        top = -9;
      for (let y = 0; y < 16; y++)
        for (const p of [-0.9, -0.6, -0.35, -0.12, 0.12, 0.35, 0.6, 0.9]) {
          if (room && p < 0) continue;
          const d = [Math.sin((y * Math.PI) / 8) * Math.cos(p), Math.sin(p), Math.cos((y * Math.PI) / 8) * Math.cos(p)],
            s = dot(d, c) + 0.5 * dot(d, it.n) - Math.abs(p) * 0.3;
          if (s <= top) continue;
          const v = full(d);
          if (md.seenFrom(it, v.eye)) {
            best = v;
            top = s;
          }
        }
      return best || Object.assign(a, { lost: true });
    },
    wide = (c, hide) =>
      shot(X, T, [c.view()], cw, H, { ids: false, hide, cap: hide, only, bg: X.M.bright > 0.3 ? DIM : [0.86, 0.88, 0.91, 1] });
  // 앞에 선 다른 부위가 가운데를 많이 덮는 방향인가. 옆 신발이 앞을 차지한 그림이 되지 않게
  const blocked = c => {
    const e = c.eye,
      q = norm(sub(it.P, e)),
      D0 = len(sub(it.P, e));
    let n = 0;
    for (let a = -2; a <= 2; a++)
      for (let b = -2; b <= 2; b++) {
        const p = add(add(it.P, c.R[0], a * field * 0.13), c.R[1], b * field * 0.13),
          d = norm(sub(p, e)),
          f = md.cast(e, d);
        if (f >= 0 && md.facePart[f] !== it.part && dot(sub(md.hitFace(f, { o: e, d }).P, e), q) < D0 - field * 0.06) n++;
      }
    return n > 9;
  };
  const look = (hide, any) => {
    for (const { d } of L) {
      const c = make(d);
      if (room && c.eye[1] < M.bb.min[1]) continue;
      if (md.seenFrom(it, c.eye) && (any || !blocked(c))) {
        // 방 바닥 밑에서 올려다본 그림은 알아보기 어렵다
        const c2 = round(c.R[2]);
        return { c, hide, s: zoomShot(X, T, c, it, hide), c2, s2: wide(c2, hide) };
      }
    }
    return null;
  };
  const lone = () => {
    for (const { d } of L) {
      const c = make(d);
      if (sees(md, it, c, true)) {
        const c2 = round(c.R[2]);
        return { c, alone: true, s: zoomShot(X, T, c, it, false, { alone: true }), c2, s2: wide(c2, false) };
      }
    }
    return null;
  }; // 다른 부위에 막혀 있으면 그 부위만 놓고 본다
  const mine = v => {
    // 사용자가 고른 각도와 크기
    const c = zoomCam(M, fr, v),
      go = hide => {
        ghost = !sees(md, it, c, v.alone);
        const c2 = camAt(X, cw, H, v.yaw, clamp(v.pitch, -1.45, 1.45));
        return { c, hide, alone: v.alone, s: zoomShot(X, T, c, it, hide, { alone: v.alone }), c2, s2: wide(c2, hide) };
      };
    field = v.f * D;
    const h = v.hide && hidesOf(it, md)[0];
    return h ? md.withHide(h, () => go(true)) : md.withHide(null, () => go(false));
  };
  const seen = g => {
    if (it.kind !== 'area') return 1;
    let a = 0,
      n = 0;
    const all = [];
    for (let w = 0; w < md.nW; w++) if (md.slot[w] === it.slot && md.wt[w] > 127) all.push(w);
    const st = Math.max(1, Math.floor(all.length / 80));
    for (let i = 0; i < all.length; i += st) {
      n++;
      if (md.seenFrom(hitAtVertex(all[i], M.wany[all[i]] ? it.dir : null), g.c.eye)) a++;
    }
    return a / (n || 1);
  };
  const under = it.hid && it.dir && !it.view && !md.withHide(null, () => md.open(it, it.dir)); // 숨겨야 보이던 자리는 찍을 때 본 그대로
  if (it.view) got = mine(it.view);
  else if (under) got = md.withHide(it.hid, () => look(true, true));
  if (!got)
    got = md.withHide(null, () => {
      const g = look(false) || look(false, true);
      return g && it.hid && seen(g) < 0.7 ? null : g;
    });
  if (!got) for (const h of hidesOf(it, md)) if (!got) got = md.withHide(h, () => look(true, true));
  if (!got) got = md.withHide(null, () => look(false, true) || lone()); // 다 보이는 채로 먼저, 안 되면 숨기고 찍은 그때 모습으로
  const memo = memoWords(it.memo.trim()) || both('(메모 없음)', '(no note)'),
    ls = wrap(cv(1, 1).getContext('2d'), memo, W - 130, 31, 700),
    Y = 96 + (ls.length - 1) * 38,
    out = cv(W, H + Y),
    g = out.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, W, H + Y);
  g.imageSmoothingQuality = 'high';
  let note = '',
    pr;
  if (got) {
    g.drawImage(got.s.c, cw, Y, zw, H);
    pr = got.c.project(it.P);
    if (got.alone) note = both('가려진 곳이라 이 부위만 놓고 본 모습', 'Hidden spot, shown with only this part');
    else if (got.hide) note = both('앞에 있는 것을 숨기고 본 모습', 'Shown with what is in front hidden');
    inf.eye = it.view || { yaw: got.c.yaw, pitch: got.c.pitch, f: field / D, off: [0, 0, 0], hide: got.hide, alone: got.alone };
  } else {
    // 어디서도 안 보이면 그 부위만, 바로 앞을 잘라 내고 본다
    const nn = it.n,
      up = Math.abs(nn[1]) > 0.93 ? [0, 0, nn[1] > 0 ? -1 : 1] : [0, 1, 0],
      r = norm(cross(up, nn)),
      u = cross(nn, r),
      k = 2 / field,
      eps = D * 0.012,
      far = D * 0.6,
      m = new Float32Array(16),
      a = H / zw;
    for (let i = 0; i < 3; i++) {
      m[i * 4] = r[i] * k * a;
      m[i * 4 + 1] = u[i] * k;
      m[i * 4 + 2] = (-nn[i] * 2) / (far + eps);
    }
    m[12] = -dot(r, it.P) * k * a;
    m[13] = -dot(u, it.P) * k;
    m[14] = (dot(nn, it.P) * 2) / (far + eps) + (2 * eps) / (far + eps) - 1;
    m[15] = 1;
    const s = shot(
      X,
      T,
      [{ mvp: m, nrm: new Float32Array([r[0], u[0], nn[0], r[1], u[1], nn[1], r[2], u[2], nn[2]]), parts: [it.part], tile: 0 }],
      zw,
      H,
      { ids: false, cap: true, fill: 0, edge: 2.3, only },
    );
    g.drawImage(s.c, cw, Y, zw, H);
    pr = [zw / 2, H / 2];
    note = both('가려진 곳이라 앞을 잘라 내고 본 모습', 'Hidden spot, shown with the front cut away');
    const q = make(nn);
    inf.eye = { yaw: q.yaw, pitch: q.pitch, f: field / D, off: [0, 0, 0], hide: false };
  }
  const c2 = got ? got.c2 : round(it.n),
    s2 = got ? got.s2 : wide(c2, false);
  g.drawImage(s2.c, 0, Y, cw, H);
  const at2 = got ? got.c.target : ctr,
    p2 = c2.project(at2),
    bx = clamp(field / c2.px(at2) / 2, 16, cw);
  g.save();
  g.beginPath();
  g.rect(3, Y + 3, cw - 8, H - 6);
  g.clip();
  if (c2.lost) g.setLineDash([10, 8]);
  const rx0 = Math.max(9, p2[0] - (bx * zw) / H),
    rx1 = Math.min(cw - 12, p2[0] + (bx * zw) / H),
    ry0 = Math.max(9, p2[1] - bx),
    ry1 = Math.min(H - 9, p2[1] + bx);
  for (const [lw, c] of [
    [5, '#fff'],
    [2.5, colorOf(it)],
  ]) {
    g.lineWidth = lw;
    g.strokeStyle = c;
    g.strokeRect(rx0, Y + ry0, rx1 - rx0, ry1 - ry0);
  } // 그림 밖으로 나가면 안쪽에서 닫는다
  g.restore();
  if (it.kind === 'point') target(g, it, cw + pr[0], Y + pr[1], ghost);
  g.fillStyle = '#fff';
  g.fillRect(0, 0, W, Y);
  g.fillRect(cw - 2, Y, 4, H);
  badge(g, 48, 48, 28, it, n);
  text(
    g,
    both(
      inf.place + (it.kind === 'area' ? ', 칠한 곳' : '') + (note ? '  (' + note + ')' : ''),
      inf.place + (it.kind === 'area' ? ' (painted area)' : '') + (note ? '. ' + note : ''),
    ),
    94,
    27,
    23,
    '#5d6678',
  );
  ls.forEach((t, i) => text(g, t, 94, 66 + i * 38, 31, it.memo.trim() ? '#1b2130' : '#5d6678', 700));
  if (got && note) {
    // 숨기거나 떼어 낸 자리의 하늘색이 흠이나 무늬로 보이지 않게
    const px = g.getImageData(cw, Y, zw, H).data;
    let q = 0;
    for (let i = 0; i < px.length; i += 16)
      if (Math.abs(px[i] - 175) < 5 && Math.abs(px[i + 1] - 207) < 5 && Math.abs(px[i + 2] - 241) < 5) q++;
    if (q > 60) {
      const t = got.alone
        ? both('하늘색은 부위를 떼어 낸 자리', 'Light blue: where parts were separated')
        : both('하늘색은 앞을 숨긴 자리', 'Light blue: where the front was hidden');
      g.font = `500 21px ${F}`;
      const w = g.measureText(t).width;
      g.fillStyle = '#ffffffe6';
      g.beginPath();
      g.roundRect(W - w - 66, Y + H - 52, w + 54, 40, 8);
      g.fill();
      g.fillStyle = '#afcff1';
      g.strokeStyle = '#86aedb';
      g.lineWidth = 1;
      g.beginPath();
      g.arc(W - w - 44, Y + H - 32, 8, 0, 7);
      g.fill();
      g.stroke();
      text(g, t, W - 26, Y + H - 32, 21, '#5d6678', 500, 'right');
    }
  }
  inf.note = note;
  inf.top = Y;
  const open = note && md.withHide(null, () => L.some(({ d }) => md.seenFrom(it, make(d).eye)));
  inf.shut = !note || (open && it.kind !== 'area') ? 0 : open ? 1 : 2;
  /* 앞을 숨기고 찍었어도 그냥 보이는 자리면 가려진 곳이라고 적지 않는다 */ return out;
}

// ───────── 자리 정보 ─────────
function toJSON(X, info, texs, masks, base) {
  const { S, M } = X,
    B = [unturn(M, M.bb.min), unturn(M, M.bb.max)],
    ranges = l => {
      const o = [];
      for (const v of l) {
        const e = o[o.length - 1];
        if (e && e[1] === v - 1) e[1] = v;
        else o.push([v, v]);
      }
      return o;
    };
  return {
    tool: both('3D 콕', '3D Kok'),
    version: 1,
    note: both(
      '좌표는 GLB 장면의 자리예요. 노드의 이동, 회전, 크기를 적용한 값이고 단위는 파일 그대로예요. 왼쪽과 오른쪽은 모델 자신 기준이에요. triangle은 0부터 세요.' +
        (M.uvInfo.has ? ' uv는 왼쪽 위가 (0, 0)이에요.' : '') +
        (masks.length
          ? ' 흑백 그림은 흰색이 칠한 곳이에요.' +
            (info.some(o => o.share)
              ? ' textureShared가 있는 번호는 다른 면도 같은 텍스처 자리를 쓰니, 그 자리를 고치면 그 면도 함께 바뀌어요.'
              : '')
          : ''),
      'Coordinates are positions in the GLB scene, with node translation, rotation and scale applied, in the units of the file. Left and right are the model’s own. Triangles count from 0.' +
        (M.uvInfo.has ? ' In uv, the top left is (0, 0).' : '') +
        (masks.length
          ? ' In the masks, white is the painted area.' +
            (info.some(o => o.share)
              ? ' Marks with textureShared use the same texture place as other faces, so fixing that place changes those faces too.'
              : '')
          : ''),
    ),
    model: {
      file: S.name,
      triangles: M.srcF,
      vertices: M.srcV,
      boundsMin: B[0].map((v, i) => Math.min(v, B[1][i])),
      boundsMax: B[0].map((v, i) => Math.max(v, B[1][i])),
      parts: S.parts.map(p => partName(p.name)),
      textures: M.uvInfo.has ? texs.filter(t => t.image >= 0).map(t => ({ name: tr(t.name), width: t.w, height: t.h })) : [],
    },
    overview: NAME.all,
    ...(masks.some(m => !m.ix) ? { maskAll: masks.filter(m => !m.ix).map(m => m.file) } : {}),
    marks: S.items.map((it, i) => {
      const o = info[i],
        p = o.src.prim,
        t = texs.find(q => q.mats.has(p.material)),
        j = {
          number: i + 1,
          type: it.kind === 'area' ? 'area' : 'point',
          memo: it.memo.trim(),
          part: partName(S.parts[it.part].name),
          side: o.side,
          detail: o.fine,
          ...(o.also && o.also.length ? { alsoOn: o.also } : {}),
          closeup: o.closeup,
          position: o.P,
          normal: o.nrm,
          node: p.nodeName,
          mesh: p.meshName,
          primitive: p.primitive,
          material: p.material >= 0 ? M.mats[p.material].name || '' : '',
          triangle: o.src.tri,
        };
      if (o.share) j.textureShared = it.kind === 'area' ? { paintedPart: +o.share.toFixed(2) } : { otherPlaces: o.share };
      if (o.uv) {
        j.uv = o.uv;
        if (t && t.image >= 0) {
          j.texture = tr(t.name);
          j.texturePixel = [Math.floor((o.uv[0] - Math.floor(o.uv[0])) * t.w), Math.floor((o.uv[1] - Math.floor(o.uv[1])) * t.h)];
        }
      }
      if (it.kind === 'area') {
        j.boundsMin = unturn(M, o.box.min);
        j.boundsMax = unturn(M, o.box.max);
        const a = j.boundsMin,
          b = j.boundsMax;
        j.boundsMin = a.map((v, k) => Math.min(v, b[k]));
        j.boundsMax = a.map((v, k) => Math.max(v, b[k]));
        if (o.maskFiles) j.masks = o.maskFiles;
        if (o.pieces) j.texturePieces = o.pieces;
        j.triangleCount = o.faces.length;
        if (!M.uvInfo.has) j.triangleRanges = ranges(o.faces);
      }
      return j;
    }),
  };
}
const texel = o => [0, 1].map(d => Math.floor((o.uv[d] - Math.floor(o.uv[d])) * (d ? o.tex.h : o.tex.w)));
const also = (it, o) =>
  it.kind !== 'area'
    ? ''
    : both(
        ' (칠한 곳' + (o.also && o.also.length ? '. ' + o.also.join(', ') + '에도 걸쳐 있음' : '') + ')',
        ' (painted area' + (o.also && o.also.length ? ', also covers ' + o.also.join(', ') : '') + ')',
      );
const texLine = (X, it, o, on, full) => {
  if (!on || !(o.uv && o.tex && o.tex.w))
    return o.maskFiles && o.maskFiles.length
      ? both(
          '\n   텍스처: ' + o.maskFiles.map(f => (full ? f : f.slice(NAME.tex.length))).join(', ') + '의 흰 곳',
          '\n   Texture: white area of ' + o.maskFiles.map(f => (full ? f : f.slice(NAME.tex.length))).join(', '),
        )
      : '';
  const h = both(
      (X.M.mats[o.src.prim.material].mapKind || '기본색') +
        ' 텍스처' +
        (o.texName ? ' "' + o.texName + '"' : '') +
        (full ? ' ' + o.tex.w + '×' + o.tex.h : ''),
      (X.M.mats[o.src.prim.material].mapKind ? tr(X.M.mats[o.src.prim.material].mapKind) : 'base color') +
        ' texture' +
        (o.texName ? ' "' + tr(o.texName) + '"' : '') +
        (full ? ' ' + o.tex.w + '×' + o.tex.h : ''),
    ),
    m =
      o.maskFiles && o.maskFiles.length
        ? both(
            o.maskFiles.map(f => (full ? f : f.slice(NAME.tex.length))).join(', ') + '의 흰 곳',
            'white area of ' + o.maskFiles.map(f => (full ? f : f.slice(NAME.tex.length))).join(', '),
          )
        : '',
    [x, y] = texel(o);
  return both(
    '\n   텍스처: ' +
      h +
      '에서 ' +
      (m ? m + (o.pieces > 1 ? ' (' + o.pieces + '조각에 흩어져 있음)' : '') : '가로 ' + x + ', 세로 ' + y + '픽셀 근처'),
    '\n   Texture: ' +
      h +
      ', ' +
      (m ? m + (o.pieces > 1 ? ' (spread over ' + o.pieces + ' pieces)' : '') : 'around pixel x ' + x + ', y ' + y),
  );
}; // 픽셀은 왼쪽 위가 0, 0
function humanText(X, info, masks, marked) {
  // 동료나 외주에게 보낼 짧은 글
  const { S } = X,
    N = S.items.length,
    nm = S.name.replace(/\.glb$/i, ''),
    L = [
      both(
        nm + (/모델$/.test(nm) ? '' : ' 모델') + '에서 고칠 곳 ' + N + '군데예요.',
        nm + ': ' + N + (N === 1 ? ' place' : ' places') + ' to fix.',
      ),
      both(
        '방향은 전체 그림의 "앞모습"을 모델의 앞으로 보고, 왼쪽과 오른쪽은 모델 자신을 기준으로 적었어요.',
        '"Front" in the overview is the front of the model. Left and right are the model’s own.',
      ),
      '',
    ];
  S.items.forEach((it, i) => {
    const o = info[i];
    if (i) L.push('');
    L.push(
      both(
        i +
          1 +
          '. ' +
          (it.memo.trim() || '(메모 없음)') +
          '\n   자리: ' +
          o.place +
          (o.fine ? ', ' + o.fine : '') +
          also(it, o) +
          (o.shut ? '. ' + (o.shut < 2 ? '일부가 ' : '') + '다른 것에 가려진 곳' : '') +
          texLine(X, it, o, marked.length),
        i +
          1 +
          '. ' +
          (memoWords(it.memo.trim()) || '(no note)') +
          '\n   Where: ' +
          o.place +
          (o.fine ? ', ' + o.fine : '') +
          also(it, o) +
          (o.shut ? '. ' + (o.shut < 2 ? 'Partly behind something else' : 'Behind something else') : '') +
          texLine(X, it, o, marked.length),
      ),
    );
  });
  const sh = info.filter(o => o.share).map(o => o.n);
  L.push(
    '',
    both(
      '함께 보낸 전체 그림에 같은 번호가 찍혀 있고, 확대 그림은 번호마다 가까이 본 모습이에요.',
      'The attached overview has the same numbers, and there is one close-up for each number.',
    ),
  );
  if (marked.length) {
    L.push(
      both(
        '텍스처를 고칠 때는 "' +
          NAME.tex.slice(0, -1) +
          '" 폴더의 "' +
          marked
            .map(f => f.slice(NAME.tex.length))
            .slice(0, 3)
            .join('", "') +
          '" 그림에서 자리를 찾으세요.' +
          (X.raws && X.raws.length === 1
            ? ' 고칠 텍스처는 같은 폴더의 "' + X.raws[0] + '"예요.'
            : X.raws && X.raws.length
              ? ' 고칠 텍스처는 같은 폴더의 "2_원래_텍스처" 그림들이에요.'
              : '') +
          ' 픽셀은 텍스처의 왼쪽 위를 0, 0으로 셌어요.',
        'To fix the texture, find the spot in "' +
          marked
            .map(f => f.slice(NAME.tex.length))
            .slice(0, 3)
            .join('", "') +
          '" in the "' +
          NAME.tex.slice(0, -1) +
          '" folder.' +
          (X.raws && X.raws.length === 1
            ? ' The texture to fix is "' + X.raws[0] + '" in the same folder.'
            : X.raws && X.raws.length
              ? ' The textures to fix are the "2_original_texture" pictures in the same folder.'
              : '') +
          ' Pixels count from 0, 0 at the top left of the texture.',
      ),
    );
  }
  if (sh.length)
    L.push(
      both(
        runs(sh) + '번은 다른 면도 같은 텍스처 자리를 써서, 고치면 그쪽도 함께 바뀌어요.',
        '#' +
          runs(sh) +
          (sh.length > 1 ? ' share their texture places' : ' shares its texture place') +
          ' with other faces, so fixing it changes those too.',
      ),
    );
  return L.join('\n');
}
function aiText(X, info, base, masks, marked) {
  const { S } = X,
    L = [
      both(
        '3D 모델 파일 "' + S.name + '"에서 고칠 곳이 ' + S.items.length + '군데 있어요.',
        'The 3D model file "' + S.name + '" has ' + S.items.length + (S.items.length === 1 ? ' place' : ' places') + ' to fix.',
      ),
      both(
        '왼쪽과 오른쪽은 보는 사람이 아니라 모델 자신을 기준으로 해요.' +
          (info.some(o => o.uv && o.tex) ? ' 텍스처 픽셀은 왼쪽 위를 0, 0으로 셌어요.' : ''),
        'Left and right are the model’s own, not the viewer’s.' +
          (info.some(o => o.uv && o.tex) ? ' Texture pixels count from 0, 0 at the top left.' : ''),
      ),
      '',
      both(
        '함께 붙인 전체 그림(' +
          NAME.all +
          ')에 같은 번호가 찍혀 있어요. 위 줄은 모델을 네 방향에서 본 모습이고, 아래는 부위를 떼어 펼친 모습이에요.' +
          (S.items.some(i => i.kind === 'area') ? ' 색 빗금은 고칠 자리를 칠한 표시예요. 모델의 색이 아니에요.' : ''),
        'The attached overview (' +
          NAME.all +
          ') has the same numbers. The top row shows the model from four sides, and below it the parts are separated and laid out.' +
          (S.items.some(i => i.kind === 'area') ? ' Colored stripes mark the painted area to fix. They are not colors of the model.' : ''),
      ),
      '',
    ];
  S.items.forEach((it, i) => {
    const o = info[i];
    if (i) L.push('');
    L.push(
      i +
        1 +
        '. ' +
        (memoWords(it.memo.trim()) ||
          both('(메모 없음. 그림에서 이 자리를 봐 주세요)', '(no note. Please look at this spot in the picture)')),
    ); // 할 일을 늘 먼저 적는다
    L.push(
      both(
        '   자리: ' +
          o.place +
          (o.fine ? ', ' + o.fine : '') +
          ', 맨 아래에서 전체 높이의 ' +
          (o.span ? o.span.map(v => Math.round(v * 100)).join('~') : Math.round(o.h * 100)) +
          '%' +
          also(it, o) +
          (o.shut ? '. ' + (o.shut < 2 ? '일부가 ' : '') + '다른 것에 가려진 곳' : '') +
          texLine(X, it, o, true, true),
        '   Where: ' +
          o.place +
          (o.fine ? ', ' + o.fine : '') +
          ', at ' +
          (o.span ? o.span.map(v => Math.round(v * 100)).join('-') : Math.round(o.h * 100)) +
          '% of the full height from the bottom' +
          also(it, o) +
          (o.shut ? '. ' + (o.shut < 2 ? 'Partly behind something else' : 'Behind something else') : '') +
          texLine(X, it, o, true, true),
      ),
    );
    if (o.share)
      L.push(
        both(
          '   주의: ' +
            (it.kind === 'area'
              ? '칠한 곳의 ' + Math.max(1, Math.round(o.share * 100)) + '%는 다른 면과 같은 텍스처 자리를 써요'
              : '이 텍스처 자리를 다른 ' + (o.share >= 99 ? '여러' : o.share) + '곳도 함께 써요'),
          '   Note: ' +
            (it.kind === 'area'
              ? Math.max(1, Math.round(o.share * 100)) + '% of the painted area uses the same texture place as other faces'
              : o.share >= 99
                ? 'many other places use this same texture place'
                : o.share + (o.share === 1 ? ' other place uses' : ' other places use') + ' this same texture place'),
        ),
      );
  });
  const used = info.filter(o => o.uv && o.tex).map(o => X.M.mats[o.src.prim.material]),
    maps = [
      [both('빛나는 색(emissive)', 'emissive'), 'emissiveImage'],
      [both('노멀', 'normal'), 'normal'],
    ]
      .filter(([, k]) => used.some(m => m[k] >= 0 && m.image >= 0))
      .map(q => q[0]);
  L.push(
    '',
    both('더 볼 파일 (붙였으면 참고하세요)', 'More files (use them if attached)'),
    both('- ' + NAME.zoom + ' : 번호마다 가까이 본 그림이에요.', '- ' + NAME.zoom + ' : a close-up of each number.'),
  );
  if (marked.length)
    L.push(
      both(
        '- ' +
          (marked.length > 3 ? NAME.tex + '1_번호_찍힌_텍스처_….png' : marked.join(', ')) +
          ' : 원래 텍스처 위에 번호와 칠한 곳을 표시한 그림이에요.',
        '- ' +
          (marked.length > 3 ? NAME.tex + '1_numbered_texture_….png' : marked.join(', ')) +
          ' : the original texture with the numbers and painted areas on it.',
      ),
    );
  if (X.raws && X.raws.length)
    L.push(
      both(
        '- ' + NAME.tex + (X.raws.length === 1 ? X.raws[0] : '2_원래_텍스처_…') + ' : 고칠 원래 텍스처예요. 번호는 없어요.',
        '- ' + NAME.tex + (X.raws.length === 1 ? X.raws[0] : '2_original_texture_…') + ' : the original texture to fix. No numbers on it.',
      ),
    );
  if (masks.length)
    L.push(
      both(
        '- ' +
          NAME.tex +
          '3_흑백_….png : 칠한 곳을 원래 텍스처 자리로 옮긴 흑백 그림이에요. ' +
          (X.M.uvInfo.img
            ? '원래 텍스처와 크기와 자리가 같고'
            : '모델에 텍스처 그림이 없어서 2048×2048 크기로 만들었고 자리는 UV 그대로예요.') +
          ' 흰색이 칠한 곳이에요.' +
          (X.M.uvInfo.kinds.length ? ' 색 텍스처가 없는 재질은 ' + X.M.uvInfo.kinds.join(', ') + ' 텍스처에 맞췄어요.' : ''),
        '- ' +
          NAME.tex +
          '3_mask_….png : masks of the painted areas (white = painted), laid out like the texture. ' +
          (X.M.uvInfo.img
            ? 'Same size and layout as the original texture.'
            : 'The model has no texture picture, so they are 2048×2048 and follow the UV coordinates.') +
          ' White is the painted area.' +
          (X.M.uvInfo.kinds.length
            ? ' Materials without a color texture follow the ' + X.M.uvInfo.kinds.map(tr).join(', ') + ' texture.'
            : ''),
      ),
    );
  if (maps.length)
    L.push(
      both(
        '- 이 모델은 ' +
          maps.join(', ') +
          ' 텍스처도 기본색과 같은 자리를 써요. 고칠 무늬가 기본색 텍스처에 안 보이면 그쪽 텍스처를 보세요.',
        '- The ' +
          maps.join(' and ') +
          (maps.length > 1 ? ' textures' : ' texture') +
          ' of this model uses the same layout as the base color. If the pattern to fix is not in the base color texture, look there.',
      ),
    );
  L.push(
    both(
      '- ' + (X.json || NAME.json) + ' : 좌표와 면 번호예요. 프로그램으로 고칠 때 쓰세요.',
      '- ' + (X.json || NAME.json) + ' : coordinates and triangle numbers. Use it when fixing with a program.',
    ),
    '',
    ...(info.some(o => o.share)
      ? [
          both(
            '주의: ' +
              runs(info.filter(o => o.share).map(o => o.n)) +
              '번은 여러 면이 같은 텍스처 자리를 나눠 써요. 텍스처를 고치면 다른 면도 함께 바뀌니, 그래도 되는지 먼저 알려 주세요.',
            'Careful: on #' +
              runs(info.filter(o => o.share).map(o => o.n)) +
              ', several faces share the same texture place. Fixing the texture changes the other faces too, so tell me first whether that is all right.',
          ),
        ]
      : []),
    both(
      '번호가 찍힌 곳만 고치고 나머지는 그대로 두세요. 번호별로 무엇을 어떻게 바꿨는지 알려 주세요.',
      'Fix only the numbered places and leave the rest as it is. Tell me what you changed for each number and how.',
    ),
  );
  return L.join('\n');
}
