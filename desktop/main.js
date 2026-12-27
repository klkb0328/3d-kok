// 3D 콕 윈도우 프로그램. 화면은 app.html(3D 콕 HTML 그대로)이고, 여기서는 창과 파일만 맡는다
'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, session, protocol, screen, nativeTheme, Menu } = require('electron');
const fs = require('fs'),
  fsp = fs.promises,
  path = require('path');

const HOME = 'kok://app/',
  TYPES = /\.(kok|glb|zip)$/i;
const SIZE = { width: 1440, height: 900, minWidth: 760, minHeight: 520 }; // 처음 창 크기 (화면 픽셀)
let en = false; // 화면이 고른 말. 창의 이름과 물음도 그 말로 한다
const both = (ko, eng) => (en ? eng : ko),
  NAME = () => both('3D 콕', '3D Kok');
const HANG = 6000; // 닫기를 누르고 이만큼(밀리초) 화면이 답하지 않으면 그냥 닫을지 묻는다

// ───────── 켜기 ─────────
app.setName('3D 콕');
app.setPath('userData', path.join(app.getPath('appData'), '3d-kok'));
app.setAppUserModelId('app.kok3d.desktop');
app.commandLine.appendSwitch('enable-unsafe-swiftshader'); // 그래픽 카드를 못 쓰는 컴퓨터에서도 느리게나마 열리게. 보여 주는 것은 이 프로그램의 화면뿐이다
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND');
app.commandLine.appendSwitch('no-proxy-server'); // 어떤 주소로도 나가지 않는다
protocol.registerSchemesAsPrivileged([{ scheme: 'kok', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

const given = (argv, cwd) =>
  argv
    .slice(1)
    .filter(a => !a.startsWith('-') && TYPES.test(a))
    .map(a => path.resolve(cwd, a));
let win = null,
  first = given(process.argv, process.cwd())[0] || null,
  giving = null,
  ready = false,
  closing = 0; // giving: 건넸지만 화면이 아직 다 열지 못한 파일. 화면을 다시 열면 또 준다
if (!app.requestSingleInstanceLock({ files: given(process.argv, process.cwd()) }))
  app.quit(); // 이미 켜져 있으면 그 창에서 연다
else {
  app.on('second-instance', (e, argv, cwd, more) => {
    const f = more && more.files && more.files[0];
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
    if (f) hand(f);
  });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(start);
}

async function start() {
  Menu.setApplicationMenu(null);
  nativeTheme.themeSource = 'light'; // 화면이 밝은 색이라 창 테두리도 맞춘다
  const s = session.defaultSession,
    page = fs.readFileSync(path.join(__dirname, 'app.html'));
  const csp =
    "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; worker-src blob:; style-src 'unsafe-inline'; img-src blob: data:; font-src data:; connect-src blob: data:";
  protocol.handle('kok', q =>
    new URL(q.url).pathname === '/'
      ? new Response(page, { headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': csp } })
      : new Response('', { status: 404 }),
  );
  s.webRequest.onBeforeRequest((d, ok) => ok({ cancel: !/^(kok|blob|data|devtools):/.test(d.url) })); // 인터넷으로는 아무것도 보내지 않는다
  s.setPermissionRequestHandler((w, p, ok) => ok(p === 'clipboard-sanitized-write'));
  s.setPermissionCheckHandler((w, p) => p === 'clipboard-sanitized-write');
  s.setSpellCheckerEnabled(false);
  s.on('will-download', e => e.preventDefault());
  open();
}

// ───────── 창 ─────────
const PLACE = () => path.join(app.getPath('userData'), 'window.json');
const SPOKE = () => path.join(app.getPath('userData'), 'language'); // 지난번에 고른 말. 화면이 뜨기 전에 쓸 말을 정한다
const spoke = () => {
  try {
    return fs.readFileSync(SPOKE(), 'utf8') === 'en';
  } catch (e) {
    return !app.getPreferredSystemLanguages().some(l => /^ko/i.test(l));
  }
};
function open() {
  en = spoke();
  let at = {};
  try {
    at = JSON.parse(fs.readFileSync(PLACE(), 'utf8'));
  } catch (e) {
    /* 처음 켬 */
  }
  const seen =
      at.width > 0 &&
      screen
        .getAllDisplays()
        .some(
          ({ workArea: a }) => at.x < a.x + a.width - 80 && at.x + at.width > a.x + 80 && at.y >= a.y - 8 && at.y < a.y + a.height - 40,
        ),
    area = screen.getPrimaryDisplay().workAreaSize;
  const box = seen
    ? { x: at.x, y: at.y, width: at.width, height: at.height }
    : { width: Math.min(SIZE.width, area.width), height: Math.min(SIZE.height, area.height) };
  win = new BrowserWindow({
    ...box,
    minWidth: SIZE.minWidth,
    minHeight: SIZE.minHeight,
    title: NAME(),
    show: false,
    backgroundColor: '#eef1f5',
    ...(process.platform === 'win32' ? {} : { icon: path.join(__dirname, 'build', 'icon.png') }),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      webgl: true,
      backgroundThrottling: true,
    },
  });
  if (at.max || (!seen && area.width <= SIZE.width)) win.maximize();
  win.once('ready-to-show', () => win.show());
  const c = win.webContents;
  c.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  c.on('will-navigate', (e, u) => {
    if (u !== HOME) e.preventDefault();
  });
  c.on('context-menu', (e, m) => menu(m));
  c.on('render-process-gone', (e, d) => {
    if (d.reason === 'clean-exit' || !win) return;
    const k = dialog.showMessageBoxSync(win, {
      type: 'warning',
      title: NAME(),
      message: both('화면이 멈췄어요', 'The window stopped working'),
      detail: both(
        '컴퓨터의 메모리가 모자랐을 수 있어요. 자동으로 저장된 데까지 이어서 할 수 있어요.',
        'Your computer may have run out of memory. You can continue from the last automatic save.',
      ),
      buttons: [both('다시 열기', 'Open again'), both('닫기', 'Close')],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    if (k) win.destroy();
    else {
      ready = false;
      c.reload();
    }
  });
  let stuck = false;
  win.on('unresponsive', () => (stuck = true));
  win.on('responsive', () => (stuck = false));
  win.on('close', () => {
    try {
      const b = win.getNormalBounds();
      fs.writeFileSync(PLACE(), JSON.stringify({ ...b, max: win.isMaximized() }));
    } catch (e) {
      /* 다음에는 처음 크기로 */
    }
    clearTimeout(closing);
    closing = setTimeout(() => {
      if (
        win &&
        stuck &&
        dialog.showMessageBoxSync(win, {
          type: 'warning',
          title: NAME(),
          message: both('프로그램이 답하지 않아요', 'The program is not responding'),
          detail: both('큰 모델을 다루는 중이면 조금 더 기다려 주세요.', 'If it is working on a large model, please wait a little longer.'),
          buttons: [both('기다리기', 'Wait'), both('그냥 닫기', 'Close anyway')],
          defaultId: 0,
          cancelId: 0,
          noLink: true,
        })
      )
        win.destroy();
    }, HANG);
  });
  win.on('closed', () => {
    clearTimeout(closing);
    win = null;
  });
  win.loadURL(HOME);
}
function menu(m) {
  // 글 칸과 그림에서만 뜨는 오른쪽 클릭 차림표
  const t = [],
    c = win.webContents,
    on = m.editFlags;
  if (m.isEditable)
    t.push(
      { label: both('잘라내기', 'Cut'), enabled: on.canCut, click: () => c.cut() },
      { label: both('복사', 'Copy'), enabled: on.canCopy, click: () => c.copy() },
      { label: both('붙여넣기', 'Paste'), enabled: on.canPaste, click: () => c.paste() },
      { type: 'separator' },
      { label: both('모두 고르기', 'Select all'), click: () => c.selectAll() },
    );
  else if (m.mediaType === 'image') t.push({ label: both('그림 복사', 'Copy image'), click: () => c.copyImageAt(m.x, m.y) });
  else if (m.selectionText.trim()) t.push({ label: both('복사', 'Copy'), click: () => c.copy() });
  if (t.length) Menu.buildFromTemplate(t).popup({ window: win });
}

// ───────── 파일 ─────────
const why = e =>
  both(
    ...({
      ENOSPC: ['디스크에 빈 곳이 모자라요.', 'There is not enough space on the disk.'],
      EROFS: ['쓸 수 없는 곳이에요.', 'This location is read-only.'],
      EACCES: ['이 폴더나 파일에는 쓸 수 없게 되어 있어요.', 'You do not have permission to write to this folder or file.'],
      EPERM: [
        '이 폴더나 파일에는 쓸 수 없게 되어 있거나, 다른 프로그램이 쓰고 있어요.',
        'You do not have permission to write here, or another program is using the file.',
      ],
      EBUSY: ['다른 프로그램이 이 파일을 쓰고 있어요.', 'Another program is using this file.'],
      ENOENT: ['폴더가 옮겨졌거나 지워졌어요.', 'The folder was moved or deleted.'],
    }[e && e.code] || ['파일을 쓰다가 막혔어요.', 'Something stopped the file from being written.']),
  );
async function read(p) {
  const name = path.basename(p);
  try {
    const st = await fsp.stat(p);
    if (st.size > 2e9)
      return {
        name,
        why: both(
          '"' + name + '" 파일이 너무 커요. 2GB보다 작은 파일을 넣어 주세요.',
          '"' + name + '" is too large. Please use a file smaller than 2 GB.',
        ),
      };
    return { name, path: p, mtime: Math.floor(st.mtimeMs), bytes: new Uint8Array(await fsp.readFile(p)) };
  } catch (e) {
    return {
      name,
      why: both(
        '"' + name + '" 파일이 옮겨졌거나 다른 프로그램이 쓰고 있을 수 있어요.',
        '"' + name + '" may have been moved, or another program may be using it.',
      ),
    };
  }
}
async function hand(p) {
  if (!ready) {
    first = p;
    return;
  }
  const d = await read(p);
  if (win) win.webContents.send('file', d);
} // 켜지는 중이면 화면이 물어볼 때 준다
const mine = e => win && e.sender === win.webContents && e.senderFrame && e.senderFrame.url.startsWith(HOME);
ipcMain.handle('first', async e => {
  if (!mine(e)) return null;
  const p = first || giving;
  first = null;
  giving = p;
  ready = true;
  return p ? read(p) : null;
});
ipcMain.on('got', () => (giving = null));
ipcMain.on('lang', (e, v) => {
  if (!mine(e)) return;
  const now = v === 'en';
  en = now;
  try {
    fs.writeFileSync(SPOKE(), now ? 'en' : 'ko');
  } catch (x) {
    /* 다음에는 컴퓨터의 말을 따른다 */
  }
});
ipcMain.on('close', e => {
  if (mine(e)) win.destroy();
});
const wrote = new Set(); // 이 프로그램이 쓴 파일. 폴더 열기는 이것만 된다
ipcMain.on('show', (e, p) => {
  if (mine(e) && wrote.has(p)) shell.showItemInFolder(p);
});
const there = p =>
  fsp.stat(p).then(
    s => s,
    () => null,
  );
ipcMain.handle('save', async (e, bytes, o) => {
  // ok 1: 저장했다, 0: 못 했다, -1: 그만뒀다, -2: 열었던 파일이 그 사이에 바뀌었다
  if (!mine(e)) return { ok: 0, why: '' };
  const ext = path.extname(o.name).toLowerCase();
  if (ext !== '.kok' && ext !== '.zip')
    return { ok: 0, why: both('이 이름으로는 저장할 수 없어요.', 'It cannot be saved under this name.') };
  let p = o.to && path.extname(o.to).toLowerCase() === '.kok' && ext === '.kok' ? o.to : '',
    old = p && (await there(p));
  if (p && old && o.mtime && Math.abs(Math.floor(old.mtimeMs) - o.mtime) > 1) return { ok: -2, name: path.basename(p) };
  if (!old) {
    // 처음 저장하거나, 열었던 파일이 없어졌다
    let dir = o.near ? path.dirname(o.near) : '';
    if (!dir || !(await there(dir))) dir = app.getPath(ext === '.zip' ? 'downloads' : 'documents');
    for (let at = path.join(dir, o.name); ;) {
      const r = await dialog.showSaveDialog(win, {
        title: ext === '.zip' ? both('내보낸 것 저장', 'Save the export') : both('작업 저장', 'Save your work'),
        defaultPath: at,
        buttonLabel: both('저장', 'Save'),
        filters: [
          ext === '.zip'
            ? { name: both('압축 파일', 'ZIP archive'), extensions: ['zip'] }
            : { name: both('3D 콕 작업 파일', '3D Kok project'), extensions: ['kok'] },
        ],
      });
      if (r.canceled || !r.filePath) return { ok: -1 };
      p = r.filePath;
      if (path.extname(p).toLowerCase() === ext) break;
      p += ext;
      if (!(await there(p))) break; // 이름 끝을 붙여서 있던 파일과 겹치면 한 번 더 묻는다
      if (
        dialog.showMessageBoxSync(win, {
          type: 'question',
          title: NAME(),
          message: both(
            '"' + path.basename(p) + '" 파일이 이미 있어요. 덮어쓸까요?',
            '"' + path.basename(p) + '" already exists. Replace it?',
          ),
          buttons: [both('덮어쓰기', 'Replace'), both('취소', 'Cancel')],
          defaultId: 1,
          cancelId: 1,
          noLink: true,
        }) === 0
      )
        break;
      at = p;
    }
  }
  try {
    await put(p, bytes);
  } catch (x) {
    return { ok: 0, name: path.basename(p), why: why(x) };
  }
  wrote.add(p);
  const st = await there(p);
  return { ok: 1, name: path.basename(p), path: p, mtime: st ? Math.floor(st.mtimeMs) : 0 };
});
async function put(p, bytes) {
  // 옆에 다 쓴 뒤에 바꿔 넣는다. 쓰다가 꺼져도 있던 파일이 깨지지 않게
  const t = p + '.' + process.pid + '.tmp',
    b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    const h = await fsp.open(t, 'w');
    try {
      await h.writeFile(b);
      await h.sync().catch(() => {});
    } finally {
      await h.close();
    }
  } catch (e) {
    await fsp.unlink(t).catch(() => {});
    if (e.code === 'ENOSPC' || !(await there(p))) throw e;
    return fsp.writeFile(p, b);
  } // 폴더에 새 파일은 못 만들어도 있던 파일에는 쓸 수 있을 때가 있다
  for (let i = 0; ; i++)
    try {
      return await fsp.rename(t, p);
    } catch (e) {
      if (i > 5 || !/EPERM|EACCES|EBUSY/.test(e.code)) {
        await fsp.unlink(t).catch(() => {});
        throw e;
      }
      await new Promise(r => setTimeout(r, 80 * (i + 1)));
    } // 백신이 잠깐 잡고 있을 때
}
