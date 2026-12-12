// 사용자 시험에서 나온 문제 1~6 을 실제로 눌러 보는 e2e (데모 모드, AI 호출 없음, 가짜 Upstash 서버)
//   준비:
//     node tools/fake-upstash.js --port=8079 --token=test-token
//     IMAGE_PROVIDER=demo KV_REST_API_URL=http://127.0.0.1:8079 KV_REST_API_TOKEN=test-token node server.js
//     Chrome 을 --remote-debugging-port=9230 으로
//   실행: node tools/e2e-feedback.js [--phone] [--shots] [--port=9230]
//   5 꾸미기: 모자·안경 → «없음» → 안 넘어감(둘 다 풀림) → «방금 선택 되돌리기» → 모자·안경 다시 → «다음»   (+ 9 표정 고르기 되돌리기)
//   2 버전: 시안 «한 줄로 고치기» → «이전 버전» → 왼쪽 이전·오른쪽 지금 → «이걸로 되돌리기» → (표정 만든 뒤) 기준 되돌리기 → «표정도 다시 만들까요?»
//   1 글자–표정: «개좋아!» → «출근 싫어» → «이 말에 맞게 표정 다시 그리기» → 누르면 화남 표정 (요청 본문 action say) → 표정 카드 «이전 버전»
//   6 글자 옮기기: 글자를 아래 왼쪽으로 크게 → 캐릭터가 글자를 피해 위로 (겹침 없음, 그림 안)
//   3 한 번에 저장: zip 을 받아 파이썬 zipfile 로 풀고 파일 수·이름 + tools/check-assets.js 로 PNG·GIF 검사 · «카톡으로 보내기»는
//     navigator.share 를 흉내 내 넘어간 파일 확인 · 공유가 없는 브라우저에선 버튼이 숨는지 · «하나씩 저장» 접기
//   4 보관함: 새로고침 → «내 이모티콘» 카드 → 열기 (버전도 남음) · 저장소 없는 새 창에서 번호로 불러오기 · 글자 고치고 바로 새로고침
// 이 시험이 만든 브라우저 컨텍스트·탭만 닫는다.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const args = process.argv.slice(2);
const PHONE = args.includes('--phone');
const SHOTS = args.includes('--shots');
const PORT = Number((args.find((a) => a.startsWith('--port=')) || '--port=9230').split('=')[1]);
const APP = 'http://localhost:3000/';
const ROOT = path.join(__dirname, '..');
const SHOT_DIR = path.join(ROOT, 'docs', 'screens');
const DEV = PHONE ? 'phone' : 'desktop';
const DL = path.join(ROOT, 'out', `e2e-dl-${DEV}`);
const W = PHONE ? 390 : 1280, H = PHONE ? 844 : 900;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const AUDIT = eval(fs.readFileSync(path.join(__dirname, 'e2e-reference.js'), 'utf8').match(/const AUDIT = (`[\s\S]*?`);\r?\n/)[1]);

const results = [];
const issues = [];
const ok = (cond, msg) => { results.push(`${cond ? 'OK ' : 'NG '} ${msg}`); if (!cond) issues.push(msg); console.log(`  ${cond ? 'OK ' : 'NG '} ${msg}`); };

// 페이지 스크립트보다 먼저: /api/generate POST 본문 기록 + (선택) navigator.share 흉내 / 없애기
const HOOK = `window.__bodies=[];const __f=window.fetch;window.fetch=function(u,o){if(String(u).includes('/api/generate')&&o&&o.method==='POST'){try{const b=JSON.parse(o.body);window.__bodies.push({action:b.action,text:b.text,emotion:b.emotion,emotions:b.emotions})}catch(e){}}return __f.apply(this,arguments)};`;
const FAKE_SHARE = `window.__shared=null;Object.defineProperty(Navigator.prototype,'canShare',{configurable:true,value:function(d){return !!(d&&d.files&&d.files.length&&d.files.every(f=>/^image\\/(gif|png)$/.test(f.type)))}});
Object.defineProperty(Navigator.prototype,'share',{configurable:true,value:async function(d){window.__shared=await Promise.all(d.files.map(async f=>({name:f.name,type:f.type,size:f.size,head:[...new Uint8Array(await f.slice(0,4).arrayBuffer())]})));}});`;
const NO_SHARE = `delete Navigator.prototype.share;delete Navigator.prototype.canShare;`;

