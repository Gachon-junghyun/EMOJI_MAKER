// 그림 레퍼런스 기능 끝까지 돌려 보기 (로컬 검증 전용, 외부 의존성 없음).
//   준비: node server.js --save  (다른 창)  +  디버그 포트로 띄운 Chrome (기본 9230)
//   실행: node tools/e2e-reference.js [draw|upload|all] [--phone] [--port=9230]
// 하는 일: 새 탭 → ?save=1 → 동의 체크 → (draw) 그림판에 마우스/터치로 그리기 · (upload) 브라우저에서 만든 JPG 올리기
//          → ① 캐릭터 만들기 → ② 3종 → ③ GIF → ④ 내려받기 링크 → out/<케이스>/ 로 결과 이동
//          → 레퍼런스 주된 색 vs 결과 캐릭터 몸 색(픽셀) 비교 · 캡처 저장
'use strict';
const fs = require('fs');
const path = require('path');
const { decodePNG } = require('../lib/png');
const { analyzeReference } = require('../lib/demo-draw');

const args = process.argv.slice(2);
const which = args.find((a) => !a.startsWith('--')) || 'all';
const PHONE = args.includes('--phone');
const PORT = Number((args.find((a) => a.startsWith('--port=')) || '--port=9230').split('=')[1]);
const APP = 'http://localhost:3000/?save=1';
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'out');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

async function run(which) {
  const { send, close } = await cdp();
  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const until = async (expr, what, ms = 60000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { if (await ev(expr)) return; await sleep(150); }
    throw new Error(`시간 초과: ${what}`);
  };
  try {
    const W = PHONE ? 390 : 1200, H = PHONE ? 844 : 900;
    await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: PHONE ? 2 : 1, mobile: PHONE });
    if (PHONE) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    await send('Page.enable');
    await send('Page.navigate', { url: APP });
    await until(`document.readyState==='complete' && document.querySelectorAll('#emotions input').length>0`, '페이지 로드');
    await ev(`document.querySelector('#agree').checked=true; document.querySelector('#taste').value=''; true`);

    if (which === 'draw') {
      // 초록 펜(굵게)으로 가로로 넓은 덩어리를 칠하고, 검은 펜(보통)으로 윤곽을 두른다
      await ev(`document.querySelector('#pad').scrollIntoView({block:'center'}); true`);
      await sleep(200);
      const rect = await ev(`(()=>{const r=document.querySelector('#pad').getBoundingClientRect();return {x:r.left,y:r.top,w:r.width}})()`);
      const P = (u, v) => ({ x: rect.x + u * rect.w, y: rect.y + v * rect.w });
      const draw = async (pts) => {
        if (PHONE) {
          await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [P(...pts[0])] });
          for (const p of pts.slice(1)) await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [P(...p)] });
          await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        } else {
          await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...P(...pts[0]), button: 'left', buttons: 1, clickCount: 1 });
          for (const p of pts.slice(1)) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...P(...p), button: 'left', buttons: 1 });
          await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...P(...pts[pts.length - 1]), button: 'left', buttons: 1, clickCount: 1 });
        }
      };
      const ellipse = (rx, ry, n = 48) => Array.from({ length: n + 1 }, (_, i) => [0.5 + rx * Math.cos(i / n * 2 * Math.PI), 0.5 + ry * Math.sin(i / n * 2 * Math.PI)]);
      await ev(`document.querySelector('[data-c="#7bd389"]').click(); document.querySelector('[data-size="thick"]').click(); true`);
      for (let v = -0.2; v <= 0.2001; v += 0.035) { // 가로 줄로 칠하기 (타원 안쪽)
        const half = 0.36 * Math.sqrt(Math.max(0, 1 - (v / 0.22) ** 2));
        await draw([[0.5 - half, 0.5 + v], [0.5, 0.5 + v], [0.5 + half, 0.5 + v]]);
      }
      await ev(`document.querySelector('[data-c="#2d2630"]').click(); document.querySelector('[data-size="mid"]').click(); true`);
      await draw(ellipse(0.38, 0.24));
      // 지우개 한 번 + 되돌리기 한 번 (도구가 동작하는지)
      await ev(`document.querySelector('#padEraser').click(); true`);
      await draw([[0.3, 0.5], [0.7, 0.5]]);
      await ev(`document.querySelector('#padUndo').click(); document.querySelector('#padEraser').click(); true`);
      await sleep(100);
    } else {
      // 브라우저 안에서 세로로 긴 보라색 그림을 JPG 로 만들어 파일로 저장 → 파일 입력에 넣는다
      const b64 = await ev(`(()=>{const c=document.createElement('canvas');c.width=600;c.height=900;const x=c.getContext('2d');
        x.fillStyle='#fdfdf8';x.fillRect(0,0,600,900);x.fillStyle='#9b6bf2';x.beginPath();x.ellipse(300,470,170,330,0,0,Math.PI*2);x.fill();
        x.lineWidth=10;x.strokeStyle='#222';x.stroke();x.fillStyle='#222';x.beginPath();x.arc(240,380,16,0,7);x.arc(360,380,16,0,7);x.fill();
        return c.toDataURL('image/jpeg',0.9).split(',')[1]})()`);
      fs.mkdirSync(OUT, { recursive: true });
      const src = path.join(OUT, 't_upload_src.jpg');
      fs.writeFileSync(src, Buffer.from(b64, 'base64'));
      await ev(`document.querySelector('[data-tab=upload]').click(); true`);
      const { root } = await send('DOM.getDocument', {});
      const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#refFile' });
      await send('DOM.setFileInputFiles', { nodeId, files: [src] });
      await until(`!document.querySelector('#refPreview').hidden`, '업로드 미리보기');
    }
    const refLabel = await ev(`document.querySelector('#refLabel').textContent`);
    await sleep(300);
    await shot(send, `t_${which}_${PHONE ? 'phone' : 'desktop'}_ref.png`, false);

    // ① → ② → ③ → ④
    await ev(`document.querySelector('#btnBase').click(); true`);
    await until(`document.querySelector('#baseStage img') && document.querySelector('#busy').hidden`, '① 캐릭터');
    const note = await ev(`document.querySelector('#baseNote').textContent`);
    await ev(`document.querySelector('#btnPoses').click(); true`);
    await until(`document.querySelectorAll('#poses .pose img').length===3 && document.querySelector('#busy').hidden`, '② 3종');
    await ev(`document.querySelector('#btnGif').click(); true`);
    await until(`document.querySelector('#gifInfo').textContent.length>0 && document.querySelector('#busy').hidden`, '③ GIF');
    await until(`[...document.querySelectorAll('#downloads a')].length===4`, '④ 내려받기 4개');
    const gifInfo = await ev(`document.querySelector('#gifInfo').textContent`);
    const links = await ev(`[...document.querySelectorAll('#downloads a')].map(a=>a.download).join(' | ')`);
    await sleep(800); // /__save 업로드가 끝나도록
    await ev(`document.querySelector('#step1').scrollIntoView(); true`);
    await shot(send, `t_${which}_${PHONE ? 'phone' : 'desktop'}_full.png`, true);
    return { refLabel, note, gifInfo, links };
  } finally { await close(); }
}

