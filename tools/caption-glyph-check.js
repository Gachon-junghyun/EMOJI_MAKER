// 글자 추천이 글꼴에서 깨지지 않는지 확인 (AI 호출 없음).
//   node tools/caption-glyph-check.js        (Python + fontTools 필요: tools/make-fonts.py 와 같음)
// public/survey.js 의 모든 글자 추천(CAPTIONS · CAPTION_MORE) + 직접 쓸 법한 «힝..»·«..»·«!!»·«?!»·«ㅠㅠ»·«~»·«♥» 의 글자마다
// 제목 글꼴 Jua(줄인 파일)에 있는지 보고, 없으면 대신 그리는 Pretendard(공식 subset)에 있는지 본다. 둘 다 없으면 실패.
// 8자를 넘는 추천도 실패로 본다 (글 칸 최대 8자).
'use strict';
const { execFileSync } = require('child_process');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const EXTRA = ['힝..', '..', '!!', '?!', 'ㅠㅠ', '~', '♥', '♡', '…', 'ㅋㅋ', 'ㅎㅎ', 'ㅜㅜ'];
const PY = `
import sys, json
from fontTools.ttLib import TTFont
codes = json.loads(sys.stdin.read())
out = {}
for f in sys.argv[1:]:
    cm = TTFont(f).getBestCmap()
    out[f] = [c for c in codes if c in cm]
print(json.dumps(out))
`;

(async () => {
  const sv = await import(pathToFileURL(path.join(ROOT, 'public', 'survey.js')).href);
  const all = new Set(EXTRA);
  for (const emo of Object.keys(sv.CAPTIONS)) for (const use of ['friends', 'couple', 'family', 'work']) for (const t of sv.captionList(emo, use)) all.add(t);
  const texts = [...all];
  const chars = [...new Set(texts.join('').replace(/\s/g, ''))];
  const jua = path.join(ROOT, 'public', 'fonts', 'jua-400.woff2');
  const pre = path.join(ROOT, 'public', 'fonts', 'Pretendard-Medium.subset.woff2');
  const res = JSON.parse(execFileSync('python', ['-I', '-c', PY, jua, pre], { input: JSON.stringify(chars.map((c) => c.codePointAt(0))) }).toString());
  const inJua = new Set(res[jua].map((n) => String.fromCodePoint(n))), inPre = new Set(res[pre].map((n) => String.fromCodePoint(n)));
  let fail = 0;
  const fallback = chars.filter((c) => !inJua.has(c) && inPre.has(c));
  const missing = chars.filter((c) => !inJua.has(c) && !inPre.has(c));
  console.log(`글자 추천 ${texts.length}개 (직접 쓸 법한 ${EXTRA.length}개 포함) · 서로 다른 글자 ${chars.length}자`);
  console.log(`  Jua 에 있음 ${chars.length - fallback.length - missing.length}자 · Pretendard 가 대신 ${fallback.length}자 «${fallback.join(' ')}» · 둘 다 없음 ${missing.length}자 ${missing.length ? `«${missing.join(' ')}»` : ''}`);
  if (missing.length) fail++;
  const long = texts.filter((t) => t.length > sv.CAPTION_MAX);
  console.log(`  8자 넘는 추천: ${long.length ? long.join(', ') : '없음'}`);
  if (long.length) fail++;
  for (const emo of Object.keys(sv.CAPTIONS)) {
    const n = Math.min(...['friends', 'couple', 'family', 'work'].map((u) => sv.captionList(emo, u).length));
    if (n < 4) { console.log(`  NG ${emo}: 추천이 ${n}개뿐`); fail++; }
  }
  console.log(fail ? `결과: 실패 ${fail}건` : '결과: 모두 통과');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('실패:', e.message); process.exit(1); });
