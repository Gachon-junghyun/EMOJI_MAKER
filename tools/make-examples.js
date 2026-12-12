// 시작 화면의 예시 캐릭터 그림을 데모 그리기로 만든다 (AI 호출 없음).
//   node tools/make-examples.js  → public/img/example-*.png
'use strict';
const fs = require('fs');
const path = require('path');
const { drawCharacter, specFromPrompt, applyChoices } = require('../lib/demo-draw');
const { encodePNG } = require('../lib/png');

const dir = path.join(__dirname, '..', 'public', 'img');
fs.mkdirSync(dir, { recursive: true });
const list = [
  ['example-1.png', { species: 'bunny', color: 'pink', accessories: ['ribbon'] }, 'joy'],
  ['example-2.png', { species: 'bear', color: 'mint', accessories: ['leaf'] }, 'neutral'],
  ['example-3.png', { species: 'chick', color: 'yellow', accessories: ['glasses'] }, 'ok'],
];
for (const [name, choices, expr] of list) {
  const { spec } = applyChoices(specFromPrompt('예시'), choices);
  const { w, h, rgba } = drawCharacter(spec, expr);
  const png = encodePNG(w, h, rgba, { Comment: 'Example character drawn by code (demo, not AI)' });
  fs.writeFileSync(path.join(dir, name), png);
  console.log(name, `${(png.length / 1024).toFixed(1)}KB`);
}