async function shot(send, name, full) {
  let clip;
  if (full) {
    const m = await send('Page.getLayoutMetrics');
    const c = m.cssContentSize || m.contentSize;
    clip = { x: 0, y: 0, width: c.width, height: Math.min(c.height, 6000), scale: 1 };
  }
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: !!full, ...(clip ? { clip } : {}) });
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, 'base64'));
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
  const cases = which === 'all' ? ['draw', 'upload'] : [which];
  for (const c of cases) {
    // 이전 결과 치우기 (out 바로 아래 파일만)
    if (fs.existsSync(OUT)) for (const f of fs.readdirSync(OUT)) if (/\.(png|gif)$/.test(f)) fs.unlinkSync(path.join(OUT, f));
    console.log(`\n=== ${c} ${PHONE ? '(폰 390px, 터치)' : '(데스크톱, 마우스)'} ===`);
    const r = await run(c);
    console.log(r);
    const dir = path.join(OUT, `${c}${PHONE ? '_phone' : ''}`);
    fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    for (const f of fs.readdirSync(OUT)) if (/\.(png|gif|jpg)$/.test(f)) fs.renameSync(path.join(OUT, f), path.join(dir, f));
    const ref = decodePNG(fs.readFileSync(path.join(dir, 't_reference.png')));
    const a = analyzeReference(ref.rgba, ref.w, ref.h);
    console.log(`레퍼런스 ${ref.w}x${ref.h} 주된 색 rgb(${a.color}) · 가로/세로 ${a.aspect.toFixed(2)} · 채움률 ${a.fill.toFixed(2)}`);
    for (const f of fs.readdirSync(dir).filter((f) => /^(base|pose_).*\.png$/.test(f)).sort()) {
      const d = dominantOpaque(path.join(dir, f));
      const dist = Math.hypot(...d.rgb.map((v, i) => v - a.color[i]));
      console.log(`  ${f.padEnd(22)} 몸 색 rgb(${d.rgb}) 면적 ${(d.share * 100).toFixed(1)}% · 레퍼런스와 거리 ${dist.toFixed(1)}`);
    }
  }
})().catch((e) => { console.error('실패:', e.message); process.exit(1); });
