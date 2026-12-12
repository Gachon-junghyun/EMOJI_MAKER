// 저장 · 이어서 고치기 e2e (데모 모드, AI 호출 없음, 실제 Upstash 없음 — 가짜 서버로만)
//   준비 (서버 저장소 모드):
//     node tools/fake-upstash.js --port=8079 --token=test-token
//     IMAGE_PROVIDER=demo KV_REST_API_URL=http://127.0.0.1:8079 KV_REST_API_TOKEN=test-token node server.js
//     Chrome 을 --remote-debugging-port=9230 으로
//   실행: node tools/e2e-project.js [--phone] [--shots] [--local] [--port=9230]
//     --local : 저장소 없이 띄운 서버(node server.js)에서 «이 브라우저 저장만» 모드 시험
// 시험 (서버 저장소 모드):
//   A 창: 새로 만들기 → 그림체 단계(3)에서 새로고침 → 시작 화면 «내 이모티콘»에 그 번호 카드 → 눌러 «어디부터 고칠까요?» → «이어서 하기»
//         → 완성(12) → 번호 복사 → «고치기» → 글자만 고침(이때 /api/generate 0번) → 새로고침 → 고친 글자가 남았는지 · 서버 meta 에도
//   B 창: 쿠키·저장소 없는 새 브라우저 컨텍스트 → 번호(소문자·하이픈 없이)로 찾기 → 글자 또 고침 → A 창에서 새로고침 후 열면 B 가 고친 글자
//         → 없는 번호 → 버튼 글자 «못 찾았어요» → 카드 «지우기»(한 번 더 눌러 확인) → 서버에서도 지워졌는지
//   번호로 찾기 한도: 같은 IP 로 31번째 → 429 · 저장 공간이 찼을 때 «자리가 모자라요» 버튼 · 브라우저로 보낸 것에 저장소 토큰이 없는지
// 이 시험이 만든 브라우저 컨텍스트·탭만 닫는다.
'use strict';
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const PHONE = args.includes('--phone');
const SHOTS = args.includes('--shots');
const LOCAL = args.includes('--local');
const PORT = Number((args.find((a) => a.startsWith('--port=')) || '--port=9230').split('=')[1]);
const APP = 'http://localhost:3000/';
const KV = { url: 'http://127.0.0.1:8079', token: 'test-token' };
const ROOT = path.join(__dirname, '..');
const SHOT_DIR = path.join(ROOT, 'docs', 'screens');
const DEV = PHONE ? 'phone' : 'desktop';
const W = PHONE ? 390 : 1280, H = PHONE ? 844 : 900;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 화면 검사는 0→14 시험(tools/e2e-reference.js)과 같은 것을 쓴다
const AUDIT = eval(fs.readFileSync(path.join(__dirname, 'e2e-reference.js'), 'utf8').match(/const AUDIT = (`[\s\S]*?`);\r?\n/)[1]);

const results = [];
const issues = [];
const ok = (cond, msg) => { results.push(`${cond ? 'OK ' : 'NG '} ${msg}`); if (!cond) issues.push(msg); console.log(`  ${cond ? 'OK ' : 'NG '} ${msg}`); };

async function kv(cmds) {
  const r = await fetch(`${KV.url}/pipeline`, { method: 'POST', headers: { Authorization: `Bearer ${KV.token}` }, body: JSON.stringify(cmds) });
  return (await r.json()).map((x) => x.result);
}