async function browser() {
  const v = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
  const ws = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const wait = new Map();
  ws.onmessage = (m) => { const j = JSON.parse(m.data); if (j.id && wait.has(j.id)) { wait.get(j.id)(j); wait.delete(j.id); } };
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
    const i = ++id; wait.set(i, (j) => (j.error ? rej(new Error(`${method}: ${j.error.message}`)) : res(j.result)));
    ws.send(JSON.stringify({ id: i, method, params, sessionId }));
  });
  const made = [];
  async function page(name, { share = true, dl = null } = {}) {
    const { browserContextId } = await send('Target.createBrowserContext', { disposeOnDetach: false });
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    made.push({ browserContextId, targetId });
    const s = (m, p) => send(m, p, sessionId);
    if (dl) await send('Browser.setDownloadBehavior', { behavior: 'allow', browserContextId, downloadPath: dl, eventsEnabled: true });
    await s('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: PHONE });
    if (PHONE) await s('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    await s('Emulation.setFocusEmulationEnabled', { enabled: true });
    await s('Page.enable');
    await s('Page.addScriptToEvaluateOnNewDocument', { source: HOOK + (share ? FAKE_SHARE : NO_SHARE) });
    const ev = async (expr) => {
      const r = await s('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    const until = async (expr, what, ms = 30000) => {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) { if (await ev(expr).catch(() => false)) return; await sleep(120); }
      throw new Error(`시간 초과: ${what} (${name})`);
    };
    async function tap(sel) {
      const r = await ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null;
        el.scrollIntoView({ block: 'center' }); const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
      if (!r) throw new Error(`없음: ${sel} (${name})`);
      await sleep(60);
      if (PHONE) {
        await s('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r.x, y: r.y }] });
        await s('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await sleep(350);
      } else {
        await s('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x, y: r.y });
        await s('Input.dispatchMouseEvent', { type: 'mousePressed', x: r.x, y: r.y, button: 'left', buttons: 1, clickCount: 1 });
        await s('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r.x, y: r.y, button: 'left', buttons: 0, clickCount: 1 });
        await sleep(80);
      }
    }
    async function type(sel, text) {
      await tap(sel);
      await ev(`(() => { const i = document.querySelector(${JSON.stringify(sel)}); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      await s('Input.insertText', { text });
    }
    async function key(k, code, vk, shift) {
      await s('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, modifiers: shift ? 8 : 0 });
      await s('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, modifiers: shift ? 8 : 0 });
    }
    const step = () => ev(`(() => { const x = document.querySelector('.screen:not([hidden])'); return x ? Number(x.dataset.step) : -1; })()`);
    async function waitStep(n) {
      await until(`(() => { const x = document.querySelector('.screen[data-step="${n}"]'); return x && !x.hidden && document.querySelector('#loading').hidden; })()`, `${n}단계 화면`);
      await sleep(320);
    }
    const ready = `document.readyState === 'complete' && document.querySelector('#mode').textContent === '데모' && !!document.querySelector('#optStylesPop .opt')`;
    async function load() { await s('Page.navigate', { url: APP }); await until(ready, '페이지 로드'); await sleep(400); }
    async function reload() { await s('Page.reload', { ignoreCache: false }); await sleep(300); await until(ready, '새로고침'); await sleep(600); }
    async function check(label) {
      await ev('window.scrollTo(0,0); true');
      await sleep(120);
      const found = await ev(AUDIT);
      for (const f of found) issues.push(`[${name} ${label}] ${f}`);
      if (found.length) console.log(`  화면 검사 ${label}: ${found.join(' / ')}`);
      if (SHOTS) {
        const m = await s('Page.getLayoutMetrics');
        const c = m.cssContentSize || m.contentSize;
        const h = Math.max(H, Math.min(Math.ceil(c.height), 4400));
        const r = await s('Page.captureScreenshot', { format: 'png', captureBeyondViewport: h > H, clip: { x: 0, y: 0, width: W, height: h, scale: 1 } });
        fs.mkdirSync(SHOT_DIR, { recursive: true });
        fs.writeFileSync(path.join(SHOT_DIR, `fix-${DEV}-${label}.png`), Buffer.from(r.data, 'base64'));
      }
    }
    return { name, s, ev, until, tap, type, key, step, waitStep, load, reload, check };
  }
  async function close() {
    for (const m of made) {
      await send('Target.closeTarget', { targetId: m.targetId }).catch(() => {});
      await send('Target.disposeBrowserContext', { browserContextId: m.browserContextId }).catch(() => {});
    }
    ws.close();
  }
  return { page, close };
}

const pressed = (P, box) => P.ev(`[...document.querySelectorAll('${box} [aria-pressed="true"]')].map((b) => b.dataset.id).join(',')`);
const src = (P, sel) => P.ev(`(document.querySelector(${JSON.stringify(sel)}) || {}).src || ''`);
const settle = () => sleep(1600);
const fileNameRe = /^나만의_이모티콘_(짝꿍_)?(움직이는_AI생성\.gif|[1-3]_[^_/\\]+_AI생성\.png)$/;

// 받은 zip 하나 기다리기 → 파이썬 zipfile 로 검사·풀기 → check-assets
async function takeZip(dir, label) {
  const t0 = Date.now();
  let f = null;
  while (Date.now() - t0 < 20000) {
    const z = fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => x.endsWith('.zip')) : [];
    if (z.length) { f = z[0]; break; }
    await sleep(200);
  }
  if (!f) throw new Error(`zip 을 받지 못함 (${label})`);
  await sleep(300);
  const zip = path.join(dir, f);
  const out = path.join(dir, `x-${label}`);
  const py = 'import zipfile,sys,json\nz=zipfile.ZipFile(sys.argv[1])\nbad=z.testzip()\nz.extractall(sys.argv[2])\nprint(json.dumps({"bad":bad,"files":[[i.filename,i.file_size,i.compress_type] for i in z.infolist()]}))';
  const j = JSON.parse(execFileSync('python', ['-I', '-c', py, zip, out], { encoding: 'utf8' }));
  let assets = '';
  let assetsOk = true;
  try { assets = execFileSync(process.execPath, [path.join(__dirname, 'check-assets.js'), out], { encoding: 'utf8' }); } catch (e) { assetsOk = false; assets = String(e.stdout || e.message); }
  const fails = assets.split('\n').filter((l) => l.includes('NG '));
  fs.renameSync(zip, path.join(dir, `${label}-${f}.done`)); // 다음 zip 을 기다릴 때 안 걸리게
  return { zipName: f, bad: j.bad, files: j.files, assetsOk, fails, summary: (assets.match(/결과: .*/) || [''])[0] };
}

async function main() {
  fs.rmSync(DL, { recursive: true, force: true });
  fs.mkdirSync(DL, { recursive: true });
  const B = await browser();
  try {
    const A = await B.page('A', { share: true, dl: DL });
    await A.load();
    await A.tap('.check input#agree');
    await A.tap('#start'); await A.waitStep(1);
    await A.tap('#optSpecies [data-id="cat"]'); await A.waitStep(2);
    await A.tap('#optColors [data-id="yellow"]'); await A.waitStep(3);
    await A.tap('#optStylesPop [data-id="s21_softline"]'); await A.waitStep(3.5);
    await A.tap('#styleSkip'); await A.waitStep(4);
    await A.tap('#optPersona [data-id="cute"]'); await A.waitStep(5);
    await A.tap('#optUse [data-id="friends"]'); await A.waitStep(6);

    // ---- 5. 꾸미기: «없음»은 바로 안 넘어가고, «방금 선택 되돌리기» ----
    console.log('\n[5] 꾸미기 «없음» · 되돌리기');
    ok((await A.ev(`document.querySelector('#accNext').textContent`)) === '꾸밀 걸 골라 주세요' && (await A.ev(`document.querySelector('#accUndo').hidden`)), '처음: «다음» 자리 글 «꾸밀 걸 골라 주세요» · 되돌리기 버튼 없음');
    await A.tap('#optAcc [data-id="hat"]');
    await A.tap('#optAcc [data-id="glasses"]');
    ok((await pressed(A, '#optAcc')) === 'hat,glasses' && (await A.ev(`document.querySelector('#accNext').textContent`)) === '2개 골랐어요 · 다음', '모자·안경 고름 → «2개 골랐어요 · 다음»');
    await A.tap('#optAcc [data-id="none"]');
    await sleep(700);
    ok((await A.step()) === 6, '«없음»을 눌러도 다음 단계로 안 넘어감');
    ok((await pressed(A, '#optAcc')) === 'none' && (await A.ev(`document.querySelector('#accNext').textContent`)) === '꾸미기 없이 · 다음', '«없음»은 다른 꾸밈과 같이 못 고름 (모자·안경 풀림) · «꾸미기 없이 · 다음»');
    ok(!(await A.ev(`document.querySelector('#accUndo').hidden`)), '«방금 선택 되돌리기» 버튼이 보임');
    await A.check('05a-acc-none');
    await A.tap('#accUndo');
    ok((await pressed(A, '#optAcc')) === 'hat,glasses', `«방금 선택 되돌리기» → 모자·안경 다시 (${await pressed(A, '#optAcc')})`);
    await A.check('05b-acc-undo');
    await A.tap('#accNext'); await A.waitStep(7);
    ok(true, '«다음»을 눌러야 7단계로');
    await A.tap('#refChoose [data-ref="skip"]'); await A.waitStep(8);

    // ---- 2. 버전 보관: 고치기 → 이전 버전 비교 → 되돌리기 ----
    console.log('\n[2] 기준 캐릭터 이전 버전');
    ok(await A.ev(`document.querySelector('#baseVers').hidden`), '고치기 전에는 «이전 버전» 없음');
    const base0 = await src(A, '#baseStage img');
    await A.tap('#openRevise');
    await A.type('#revision', '분홍색으로 바꿔 줘'); // 데모가 그림에 반영하는 고치기 (색)
    await A.tap('#btnRevise');
    await A.until(`!document.querySelector('#baseVers').hidden && document.querySelector('#loading').hidden`, '고친 뒤 «이전 버전»');
    await sleep(300);
    const base1 = await src(A, '#baseStage img');
    ok(base1 && base1 !== base0, '고치기 → 새 그림');
    await A.check('02a-revised');
    await A.tap('#baseVers'); await A.waitStep(21);
    ok((await src(A, '#cmpOld')) === base0 && (await src(A, '#cmpNow')) === base1, '비교 화면: 왼쪽 = 고치기 전, 오른쪽 = 지금');
    const cmpBox = await A.ev(`(() => { const a = document.querySelector('#cmpOld').getBoundingClientRect(), b = document.querySelector('#cmpNow').getBoundingClientRect(); return { a: a.left, b: b.left, top: Math.abs(a.top - b.top) }; })()`);
    ok(cmpBox.a < cmpBox.b && cmpBox.top < 2, `나란히 (왼쪽 ${Math.round(cmpBox.a)} · 오른쪽 ${Math.round(cmpBox.b)})`);
    ok((await A.ev(`document.querySelector('#cmpOldT').textContent + '/' + document.querySelector('#cmpNowT').textContent`)) === '이전/지금', '그림 이름 «이전» / «지금»');
    await A.check('02b-compare');
    await A.tap('#cmpRestore'); await A.waitStep(8);
    ok((await src(A, '#baseStage img')) === base0, '«이걸로 되돌리기» → 원래 그림이 지금 그림');
    ok(!(await A.ev(`document.querySelector('#baseVers').hidden`)), '고친 그림은 이전 버전으로 남음 (다시 되돌릴 수 있음)');
    await A.check('02c-restored');

    // 9. 표정 고르기 되돌리기 (여러 개 고르는 다른 단계)
    await A.tap('#likeBase'); await A.waitStep(9);
    const emo0 = await pressed(A, '#emotions');
    await A.tap('#emotions [data-id="love"]');
    ok((await pressed(A, '#emotions')) !== emo0 && !(await A.ev(`document.querySelector('#emoUndo').hidden`)), `9단계: 표정 하나 빼면 «방금 선택 되돌리기» (${emo0} → ${await pressed(A, '#emotions')})`);
    await A.tap('#emoUndo');
    ok((await pressed(A, '#emotions')) === emo0, `9단계 «방금 선택 되돌리기» → 원래대로 (${await pressed(A, '#emotions')})`);
    await A.tap('#btnPoses'); await A.waitStep(10);

    // 기준을 다시 이전 버전(고친 것)으로 → 표정이 있으니 «표정도 다시 만들까요?»
    await A.ev('history.back(); true'); await A.waitStep(9);
    await A.ev('history.back(); true'); await A.waitStep(8);
    await A.tap('#baseVers'); await A.waitStep(21);
    await A.tap('#cmpRestore');
    await A.until(`!document.querySelector('#cmpAsk').hidden`, '«표정도 다시 만들까요?»');
    ok((await A.ev(`document.querySelector('#q21').textContent`)) === '표정도 다시 만들까요?' && (await A.ev(`[...document.querySelectorAll('#cmpAsk button')].map(b=>b.textContent).join('|')`)) === '네, 표정도 다시 만들기|아니요, 표정은 그대로 두기',
      '표정이 있으면 «표정도 다시 만들까요?»를 버튼 두 개로 물음');
    await A.check('02d-ask-remake');
    const nPose = await A.ev(`window.__bodies.length`);
    await A.tap('#cmpRemake'); await A.waitStep(10);
    const remade = await A.ev(`window.__bodies.slice(${nPose})`);
    ok(remade.length === 1 && remade[0].action === 'pose' && remade[0].emotions.length === 3, `«표정도 다시 만들기» → 표정 3장 다시 (요청 ${JSON.stringify(remade.map((b) => b.action))})`);
    ok(!(await A.ev(`document.querySelector('#caps .caprow[data-i="0"] .vers').hidden`)), '다시 만들기 전 표정은 카드 «이전 버전»으로 남음');

    // ---- 1. 글자에 맞는 표정 ----
    console.log('\n[1] 글자–표정 맞추기');
    const btnText = (i) => A.ev(`document.querySelector('#caps .caprow[data-i="${i}"] .redraw').textContent`);
    const caps0 = await A.ev(`[...document.querySelectorAll('#caps input')].map((i) => i.value).join(',')`);
    ok((await A.ev(`[...document.querySelectorAll('#caps .redraw')].every((b) => b.textContent === '표정 다시 그리기' && !b.classList.contains('primary'))`)), `추천 글(${caps0})은 표정과 맞음 → 카드마다 «표정 다시 그리기»만`);
    const thumb0 = await src(A, '#caps .caprow[data-i="0"] img');
    await A.type('#caps .caprow[data-i="0"] input', '출근 싫어');
    await sleep(400);
    ok((await btnText(0)) === '이 말에 맞게 표정 다시 그리기' && (await A.ev(`document.querySelector('#caps .caprow[data-i="0"] .redraw').classList.contains('primary')`)), '«개좋아!» → «출근 싫어»: 버튼이 «이 말에 맞게 표정 다시 그리기»로');
    await A.check('01a-mismatch');
    const n1 = await A.ev(`window.__bodies.length`);
    await A.tap('#caps .caprow[data-i="0"] .redraw');
    await A.until(`document.querySelector('#loading').hidden && document.querySelector('#caps .caprow[data-i="0"] .redraw').textContent === '표정 다시 그리기'`, '다시 그린 뒤');
    await sleep(500);
    const req1 = await A.ev(`window.__bodies.slice(${n1})`);
    ok(req1.length === 1 && req1[0].action === 'say' && req1[0].text === '출근 싫어' && req1[0].emotion === 'angry', `요청 1번: ${JSON.stringify(req1)}`);
    const thumb1 = await src(A, '#caps .caprow[data-i="0"] img');
    ok(thumb1 !== thumb0, '표정 그림이 바뀜 (데모: 화남 표정)');
    ok((await A.ev(`document.querySelector('#caps .caprow[data-i="0"] input').value`)) === '출근 싫어', '글은 그대로 «출근 싫어»');
    await A.check('01b-redrawn');
    await A.tap('#caps .caprow[data-i="0"] .vers'); await A.waitStep(21);
    const lab = await A.ev(`document.querySelector('#cmpOldT').textContent + '/' + document.querySelector('#cmpNowT').textContent`);
    ok(/기쁨/.test(lab) && /화남/.test(lab), `표정 카드 «이전 버전» 비교: ${lab}`);
    await A.check('01c-pose-compare');
    await A.tap('#cmpKeep'); await A.waitStep(10);
    // 맞는 글이어도 언제든 «표정 다시 그리기»
    const n2 = await A.ev(`window.__bodies.length`);
    await A.tap('#caps .caprow[data-i="1"] .redraw');
    await A.until(`document.querySelector('#loading').hidden && !document.querySelector('#caps .caprow[data-i="1"] .vers').hidden`, '2번 다시 그리기');
    const req2 = await A.ev(`window.__bodies.slice(${n2})`);
    ok(req2.length === 1 && req2[0].action === 'say', `글이 맞아도 «표정 다시 그리기» 누를 수 있음 (${JSON.stringify(req2)})`);

    // ---- 6. 글자 옮기기: 아래로 옮기면 캐릭터가 피해서 위로 ----
    console.log('\n[6] 글자 옮기기 — 캐릭터 잘려 보임');
    await A.tap('#caps .caprow[data-i="0"] .capimg');
    await A.until(`!document.querySelector('#capEdit').hidden && !!document.querySelector('#capCanvas').dataset.charBox`, '글자 옮기기 화면');
    await A.tap('#capSizes [data-id="l"]');
    await A.tap('#capColors [data-id="red"]');
    await A.ev(`document.querySelector('#capCanvas').focus(), true`);
    for (let k = 0; k < 10; k++) await A.key('ArrowDown', 'ArrowDown', 40, true);
    for (let k = 0; k < 3; k++) await A.key('ArrowLeft', 'ArrowLeft', 37, true);
    await sleep(200);
    const boxes = await A.ev(`(() => { const d = document.querySelector('#capCanvas').dataset; return { cap: d.capBox.split(',').map(Number), ch: d.charBox.split(',').map(Number), x: +d.x, y: +d.y }; })()`);
    const [c0, c1, c2, c3] = boxes.cap, [h0, h1, h2, h3] = boxes.ch;
    const ov = Math.max(0, Math.min(c2, h2) - Math.max(c0, h0)) * Math.max(0, Math.min(c3, h3) - Math.max(c1, h1));
    const area = (h2 - h0) * (h3 - h1);
    ok(boxes.y > 0.7 && h0 >= 0 && h1 >= 0 && h2 <= 1 && h3 <= 1, `글자를 아래(${boxes.x.toFixed(2)}, ${boxes.y.toFixed(2)})로 → 캐릭터는 그림 안 (${boxes.ch.join(',')})`);
    ok(ov / area < 0.02 && h1 < 0.1, `캐릭터가 글자를 피해 위로 (머리 ${(h1 * 100).toFixed(0)}%, 겹침 ${(ov / area * 100).toFixed(1)}%)`);
    await A.check('06-caption-low');
    await A.tap('#capDone');
    await A.until(`document.querySelector('#capEdit').hidden`, '글자 목록');
    await A.tap('#capYes'); await A.waitStep(11);
    await A.until(`document.querySelector('#gifPreview').dataset.ready === '1'`, '움직임 미리보기');
    await A.tap('#btnGif'); await A.waitStep(12);

    // ---- 3. 한 번에 저장 · 카톡으로 보내기 ----
    console.log('\n[3] 한 번에 저장 · 카톡으로 보내기');
    await A.until(`document.querySelectorAll('#downloads a').length === 4 && !document.querySelector('#shareKakao').hidden`, '완성 파일');
    const lay = await A.ev(`(() => { const t = (s) => document.querySelector(s).getBoundingClientRect().top; return { all: t('#saveAll'), share: t('#shareKakao'), stage: t('#gifStage') }; })()`);
    ok(lay.all < lay.stage && lay.share < lay.stage, '«한 번에 저장»·«카톡으로 보내기»가 완성 그림보다 위');
    ok((await A.ev(`document.querySelector('#downloads').hidden && document.querySelector('#eachToggle').getAttribute('aria-expanded') === 'false'`)), '개별 저장 4개는 «하나씩 저장» 아래로 접힘');
    await A.check('03a-done');
    await A.tap('#eachToggle');
    ok((await A.ev(`!document.querySelector('#downloads').hidden && document.querySelectorAll('#downloads a').length === 4`)), '«하나씩 저장» → 4개 펼침');
    await A.check('03b-each-open');
    await A.tap('#eachToggle');
    await A.tap('#saveAll');
    const z1 = await takeZip(DL, 'mine');
    const names1 = z1.files.map((f) => f[0]);
    ok(z1.bad === null && z1.files.length === 4 && names1.every((n) => fileNameRe.test(n)) && z1.files.every((f) => f[2] === 0), `zip «${z1.zipName}»: ${names1.join(' | ')} (무압축, CRC 맞음)`);
    ok(z1.assetsOk, `압축 푼 PNG·GIF 검사 ${z1.summary}${z1.fails.length ? ' ' + z1.fails.join(' / ') : ''}`);
    await A.tap('#shareKakao');
    await A.until(`!!window.__shared`, '공유');
    const sh1 = await A.ev('window.__shared');
    ok(sh1.length === 4 && sh1[0].type === 'image/gif' && sh1.slice(1).every((f) => f.type === 'image/png' && f.head.join() === '137,80,78,71') && sh1[0].head.join() === '71,73,70,56',
      `«카톡으로 보내기» → navigator.share 에 파일 ${sh1.length}개: ${sh1.map((f) => `${f.name}(${f.type})`).join(' | ')}`);

    // 짝꿍까지 → zip 8개
    await A.tap('#openPartner'); await A.waitStep(13);
    await A.tap('#optPartnerKind [data-id="color"]');
    await A.tap('#btnPartner'); await A.waitStep(14);
    await A.until(`document.querySelectorAll('#dlMe a').length === 4 && document.querySelectorAll('#dlPartner a').length === 4 && !document.querySelector('#shareKakao14').hidden`, '짝꿍 파일');
    ok((await A.ev(`document.querySelector('#eachList14').hidden`)), '짝꿍 화면도 개별 저장 8개는 접힘');
    await A.check('03c-partner-done');
    await A.tap('#saveAll14');
    const z2 = await takeZip(DL, 'pair');
    const names2 = z2.files.map((f) => f[0]);
    ok(z2.bad === null && z2.files.length === 8 && names2.filter((n) => n.includes('짝꿍_')).length === 4 && names2.filter((n) => n.endsWith('.gif')).length === 2 && names2.every((n) => fileNameRe.test(n)),
      `짝꿍까지 zip ${z2.files.length}개: ${names2.join(' | ')}`);
    ok(z2.assetsOk, `압축 푼 짝꿍 PNG·GIF 검사 ${z2.summary}${z2.fails.length ? ' ' + z2.fails.join(' / ') : ''}`);
    await A.ev('window.__shared = null; true');
    await A.tap('#shareKakao14');
    await A.until(`!!window.__shared`, '짝꿍 공유');
    ok((await A.ev('window.__shared.length')) === 8, `짝꿍 화면 «카톡으로 보내기» → 파일 ${await A.ev('window.__shared.length')}개`);
    // 완성 화면으로 돌아가도 짝꿍 것까지
    await A.ev('history.back(); true'); await A.waitStep(13);
    await A.ev('history.back(); true'); await A.waitStep(12);
    await A.until(`!document.querySelector('#shareKakao').hidden`, '완성 화면 다시');
    await A.tap('#saveAll');
    const z3 = await takeZip(DL, 'done-after-pair');
    ok(z3.files.length === 8, `짝꿍을 만든 뒤 완성 화면 «한 번에 저장»도 짝꿍 것까지 ${z3.files.length}개`);

    // ---- 4. 나중에 다시 보기 (새로고침 · 새 창) ----
    console.log('\n[4] 보관함');
    await settle();
    const id = await A.ev(`document.querySelector('#pidTop').textContent`);
    await A.reload();
    ok((await A.step()) === 0 && (await A.ev(`[...document.querySelectorAll('#mineCards .pnum')].map((x) => x.textContent).includes(${JSON.stringify(id)})`)), `새로고침 → 시작 화면 «내 이모티콘»에 ${id}`);
    await A.tap(`#mineCards .pcard[data-id="${id}"] .popen`); await A.waitStep(20);
    await A.tap('#editSteps [data-id="8"]'); await A.waitStep(8);
    ok(!(await A.ev(`document.querySelector('#baseVers').hidden`)), '새로고침 뒤에도 기준 캐릭터 «이전 버전»');
    await A.ev('history.back(); true'); await A.waitStep(20);
    await A.tap('#editSteps [data-id="12"]'); await A.waitStep(12);
    await A.until(`document.querySelectorAll('#downloads a').length === 4`, '불러온 완성');
    ok(true, '불러온 완성 화면 파일 4개');

    const Bp = await B.page('B', { share: false, dl: DL });
    await Bp.load();
    ok((await Bp.ev(`document.querySelectorAll('#mineCards .pcard').length`)) === 0, '새 창(저장소 없는 컨텍스트): 저장된 것 없음');
    await Bp.tap('.check input#agree');
    await Bp.type('#findId', id);
    await Bp.tap('#findBtn'); await Bp.waitStep(20);
    await Bp.tap('#editSteps [data-id="10"]'); await Bp.waitStep(10);
    ok((await Bp.ev(`document.querySelector('#caps .caprow[data-i="0"] input').value`)) === '출근 싫어' && (await Bp.ev(`document.querySelector('#caps .caprow[data-i="0"] .redraw').textContent`)) === '표정 다시 그리기'
      && !(await Bp.ev(`document.querySelector('#caps .caprow[data-i="0"] .vers').hidden`)), '새 창에서 번호로 불러옴: 글 «출근 싫어» · 이미 맞춘 표정 · 이전 버전까지');
    await Bp.check('04a-other-window');
    // 글자를 고치고 바로 새로고침해도 남는지
    await Bp.type('#caps .caprow[data-i="1"] input', '바로저장');
    await sleep(150);
    await Bp.reload();
    await Bp.tap(`#mineCards .pcard[data-id="${id}"] .popen`); await Bp.waitStep(20);
    await Bp.tap('#editSteps [data-id="10"]'); await Bp.waitStep(10);
    ok((await Bp.ev(`document.querySelector('#caps .caprow[data-i="1"] input').value`)) === '바로저장', '글자를 고치고 바로 새로고침해도 «바로저장» 남음');
    await Bp.ev('history.back(); true'); await Bp.waitStep(20);
    await Bp.tap('#editSteps [data-id="12"]'); await Bp.waitStep(12);
    await Bp.until(`document.querySelectorAll('#downloads a').length === 4`, 'B 완성');
    await sleep(600);
    ok((await Bp.ev(`document.querySelector('#shareKakao').hidden && !document.querySelector('#saveAll').hidden`)), '공유가 없는 브라우저: «카톡으로 보내기» 숨김, «한 번에 저장»만');
    await Bp.check('04b-no-share');
    ok((await Bp.ev(`window.__bodies.length`)) === 0, '새 창에서 불러와 완성까지 /api/generate 0번');
  } finally {
    await B.close();
  }
  console.log(`\n${DEV}: ${results.filter((r) => r.startsWith('OK')).length}/${results.length} 통과, 화면 검사 문제 ${issues.length - results.filter((r) => r.startsWith('NG')).length}건`);
  if (issues.length) { console.log(issues.map((x) => '  - ' + x).join('\n')); process.exit(1); }
}
main().catch((e) => { console.error('실패:', e.message); process.exit(1); });
