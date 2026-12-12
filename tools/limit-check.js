// 비용 보호 화면 시험: 중복 클릭이 요청을 두 번 보내지 않는지 + 하루 한도(429)가 버튼 자리에 보이는지.
//   준비: IMAGE_PROVIDER=demo RATE_LIMIT_DEMO=1 RATE_LIMIT_PER_IP_DAY=4 PORT=3001 node server.js
//         + 디버그 포트 9230 으로 띄운 Chrome
//   실행: node tools/limit-check.js [--app=3001] [--port=9230] [--shot=docs/screens/limit-desktop-10.png]
//   흐름: 0→6 답(3 그림체 포함) → «건너뛰기»를 한 틱에 두 번 click (base 요청 1번이어야) → 8 «마음에 들어요»
//         → 9 «표정 3개 만들기»를 진짜 마우스 더블클릭 (pose 요청 1번이어야, 이때 4장 = 한도)
//         → 10 «글자 없이» → 11 «다시 뽑기» → 429 → 버튼 글이 «오늘은 여기까지 만들 수 있어요», 알림(toast)은 안 뜸
'use strict';
const fs = require('fs');
const path = require('path');
const opt = (k, d) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || `--${k}=${d}`).split('=')[1];
const APP = `http://localhost:${opt('app', 3001)}/`;
const CDP = `http://localhost:${opt('port', 9230)}`;
const SHOT = opt('shot', 'docs/screens/limit-desktop-10.png');

