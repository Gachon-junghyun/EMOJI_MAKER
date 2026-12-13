// 소개 PDF 만들기: node docs/intro/print.js [--port=9230]
//   디버그 포트 Chrome 에 새 브라우저 컨텍스트를 만들어 index.html 을 열고 PDF 로 인쇄 → docs/intro.pdf
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const PORT = Number((process.argv.find((a) => a.startsWith('--port=')) || '--port=9230').split('=')[1]);
(async () => {
  const ver = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
  const ws = new WebSocket(ver.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const wait = new Map();
  ws.onmessage = (m) => { const j = JSON.parse(m.data); if (j.id && wait.has(j.id)) { wait.get(j.id)(j); wait.delete(j.id); } };
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
    const i = ++id; wait.set(i, (j) => (j.error ? rej(new Error(`${method}: ${j.error.message}`)) : res(j.result)));
    ws.send(JSON.stringify({ id: i, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
  const { browserContextId } = await send('Target.createBrowserContext', { disposeOnDetach: true });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const s = (m, p) => send(m, p, sessionId);
  try {
    await s('Page.enable');
    await s('Page.navigate', { url: pathToFileURL(path.join(__dirname, 'index.html')).href });
    const ev = async (expression) => (await s('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;
    for (let k = 0; k < 60; k++) {
      const ok = await ev(`(async () => { await document.fonts.ready; return document.readyState === 'complete' && [...document.images].every((i) => i.complete && i.naturalWidth > 0)
        && document.fonts.check('40px Jua', '나만의') && document.fonts.check('700 17px Pretendard', '고르기') && document.fonts.check('500 17px Pretendard', '고르기'); })()`);
      if (ok) break;
      await new Promise((r) => setTimeout(r, 250));
      if (k === 59) throw new Error('글꼴·그림을 불러오지 못했어요');
    }
    // 넘침 검사: 쪽 안 요소가 쪽 밖(아래·오른쪽)으로 나가거나 꼬리말과 겹치는지
    const issues = await ev(`(() => { const out = [];
      document.querySelectorAll('.page').forEach((pg, i) => { const P = pg.getBoundingClientRect(); const foot = pg.querySelector('.foot'); const F = foot ? foot.getBoundingClientRect().top : P.bottom;
        pg.querySelectorAll('*').forEach((el) => { if (el.closest('.foot') || el.closest('.right')) return; const r = el.getBoundingClientRect(); if (!r.width || !r.height) return;
          if (r.right > P.right - 40 + 1 || r.bottom > F - 2) out.push((i + 1) + ': ' + el.tagName + '.' + el.className + ' ' + Math.round(r.right - P.left) + ',' + Math.round(r.bottom - P.top) + ' ' + (el.textContent || '').slice(0, 30)); });
        if (pg.scrollHeight > pg.clientHeight + 1) out.push((i + 1) + ': scroll ' + pg.scrollHeight); });
      return out; })()`);
    console.log(issues.length ? '넘침:\n' + issues.join('\n') : '넘침 0');
    const pdf = await s('Page.printToPDF', { printBackground: true, preferCSSPageSize: true, marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0 });
    const out = path.join(__dirname, '..', 'intro.pdf');
    fs.writeFileSync(out, Buffer.from(pdf.data, 'base64'));
    console.log('저장', out, fs.statSync(out).size, 'bytes');
  } finally {
    await send('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
    ws.close();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