// ---- 브라우저 (브라우저 수준 웹소켓 하나로 컨텍스트·탭을 만든다) ----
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
  /** 쿠키·저장소를 따로 쓰는 새 창 (= 다른 브라우저) */
  async function page(name, { estimate } = {}) {
    const { browserContextId } = await send('Target.createBrowserContext', { disposeOnDetach: false });
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    made.push({ browserContextId, targetId });
    const s = (m, p) => send(m, p, sessionId);
    await send('Browser.grantPermissions', { browserContextId, origin: 'http://localhost:3000', permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] }).catch(() => {});
    await s('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: PHONE });
    if (PHONE) await s('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    await s('Emulation.setFocusEmulationEnabled', { enabled: true });
    await s('Page.enable');
    await s('Network.enable');
    // 브라우저가 받은 응답 글 모으기 (저장소 토큰이 새는지)
    const bodies = [];
    // /api/generate 요청 수 세기 + (선택) 저장 공간이 거의 찬 것처럼
    await s('Page.addScriptToEvaluateOnNewDocument', { source: `window.__gen=0;const __f=window.fetch;window.fetch=function(u,o){if(String(u).includes('/api/generate')&&o&&o.method==='POST')window.__gen++;return __f.apply(this,arguments)};`
      + (estimate ? `navigator.storage.estimate=()=>Promise.resolve(${JSON.stringify(estimate)});` : '') });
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
        await sleep(60);
      }
    }
    async function type(sel, text) {
      await tap(sel);
      await ev(`(() => { const i = document.querySelector(${JSON.stringify(sel)}); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      await s('Input.insertText', { text });
    }
    const step = () => ev(`(() => { const x = document.querySelector('.screen:not([hidden])'); return x ? Number(x.dataset.step) : -1; })()`);
    async function waitStep(n) {
      await until(`(() => { const x = document.querySelector('.screen[data-step="${n}"]'); return x && !x.hidden && document.querySelector('#loading').hidden; })()`, `${n}단계 화면`);
      await sleep(320);
    }
    async function load() {
      await s('Page.navigate', { url: APP });
      await until(`document.readyState === 'complete' && document.querySelector('#mode').textContent === '데모' && !!document.querySelector('#optStylesPop .opt')`, '페이지 로드');
      await sleep(400);
    }
    async function reload() {
      await s('Page.reload', { ignoreCache: false });
      await sleep(300);
      await until(`document.readyState === 'complete' && document.querySelector('#mode').textContent === '데모' && !!document.querySelector('#optStylesPop .opt')`, '새로고침');
      await sleep(600);
    }
    async function check(label) {
      await ev('window.scrollTo(0,0); true');
      await sleep(100);
      const found = await ev(AUDIT);
      for (const f of found) issues.push(`[${name} ${label}] ${f}`);
      if (found.length) console.log(`  화면 검사 ${label}: ${found.join(' / ')}`);
      if (SHOTS) {
        const m = await s('Page.getLayoutMetrics');
        const c = m.cssContentSize || m.contentSize;
        const h = Math.max(H, Math.min(Math.ceil(c.height), 4400));
        const r = await s('Page.captureScreenshot', { format: 'png', captureBeyondViewport: h > H, clip: { x: 0, y: 0, width: W, height: h, scale: 1 } });
        fs.mkdirSync(SHOT_DIR, { recursive: true });
        fs.writeFileSync(path.join(SHOT_DIR, `save${LOCAL ? '-local' : ''}-${DEV}-${label}.png`), Buffer.from(r.data, 'base64'));
      }
    }
    // 응답 본문 하나 가져오기 (토큰 검사용)
    const sniff = [];
    return { name, s, ev, until, tap, type, step, waitStep, load, reload, check, bodies, sniff };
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

// 시작 화면 → 동의 → 시작 → 1~2 (종류·색) → 3 그림체 화면까지
async function startNew(P, { species = 'cat', color = 'pink' } = {}) {
  await P.tap('.check input#agree').catch(() => {});
  if (!(await P.ev(`document.querySelector('#agree').checked`))) await P.tap('.check input#agree');
  await P.tap('#start');
  await P.waitStep(1);
  await P.tap(`#optSpecies [data-id="${species}"]`);
  await P.waitStep(2);
  await P.tap(`#optColors [data-id="${color}"]`);
  await P.waitStep(3);
}
// 3 그림체 → … → 12 완성 (데모)
async function finish(P, label) {
  await P.tap('#optStylesPop [data-id="s22_pastel"]');
  await P.waitStep(3.5); await P.tap('#styleSkip');
  await P.waitStep(4); await P.tap('#optPersona [data-id="cute"]');
  await P.waitStep(5); await P.tap('#optUse [data-id="friends"]');
  await P.waitStep(6); await P.tap('#optAcc [data-id="ribbon"]'); await P.tap('#accNext');
  await P.waitStep(7); await P.tap('#refChoose [data-ref="skip"]');
  await P.waitStep(8); await P.tap('#likeBase');
  await P.waitStep(9); await P.tap('#btnPoses');
  await P.waitStep(10); await P.tap('#capYes');
  await P.waitStep(11);
  await P.until(`document.querySelector('#gifPreview').dataset.ready === '1'`, `${label} 움직임 미리보기`);
  await P.tap('#btnGif');
  await P.waitStep(12);
  await P.until(`document.querySelectorAll('#downloads a').length >= 4`, `${label} 내려받기`);
}
const pidOf = (P) => P.ev(`document.querySelector('#pidTop').textContent`);
const cardIds = (P) => P.ev(`[...document.querySelectorAll('#mineCards .pnum')].map((x) => x.textContent)`);
// 저장이 끝날 때까지 (디바운스 250ms + IndexedDB + 서버 PUT)
const settle = () => sleep(1500);

async function editCaption(P, text) {
  // «어디부터 고칠까요?» → 글자 → 첫 글 칸 고치기 → 이 글자로 넣기 → 움직임 → 완성
  await P.waitStep(20);
  await P.tap('#editSteps [data-id="10"]');
  await P.waitStep(10);
  await P.type('#caps .caprow[data-i="0"] input', text);
  await sleep(200);
  await P.tap('#capYes');
  await P.waitStep(11);
  await P.until(`document.querySelector('#gifPreview').dataset.ready === '1'`, '움직임 미리보기');
  await P.tap('#btnGif');
  await P.waitStep(12);
  await P.until(`document.querySelectorAll('#downloads a').length >= 4`, '내려받기');
}
async function openCard(P, id) {
  await P.waitStep(0);
  await P.until(`[...document.querySelectorAll('#mineCards .pnum')].some((x) => x.textContent === ${JSON.stringify(id)})`, `카드 ${id}`);
  await P.tap(`#mineCards .pcard[data-id="${id}"] .popen`);
  await P.waitStep(20);
}

async function main() {
  const B = await browser();
  try {
    const A = await B.page('A');
    await A.load();
    const findLabel = await A.ev(`document.querySelector('#findBtn').textContent`);
    ok(findLabel === (LOCAL ? '이 브라우저에서 찾기' : '번호로 찾기'), `찾기 버튼 글자 «${findLabel}» (${LOCAL ? '이 브라우저 저장만' : '서버 저장소'} 모드)`);
    ok(await A.ev(`[...document.querySelectorAll('#consent li')].some((l) => l.textContent === '만든 이모티콘은 번호로 30일 동안 보관돼요. 번호는 나만 알고 있어요')`), '동의 목록에 보관 한 줄');
    ok(await A.ev(`document.querySelector('#mine').hidden`), '처음엔 «내 이모티콘» 없음');
    await A.check('00-start');

    // 1) 새로 만들기 → 그림체 단계에서 새로고침
    await startNew(A);
    await settle();
    const id = await pidOf(A);
    ok(/^[A-HJKMNP-Z2-9]{3}-[A-HJKMNP-Z2-9]{3}$/.test(id), `번호 모양 ${id} (0·O·1·I·L 없음)`);
    ok(!(await A.ev(`document.querySelector('#pidTop').hidden`)), '머리 줄에 번호가 보임');
    await A.check('01-style-with-id');
    if (!LOCAL) {
      const [m] = await kv([['GET', `proj:${id}:meta`]]);
      ok(!!m && JSON.parse(m).a.color === 'pink', '서버 meta 에 설문 답(색) 저장됨');
    }
    await A.reload();
    ok((await A.step()) === 0, '새로고침하면 시작 화면');
    ok(JSON.stringify(await cardIds(A)) === JSON.stringify([id]), `«내 이모티콘»에 카드 ${id}`);
    ok(await A.ev(`document.querySelector('#start').textContent === '새로 만들기'`), '시작 버튼 글자 «새로 만들기»');
    await A.check('02-home-mid');
    await openCard(A, id);
    const menu = await A.ev(`[...document.querySelectorAll('#editSteps .opt')].map((b) => b.dataset.id + ':' + b.innerText.replace(/\\s+/g, ' '))`);
    ok(menu[0] === 'resume:이어서 하기 그림체부터' && menu.some((x) => x.startsWith('2:색')) && !menu.some((x) => x.startsWith('8:')), `중간 저장 «어디부터 고칠까요?» ${menu.join(' | ')}`);
    await A.check('03-edit-mid');
    await A.tap('#editSteps [data-id="resume"]');
    await A.waitStep(3);
    ok(await A.ev(`document.querySelector('#optColors [data-id="pink"]') && true`), '이어서 하기 → 그림체 단계');
    await finish(A, 'A');
    ok((await pidOf(A)) === id, '완성까지 같은 번호');
    ok(await A.ev(`document.querySelector('#pidDone').textContent === '이모티콘 번호 ${id}' && !document.querySelector('#pidDone').hidden`), '완성 화면에 번호');
    await A.check('04-done');
    await A.tap('#pidDone');
    ok(await A.ev(`document.querySelector('#pidDone').textContent === '복사했어요'`), '번호 누르면 «복사했어요»');
    const clip = await A.ev(`navigator.clipboard.readText().catch(() => '')`);
    ok(clip === id || clip === '', `클립보드 ${clip || '(읽기 권한 없음 — 버튼 글자로 확인)'}`);
    await settle();
    if (!LOCAL) {
      const keys = await kv([['KEYS', `proj:${id}:*`]]);
      ok(keys[0].length === 5, `서버 키 ${keys[0].length}개 (meta + 기준 1 + 표정 3) ${keys[0].sort().join(', ')}`);
      const ttl = await kv(keys[0].map((k) => ['TTL', k]));
      ok(ttl.every((t) => t > 2591000 && t <= 2592000), `모두 30일 만료 (${Math.min(...ttl)}~${Math.max(...ttl)}초)`);
    }

    // 2) 완성 뒤 «고치기» → 글자만 고침 (다시 생성 없음)
    await A.tap('#openEdit');
    await A.waitStep(20);
    const menu2 = await A.ev(`[...document.querySelectorAll('#editSteps .opt')].map((b) => b.dataset.id + ':' + b.innerText.replace(/\\s+/g, ' '))`);
    ok(menu2.some((x) => x === '2:색 이 단계부터 다시 만들어요') && menu2.some((x) => x === '10:글자 다시 만들지 않고 바로 고쳐요') && menu2.some((x) => x === '11:움직임 다시 만들지 않고 바로 고쳐요'),
      `완성 뒤 «어디부터 고칠까요?» ${menu2.join(' | ')}`);
    await A.check('05-edit-done');
    const gen0 = await A.ev('window.__gen');
    await editCaption(A, '고쳤다');
    ok((await A.ev('window.__gen')) === gen0, '글자만 고치면 /api/generate 0번');
    await settle();
    await A.reload();
    await openCard(A, id);
    await A.tap('#editSteps [data-id="10"]');
    await A.waitStep(10);
    ok((await A.ev(`document.querySelector('#caps .caprow[data-i="0"] input').value`)) === '고쳤다', '새로고침 뒤에도 고친 글자 «고쳤다»');
    await A.check('06-caption-after-reload');
    await A.ev('history.back(); true'); await A.waitStep(20);
    await A.tap('#editSteps [data-id="12"]');
    await A.waitStep(12);
    await A.until(`document.querySelectorAll('#downloads a').length >= 4`, '불러온 완성 화면 내려받기');
    ok(await A.ev(`document.querySelector('#downloads a').download.endsWith('.gif')`), '불러온 완성 화면: 움직이는 이모티콘(GIF)을 다시 만듦');
    ok((await A.ev('window.__gen')) === 0, '불러와 완성 화면까지 /api/generate 0번');
    if (!LOCAL) {
      const [m] = await kv([['GET', `proj:${id}:meta`]]);
      ok(JSON.parse(m).cap.texts[0] === '고쳤다', '서버 meta 에도 «고쳤다»');
    }

    // 3) 다른 브라우저 (쿠키·저장소 없는 새 창): 번호로 찾기
    const Bp = await B.page('B');
    await Bp.load();
    ok((await cardIds(Bp)).length === 0, 'B 창: 저장된 것 없음');
    await Bp.tap('.check input#agree');
    await Bp.type('#findId', id.replace('-', '').toLowerCase());
    ok((await Bp.ev(`document.querySelector('#findId').value`)) === id, `입력칸이 «${id}» 꼴로 바뀜`);
    await Bp.tap('#findBtn');
    if (LOCAL) {
      await Bp.until(`document.querySelector('#findBtn').textContent !== '찾는 중…'`, '찾기');
      ok((await Bp.ev(`document.querySelector('#findBtn').textContent`)) === '못 찾았어요 · 번호를 확인해 주세요', '이 브라우저 저장만: 다른 브라우저에서는 못 찾음');
      await Bp.check('07-other-browser-local');
      // 같은 브라우저에서는 번호로 찾기
      await A.ev('location.href = "/"; true'); await sleep(300); await A.reload();
      await A.type('#findId', id);
      await A.tap('#findBtn');
      await A.waitStep(20);
      ok(true, '이 브라우저 저장만: 같은 브라우저에서는 번호로 찾음');
    } else {
      await Bp.waitStep(20);
      ok(true, 'B 창: 번호로 찾아 «어디부터 고칠까요?»');
      await Bp.check('07-other-browser-found');
      await Bp.tap('#editSteps [data-id="10"]');
      await Bp.waitStep(10);
      ok((await Bp.ev(`document.querySelector('#caps .caprow[data-i="0"] input').value`)) === '고쳤다', 'B 창: A 가 고친 글자 «고쳤다»가 보임');
      await Bp.ev('history.back(); true');
      await editCaption(Bp, '또고침');
      ok((await Bp.ev('window.__gen')) === 0, 'B 창: 이어 고치는 동안 /api/generate 0번');
      await settle();
      // A 창에서 다시 열면 B 가 고친 것
      await A.ev('location.href = "/"; true'); await sleep(300); await A.reload();
      await openCard(A, id);
      await A.tap('#editSteps [data-id="10"]');
      await A.waitStep(10);
      ok((await A.ev(`document.querySelector('#caps .caprow[data-i="0"] input').value`)) === '또고침', 'A 창: 다시 열면 B 에서 고친 «또고침»');

      // 없는 번호
      await Bp.ev('location.href = "/"; true'); await sleep(300); await Bp.reload();
      await Bp.type('#findId', 'ZZZ-ZZZ');
      await Bp.tap('#findBtn');
      await Bp.until(`document.querySelector('#findBtn').textContent !== '찾는 중…'`, '없는 번호');
      ok((await Bp.ev(`document.querySelector('#findBtn').textContent`)) === '못 찾았어요 · 번호를 확인해 주세요', '없는 번호 → 버튼 글자 «못 찾았어요 · 번호를 확인해 주세요»');
      await Bp.check('08-not-found');
      // 지우기 (B 에는 찾아 온 카드가 있다)
      ok(JSON.stringify(await cardIds(Bp)) === JSON.stringify([id]), 'B 창: 찾아 온 이모티콘이 «내 이모티콘»에');
      await Bp.tap(`#mineCards .pcard[data-id="${id}"] .pdel`);
      ok((await Bp.ev(`document.querySelector('#mineCards .pdel').textContent`)) === '정말 지울까요?', '지우기 → «정말 지울까요?»');
      await Bp.check('09-delete-confirm');
      await Bp.tap(`#mineCards .pcard[data-id="${id}"] .pdel`);
      await Bp.until(`document.querySelectorAll('#mineCards .pcard').length === 0`, '지운 카드');
      const keys = await kv([['KEYS', `proj:${id}:*`]]);
      ok(keys[0].length === 0, '한 번 더 누르면 지워짐 (서버 키 0개)');
    }

    // 4) 저장 공간이 거의 찼을 때: 오래된 것부터 지우자는 버튼 (estimate 를 95% 로 흉내)
    const Cp = await B.page('C', { estimate: { usage: 95e6, quota: 100e6 } });
    await Cp.load();
    await startNew(Cp, { species: 'bear', color: 'blue' });
    await settle();
    const idOld = await pidOf(Cp);
    await Cp.ev('location.href = "/"; true'); await sleep(300); await Cp.reload();
    await startNew(Cp, { species: 'bunny', color: 'mint' });
    await settle();
    const idNew = await pidOf(Cp);
    await Cp.ev('location.href = "/"; true'); await sleep(300); await Cp.reload();
    ok(JSON.stringify(await cardIds(Cp)) === JSON.stringify([idNew, idOld]), `최근 것부터 ${idNew}, ${idOld}`);
    ok(!(await Cp.ev(`document.querySelector('#cleanup').hidden`)) && (await Cp.ev(`document.querySelector('#cleanup').textContent`)) === '자리가 모자라요 · 오래된 것부터 지우기', '저장 공간 95% → «자리가 모자라요 · 오래된 것부터 지우기»');
    await Cp.check('10-storage-full');
    await Cp.tap('#cleanup');
    await Cp.until(`document.querySelectorAll('#mineCards .pcard').length === 1`, '오래된 것 지움');
    ok(JSON.stringify(await cardIds(Cp)) === JSON.stringify([idNew]), `가장 오래된 ${idOld} 를 지움`);

    // 5) 앞 단계로 가서: 답이 그대로면 다시 만들지 않고, 바꾸면 그 단계부터 다시 만든다 (실제 AI 모드에선 이 요청이 하루 한도에 센다)
    const Dp = await B.page('D');
    await Dp.load();
    await startNew(Dp, { species: 'puppy', color: 'yellow' });
    await finish(Dp, 'D');
    await settle();
    await Dp.reload();
    const idD = await Dp.ev(`document.querySelector('#mineCards .pnum').textContent`);
    await openCard(Dp, idD);
    await Dp.tap('#editSteps [data-id="6"]');
    await Dp.waitStep(6); await Dp.tap('#accNext');
    await Dp.waitStep(7); await Dp.tap('#refChoose [data-ref="skip"]');
    await Dp.waitStep(8);
    ok((await Dp.ev('window.__gen')) === 0, '꾸미기를 그대로 두고 지나가면 시안을 다시 만들지 않음 (/api/generate 0번)');
    await Dp.ev('history.go(-3); true'); await Dp.waitStep(20);
    await Dp.tap('#editSteps [data-id="2"]');
    await Dp.waitStep(2); await Dp.tap('#optColors [data-id="purple"]');
    await Dp.waitStep(3); await Dp.tap('#optStylesPop [data-id="s22_pastel"]');
    await Dp.waitStep(3.5); await Dp.tap('#styleSkip');
    await Dp.waitStep(4); await Dp.tap('#optPersona [data-id="cute"]');
    await Dp.waitStep(5); await Dp.tap('#optUse [data-id="friends"]');
    await Dp.waitStep(6); await Dp.tap('#accNext');
    await Dp.waitStep(7); await Dp.tap('#refChoose [data-ref="skip"]');
    await Dp.waitStep(8);
    ok((await Dp.ev('window.__gen')) === 1, `색을 바꾸면 시안을 다시 만듦 (/api/generate ${await Dp.ev('window.__gen')}번)`);
    await settle();
    await Dp.ev(`location.href = '/'; true`); await sleep(300); await Dp.reload();
    await openCard(Dp, idD);
    const menuD = await Dp.ev(`[...document.querySelectorAll('#editSteps .opt')].map((b) => b.dataset.id)`);
    ok(!menuD.includes('10') && menuD.includes('8') && (await Dp.ev(`import('/store.js').then((m) => m.getProject(${JSON.stringify(idD)})).then((r) => r.meta.a.color)`)) === 'purple',
      `다시 만든 뒤 저장: 색 보라, 옛 표정이 없어 글자 단계는 목록에서 빠짐 (${menuD.join(',')})`);
    if (!LOCAL) {
      const keys = await kv([['KEYS', `proj:${idD}:img:*`]]);
      ok(keys[0].length === 1, `서버에서도 옛 표정 그림을 지움 (그림 키 ${keys[0].length}개: ${keys[0].join(', ')})`);
    }

    // 6) 서버 쪽: 번호로 찾기 한도 · 토큰이 브라우저로 안 감
    if (!LOCAL) {
      const ip = `e2e-${Date.now()}`;
      const codes = [];
      for (let i = 0; i < 31; i++) codes.push((await fetch(`${APP}api/project?id=ZZZ-ZZ${'ABCDEFGHJ'[i % 9]}`, { headers: { 'X-Forwarded-For': ip } })).status);
      ok(codes.slice(0, 30).every((c) => c === 404) && codes[30] === 429, `같은 IP 번호로 찾기 30번 404 → 31번째 ${codes[30]}`);
      const img = await fetch(`${APP}api/project?id=ZZZ-ZZZ&img=base`, { headers: { 'X-Forwarded-For': ip } });
      ok(img.status === 429, `한도 넘은 IP 는 그림 요청도 ${img.status}`);
      const texts = await Promise.all(['', '?id=ZZZ-ZZZ'].map((q) => fetch(`${APP}api/project${q}`).then((r) => r.text())));
      const html = await (await fetch(APP)).text();
      const leak = [...texts, html].some((t) => t.includes(KV.token) || t.includes('8079'));
      ok(!leak, '응답·화면에 저장소 토큰·주소 없음');
      const big = await fetch(`${APP}api/project?id=ZZZ-ZZZ`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ img: 'base', dataUrl: 'data:image/png;base64,' + 'A'.repeat(1.5e6) }) });
      ok(big.status === 413, `그림 1MB 넘으면 ${big.status}`);
    }
  } finally {
    await B.close();
  }
  console.log(`\n${DEV}${LOCAL ? ' (이 브라우저 저장만)' : ' (서버 저장소)'}: ${results.filter((r) => r.startsWith('OK')).length}/${results.length} 통과, 화면 검사 문제 ${issues.length - results.filter((r) => r.startsWith('NG')).length}건`);
  if (issues.length) { console.log(issues.map((x) => '  - ' + x).join('\n')); process.exit(1); }
}
main().catch((e) => { console.error('실패:', e.message); process.exit(1); });
