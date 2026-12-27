// 화면의 말. 소스에는 한국어로 적고, 영어를 고르면 바꿔 보여 준다. 명령으로 쓸 때(Node)는 늘 한국어다
// 부위 이름과 자리 말은 안에서는 늘 한국어로 다루고(작업 파일도 그대로), 화면과 내보낸 글에 적을 때만 옮긴다
import { EN, PARTS, SIDES, SPOTS } from './english.js';

let en = false;
export const isEn = () => en;
export const setEn = v => (en = !!v);
// 말을 이어 붙인 문장은 그 자리에 두 말을 나란히 적는다
export const both = (ko, eng) => (en ? eng : ko);
// 처음에는 쓰는 사람의 브라우저가 한국어를 읽는다고 하면 한국어, 아니면 영어
const KEY = 'kok-lang';
export function firstLang() {
  let v = '';
  try {
    v = localStorage.getItem(KEY) || '';
  } catch (e) {
    /* 저장이 막힌 창 */
  }
  if (v) return v === 'en';
  return !(navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || 'ko']).some(l =>
    /^ko\b/i.test(l),
  );
}
export function keepLang() {
  try {
    localStorage.setItem(KEY, en ? 'en' : 'ko');
  } catch (e) {
    /* 저장이 막힌 창에서는 이번만 */
  }
}

// ───────── 정해진 말 (화면 틀, 파일을 여는 쪽이 보내는 안내) ─────────
export function tr(ko) {
  if (!en) return ko;
  if (EN[ko] !== undefined) return EN[ko];
  const m = /^이 파일은 내용 일부가 다른 파일\((.*)\)에 있어요\. 한 파일짜리 GLB로 다시 내보내 주세요\.$/s.exec(ko);
  if (m) return 'Part of this model is in another file (' + m[1] + '). Please export it again as a single GLB file.';
  const t = /^텍스처(\d+)(_\d+)?$/.exec(ko);
  return t ? 'Texture' + t[1] + (t[2] || '') : ko;
}
// index.html에 적힌 말. 화면을 그리기 전에 한 번 모아 두고, 언어를 바꿀 때마다 그 자리만 바꾼다
const fixed = [];
export function capture(root) {
  const add = (ko, set) => /[가-힣]/.test(ko || '') && fixed.push([ko, set]);
  for (const e of root.querySelectorAll('*'))
    for (const a of ['title', 'aria-label', 'placeholder']) add(e.getAttribute(a), v => e.setAttribute(a, v));
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) {
    const t = n;
    if (!/^(SCRIPT|STYLE)$/.test(t.parentNode.nodeName)) add(t.data, v => (t.data = v));
  }
}
export function relabel() {
  for (const [ko, set] of fixed) set(en ? ko.replace(ko.trim(), () => tr(ko.trim())) : ko);
}

// ───────── 부위 이름 ─────────
const NUM = /^(.+?)( \d+)?$/;
export function partName(n) {
  if (!en || !n) return n;
  const [, a, b] = NUM.exec(n) || [, n];
  return PARTS[a] ? PARTS[a] + (b || '') : n;
}
const back = new Map(Object.entries(PARTS).map(([k, v]) => [v.toLowerCase(), k]));
// 영어 화면에서 적은 이름이 정해진 이름이면 안에서는 한국어로 둔다. 그래야 한국어 화면에서도 읽힌다
export function koPart(n) {
  if (!en) return n;
  const [, a, b] = NUM.exec(n) || [, n];
  return back.has(a.toLowerCase()) ? back.get(a.toLowerCase()) + (b || '') : n;
}
const midName = n => {
  const [, a, b] = NUM.exec(n) || [, n];
  if (!PARTS[a]) return '"' + n + '"';
  return (/^(부위|새 부위)$/.test(a) ? '' : 'the ') + PARTS[a].toLowerCase() + (b || '');
}; // 문장 가운데에 적는 부위 이름

// ───────── 자리 말 ─────────
// "왼팔 바깥쪽" → "Left arm, outer side". name: 부위 이름(안에서 쓰는 것)
export const sideWords = s => {
  if (!en) return s;
  const m = /^(.+?)의 움푹 들어간 곳$/.exec(s),
    i = /^(.+) 안쪽 면$/.exec(s);
  return m ? 'recess on the ' + (SIDES[m[1]] || m[1]) : i ? (SIDES[i[1]] || i[1]) + ', inner face' : SIDES[s] || s;
};
export const placeWords = (s, name) => (!en || !s ? s : partName(name) + ', ' + sideWords(s.slice(name.length + 1)));
export const spotWords = s =>
  !en || !s
    ? s
    : s
        .split(', ')
        .map(w => {
          const near = /^(.+) 가까이$/.exec(w);
          return near ? 'near ' + midName(near[1]) : SPOTS[w] || w;
        })
        .join(', ');

// 클로드가 검수해 붙인 딱지. 메모 앞에 한국어로 적혀 있다
export const TAG = /^\[(잰 것|눈으로 봄)(, 의심)?\] {0,3}/;
export const memoWords = s =>
  !en ? s : s.replace(TAG, (_, a, b) => '[' + (a === '잰 것' ? 'measured' : 'seen by eye') + (b ? ', unsure' : '') + '] ');
// 언어를 바꿔도 예시와 저장할 이름이 섞이지 않게
export const SAMPLE = () => both('예시 모델.glb', 'Sample model.glb');
export const WORK = () => both('_작업', '_project');
