// 부위 이름과 순서. 화면과 클로드용 검수가 함께 쓴다
import { sideways } from './view.js';

export const PART_COL = [
  '#e4572e',
  '#2e86ab',
  '#76b041',
  '#f3a712',
  '#a23b72',
  '#29a19c',
  '#6c5ce7',
  '#c0b000',
  '#e07a9b',
  '#4a7c59',
  '#d17a22',
  '#5a7fd0',
  '#9c6644',
  '#00a6a6',
  '#b0578d',
  '#8a9a1b',
  '#d64550',
  '#3d8bfd',
  '#6b8e23',
  '#b86bd1',
];
const FOUR = { 왼팔: '왼쪽 앞다리', 오른팔: '오른쪽 앞다리', 왼다리: '왼쪽 뒷다리', 오른다리: '오른쪽 뒷다리' };
const nameParts = (M, names, k) => {
  if (k === 1) return ['모델'];
  const cnt = {},
    o = [];
  let n = 0;
  for (let i = 0; i < k; i++) {
    let nm = names[i];
    if (nm && FOUR[nm] && M.humanoid && sideways(M.bb)) nm = FOUR[nm];
    if (!nm) nm = '부위 ' + ++n;
    cnt[nm] = (cnt[nm] || 0) + 1;
    o.push(cnt[nm] > 1 ? nm + ' ' + cnt[nm] : nm);
  }
  return o;
};
export const ROLE = {
  머리: 'head',
  몸통: 'torso',
  왼팔: 'armL',
  오른팔: 'armR',
  '왼쪽 앞다리': 'foreL',
  '오른쪽 앞다리': 'foreR',
  '왼쪽 뒷다리': 'hindL',
  '오른쪽 뒷다리': 'hindR',
  꼬리: 'tail',
  왼다리: 'legL',
  오른다리: 'legR',
  다리: 'legs',
  옷자락: 'skirt',
  받침대: 'base',
  모자: 'hat',
};
function sortParts(M, L, k, names) {
  // 위에서 아래로, 사람 순서대로
  const y = new Float64Array(k),
    a = new Float64Array(k),
    P = M.nodePos;
  for (let i = 0; i < L.length; i++) {
    y[L[i]] += P[i * 3 + 1] * M.nodeArea[i];
    a[L[i]] += M.nodeArea[i];
  }
  const want = ['모자', '머리', '머리 장식', '몸통', '왼팔', '오른팔', '옷자락', '다리', '왼다리', '오른다리', '꼬리', '받침대'],
    rk = i => {
      const j = want.indexOf(names[i]);
      return j < 0 ? 5.5 : j;
    },
    ord = [...Array(k).keys()].sort((p, q) => rk(p) - rk(q) || y[q] / a[q] - y[p] / a[p]);
  const inv = [];
  ord.forEach((o, i) => (inv[o] = i));
  return { inv, L: L.map(v => inv[v]), names: ord.map(o => names[o]) };
}
export function autoParts(M, md) {
  const { L, k, names } = M.auto,
    s = sortParts(M, L, k, names),
    nm = nameParts(M, s.names, k),
    lab = md.fromNodes(s.L),
    to = M.auto.ofObj;
  if (to)
    for (let w = 0; w < md.nW; w++) {
      const o = M.objW[w];
      if (o < 255 && to[o] >= 0) lab[w] = s.inv[to[o]];
    }
  return { lab, parts: nm.map((n, i) => ({ name: n, color: PART_COL[i % PART_COL.length], role: ROLE[n] || '' })) };
}
export function levelParts(M, md, i) {
  if (i < 0) return autoParts(M, md);
  const { L, k } = M.levels[i],
    base = M.auto,
    over = Array.from({ length: k }, () => new Float64Array(base.k));
  for (let n = 0; n < L.length; n++) over[L[n]][base.L[n]] += M.nodeArea[n];
  const own = nm => base.names.indexOf(nm),
    tot = new Float64Array(base.k);
  base.L.forEach((v, n) => (tot[v] += M.nodeArea[n]));
  const has = (o, nm) => own(nm) >= 0 && o[own(nm)] > tot[own(nm)] * 0.5,
    names = over.map(o =>
      has(o, '몸통')
        ? '몸통'
        : has(o, '머리')
          ? '머리'
          : has(o, '왼다리') && has(o, '오른다리')
            ? '다리'
            : base.names[o.indexOf(Math.max(...o))],
    );
  const s = sortParts(M, L, k, names),
    nm = nameParts(M, s.names, k);
  return { lab: md.fromNodes(s.L), parts: nm.map((n, j) => ({ name: n, color: PART_COL[j % PART_COL.length], role: ROLE[n] || '' })) };
}
