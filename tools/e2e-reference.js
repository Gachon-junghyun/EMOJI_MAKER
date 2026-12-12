// 설문형 단계 화면 0→12(+짝꿍 13·14) 를 끝까지 실제로 눌러 보는 시험 (로컬 검증 전용, 외부 의존성 없음).
//   준비: node server.js --save  (다른 창)  +  디버그 포트로 띄운 Chrome (기본 9230)
//   실행: node tools/e2e-reference.js [draw|upload|skip|custom|all] [--phone] [--port=9230] [--shots]
//     draw   : 1~6 답(3 그림체: 두 묶음·견본 23장 끝까지 스크롤) → 7 «직접 그리기»(마우스/터치로 그림판) → 8 → 9
//              → 10 추천 글자 그대로 «이 글자로 넣기» → 11 움직임 다섯 가지 + «두 장 번갈아»(카드 하나 다시 뽑기, 그림 바꾸기)
//              → 12 → 13 짝꿍 «같은 동물, 다른 색»(추천 색) → 14 둘이 나란히, 내려받기 8개
//     upload : 7 «그림 올리기»(브라우저에서 만든 JPG) · 10 쓰는 곳을 «연인»으로 바꾸고 글 하나 고치고 하나 지우기 · 13 «다른 동물» 곰
//     skip   : 1 «직접 쓰기» + 2 «직접 고르기» 색 + 7 «건너뛰기» + 8 «한 줄로 고치기» + 뒤로 가기 두 번 · 10 «글자 없이» · 짝꿍 안 만듦
//     custom : 3.5 «그림체 자세히» 한 줄 적기 · 5 «기타 — 직접 적기»(빈 채로 못 넘어감 확인) · 9 표정 바꾸기(슬픔·졸림)
//              → 10 «다른 말»로 «잘자!»·«힝..» → 1번 그림 글자를 끌어 옮기고(마우스·터치) 화살표 키 2번 · 크게 · 빨강 · «세 장 모두 이 위치로»
//              → 3번 그림 «처음 위치로» → PNG 3장·GIF·짝꿍 GIF 에서 빨간 글자 영역의 가운데 좌표를 재어 옮긴 자리인지 확인
//              요청 본문: 모든 /api/generate POST 에 styleExtra·useText 가 실렸는지 (draw·upload·skip 은 «건너뛰기» → 없어야)
//   글자 확인: GIF 첫 프레임·저장 PNG 의 위쪽 띠에서 글자색(#1d2045) 줄 높이를 잰다 (360 GIF 최소 글자 높이 28px 이상).
//   --shots : 단계마다 화면 캡처를 docs/screens/<경우>-<phone|desktop>-<단계>.png 로 저장
// 단계마다 화면 검사: 가로 넘침, 화면 밖으로 잘린 요소, 글자 넘침, 44px 보다 작은 버튼, 남은 상자,
//   비고형 글(보이는 글에 #rrggbb 색 코드·×숫자 배율·KB·ms), 14px 미만 글자(번호 배지 제외), 웹폰트(Jua·Pretendard) 미적용 → 있으면 실패.
// 누르기는 element.click() 이 아니라 마우스(데스크톱)·터치(폰) 입력을 좌표로 보낸다.
'use strict';
const fs = require('fs');
const path = require('path');
const { decodePNG, readText } = require('../lib/png');
const { demo } = require('../lib/providers');
const { analyzeReference } = require('../lib/demo-draw');

const args = process.argv.slice(2);
const which = args.find((a) => !a.startsWith('--')) || 'all';
const PHONE = args.includes('--phone');
const SHOTS = args.includes('--shots');
const PORT = Number((args.find((a) => a.startsWith('--port=')) || '--port=9230').split('=')[1]);
const APP = 'http://localhost:3000/?save=1';
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'out');
const SHOT_DIR = path.join(ROOT, 'docs', 'screens');
const DEV = PHONE ? 'phone' : 'desktop';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 경우별 설문 답
const CASES = {
  draw: { species: 'bunny', color: 'pink', style: 's21_softline', persona: 'cute', use: 'friends', acc: ['ribbon', 'glasses'], ref: 'draw', motion: 'swap',
    caption: { mode: 'keep' }, partner: { kind: 'color' } },
  upload: { species: 'puppy', color: 'mint', style: 's23_photoface', persona: 'quirky', use: 'family', acc: [], ref: 'upload', motion: 'bounce',
    caption: { mode: 'edit', use: 'couple', set: [0, '좋아좋아'], clear: 1 }, partner: { kind: 'species', species: 'bear' } },
  skip: { speciesText: '펭귄', colorHex: '#5aa7c9', style: 's20_line', persona: 'chic', use: 'work', acc: ['hat', 'leaf'], ref: 'skip', revise: '눈을 더 크게', motion: 'kkadak',
    caption: { mode: 'none' } },
  custom: { species: 'cat', color: 'yellow', style: 's15_derp', styleExtra: '선은 굵고 삐뚤빼뚤하게, 색연필 느낌', persona: 'gentle', use: 'custom', useText: '동아리 단톡에서 개발자 밈',
    acc: [], ref: 'skip', emoSwap: ['thanks', 'sad'], motion: 'kkadak',
    caption: { mode: 'style', more: [[0, '잘자!'], [2, '힝..']], drag: [0.3, 0.78], keys: 2, size: 'l', color: 'red' }, partner: { kind: 'color' } },
};
// 빨강 글자색 (motion.js CAPTION_COLORS red #e0262f) 픽셀: 개수 · 가운데 · 높이 — 데모 입 색 (200,70,90) 은 안 걸리게 좁게
const RED_INK = `(rgba, w, h) => { let n = 0, sx = 0, sy = 0, y0 = h, y1 = -1; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4;
  if (rgba[i + 3] > 200 && Math.abs(rgba[i] - 224) < 26 && Math.abs(rgba[i + 1] - 38) < 26 && Math.abs(rgba[i + 2] - 47) < 26) { n++; sx += x; sy += y; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
  return n ? { n, cx: sx / n / w, cy: sy / n / h, hpx: y1 - y0 + 1 } : { n: 0 }; }`;
const redInk = eval(RED_INK);
const POPULAR = 's21_softline,s22_pastel,s15_derp,s23_photoface,s08_cartoon,s01_kawaii';
// 글자색(#1d2045) 픽셀이 3개 이상인 줄의 위아래 범위 (위쪽 띠 안에서) = 그려진 글자 높이
const INK_ROWS = `(rgba, w, h, band) => { let y0 = -1, y1 = -1; for (let y = 0; y < band; y++) { let n = 0;
  for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; if (rgba[i + 3] > 200 && Math.abs(rgba[i] - 29) < 40 && Math.abs(rgba[i + 1] - 32) < 40 && Math.abs(rgba[i + 2] - 69) < 50) n++; }
  if (n >= 3) { if (y0 < 0) y0 = y; y1 = y; } } return y0 < 0 ? 0 : y1 - y0 + 1; }`;
const inkRows = eval(INK_ROWS);

async function cdp() {
  const r = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' });
  const t = await r.json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const wait = new Map();
  ws.onmessage = (m) => { const j = JSON.parse(m.data); if (j.id && wait.has(j.id)) { wait.get(j.id)(j); wait.delete(j.id); } };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const i = ++id; wait.set(i, (j) => (j.error ? rej(new Error(`${method}: ${j.error.message}`)) : res(j.result)));
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  const close = async () => { ws.close(); await fetch(`http://127.0.0.1:${PORT}/json/close/${t.id}`).catch(() => {}); };
  return { send, close };
}

