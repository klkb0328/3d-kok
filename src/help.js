// 도움말. 기능과 단축키를 한 화면에서 훑는다. 여기 적은 것은 test/help.mjs가 하나씩 해 보고 맞는지 본다
import { desk } from './env.js';
import { both } from './lang.js';
const el = (t, c, x) => {
  const e = document.createElement(t);
  if (c) e.className = c;
  if (x !== undefined) e.textContent = x;
  return e;
};
const icon = n => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
    u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  u.setAttribute('href', '#i-' + n);
  s.append(u);
  return s;
};

const steps = () => [
  both('GLB 파일을 이 창에 끌어다 놓아요', 'Drop a GLB file onto this window'),
  both('이상한 곳을 클릭하고 메모를 적어요', 'Click what looks wrong and write a note'),
  both('"내보내기"로 그림과 글을 만들어 보내요', 'Use "Export" to make pictures and text to send'),
];
// 묶음마다 [이름, [그림, 할 일, 글쇠나 마우스, 설명]…]. 글쇠가 여럿이면 |로 나눈다
const cols = () => [
  [
    [
      both('표시하기', 'Marking'),
      [
        [
          'pin',
          both('찍기', 'Pin'),
          '1',
          both('클릭한 곳에 번호를 찍고 메모를 적어요.', 'Click a spot to pin a number on it, then write a note.'),
        ],
        [
          'brush',
          both('칠하기', 'Paint'),
          '2',
          both(
            '드래그한 곳을 칠하면 번호가 생겨요. 펼친 그림은 "찍기"에서도 드래그하면 칠해져요.',
            'Drag to paint an area, and it gets a number. In the parts view, dragging paints with "Pin" too.',
          ),
        ],
        [
          'eraser',
          both('지우개', 'Eraser'),
          '3',
          both('칠은 드래그해서, 번호는 클릭해서 지워요.', 'Drag over paint to erase it, or click a number to remove it.'),
        ],
        [
          'peel',
          both('앞에 있는 것 숨기기', 'Hide'),
          '4',
          both(
            '모자처럼 가리는 것을 클릭하면 잠깐 안 보여요. 3D 모델 위의 눈 단추로 부위마다 껐다 켜고, "모두 보이기"로 한 번에 되돌려요.',
            'Click whatever is in the way, like a hat, to hide it for now. The eye buttons above the 3D model turn each part off and on, and "Show all" brings it all back.',
          ),
        ],
      ],
    ],
    [
      both('찍은 번호', 'Your numbers'),
      [
        [
          '',
          both('옮기기', 'Move'),
          '',
          both(
            '"찍기"에서 번호를 끌어요. 목록에서 끌면 순서가 바뀌어요.',
            'With "Pin", drag a number. Dragging in the list changes the order.',
          ),
        ],
        ['', both('찾아가기', 'Go to'), '', both('목록에서 누르면 그 자리로 가까이 가요.', 'Click one in the list to zoom in on it.')],
      ],
    ],
  ],
  [
    [
      both('보기', 'Viewing'),
      [
        [
          '',
          both('돌리기', 'Rotate'),
          both('드래그', 'Drag'),
          both('3D 모델을 돌려요. 칠할 때는 빈 곳을 드래그해요.', 'Turns the 3D model. While painting, drag empty space.'),
        ],
        ['', both('확대', 'Zoom'), both('휠', 'Wheel'), both('마우스가 있는 쪽으로 가까이 가요.', 'Zooms in toward the pointer.')],
        [
          '',
          both('밀기', 'Pan'),
          both('오른쪽 버튼', 'Right-drag'),
          both('펼친 그림을 끌어요. 3D 모델은 휠을 누른 채 끌어요.', 'Moves the parts view. For the 3D model, hold the wheel and drag.'),
        ],
        [
          '',
          both('부위만 보기', 'One part only'),
          '',
          both('머리, 몸통 같은 이름을 누르면 그 부위만 크게 봐요.', 'Click a name such as Head or Body to see only that part.'),
        ],
      ],
    ],
    [
      both('그림 위의 단추', 'Buttons on the views'),
      [
        ['fit', both('처음 모습', 'Reset view'), '', both('방향과 크기를 처음대로 돌려놔요.', 'Resets the angle and zoom.')],
        [
          'turn',
          both('펼친 그림 돌리기', 'Rotate this view'),
          '',
          both('펼친 그림도 드래그로 돌려 봐요.', 'Lets you turn the parts view by dragging.'),
        ],
        [
          'split',
          both('부위 나누기', 'Edit parts'),
          '',
          both('잘못 나뉜 부위와 이름을 고쳐요.', 'Fixes parts that were split or named incorrectly.'),
        ],
        [
          'uv',
          both('UV 도면', 'UV map'),
          '',
          both('텍스처가 있는 모델이면 텍스처 위에도 찍어요.', 'If the model has a texture, you can mark on the texture too.'),
        ],
      ],
    ],
  ],
  [
    [
      both('파일', 'Files'),
      [
        [
          'open',
          both('파일 열기', 'Open file'),
          'Ctrl+O',
          both('GLB 모델이나 저장해 둔 작업 파일을 열어요.', 'Opens a GLB model or a saved project file.'),
        ],
        [
          'save',
          both('작업 저장', 'Save project'),
          'Ctrl+S',
          desk
            ? both(
                '나중에 이어서 하게 저장해요. 열었던 작업 파일이 있으면 거기에 덮어써요.',
                'Saves your work for later. If you opened a project file, it is overwritten.',
              )
            : both('나중에 이어서 할 수 있게 파일로 저장해요.', 'Saves a file so you can continue later.'),
        ],
        [
          'out',
          both('내보내기', 'Export'),
          '',
          both(
            '번호 찍힌 그림, 확대 그림, AI 채팅이나 사람에게 보낼 글을 만들어요.',
            'Makes numbered pictures, close-ups, and text for an AI chat or a person.',
          ),
        ],
      ],
    ],
    [
      both('단축키', 'Shortcuts'),
      [
        ['', both('되돌리기', 'Undo'), 'Ctrl+Z'],
        ['', both('다시 하기', 'Redo'), 'Ctrl+Y'],
        ...(desk ? [['', both('다른 이름으로 저장', 'Save as'), 'Ctrl+Shift+S']] : []),
        ['', both('고른 번호 지우기', 'Remove selected number'), 'Delete'],
        ['', both('고른 것 풀기', 'Deselect'), 'Esc'],
        ['', both('붓 크기', 'Brush size'), '[|]'],
        ['', both('이 도움말', 'This help'), 'F1'],
      ],
    ],
  ],
];
const box = () => document.querySelector('#help');
export function openHelp(pick) {
  const d = box();
  if (d.open) return d.close();
  if (document.querySelector('dialog[open]')) return;
  draw(d, pick);
  let out = false;
  const away = e => {
    const r = d.getBoundingClientRect();
    return e.target === d && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
  };
  d.onpointerdown = e => {
    out = away(e);
  };
  d.onclick = e => {
    if (out && away(e)) d.close();
  }; // 창 바깥을 누르면 닫는다
  d.showModal();
  d.scrollTop = 0;
}
export const redrawHelp = pick => box().open && draw(box(), pick);
function draw(d, pick) {
  const head = el('div', 'head'),
    x = el('button', 'btn x', both('닫기', 'Close')),
    body = el('div', 'body'),
    ol = el('ol');
  x.onclick = () => d.close();
  head.append(el('h3', '', both('도움말', 'Help')), pick(), x);
  steps().forEach((t, i) => {
    const l = el('li');
    l.append(el('i', '', i + 1), t);
    ol.append(l);
  });
  for (const c of cols()) {
    const col = el('div', 'col');
    for (const [name, rows] of c) {
      const s = el('section'),
        l = el('dl', rows[0].length < 4 ? 'keys' : '');
      s.append(el('h4', '', name), l);
      for (const [ic, t, key, what] of rows) {
        const r = el('div'),
          dt = el('dt'),
          q = el('span', 'ic');
        if (ic) q.append(icon(ic));
        dt.append(t);
        if (key) for (const k of key.split('|')) dt.append(el('kbd', '', k));
        r.append(...(rows.some(z => z[0]) ? [q] : []), dt);
        if (what) r.append(el('dd', '', what));
        l.append(r);
      }
      col.append(s);
    }
    body.append(col);
  }
  d.replaceChildren(head, ol, body);
}