async function main() {
  const t = await (await fetch(`${CDP}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let id = 0; const wait = new Map();
  ws.addEventListener('message', (m) => { const j = JSON.parse(m.data); if (j.id && wait.has(j.id)) { wait.get(j.id)(j); wait.delete(j.id); } });
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; wait.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.text + ' ' + expr); return r.result.result.value; };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (expr, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(expr)) return true; await sleep(100); } throw new Error('시간 초과: ' + expr); };
  const results = [];
  const check = (ok, msg) => { results.push({ ok, msg }); console.log(`${ok ? 'OK ' : 'NG '} ${msg}`); };
  try {
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    // 페이지 스크립트보다 먼저: /api/generate POST 수를 센다
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__posts=[];const f=window.fetch;window.fetch=function(u,o){if(String(u).includes('/api/generate')&&o&&o.method==='POST'){try{window.__posts.push(JSON.parse(o.body).action)}catch(e){}}return f.apply(this,arguments)};` });
    // 저장된 «내 이모티콘»이 있으면 시작 화면이 달라지므로(동의 자동 체크·카드) 이 주소의 브라우저 저장소를 비우고 시작
    await send('Storage.clearDataForOrigin', { origin: new URL(APP).origin, storageTypes: 'indexeddb' }).catch(() => {});
    await send('Page.navigate', { url: APP });
    await until(`document.readyState==='complete' && !!document.querySelector('#start')`);
    await sleep(300);
    const click = (sel) => ev(`(document.querySelector(${JSON.stringify(sel)}).click(), true)`);
    await ev(`(document.querySelector('#agree').click(), true)`); await click('#start');
    for (const [box, id] of [['#optSpecies', 'cat'], ['#optColors', 'pink'], ['#optStyles', 's01_kawaii'], ['#optPersona', 'quirky'], ['#optUse', 'work']]) {
      await until(`!document.querySelector(${JSON.stringify(box)}).closest('.screen').hidden && !!document.querySelector(${JSON.stringify(`${box} [data-id="${id}"]`)})`); await click(`${box} [data-id="${id}"]`); await sleep(350);
      if (box === '#optStyles') { await until(`!document.querySelector('#styleSkip').closest('.screen').hidden`); await click('#styleSkip'); await sleep(350); } // 3.5 그림체 자세히 → 건너뛰기
    }
    await until(`!document.querySelector('#optAcc').closest('.screen').hidden`); await click('#optAcc [data-id="none"]'); await sleep(250); await click('#accNext'); // «없음»도 «다음»으로 넘어간다
    await until(`!document.querySelector('#refChoose').hidden && !document.querySelector('#refChoose').closest('.screen').hidden`);
    // 1) 같은 틱에 두 번 누르기
    await ev(`(()=>{const b=document.querySelector('#refChoose [data-ref="skip"]');b.click();b.click();return true})()`);
    await until(`!document.querySelector('#likeBase').closest('.screen').hidden && !document.querySelector('#app').classList.contains('is-busy')`);
    check((await ev('window.__posts.filter(a=>a==="base").length')) === 1, `«건너뛰기» 두 번 click → base 요청 ${await ev('window.__posts.filter(a=>a==="base").length')}번`);
    await click('#likeBase');
    await until(`!document.querySelector('#btnPoses').closest('.screen').hidden && document.querySelector('#btnPoses').textContent.includes('만들기')`);
    // 2) 진짜 마우스 더블클릭
    const r = await ev(`(()=>{const b=document.querySelector('#btnPoses').getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2}})()`);
    for (const [type, n] of [['mousePressed', 1], ['mouseReleased', 1], ['mousePressed', 2], ['mouseReleased', 2]]) {
      await send('Input.dispatchMouseEvent', { type, x: r.x, y: r.y, button: 'left', clickCount: n });
    }
    // 표정 3장 뒤 10단계 «글자를 넣을까요?» → «글자 없이»
    await until(`!document.querySelector('#capNo').closest('.screen').hidden && !document.querySelector('#app').classList.contains('is-busy')`);
    await click('#capNo');
    await until(`!document.querySelector('#poses').closest('.screen').hidden && document.querySelectorAll('#poses .pose').length===3 && !document.querySelector('#app').classList.contains('is-busy')`);
    check((await ev('window.__posts.filter(a=>a==="pose").length')) === 1, `«표정 3개 만들기» 마우스 더블클릭 → pose 요청 ${await ev('window.__posts.filter(a=>a==="pose").length')}번`);
    // 3) 한도(4장) 다 쓴 뒤 «다시 뽑기» → 429
    await click('#poses .pose > .btn.again');
    await until(`document.querySelector('#poses .pose > .btn.again').textContent.includes('오늘은')`);
    const st = await ev(`({btn:[...document.querySelectorAll('#poses .pose > .btn.again')].map(b=>b.textContent+'|'+b.getAttribute('aria-disabled')), toast:document.querySelector('#toast').hidden, posts:window.__posts.slice()})`);
    check(st.btn.every((s) => s === '오늘은 여기까지 만들 수 있어요|true'), `«다시 뽑기» 버튼 3개 글: ${st.btn.join(' / ')}`);
    check(st.toast === true, `알림(toast) 안 뜸: ${st.toast}`);
    // 한도에 걸린 뒤 다시 눌러도 요청 안 보냄
    await click('#poses .pose > .btn.again'); await sleep(400);
    const n2 = await ev('window.__posts.length');
    check(n2 === st.posts.length, `한도 뒤 다시 눌러도 요청 수 그대로 (${st.posts.length} → ${n2})`);
    await ev(`(document.querySelector('#poses').scrollIntoView({ block: 'center' }), true)`); await sleep(150);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(path.dirname(SHOT), { recursive: true });
    fs.writeFileSync(SHOT, Buffer.from(shot.result.data, 'base64'));
    // 뒤로 두 번(11 움직임 → 10 글자 → 9 표정) 가서 9단계 버튼도 같은 글인지
    await ev('history.back(), true');
    await until(`!document.querySelector('#capNo').closest('.screen').hidden`);
    await sleep(300);
    // 10단계 글자 카드의 «표정 다시 그리기»도 같은 글 (AI 1장씩 드는 버튼)
    const rd = await ev(`[...document.querySelectorAll('#caps .redraw')].map(b=>b.textContent+'|'+b.getAttribute('aria-disabled'))`);
    check(rd.length === 3 && rd.every((s) => s === '오늘은 여기까지 만들 수 있어요|true'), `10단계 «표정 다시 그리기» 3개 글: ${rd.join(' / ')}`);
    await click('#caps .redraw'); await sleep(300);
    check((await ev('window.__posts.length')) === n2, '한도 뒤 «표정 다시 그리기»를 눌러도 요청 안 보냄');
    await ev('history.back(), true');
    await until(`!document.querySelector('#btnPoses').closest('.screen').hidden`);
    check((await ev(`document.querySelector('#btnPoses').textContent`)) === '오늘은 여기까지 만들 수 있어요', `뒤로 간 9단계 버튼 글: ${await ev(`document.querySelector('#btnPoses').textContent`)}`);
    console.log('요청 기록:', JSON.stringify(await ev('window.__posts')));
  } finally {
    await fetch(`${CDP}/json/close/${t.id}`).catch(() => {});
    ws.close();
  }
  if (results.some((r) => !r.ok)) process.exitCode = 1;
}
main().catch((e) => { console.error('오류:', e.message); process.exitCode = 1; });