// 화면 검사 (브라우저 안에서 실행)
const AUDIT = `(() => {
  const issues = [];
  const vw = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > vw + 1) issues.push('가로 넘침 ' + document.documentElement.scrollWidth + '>' + vw);
  const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && !el.closest('[hidden], .sr'); };
  const name = (el) => (el.getAttribute('aria-label') || el.textContent || el.id || el.className).trim().replace(/\\s+/g, ' ').slice(0, 24);
  for (const el of document.querySelectorAll('button, a.btn, summary, select, input:not([type=checkbox]):not([type=file]), .check')) {
    if (!vis(el)) continue;
    const r = el.getBoundingClientRect();
    const small = el.matches('input[type=color]') ? false : (r.height < 44 || r.width < 44);
    if (small) issues.push('작은 누름 영역 ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' «' + name(el) + '»');
    if (r.left < -1 || r.right > vw + 1) issues.push('화면 밖 «' + name(el) + '» ' + Math.round(r.left) + '..' + Math.round(r.right));
    if (el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflow !== 'visible') issues.push('글자 넘침 «' + name(el) + '»');
  }
  for (const el of document.querySelectorAll('.screen:not([hidden]) *')) {
    if (!vis(el) || el.children.length) continue;
    const r = el.getBoundingClientRect();
    if (r.right > vw + 1) issues.push('잘림 «' + name(el) + '»');
    if (el.scrollWidth > el.clientWidth + 2 && /hidden|clip/.test(getComputedStyle(el).overflow) && !el.closest('.stage')) issues.push('글자 잘림 «' + name(el) + '»');
  }
  // 화면을 구획하는 상자가 남았는지: 테두리·그림자·배경색이 있는 «누르지 않는» 덩어리 (누르는 것·그림 카드는 허용)
  const app = document.querySelector('.app');
  const acs = getComputedStyle(app);
  if (parseFloat(acs.borderTopWidth) > 0 || acs.boxShadow !== 'none' || parseFloat(acs.borderTopLeftRadius) > 0) issues.push('바깥 상자 남음 (.app 테두리·그림자·둥근 모서리)');
  const OK = 'button, a, input, select, summary, label, canvas, img, .stage, .pick, .pick *, .mode, .toast, .swatch-ring, .custom-color,.color *, .progress *, .hop *, .pdot, .opt *';
  for (const el of document.querySelectorAll('.screen:not([hidden]) *, .bar, .progress')) {
    if (!vis(el) || el.matches(OK)) continue;
    const cs = getComputedStyle(el);
    const boxed = parseFloat(cs.borderTopWidth) > 0 || parseFloat(cs.borderLeftWidth) > 0 || cs.boxShadow !== 'none'
      || (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== acs.backgroundColor && cs.backgroundColor !== getComputedStyle(document.body).backgroundColor);
    if (boxed) issues.push('상자 남음 «' + (el.className || el.tagName) + '»');
  }
  // 헤더·진행 표시·질문·카드가 서로 겹치지 않는지 (같은 화면의 바로 위아래 블록)
  const sec = document.querySelector('.screen:not([hidden])');
  const blocks = [document.querySelector('.bar'), document.querySelector('.progress:not([hidden])'), ...(sec ? sec.children : [])].filter((x) => x && vis(x));
  for (let i = 1; i < blocks.length; i++) {
    const a = blocks[i - 1].getBoundingClientRect(), b = blocks[i].getBoundingClientRect();
    if (b.top < a.bottom - 1 && !blocks[i].matches('.in-fwd,.in-back')) issues.push('겹침 «' + name(blocks[i - 1]) + '» / «' + name(blocks[i]) + '» ' + Math.round(a.bottom - b.top) + 'px');
  }
  // 비고형 글: 사용자에게 보이는 글에 색 코드·배율·용량·시간 단위가 있으면 안 된다
  const txt = document.body.innerText;
  for (const [re, what] of [[/#[0-9a-f]{6}\\b/i, '색 코드'], [/×\\s?\\d|\\d\\s?×/, '×숫자 배율'], [/\\d\\s?KB\\b|\\bKB\\b/i, 'KB'], [/\\d\\s?ms\\b/, 'ms']]) {
    const m = txt.match(re); if (m) issues.push('비고형 글 (' + what + ') «' + txt.slice(Math.max(0, m.index - 12), m.index + 12).replace(/\\s+/g, ' ') + '»');
  }
  // 14px 미만 글자 (번호 배지 제외)
  for (const el of document.querySelectorAll('body *')) {
    if (!vis(el) || el.closest('.badge, .sr')) continue;
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    const fs = parseFloat(getComputedStyle(el).fontSize);
    if (own && fs < 14) issues.push('14px 미만 글자 ' + fs + 'px «' + name(el) + '»');
  }
  // 웹폰트: 질문은 Jua, 버튼은 Pretendard 로 실제 그려지는지
  const q = document.querySelector('.screen:not([hidden]) .q');
  if (q && !/^"?Jua/.test(getComputedStyle(q).fontFamily)) issues.push('질문 글꼴이 Jua 가 아님');
  if (!document.fonts.check('30px Jua', '가')) issues.push('Jua 글꼴 안 불러옴');
  if (!document.fonts.check('700 20px Pretendard', '가')) issues.push('Pretendard 700 안 불러옴');
  if (!document.fonts.check('500 16px Pretendard', '가')) issues.push('Pretendard 500 안 불러옴');
  return [...new Set(issues)];
})()`;

