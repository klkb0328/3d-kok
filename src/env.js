import { both } from './lang.js';
// 명령으로 돌 때는 창이 없다
const web = typeof window !== 'undefined';
// 어떤 창에서 열렸는지. 앱의 미리보기 창은 파일 받기 같은 것을 막아 두기도 한다
const swapped =
  web &&
  (() => {
    try {
      const u = URL.createObjectURL(new Blob(['x']));
      URL.revokeObjectURL(u);
      return !u.startsWith('blob:');
    } catch (e) {
      return true;
    }
  })();
export const framed = web && window.self !== window.top;
export const preview = swapped || (framed && /(^|\.)claude(usercontent)?\.(ai|com)$/.test(location.hostname));
export const GET = () => both('이 HTML 파일을 내려받아 두 번 눌러 여세요', 'download this HTML file and double-click it');
// 클로드 링크로 열면 파일은 이 길로만 건넬 수 있다. 늦게 켜지거나 안 켜질 수도 있다
export const host = { files: null };
export const hostReady = (async () => {
  try {
    if (framed && window.claude && window.claude.use) host.files = (await window.claude.use('downloads')) || null;
  } catch (e) {
    /* 없는 창 */
  }
  return host.files;
})();
// 윈도우 프로그램으로 열렸을 때만 있다. 파일을 바로 열고, 열었던 파일에 덮어쓰는 길
export const desk = (web && window.kokDesk) || null; // { first, got, onFile, pathOf, save, show, close }
export const HERE = () => (desk ? both('이 컴퓨터', 'this computer') : both('이 브라우저', 'this browser'));
export const canFocus = () => !framed || !navigator.userActivation || navigator.userActivation.hasBeenActive; // 누르기 전에는 틀 안에서 초점을 옮길 수 없다
export const asDataURL = blob =>
  new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = () => no(r.error);
    r.readAsDataURL(blob);
  });
