// 링크 미리보기 그림 만들기: node tools/make-og.js [--port=9230]
//   tools/og.html 을 디버그 포트 Chrome 의 새 탭에서 1200x630 으로 열어 캡처 → public/og.png. 이 시험이 연 탭만 닫는다.
//   글자는 웹폰트(Jua·Pretendard)로 그린다. 글꼴을 다 불러오고 그림이 다 뜬 뒤에 찍는다.
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const PORT = Number((process.argv.find((a) => a.startsWith('--port=')) || '--port=9230').split('=')[1]);
const ROOT = path.join(__dirname, '..');

(async () => {
  const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const wait = new Map();
  ws.onmessage = (m) => { const j = JSON.parse(m.data); if (j.id && wait.has(j.id)) { wait.get(j.id)(j); wait.delete(j.id); } };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const i = ++id; wait.set(i, (j) => (j.error ? rej(new Error(`${method}: ${j.error.message}`)) : res(j.result)));
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  try {
    await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 630, deviceScaleFactor: 1, mobile: false });
    await send('Page.enable');
    await send('Page.navigate', { url: pathToFileURL(path.join(__dirname, 'og.html')).href });
    const ev = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;
    for (let k = 0; k < 50; k++) {
      const ok = await ev(`(async () => { await document.fonts.ready; return document.readyState === 'complete' && [...document.images].every((i) => i.complete && i.naturalWidth > 0)
        && document.fonts.check('88px Jua', '나만의') && document.fonts.check('700 33px Pretendard', '고르기'); })()`);
      if (ok) break;
      await new Promise((r) => setTimeout(r, 200));
      if (k === 49) throw new Error('글꼴·그림을 불러오지 못했어요');
    }
    // 제목·한 줄이 가운데 안전 영역(1000x500) 안에 있는지
    const box = await ev(`(() => { const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); };
      return { h1: r('h1'), p: r('p'), styles: r('.styles'), mascot: r('.mascot') }; })()`);
    console.log(JSON.stringify(box));
    for (const [k, [l, tp, r, b]] of Object.entries(box)) {
      if (l < 100 || r > 1100 || tp < 65 || b > 565) throw new Error(`${k} 가 안전 영역 밖: ${[l, tp, r, b]}`);
    }
    const shot = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 1200, height: 630, scale: 1 } });
    const out = path.join(ROOT, 'public', 'og.png');
    fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));
    console.log('저장', out, fs.statSync(out).size, 'bytes');
  } finally {
    ws.close();
    await fetch(`http://127.0.0.1:${PORT}/json/close/${t.id}`).catch(() => {});
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