async function run(kind) {
  const C = CASES[kind];
  const { send, close } = await cdp();
  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const until = async (expr, what, ms = 60000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { if (await ev(expr)) return; await sleep(120); }
    throw new Error(`시간 초과: ${what}`);
  };
  const step = () => ev('document.querySelector(".screen:not([hidden])").dataset.step').then(Number);
  const issues = [];
  const shots = [];
  const W = PHONE ? 390 : 1280, H = PHONE ? 844 : 900;

  // 좌표로 누르기 (폰: 터치, 데스크톱: 마우스)
  async function tap(sel) {
    const r = await ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null;
      el.scrollIntoView({ block: 'center' }); const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
    if (!r) throw new Error(`없음: ${sel}`);
    await sleep(60);
    if (PHONE) {
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r.x, y: r.y }] });
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(350); // 사람 손 속도: 바로 이어 누르면 Chrome 이 두 번 누르기 몸짓으로 보고 버린다
    } else {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x, y: r.y });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: r.x, y: r.y, button: 'left', buttons: 1, clickCount: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r.x, y: r.y, button: 'left', buttons: 0, clickCount: 1 });
    }
  }
  // 그림판 도구: 눌린 표시(aria-pressed)가 바뀌었는지 확인하고, 안 바뀌었으면 한 번 더 누른다.
  // (에뮬레이션 터치에서 그림판을 끈 직후 누르기가 약 2/10 확률로 click 이 안 생기는 것을 확인함 → 재시도 횟수를 결과에 적는다)
  let retries = 0;
  async function tapTool(sel, want = 'true') {
    for (let k = 0; k < 3; k++) {
      await tap(sel);
      if (await ev(`document.querySelector(${JSON.stringify(sel)}).getAttribute('aria-pressed')`) === want) return;
      retries++;
    }
    issues.push(`[07b] 도구가 안 눌림: ${sel}`);
  }
  async function type(sel, text) {
    await tap(sel);
    await ev(`document.querySelector(${JSON.stringify(sel)}).value=''; true`);
    await send('Input.insertText', { text });
  }
  async function waitStep(n) { await until(`document.querySelector('.screen[data-step="${n}"]') && !document.querySelector('.screen[data-step="${n}"]').hidden && document.querySelector('#loading').hidden`, `${n}단계 화면`); await sleep(320); }
  async function check(label) {
    await ev('window.scrollTo(0,0); true');
    await sleep(80);
    const found = await ev(AUDIT);
    for (const f of found) issues.push(`[${label}] ${f}`);
    if (SHOTS) {
      const m = await send('Page.getLayoutMetrics');
      const c = m.cssContentSize || m.contentSize;
      const h = Math.max(H, Math.min(Math.ceil(c.height), 4400));
      const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: h > H, clip: { x: 0, y: 0, width: W, height: h, scale: 1 } });
      fs.mkdirSync(SHOT_DIR, { recursive: true });
      const f = path.join(SHOT_DIR, `${kind}-${DEV}-${label}.png`);
      fs.writeFileSync(f, Buffer.from(r.data, 'base64'));
      shots.push(path.relative(ROOT, f));
    }
  }

  try {
    await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: PHONE });
    if (PHONE) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    await send('Page.enable');
    await send('Page.bringToFront'); // 뒤에 깔린 탭은 타이머·그리기가 느려져 누르기를 놓친다 (같은 Chrome 을 다른 작업과 같이 쓸 때)
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    // 페이지 스크립트보다 먼저: /api/generate POST 본문에서 action · styleExtra · useText 를 적어 둔다
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__reqs=[];const __f=window.fetch;window.fetch=function(u,o){if(String(u).includes('/api/generate')&&o&&o.method==='POST'){try{const b=JSON.parse(o.body);window.__reqs.push({action:b.action,styleExtra:b.styleExtra,useText:b.useText})}catch(e){}}return __f.apply(this,arguments)};` });
    // 저장된 «내 이모티콘»이 있으면 시작 화면이 달라지므로(동의 자동 체크·카드) 이 주소의 브라우저 저장소를 비우고 시작
    await send('Storage.clearDataForOrigin', { origin: new URL(APP).origin, storageTypes: 'indexeddb' }).catch(() => {});
    await send('Page.navigate', { url: APP });
    await until(`document.readyState==='complete' && document.querySelector('#mode').textContent==='데모'`, '페이지 로드 (데모 모드)');
    await sleep(300);

    // 0. 동의 없이 시작 → 안내가 떠야 한다 → 체크 → 시작
    await tap('#start');
    if (await ev(`document.querySelector('#agreeMsg').hidden`)) issues.push('[00] 동의 안 했는데 안내가 안 뜸');
    await check('00-start');
    await tap('.check input#agree');
    await tap('#start');

    // 1. 종류
    await waitStep(1); await check('01-species');
    if (C.speciesText) {
      await tap('#optSpecies [data-id="custom"]');
      await type('#speciesText', C.speciesText);
      await check('01b-species-custom');
      await tap('#speciesNext');
    } else await tap(`#optSpecies [data-id="${C.species}"]`);

    // 2. 색
    await waitStep(2); await check('02-color');
    if (C.colorHex) {
      // 운영체제 색 고르기 창은 자동으로 못 누르므로 값만 넣고 input 이벤트를 보낸다
      await ev(`(() => { const i = document.querySelector('#colorInput'); i.value = '${C.colorHex}'; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      await sleep(100);
      await check('02b-color-custom');
      await tap('#colorNext');
    } else await tap(`#optColors [data-id="${C.color}"]`);

    // 3. 그림체: 두 묶음(요즘 많이 쓰는 6 · 더 다양한 17) = 견본 23장, 기본값 «얇은 선 말랑이», 끝까지 스크롤하면 lazy 그림이 모두 불러와짐
    await waitStep(3);
    await until(`document.querySelectorAll('#optStyles .scard').length===23`, '그림체 카드 23장');
    const groups = await ev(`[...document.querySelectorAll('#optStyles .group-t')].map(h=>h.textContent).join('|') + ' / ' + [...document.querySelectorAll('#optStylesPop .scard')].map(b=>b.dataset.id).join(',') + ' / ' + document.querySelectorAll('#optStylesMore .scard').length`);
    if (groups !== `요즘 많이 쓰는 그림체|더 다양한 그림체 / ${POPULAR} / 17`) issues.push(`[03] 두 묶음이 다름: ${groups}`);
    const pre = await ev(`[...document.querySelectorAll('#optStyles .scard[aria-pressed=true]')].map(b=>b.dataset.id).join(',')`);
    if (pre !== 's21_softline') issues.push(`[03] 기본 그림체가 «얇은 선 말랑이»가 아님: ${pre}`);
    const lazy = await ev(`[...document.querySelectorAll('#optStyles img')].every(i=>i.loading==='lazy')`);
    if (!lazy) issues.push('[03] 견본 그림이 lazy 로딩이 아님');
    for (let y = 0; y < 12; y++) { await ev(`window.scrollBy(0, ${H * 0.8}); true`); await sleep(120); }
    await until(`[...document.querySelectorAll('#optStyles img')].every(i=>i.complete&&i.naturalWidth>0)`, '견본 그림 23장 불러오기', 15000);
    const lastVisible = await ev(`(()=>{const b=[...document.querySelectorAll('#optStyles .scard')].pop().getBoundingClientRect();return b.bottom<=innerHeight+1&&b.top>=0})()`);
    if (!lastVisible) issues.push('[03] 끝까지 스크롤해도 마지막 카드가 다 안 보임');
    if (SHOTS) { // 폰: 스크롤 끝 화면도 그대로 한 장 (뷰포트 캡처)
      const r = await send('Page.captureScreenshot', { format: 'png' });
      fs.mkdirSync(SHOT_DIR, { recursive: true });
      const f = path.join(SHOT_DIR, `${kind}-${DEV}-03b-style-end.png`);
      fs.writeFileSync(f, Buffer.from(r.data, 'base64')); shots.push(path.relative(ROOT, f));
    }
    await check('03-style');
    await tap(`#optStyles [data-id="${C.style}"]`);

    // 3.5 그림체 자세히 (선택): 예시는 입력칸 안 흐린 글로만, 적어야 «이 느낌으로»가 보이고, «건너뛰기»는 늘 있다
    await waitStep(3.5);
    const se = await ev(`({ ph: document.querySelector('#styleExtra').placeholder, max: document.querySelector('#styleExtra').maxLength, next: document.querySelector('#styleExtraNext').hidden, skip: !!document.querySelector('#styleSkip').offsetParent, stage: document.querySelector('#stageName').textContent })`);
    if (se.ph !== '선은 굵고 삐뚤빼뚤하게, 색연필 느낌' || se.max !== 80 || !se.next || !se.skip) issues.push(`[03c] 그림체 자세히 화면이 다름: ${JSON.stringify(se)}`);
    if (se.stage !== '캐릭터 · 3/7') issues.push(`[03c] 단계 이름이 «캐릭터 · 3/7» 가 아님: ${se.stage}`);
    if (C.styleExtra) {
      await type('#styleExtra', C.styleExtra);
      await sleep(100);
      if (await ev(`document.querySelector('#styleExtraNext').hidden`)) issues.push('[03c] 적었는데 «이 느낌으로»가 안 보임');
      await check('03c-style-extra');
      await tap('#styleExtraNext');
    } else { await check('03c-style-extra'); await tap('#styleSkip'); }

    // 4. 성격 · 5. 쓰는 곳
    await waitStep(4); await check('04-persona'); await tap(`#optPersona [data-id="${C.persona}"]`);
    await waitStep(5); await check('05-use');
    if (C.use === 'custom') {
      // 기타 — 직접 적기: 빈 채로는 다음으로 못 간다 (버튼 글로 안내)
      await tap('#optUse [data-id="custom"]');
      await sleep(150);
      const b0 = await ev(`({ t: document.querySelector('#useNext').textContent, d: document.querySelector('#useNext').getAttribute('aria-disabled'), max: document.querySelector('#useText').maxLength })`);
      if (b0.t !== '어떤 상황인지 적어 주세요' || b0.d !== 'true' || b0.max !== 60) issues.push(`[05b] 빈 기타 칸 버튼이 다름: ${JSON.stringify(b0)}`);
      await check('05b-use-custom-empty');
      await tap('#useNext'); await sleep(400);
      if (await step() !== 5) issues.push('[05b] 빈 기타 칸인데 다음으로 넘어감');
      await type('#useText', C.useText);
      await sleep(100);
      const b1 = await ev(`document.querySelector('#useNext').textContent + '|' + document.querySelector('#useNext').getAttribute('aria-disabled')`);
      if (b1 !== '다음|false') issues.push(`[05b] 적은 뒤 버튼이 다름: ${b1}`);
      await check('05b-use-custom');
      await tap('#useNext');
    } else await tap(`#optUse [data-id="${C.use}"]`);

    // 6. 꾸미기
    await waitStep(6);
    if (C.acc.length) { for (const a of C.acc) await tap(`#optAcc [data-id="${a}"]`); await check('06-acc'); await tap('#accNext'); }
    else { await check('06-acc'); await tap('#optAcc [data-id="none"]'); await tap('#accNext'); } // «없음»도 «다음»을 눌러야 넘어간다

    // 7. 그림
    await waitStep(7); await check('07-ref');
    if (C.ref === 'draw') {
      await tap('#refChoose [data-ref="draw"]');
      await sleep(250);
      const rect = await ev(`(()=>{const el=document.querySelector('#pad'); el.scrollIntoView({block:'center'}); const r=el.getBoundingClientRect();return {x:r.left,y:r.top,w:r.width}})()`);
      const P = (u, v) => ({ x: rect.x + u * rect.w, y: rect.y + v * rect.w });
      const draw = async (pts) => {
        if (PHONE) {
          await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [P(...pts[0])] });
          for (const p of pts.slice(1)) await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [P(...p)] });
          await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
          await sleep(350);
        } else {
          await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...P(...pts[0]), button: 'left', buttons: 1, clickCount: 1 });
          for (const p of pts.slice(1)) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...P(...p), button: 'left', buttons: 1 });
          await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...P(...pts[pts.length - 1]), button: 'left', buttons: 1, clickCount: 1 });
        }
      };
      const ellipse = (rx, ry, n = 48) => Array.from({ length: n + 1 }, (_, i) => [0.5 + rx * Math.cos(i / n * 2 * Math.PI), 0.5 + ry * Math.sin(i / n * 2 * Math.PI)]);
      await tapTool('[data-c="#7bd389"]'); await tapTool('[data-size="thick"]');
      await ev(`document.querySelector('#pad').scrollIntoView({block:'center'}); true`);
      const r2 = await ev(`(()=>{const r=document.querySelector('#pad').getBoundingClientRect();return {x:r.left,y:r.top,w:r.width}})()`);
      Object.assign(rect, r2);
      for (let v = -0.2; v <= 0.2001; v += 0.035) {
        const half = 0.36 * Math.sqrt(Math.max(0, 1 - (v / 0.22) ** 2));
        await draw([[0.5 - half, 0.5 + v], [0.5, 0.5 + v], [0.5 + half, 0.5 + v]]);
      }
      await tapTool('[data-c="#2d2630"]'); await tapTool('[data-size="mid"]');
      Object.assign(rect, await ev(`(()=>{const el=document.querySelector('#pad'); el.scrollIntoView({block:'center'}); const r=el.getBoundingClientRect();return {x:r.left,y:r.top,w:r.width}})()`));
      await draw(ellipse(0.38, 0.24));
      await tapTool('#padEraser');
      Object.assign(rect, await ev(`(()=>{const el=document.querySelector('#pad'); el.scrollIntoView({block:'center'}); const r=el.getBoundingClientRect();return {x:r.left,y:r.top,w:r.width}})()`));
      await draw([[0.3, 0.5], [0.7, 0.5]]);
      const before = await ev(`document.querySelector('#pad').toDataURL().length`);
      for (let k = 0; k < 3; k++) { await tap('#padUndo'); if (await ev(`document.querySelector('#pad').toDataURL().length`) !== before) break; retries++; }
      await tapTool('#padEraser', 'false');
      // 그림판에 초록 칠 + 검은 윤곽이 실제로 남았는지 (지우개 줄은 되돌리기로 사라져야 한다)
      const px = await ev(`(()=>{const c=document.querySelector('#pad').getContext('2d').getImageData(0,0,512,512).data;let k=0,g=0;for(let i=0;i<c.length;i+=4){if(c[i]<80&&c[i+1]<80)k++;else if(c[i]===123&&c[i+1]===211)g++}return {k,g}})()`);
      console.log(`그림판 픽셀: 검은 윤곽 ${px.k} · 초록 ${px.g} · 도구 누르기 재시도 ${retries}회`);
      if (px.k < 3000 || px.g < 30000) issues.push(`[07b] 그림판에 그린 것이 덜 남음 (검정 ${px.k}, 초록 ${px.g})`);
      await check('07b-draw');
      await tap('#useDraw');
    } else if (C.ref === 'upload') {
      await tap('#refChoose [data-ref="upload"]');
      const b64 = await ev(`(()=>{const c=document.createElement('canvas');c.width=600;c.height=900;const x=c.getContext('2d');
        x.fillStyle='#fdfdf8';x.fillRect(0,0,600,900);x.fillStyle='#9b6bf2';x.beginPath();x.ellipse(300,470,170,330,0,0,Math.PI*2);x.fill();
        x.lineWidth=10;x.strokeStyle='#222';x.stroke();x.fillStyle='#222';x.beginPath();x.arc(240,380,16,0,7);x.arc(360,380,16,0,7);x.fill();
        return c.toDataURL('image/jpeg',0.9).split(',')[1]})()`);
      fs.mkdirSync(OUT, { recursive: true });
      const src = path.join(OUT, 't_upload_src.jpg');
      fs.writeFileSync(src, Buffer.from(b64, 'base64'));
      const { root } = await send('DOM.getDocument', {});
      const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#refFile' });
      await send('DOM.setFileInputFiles', { nodeId, files: [src] });
      await until(`!document.querySelector('#refPreview').hidden`, '업로드 미리보기');
      await sleep(200);
      await check('07b-upload');
      await tap('#useUpload');
    } else {
      await tap('#refChoose [data-ref="skip"]');
    }

    // 8. 시안
    await waitStep(8);
    await check('08-base');
    if (C.revise) {
      await tap('#openRevise');
      await type('#revision', C.revise);
      await check('08b-revise');
      await tap('#btnRevise');
      await until(`document.querySelector('#loading').hidden && document.querySelector('#reviseBox').hidden`, '고치기');
      await sleep(300);
      // 뒤로 가기 두 번(8→7→8: 같은 답이면 다시 만들지 않고 그대로) 확인
      await tap('#back'); await waitStep(7);
      const before = await ev(`document.querySelector('#baseStage img').src.length`);
      await tap('#refChoose [data-ref="skip"]'); await waitStep(8);
      if (await ev(`document.querySelector('#baseStage img').src.length`) !== before) issues.push('[08] 뒤로 갔다 오니 고친 그림이 바뀜');
    }
    await tap('#likeBase');

    // 9. 표정
    await waitStep(9);
    const rec = await ev(`[...document.querySelectorAll('#emotions .chip[aria-pressed=true]')].map(b=>b.textContent).join(',')`);
    if (C.emoSwap) { await tap(`#emotions [data-id="${C.emoSwap[0]}"]`); await tap(`#emotions [data-id="${C.emoSwap[1]}"]`); }
    await check('09-emotions');
    await tap('#btnPoses');

    // 10. 글자 넣기: 쓰는 곳 추천 글이 미리 들어 있고, 글자 얹은 미리보기가 그려져 있어야 한다
    await waitStep(10);
    await until(`[...document.querySelectorAll('#caps .caprow img')].length===3 && [...document.querySelectorAll('#caps .caprow img')].every(i=>i.src.startsWith('data:image/png'))`, '글자 미리보기 3장');
    const capUse = await ev(`[...document.querySelectorAll('#capUse .chip[aria-pressed=true]')].map(b=>b.dataset.id).join(',')`);
    const wantUseBtn = C.use === 'custom' ? 'friends' : C.use; // 기타 «동아리 단톡에서 개발자 밈» → 낱말 «동아리·단톡» → 친구 단톡 말투
    if (capUse !== wantUseBtn) issues.push(`[10] 쓰는 곳이 설문 답(${wantUseBtn})으로 골라져 있지 않음: ${capUse}`);
    const capRec = await ev(`[...document.querySelectorAll('#caps input')].map(i=>i.value).join(',')`);
    await check('10-caption');
    const cap = C.caption;
    const capEdit = {};
    if (cap.mode === 'style') {
      // «다른 말»: 표정마다 다음 추천으로
      for (const [k, want] of cap.more) {
        await tap(`#caps .caprow:nth-child(${k + 1}) .more`);
        await sleep(200);
        const v = await ev(`document.querySelector('#caps .caprow:nth-child(${k + 1}) input').value`);
        if (v !== want) issues.push(`[10] «다른 말» 뒤 ${k + 1}번 글이 «${want}» 가 아님: ${v}`);
      }
      await sleep(300);
      await check('10b-caption-more');
      // 그림 밖으로 못 나가게 막는지: 2번 그림 글자를 Shift+화살표(8%)로 오른쪽 끝 너머까지 12번 밀기 (뒤에서 «세 장 모두»가 덮어쓴다)
      await tap('#caps .caprow:nth-child(2) .capimg');
      await until(`!document.querySelector('#capEdit').hidden && !!document.querySelector('#capCanvas').dataset.x`, '2번 글자 옮기기');
      await sleep(200);
      await ev(`document.querySelector('#capCanvas').focus(), true`);
      for (let k = 0; k < 12; k++) {
        await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39, modifiers: 8 });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39, modifiers: 8 });
        await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40, modifiers: 8 });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40, modifiers: 8 });
      }
      await sleep(100);
      // 글자 색(남색) 픽셀이 오른쪽·아래 끝 3px 줄에 하나도 없어야 한다 (흰 외곽선까지 그림 안)
      capEdit.edge = await ev(`(()=>{const c=document.querySelector('#capCanvas'),W=c.width,H=c.height,x=c.getContext('2d');
        const cnt=(d)=>{let n=0;for(let i=0;i<d.length;i+=4)if(d[i+3]>0&&d[i]>200&&d[i+1]>200&&d[i+2]>200)n++;return n};
        return {x:Number(c.dataset.x),y:Number(c.dataset.y),rightWhite:cnt(x.getImageData(W-2,0,2,H).data),bottomWhite:cnt(x.getImageData(0,H-2,W,2).data)}})()`);
      if (!(capEdit.edge.x < 0.95 && capEdit.edge.y < 0.97) || capEdit.edge.rightWhite || capEdit.edge.bottomWhite) issues.push(`[10c] 글자가 그림 밖으로 나감: ${JSON.stringify(capEdit.edge)}`);
      await tap('#capDone');
      await until(`document.querySelector('#capEdit').hidden`, '글자 목록으로 (0)');
      await sleep(300);
      // 1번 그림을 누르면 크게 보며 글자 옮기기
      await tap('#caps .caprow:nth-child(1) .capimg');
      await until(`!document.querySelector('#capEdit').hidden && !!document.querySelector('#capCanvas').dataset.x`, '글자 옮기기 화면');
      await sleep(300);
      await check('10c-caption-edit');
      const cv = async () => ev(`(()=>{const el=document.querySelector('#capCanvas'); el.scrollIntoView({block:'center'}); const r=el.getBoundingClientRect(); return {x:r.left,y:r.top,w:r.width,h:r.height,sx:Number(el.dataset.x),sy:Number(el.dataset.y)}})()`);
      let r = await cv();
      await sleep(150); r = await cv();
      const from = { x: r.x + r.sx * r.w, y: r.y + r.sy * r.h }, to = { x: r.x + cap.drag[0] * r.w, y: r.y + cap.drag[1] * r.h };
      const pts = Array.from({ length: 11 }, (_, k) => ({ x: from.x + (to.x - from.x) * k / 10, y: from.y + (to.y - from.y) * k / 10 }));
      if (PHONE) {
        await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pts[0]] });
        for (const p of pts.slice(1)) { await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p] }); await sleep(16); }
        await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else {
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...pts[0] });
        await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...pts[0], button: 'left', buttons: 1, clickCount: 1 });
        for (const p of pts.slice(1)) { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...p, button: 'left', buttons: 1 }); await sleep(16); }
        await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...pts[10], button: 'left', buttons: 0, clickCount: 1 });
      }
      await sleep(200);
      const afterDrag = await ev(`({x:Number(document.querySelector('#capCanvas').dataset.x),y:Number(document.querySelector('#capCanvas').dataset.y)})`);
      capEdit.drag = afterDrag;
      if (Math.abs(afterDrag.x - cap.drag[0]) > 0.02 || Math.abs(afterDrag.y - cap.drag[1]) > 0.02) issues.push(`[10c] 끌어 옮긴 위치가 다름: ${JSON.stringify(afterDrag)} (원한 곳 ${cap.drag})`);
      // 키보드: 화살표 오른쪽 2번 = 2% × 2
      await ev(`document.querySelector('#capCanvas').focus(), true`);
      for (let k = 0; k < cap.keys; k++) {
        await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
      }
      await sleep(100);
      const afterKey = await ev(`({x:Number(document.querySelector('#capCanvas').dataset.x),y:Number(document.querySelector('#capCanvas').dataset.y)})`);
      capEdit.key = afterKey;
      if (Math.abs(afterKey.x - (afterDrag.x + 0.02 * cap.keys)) > 0.002 || afterKey.y !== afterDrag.y) issues.push(`[10c] 화살표 키로 안 옮겨짐: ${JSON.stringify(afterKey)}`);
      await tap(`#capSizes [data-id="${cap.size}"]`);
      await tap(`#capColors [data-id="${cap.color}"]`);
      const st = await ev(`({ size: document.querySelector('#capCanvas').dataset.size, color: document.querySelector('#capCanvas').dataset.color, pressed: [...document.querySelectorAll('#capSizes [aria-pressed=true], #capColors [aria-pressed=true]')].map(b=>b.dataset.id).join(',') })`);
      if (st.size !== cap.size || st.color !== cap.color || st.pressed !== `${cap.size},${cap.color}`) issues.push(`[10c] 크기·색이 안 바뀜: ${JSON.stringify(st)}`);
      await sleep(300);
      await check('10d-caption-moved');
      await tap('#capAll');
      await tap('#capDone');
      await until(`document.querySelector('#capEdit').hidden && !document.querySelector('#capList').hidden`, '글자 목록으로');
      // 3번 그림: «처음 위치로» (크기·색은 «세 장 모두»로 받은 그대로)
      await tap('#caps .caprow:nth-child(3) .capimg');
      await until(`!document.querySelector('#capEdit').hidden`, '3번 글자 옮기기');
      await sleep(200);
      await tap('#capReset');
      await sleep(150);
      capEdit.reset = await ev(`({x:Number(document.querySelector('#capCanvas').dataset.x),y:Number(document.querySelector('#capCanvas').dataset.y),size:document.querySelector('#capCanvas').dataset.size,color:document.querySelector('#capCanvas').dataset.color})`);
      if (capEdit.reset.x !== 0.5 || capEdit.reset.y < 0.13 || capEdit.reset.y > 0.14 || capEdit.reset.color !== cap.color) issues.push(`[10c] «처음 위치로»가 이상함: ${JSON.stringify(capEdit.reset)}`);
      await tap('#capDone');
      await until(`document.querySelector('#capEdit').hidden`, '글자 목록으로 (2)');
      await sleep(500);
      await check('10e-caption-list-moved');
    }
    if (cap.mode === 'edit') {
      await tap(`#capUse [data-id="${cap.use}"]`);
      const after = await ev(`[...document.querySelectorAll('#caps input')].map(i=>i.value).join(',')`);
      if (after === capRec) issues.push(`[10] 쓰는 곳을 바꿨는데 추천 글이 그대로: ${after}`);
      await type(`#caps .caprow:nth-child(${cap.set[0] + 1}) input`, cap.set[1]);
      await tap(`#caps .caprow:nth-child(${cap.clear + 1}) .btn.small`);
      await sleep(400);
      await check('10b-caption-edit');
    }
    const capFinal = await ev(`[...document.querySelectorAll('#caps input')].map(i=>i.value).join(',')`);
    await tap(cap.mode === 'none' ? '#capNo' : '#capYes');

    // 11. 움직임 고르기: 기본 «까딱까딱» 미리보기가 바로 나와야 한다. 데모에서는 «고개 갸웃» 카드가 없어야 한다.
    await waitStep(11);
    await until(`document.querySelectorAll('#poses .pick img').length===3`, '표정 3장');
    const ready = (id) => `document.querySelector('#gifPreview').dataset.ready==='1' && document.querySelector('#gifPreview').dataset.motion==='${id}' && !!document.querySelector('#gifPreview img')`;
    await until(ready('kkadak'), '미리보기 까딱까딱', 20000);
    const cards = await ev(`[...document.querySelectorAll('#optMotion .opt')].map(b=>b.dataset.id).join(',')`);
    if (cards !== 'kkadak,bounce,sway,heart,shiver,swap') issues.push(`[11] 데모 움직임 카드가 다름: ${cards}`);
    if (!(await ev(`document.querySelector('#badgeRow').hidden`))) issues.push('[11] 데모인데 «AI 배지» 켜기가 보임');
    // GIF 첫 프레임을 캔버스에 그려 위쪽 띠의 글자 높이를 잰다 (글자 없음이면 0 이어야)
    const gifInk = (sel) => ev(`(async () => { const img = new Image(); img.src = document.querySelector(${JSON.stringify(sel)}).src; await img.decode();
      const c = document.createElement('canvas'); c.width = 360; c.height = 360; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
      const d = x.getImageData(0, 0, 360, 360).data; const badge = (() => { let n = 0; for (let y = 320; y < 360; y++) for (let k = 280; k < 360; k++) { const i = (y * 360 + k) * 4; if (d[i+3] > 200 && d[i] > 230 && d[i+1] > 230 && d[i+2] > 230) n++; } return n; })();
      return { ink: (${INK_ROWS})(d, 360, 360, 100), red: (${RED_INK})(d, 360, 360), capPx: Number(document.querySelector('#gifPreview').dataset.capPx || 0), badge }; })()`);
    const gi = await gifInk('#gifPreview img');
    const wantCap = cap.mode !== 'none';
    console.log(`GIF 첫 프레임 글자 높이: 그려진 줄 ${gi.ink}px (measureText ${gi.capPx}px) · «${capFinal}» ${wantCap ? '' : '(글자 없이)'}`);
    // 옮긴 글자(빨강·크게): GIF 첫 프레임의 빨간 글자 가운데가 옮긴 자리(1번 그림)인지
    const movedAt = cap.mode === 'style' ? capEdit.key : null;
    if (movedAt) {
      const d = gi.red.n ? Math.hypot(gi.red.cx - movedAt.x, gi.red.cy - movedAt.y) : 1;
      capEdit.gif = gi.red;
      console.log(`GIF 첫 프레임 빨간 글자: ${gi.red.n}px · 가운데 (${(gi.red.cx * 360).toFixed(0)}, ${(gi.red.cy * 360).toFixed(0)}) / 360 · 옮긴 자리 (${(movedAt.x * 360).toFixed(0)}, ${(movedAt.y * 360).toFixed(0)}) · 거리 ${(d * 360).toFixed(1)}px · 높이 ${gi.red.hpx}px · 남색 띠 글자 ${gi.ink}px`);
      if (gi.red.n < 300 || d > 0.05) issues.push(`[11] GIF 글자가 옮긴 자리·색이 아님: ${JSON.stringify(gi.red)}`);
      // 글자를 아래쪽으로 옮기면 캐릭터가 글자를 피해 위로 간다(motion.js capAvoid) → 그때 위쪽 띠의 진한 색은 캐릭터 외곽선이라 안 센다
      if (gi.ink && movedAt.y < 0.5) issues.push(`[11] 글자색을 빨강으로 바꿨는데 위쪽 띠에 남색 글자: ${gi.ink}px`);
    } else if (wantCap && gi.ink < 28) issues.push(`[11] GIF 글자가 너무 작거나 없음: ${gi.ink}px`);
    if (!wantCap && gi.capPx !== 0) issues.push(`[11] «글자 없이»인데 GIF 에 글자를 그림: ${gi.capPx}px`);
    await check('11-motion');
    const gifStat = (id) => ev(`(async () => { const b = new Uint8Array(await (await fetch(document.querySelector('#gifPreview img').src)).arrayBuffer());
      return '${id} ' + (b[6] | b[7] << 8) + 'x' + (b[8] | b[9] << 8) + ' ' + Math.round(b.length / 1024) + 'KB'; })()`); // 프레임 수·투명은 check-assets 가 GIF 를 풀어 센다
    const motionStats = [];
    for (const id of ['bounce', 'sway', 'heart', 'shiver', 'kkadak']) {
      await tap(`#optMotion [data-id="${id}"]`);
      await until(ready(id), `미리보기 ${id}`, 20000);
      if (await ev(`document.querySelector('#optMotion [data-id="${id}"]').getAttribute('aria-pressed')`) !== 'true') issues.push(`[11] ${id} 카드가 눌린 표시가 아님`);
      const n = await ev(`document.querySelectorAll('#poses .pose.sel').length`);
      if (n !== 1) issues.push(`[11] 한 장 움직임인데 고른 그림 ${n}장`);
      motionStats.push(await gifStat(id));
    }
    // 한 장 움직임: 다른 표정을 누르면 그 그림으로 바뀐다
    await tap('#poses .pose:nth-child(2) .pick');
    await until(ready('kkadak'), '미리보기 (2번 그림)', 20000);
    if (await ev(`[...document.querySelectorAll('#poses .pose')].map((p,i)=>p.classList.contains('sel')?i:-1).filter(i=>i>=0).join(',')`) !== '1') issues.push('[11] 한 장 움직임 그림 바꾸기가 안 됨');
    if (C.motion === 'swap') {
      await tap('#optMotion [data-id="swap"]');
      await until(ready('swap'), '미리보기 두 장 번갈아', 20000);
      // 카드 하나 다시 뽑기 + GIF 에 쓸 그림 바꾸기
      await tap('#poses .pose:nth-child(3) .btn.small');
      await until(`document.querySelector('#loading').hidden && document.querySelectorAll('#poses .pick img').length===3`, '다시 뽑기');
      await until(ready('swap'), '미리보기 (다시 뽑기 뒤)', 20000);
      // 한 장 움직임에서 2번을 골라 둔 채 «두 장 번갈아»로 오면 2번 + 1번(채움) → 1번 빼고 3번 넣기
      const s0 = await ev(`[...document.querySelectorAll('#poses .pose')].map((p,i)=>p.classList.contains('sel')?i:-1).filter(i=>i>=0).join(',')`);
      if (s0 !== '0,1') issues.push(`[11] 두 장 번갈아로 바꿨을 때 채운 그림이 이상함: ${s0}`);
      await tap('#poses .pose:nth-child(1) .pick');
      await tap('#poses .pose:nth-child(3) .pick');
      const sel = await ev(`[...document.querySelectorAll('#poses .pose')].map((p,i)=>p.classList.contains('sel')?i:-1).filter(i=>i>=0).join(',')`);
      if (sel !== '1,2') issues.push(`[11] GIF 선택이 이상함: ${sel}`);
      await until(ready('swap'), '미리보기 두 장 번갈아 (2·3번)', 20000);
      motionStats.push(await gifStat('swap'));
      await check('11b-swap');
    } else if (C.motion !== 'kkadak') {
      await tap(`#optMotion [data-id="${C.motion}"]`);
      await until(ready(C.motion), `미리보기 ${C.motion}`, 20000);
    }
    // 완성 GIF 에 쓰인 그림 번호 → 그 그림의 글자가 있으면 짝꿍 GIF 에도 글자가 있어야 한다
    const finalSel = await ev(`[...document.querySelectorAll('#poses .pose')].map((p,i)=>p.classList.contains('sel')?i:-1).filter(i=>i>=0)`);
    const gifHasCap = wantCap && finalSel.some((i) => (capFinal.split(',')[i] || '').trim());
    await tap('#btnGif');

    // 12. 완성
    await waitStep(12);
    await until(`document.querySelectorAll('#downloads a').length===4 && document.querySelectorAll('#thumbs img').length===3`, '내려받기 4개');
    await sleep(900); // /__save 업로드가 끝나도록
    const gifInfo = await ev(`(async () => { const b = await (await fetch(document.querySelector('#downloads a').href)).arrayBuffer(); const d = new DataView(b); return d.getUint16(6, true) + 'x' + d.getUint16(8, true) + ' ' + Math.round(b.byteLength / 1024) + 'KB'; })()`);
    const links = await ev(`[...document.querySelectorAll('#downloads a')].map(a=>a.download).join(' | ')`);
    // 데모 모드: «AI 생성» 배지가 그림에 없어야 한다 (오른쪽 아래 배지 자리의 짙은 회색 알약)
    const badgePx = await ev(`(async () => { const img = new Image(); img.src = document.querySelectorAll('#downloads a')[1].href; await img.decode();
      const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
      const W = c.width, d = x.getImageData(0, 0, W, W).data; let n = 0; for (let y = Math.round(W * .9); y < W; y++) for (let k = Math.round(W * .78); k < W; k++) { const i = (y * W + k) * 4; if (d[i+3] >= 185 && d[i+3] <= 215 && Math.abs(d[i] - 40) < 25 && Math.abs(d[i+1] - 40) < 25 && Math.abs(d[i+2] - 48) < 25) n++; } return n; })()`);
    if (badgePx > 150) issues.push(`[12] 데모인데 PNG 에 «AI 생성» 배지가 그려짐 (${badgePx}px)`);
    await check('12-done');
    let partnerInfo = '';
    if (C.partner) {
      await tap('#openPartner');
      await waitStep(13);
      if ((await ev(`document.querySelector('#btnPartner').getAttribute('aria-disabled')`)) !== 'true') issues.push('[13] 짝꿍을 안 골랐는데 만들기 버튼이 켜져 있음');
      await check('13-partner');
      await tap(`#optPartnerKind [data-id="${C.partner.kind}"]`);
      if (C.partner.species) await tap(`#partnerSpecies [data-id="${C.partner.species}"]`);
      const pk = await ev(`({ btn: document.querySelector('#btnPartner').textContent, color: [...document.querySelectorAll('#partnerColors .color[aria-pressed=true]')].map(b=>b.getAttribute('aria-label')).join(','),
        colors: [...document.querySelectorAll('#partnerColors .color')].map(b=>b.getAttribute('aria-label')).join(','), species: [...document.querySelectorAll('#partnerSpecies .opt[aria-pressed=true]')].map(b=>b.dataset.id).join(',') })`);
      if (pk.btn !== '짝꿍 4장 더 만들기') issues.push(`[13] 버튼 글이 다름: ${pk.btn}`);
      if (/색색/.test(pk.colors)) issues.push(`[13] 색 이름이 겹침: ${pk.colors}`);
      await check('13b-partner-pick');
      await tap('#btnPartner');
      await waitStep(14);
      await until(`document.querySelectorAll('#dlMe a').length===4 && document.querySelectorAll('#dlPartner a').length===4 && document.querySelectorAll('#pairStage img').length===2`, '짝꿍 내려받기 8개', 30000);
      await sleep(900);
      const pi = await gifInk('#pairStage .stage:nth-child(2) img');
      partnerInfo = `짝꿍 (완성 GIF 그림 ${finalSel.map((i) => i + 1).join('·')}번 글자 ${gifHasCap ? '있음' : '없음'}): ${C.partner.kind === 'color' ? `다른 색 «${pk.color}»` : `다른 동물 «${pk.species}»`} · 버튼 «${pk.btn}» · 짝꿍 GIF 글자 높이 ${pi.ink}px · 내려받기 ${await ev(`[...document.querySelectorAll('#dlPartner a')].map(a=>a.download).join(' | ')`)}`;
      if (movedAt) {
        const d = pi.red.n ? Math.hypot(pi.red.cx - movedAt.x, pi.red.cy - movedAt.y) : 1;
        capEdit.partnerGif = pi.red;
        partnerInfo += ` · 짝꿍 GIF 빨간 글자 ${pi.red.n}px 가운데 (${(pi.red.cx * 360).toFixed(0)}, ${(pi.red.cy * 360).toFixed(0)}) 거리 ${(d * 360).toFixed(1)}px`;
        if (pi.red.n < 300 || d > 0.05) issues.push(`[14] 짝꿍 GIF 글자가 옮긴 자리·색이 아님: ${JSON.stringify(pi.red)}`);
      } else if (gifHasCap && pi.ink < 28) issues.push(`[14] 짝꿍 GIF 글자가 없음: ${pi.ink}px`);
      if (!gifHasCap && pi.ink && C.acc.length === 0) issues.push(`[14] 글자 없는 그림인데 짝꿍 GIF 에 글자색: ${pi.ink}px`);
      await check('14-partner-done');
    }
    // 실제로 불러온 웹폰트 (document.fonts)
    const fonts = await ev(`document.fonts.ready.then(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/"/g, '') + ' ' + f.weight).join(', '))`);
    const families = await ev(`['.q', '.btn.primary', '.brand'].map((s) => s + ' → ' + getComputedStyle(document.querySelector('.screen:not([hidden]) ' + s) || document.querySelector(s)).fontFamily.split(',')[0]).join(' / ')`);
    // 요청 본문: 그림체 자세히·기타 쓰는 곳이 모든 생성 요청에 같이 실렸는지 (안 적었으면 없어야)
    const reqs = await ev('window.__reqs');
    const wantUse = C.use === 'custom' ? C.useText : undefined;
    const badReq = reqs.filter((q) => (q.styleExtra || undefined) !== (C.styleExtra || undefined) || (q.useText || undefined) !== wantUse);
    if (badReq.length) issues.push(`[req] 사용자 글이 안 실린 요청 ${badReq.length}개: ${JSON.stringify(badReq.slice(0, 3))}`);
    const reqInfo = `${reqs.map((q) => q.action).join(',')} — ${reqs.length}개 모두 styleExtra=${JSON.stringify(C.styleExtra || null)} · useText=${JSON.stringify(wantUse || null)}${badReq.length ? ` (어긋남 ${badReq.length})` : ''}`;
    return { rec, gifInfo, links, issues, shots, fonts, families, motionStats, capRec, capFinal, partnerInfo, capEdit, reqInfo };
  } finally { await close(); }
}

// 결과 PNG 에서 가장 많이 쓰인 불투명 색 = 캐릭터 몸 색
function dominantOpaque(file) {
  const { w, h, rgba } = decodePNG(fs.readFileSync(file));
  const cnt = new Map();
  for (let i = 0; i < w * h * 4; i += 4) {
    if (rgba[i + 3] !== 255) continue;
    const k = (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2];
    cnt.set(k, (cnt.get(k) || 0) + 1);
  }
  const [k, n] = [...cnt].sort((a, b) => b[1] - a[1])[0];
  return { rgb: [k >> 16, (k >> 8) & 255, k & 255], share: n / (w * h) };
}

(async () => {
  const cases = which === 'all' ? ['draw', 'upload', 'skip', 'custom'] : [which];
  let bad = 0;
  for (const c of cases) {
    if (fs.existsSync(OUT)) for (const f of fs.readdirSync(OUT)) if (/\.(png|gif)$/.test(f)) fs.unlinkSync(path.join(OUT, f));
    console.log(`\n=== ${c} ${PHONE ? '(폰 390x844, 터치)' : '(데스크톱 1280x900, 마우스)'} ===`);
    const r = await run(c);
    console.log(`불러온 웹폰트: ${r.fonts}`);
    console.log(`쓰인 글꼴: ${r.families}`);
    console.log(`추천 표정: ${r.rec}`);
    console.log(`움직임 미리보기: ${r.motionStats.join(' / ')}`);
    console.log(`GIF: ${r.gifInfo}`);
    console.log(`내려받기: ${r.links}`);
    console.log(`글자 추천: ${r.capRec} → 넣은 글: ${CASES[c].caption.mode === 'none' ? '(글자 없이)' : r.capFinal}`);
    if (r.partnerInfo) console.log(r.partnerInfo);
    console.log(`생성 요청: ${r.reqInfo}`);
    if (r.capEdit && r.capEdit.key) console.log(`글자 옮기기: 끈 뒤 (${r.capEdit.drag.x}, ${r.capEdit.drag.y}) → 화살표 2번 (${r.capEdit.key.x}, ${r.capEdit.key.y}) · 3번 «처음 위치로» (${r.capEdit.reset.x}, ${r.capEdit.reset.y}) · 끝 너머로 밀기 ${JSON.stringify(r.capEdit.edge)}`);
    if (r.shots.length) console.log(`캡처 ${r.shots.length}장 → docs/screens/`);
    console.log(r.issues.length ? `화면 문제 ${r.issues.length}건:\n  ${r.issues.join('\n  ')}` : '화면 검사: 겹침·잘림·글자 넘침·작은 버튼·상자·비고형 글·14px 미만 글자 없음, 웹폰트 적용됨');
    bad += r.issues.length;
    const dir = path.join(OUT, `${c}${PHONE ? '_phone' : ''}`);
    fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    for (const f of fs.readdirSync(OUT)) if (/\.(png|gif|jpg)$/.test(f)) fs.renameSync(path.join(OUT, f), path.join(dir, f));
    // 저장된 PNG(512) 의 위쪽 띠 글자 높이 — 글자를 넣었으면 있어야 하고 «글자 없이»면 없어야 한다
    const capWant = CASES[c].caption.mode !== 'none' ? r.capFinal.split(',') : ['', '', ''];
    for (const f of fs.readdirSync(dir).filter((f) => /^(partner_)?pose_\d.*\.png$/.test(f)).sort()) {
      const d = decodePNG(fs.readFileSync(path.join(dir, f)));
      const k = Number(/pose_(\d)/.exec(f)[1]) - 1, want = (capWant[k] || '').trim();
      if (want && CASES[c].caption.mode === 'style') {
        // 옮긴 글자: 빨간 글자 가운데 = 1·2번은 옮긴 자리, 3번은 «처음 위치로»(위쪽 띠 가운데). 크게 = 기본(512 에서 62~64px)보다 높아야
        const at = k < 2 ? r.capEdit.key : r.capEdit.reset;
        const red = redInk(d.rgba, d.w, d.h);
        const dist = red.n ? Math.hypot(red.cx - at.x, red.cy - at.y) * d.w : Infinity;
        const navy = inkRows(d.rgba, d.w, d.h, Math.round(d.h * 0.25));
        console.log(`  ${f.padEnd(28)} «${want}» 빨간 글자 ${red.n}px · 가운데 (${(red.cx * d.w).toFixed(0)}, ${(red.cy * d.h).toFixed(0)}) · 원한 자리 (${(at.x * d.w).toFixed(0)}, ${(at.y * d.h).toFixed(0)}) · 거리 ${dist.toFixed(1)}px · 높이 ${red.hpx}px · 띠 남색 ${navy}px`);
        // 글자가 아래쪽이면: 위쪽 띠 진한 색은 캐릭터 외곽선 → 대신 캐릭터가 위(머리 8% 안)로 가서 글자 자리(tEXt Caption-Box)와 안 겹치는지
        const low = at.y >= 0.5;
        let avoidOk = true;
        if (low) {
          const cb = (readText(fs.readFileSync(path.join(dir, f)))['Caption-Box'] || '').split(',').map(Number);
          let y0 = d.h, y1 = -1, over = 0;
          for (let y = 0; y < d.h; y++) for (let x = 0; x < d.w; x++) {
            if (d.rgba[(y * d.w + x) * 4 + 3] < 16) continue;
            const inCap = x >= cb[0] * d.w && x <= cb[2] * d.w && y >= cb[1] * d.h && y <= cb[3] * d.h;
            if (!inCap) { y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
          }
          // 캐릭터 맨 아래 줄이 글자 자리 위쪽보다 위인지 (글자 자리 안 픽셀은 글자라 뺐다)
          over = Math.max(0, y1 - cb[1] * d.h);
          avoidOk = y0 / d.h < 0.08 && over <= 2;
          console.log(`    글자가 아래 → 캐릭터 위로: 머리 ${(y0 / d.h * 100).toFixed(1)}% · 발밑 ${(y1 / d.h * 100).toFixed(1)}% · 글자 위쪽 ${(cb[1] * 100).toFixed(1)}%`);
        }
        if (red.n < 500 || dist > d.w * 0.05 || red.hpx < 66 || (k < 2 && navy && !low) || !avoidOk) { console.log('    NG 글자 위치·크기·색이 다름'); bad++; }
      } else if (want) {
        const ink = inkRows(d.rgba, d.w, d.h, Math.round(d.h * 0.25));
        console.log(`  ${f.padEnd(28)} 글자 «${want}» 높이 ${ink}px / ${d.w}`);
        if (ink < 40) { console.log(`    NG 글자가 PNG 에 없음`); bad++; }
      } else {
        // 글자가 없으면 저장 PNG 가 서버가 준 표정 그림 그대로여야 한다: base.png 안 사양으로 데모 표정을 다시 그려 픽셀 비교
        const baseF = path.join(dir, f.startsWith('partner_') ? 'partner_base.png' : 'base.png');
        const spec = JSON.parse(Buffer.from(readText(fs.readFileSync(baseF))['emoji-spec'], 'base64').toString());
        const raw = decodePNG(demo._png(spec, /pose_\d_(\w+)\.png$/.exec(f)[1]));
        let diff = 0; for (let i = 0; i < raw.rgba.length; i += 4) if (Math.abs(raw.rgba[i + 3] - d.rgba[i + 3]) > 8 || (raw.rgba[i + 3] > 128 && Math.max(...[0, 1, 2].map((c) => Math.abs(raw.rgba[i + c] - d.rgba[i + c]))) > 8)) diff++;
        const pct = diff / (d.w * d.h) * 100;
        console.log(`  ${f.padEnd(28)} 글자 없음 · 원래 표정 그림과 다른 픽셀 ${pct.toFixed(2)}%`);
        if (pct > 0.5) { console.log(`    NG 글자 없는데 그림이 바뀜`); bad++; }
      }
    }
    const refFile = path.join(dir, 't_reference.png');
    if (fs.existsSync(refFile)) {
      const ref = decodePNG(fs.readFileSync(refFile));
      const a = analyzeReference(ref.rgba, ref.w, ref.h);
      console.log(`레퍼런스 ${ref.w}x${ref.h} 주된 색 rgb(${a.color}) · 가로/세로 ${a.aspect.toFixed(2)}`);
      for (const f of fs.readdirSync(dir).filter((f) => /^(base|pose_).*\.png$/.test(f)).sort()) {
        const d = dominantOpaque(path.join(dir, f));
        console.log(`  ${f.padEnd(22)} 몸 색 rgb(${d.rgb}) · 레퍼런스와 거리 ${Math.hypot(...d.rgb.map((v, i) => v - a.color[i])).toFixed(1)}`);
      }
    }
  }
  if (bad) { console.error(`\n화면 문제 합계 ${bad}건`); process.exit(1); }
})().catch((e) => { console.error('실패:', e.message); process.exit(1); });
