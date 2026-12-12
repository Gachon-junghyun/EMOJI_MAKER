// 배포 주소에서 새 브라우저(빈 컨텍스트)로 1회 전체 시연 + 녹화 (실제 AI 모드 — 이미지 생성 비용이 든다)
//   Chrome 을 --remote-debugging-port=9230 으로 띄워 둔 상태에서:
//   node tools/demo-run.js [--url=https://emoji-maker-blond.vercel.app/] [--port=9230] [--max-images=6]
//   A 컨텍스트: 동의 → 고양이 → 분홍 → 얇은 선 말랑이 → 자세히 건너뛰기 → 엉뚱 → 친구 단톡 → 리본 → 다음 → 그림 건너뛰기
//     → 시안(AI 1장) → 마음에 들어요 → 추천 표정 3개(AI 3장) → 추천 글자 그대로 → 까딱까딱 → 완성 → 한 번에 저장(zip 검사) → 번호 기록
//   B 컨텍스트(쿠키·저장소 빈 새 컨텍스트): 시작 화면 «번호로 찾기» → 이어서 하기 → 완성 화면 그림 확인
//   녹화: Page.startScreencast 프레임(타임스탬프) → out/demo-frames/ → ffmpeg 로 docs/demo/raw-run.mp4
//   단계 캡처: docs/demo/steps/*.png · 기록: docs/demo/run-log.json
//   이미지 생성 장수는 out/demo-budget.json 에 실행을 넘어 누적하고, 다음 요청이 상한을 넘으면 누르지 않고 멈춘다.
//   이 스크립트가 만든 컨텍스트·탭만 닫는다(기존 탭은 건드리지 않음).
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const args = process.argv.slice(2);
const opt = (k, d) => (args.find((a) => a.startsWith(`--${k}=`)) || `--${k}=${d}`).split('=').slice(1).join('=');
const APP = opt('url', 'https://emoji-maker-blond.vercel.app/');
const PORT = Number(opt('port', 9230));
const MAX_IMAGES = Number(opt('max-images', 6));
const REHEARSAL = args.includes('--rehearsal'); // 로컬 데모 모드로 스크립트만 시험 (예산·실제 AI 확인 안 함, 결과는 out/demo-rehearsal)
const ROOT = path.join(__dirname, '..');
const DEMO = REHEARSAL ? path.join(ROOT, 'out', 'demo-rehearsal') : path.join(ROOT, 'docs', 'demo');
const STEPS = path.join(DEMO, 'steps');
const FRAMES = path.join(ROOT, 'out', 'demo-frames');
const DL = path.join(ROOT, 'out', 'demo-dl');
const BUDGET = path.join(ROOT, 'out', 'demo-budget.json');
const W = 390, H = 844, DPR = 2;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const human = () => sleep(1100 + Math.random() * 500);

const T0 = Date.now();
const log = { url: APP, startedAt: new Date(T0).toISOString(), steps: [], aiWaits: [], responses: [], result: 'running' };
const sec = (t = Date.now()) => +((t - T0) / 1000).toFixed(2);
function mark(name, extra = {}) { const e = { t: sec(), name, ...extra }; log.steps.push(e); console.log(`[${e.t.toFixed(1)}s] ${name}${Object.keys(extra).length ? ' ' + JSON.stringify(extra) : ''}`); }
function saveLog() { fs.writeFileSync(path.join(DEMO, 'run-log.json'), JSON.stringify(log, null, 2)); }

const budget = fs.existsSync(BUDGET) ? JSON.parse(fs.readFileSync(BUDGET, 'utf8')) : { images: 0, requests: [] };
function spend(n, what) {
  if (REHEARSAL) return;
  if (budget.images + n > MAX_IMAGES) throw new Error(`이미지 상한: 지금까지 ${budget.images}장, ${what} ${n}장을 더하면 ${MAX_IMAGES}장을 넘음 — 누르지 않고 멈춤`);
  budget.images += n; budget.requests.push({ at: new Date().toISOString(), what, n });
  fs.writeFileSync(BUDGET, JSON.stringify(budget, null, 2));
}

// 페이지 스크립트보다 먼저: /api 요청의 상태 코드·걸린 시간 기록
const HOOK = `window.__api=[];const __f=window.fetch;window.fetch=async function(u,o){const t=performance.now();let a='';try{if(o&&o.body&&typeof o.body==='string')a=JSON.parse(o.body).action||''}catch(e){}
const rec={url:String(u).replace(location.origin,''),method:(o&&o.method)||'GET',action:a,status:0,ms:0};if(rec.url.includes('/api/'))window.__api.push(rec);
try{const r=await __f.apply(this,arguments);rec.status=r.status;rec.ms=Math.round(performance.now()-t);if(!r.ok){try{rec.err=(await r.clone().text()).slice(0,300)}catch(e){}}return r}catch(e){rec.status=-1;rec.err=String(e).slice(0,200);rec.ms=Math.round(performance.now()-t);throw e}};`;

async function browser() {
  const v = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
  const ws = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const wait = new Map(); const handlers = new Map();
  ws.onmessage = (m) => {
    const j = JSON.parse(m.data);
    if (j.id && wait.has(j.id)) { wait.get(j.id)(j); wait.delete(j.id); return; }
    if (j.method && j.sessionId && handlers.has(j.sessionId)) handlers.get(j.sessionId)(j.method, j.params);
  };
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
    const i = ++id; wait.set(i, (j) => (j.error ? rej(new Error(`${method}: ${j.error.message}`)) : res(j.result)));
    ws.send(JSON.stringify({ id: i, method, params, sessionId }));
  });
  const made = [];
  const frames = []; // {file, ts}
  async function page(name, { dl = null } = {}) {
    const { browserContextId } = await send('Target.createBrowserContext', { disposeOnDetach: false });
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId, newWindow: true });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    made.push({ browserContextId, targetId });
    const s = (m, p) => send(m, p, sessionId);
    let seq = 0;
    handlers.set(sessionId, (method, p) => {
      if (method !== 'Page.screencastFrame') return;
      const file = path.join(FRAMES, `${name}-${String(++seq).padStart(5, '0')}.jpg`);
      fs.writeFileSync(file, Buffer.from(p.data, 'base64'));
      frames.push({ file, ts: p.metadata.timestamp });
      s('Page.screencastFrameAck', { sessionId: p.sessionId }).catch(() => {});
    });
    if (dl) await send('Browser.setDownloadBehavior', { behavior: 'allow', browserContextId, downloadPath: dl, eventsEnabled: true });
    await s('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DPR, mobile: true });
    await s('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await s('Emulation.setFocusEmulationEnabled', { enabled: true });
    await s('Page.enable');
    await s('Page.addScriptToEvaluateOnNewDocument', { source: HOOK });
    await s('Page.startScreencast', { format: 'jpeg', quality: 85, maxWidth: W * DPR, maxHeight: H * DPR, everyNthFrame: 1 });
    const ev = async (expr) => {
      const r = await s('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    const until = async (expr, what, ms = 30000) => {
      const t = Date.now();
      while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return; await sleep(150); }
      throw new Error(`시간 초과(${Math.round(ms / 1000)}초): ${what} (${name})`);
    };
    async function tap(sel) {
      const r = await ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null;
        el.scrollIntoView({ block: 'center', behavior: 'smooth' }); return true; })()`);
      if (!r) throw new Error(`없음: ${sel} (${name})`);
      await sleep(450);
      const b = await ev(`(() => { const b = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
      await s('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x, y: b.y }] });
      await sleep(90);
      await s('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(350);
    }
    async function type(sel, text) {
      await tap(sel);
      for (const ch of text) { await s('Input.insertText', { text: ch }); await sleep(140); }
    }
    const visible = (n) => `(() => { const x = document.querySelector('.screen[data-step="${n}"]'); return x && !x.hidden && document.querySelector('#loading').hidden; })()`;
    async function waitStep(n, ms = 30000) { await until(visible(n), `${n}단계 화면`, ms); await sleep(400); }
    async function shot(label) {
      const r = await s('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(STEPS, `${label}.png`), Buffer.from(r.data, 'base64'));
    }
    const api = () => ev('window.__api || []');
    return { name, s, ev, until, tap, type, waitStep, shot, api, visible };
  }
  async function close() {
    for (const m of made) {
      await send('Target.closeTarget', { targetId: m.targetId }).catch(() => {});
      await send('Target.disposeBrowserContext', { browserContextId: m.browserContextId }).catch(() => {});
    }
    ws.close();
  }
  return { page, close, frames };
}

async function takeZip(dir) {
  const t = Date.now(); let f = null;
  while (Date.now() - t < 30000) {
    const z = fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => x.endsWith('.zip')) : [];
    if (z.length) { f = z[0]; break; }
    await sleep(250);
  }
  if (!f) throw new Error('zip 을 받지 못함');
  await sleep(500);
  const zip = path.join(dir, f), out = path.join(dir, 'unzipped');
  // 파일 수·CRC + PNG/GIF 를 Pillow 로 실제로 열어 크기·프레임 수 확인
  const py = `import zipfile,sys,json,io
from PIL import Image
z=zipfile.ZipFile(sys.argv[1]);bad=z.testzip();z.extractall(sys.argv[2]);fs=[]
for i in z.infolist():
  d=z.read(i.filename);im=Image.open(io.BytesIO(d));im.load();n=getattr(im,'n_frames',1)
  fs.append({"name":i.filename,"bytes":i.file_size,"format":im.format,"size":im.size,"mode":im.mode,"frames":n})
print(json.dumps({"bad":bad,"files":fs}))`;
  const j = JSON.parse(execFileSync('python', ['-I', '-c', py, zip, out], { encoding: 'utf8' }));
  let assets = '', assetsOk = true;
  try { assets = execFileSync(process.execPath, [path.join(__dirname, 'check-assets.js'), out], { encoding: 'utf8' }); } catch (e) { assetsOk = false; assets = String(e.stdout || e.message); }
  return { zipName: f, bytes: fs.statSync(zip).size, ...j, assetsOk, assetsSummary: (assets.match(/결과: .*/) || [''])[0], assetsFails: assets.split('\n').filter((l) => l.includes('NG ')) };
}

// 프레임 → mp4 (원본 속도: 프레임마다 다음 프레임까지의 실제 시간). 컨텍스트 사이 빈 시간은 1초로 줄인다.
function encode(frames, outFile) {
  const fr = frames.slice().sort((a, b) => a.ts - b.ts);
  const lines = ["ffconcat version 1.0"];
  let total = 0;
  for (let i = 0; i < fr.length; i++) {
    let d = i + 1 < fr.length ? fr[i + 1].ts - fr[i].ts : 2;
    const ctxChange = i + 1 < fr.length && path.basename(fr[i].file)[0] !== path.basename(fr[i + 1].file)[0];
    if (ctxChange) d = Math.min(d, 1);
    d = Math.max(d, 0.001);
    total += d;
    lines.push(`file '${fr[i].file.replace(/\\/g, '/')}'`, `duration ${d.toFixed(4)}`);
  }
  lines.push(`file '${fr[fr.length - 1].file.replace(/\\/g, '/')}'`);
  const list = path.join(FRAMES, 'list.txt');
  fs.writeFileSync(list, lines.join('\n'));
  execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list,
    '-vf', 'scale=780:1688:flags=lanczos:out_range=tv,fps=30,format=yuv420p', '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-movflags', '+faststart', outFile], { stdio: 'inherit' });
  return total;
}

async function main() {
  for (const d of [STEPS, DL]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
  fs.rmSync(FRAMES, { recursive: true, force: true }); fs.mkdirSync(FRAMES, { recursive: true });
  console.log(`이미지 예산: 지금까지 ${budget.images}/${MAX_IMAGES}장`);
  const B = await browser();
  let A, Bp;
  const apiStatus = async (P, action) => (await P.api()).filter((r) => r.action === action).pop();
  try {
    // ---------------- A: 처음부터 끝까지 ----------------
    A = await B.page('A', { dl: DL });
    await A.s('Page.navigate', { url: APP });
    await A.until(`document.readyState === 'complete' && !!document.querySelector('#optStylesPop .opt') && (window.__api||[]).some(r => r.url.startsWith('/api/generate') && r.method === 'GET' && r.status === 200)`, '페이지 로드', 45000);
    const mode = await A.ev(`document.querySelector('#mode').textContent`);
    const findTxt = await A.ev(`document.querySelector('#findBtn').textContent`);
    mark('00 시작 화면', { modeLabel: mode || '(없음 = 실제 AI)', findBtn: findTxt, storedCards: await A.ev(`document.querySelectorAll('#mineCards .pcard').length`) });
    if (mode === '데모' && !REHEARSAL) throw new Error('배포가 데모 모드로 떠 있음 (실제 AI 아님)');
    await A.shot('00-start'); await human();
    await A.tap('#agree'); await human();
    await A.shot('00b-agreed');
    await A.tap('#start'); await A.waitStep(1); mark('01 종류'); await A.shot('01-species'); await human();
    await A.tap('#optSpecies [data-id="cat"]'); await A.waitStep(2); mark('02 색'); await A.shot('02-color'); await human();
    await A.tap('#optColors [data-id="pink"]'); await A.waitStep(3); mark('03 그림체'); await A.shot('03-style'); await human();
    await A.tap('#optStylesPop [data-id="s21_softline"]'); await A.waitStep(3.5); mark('03.5 그림체 자세히'); await A.shot('03b-style-extra'); await human();
    await A.tap('#styleSkip'); await A.waitStep(4); mark('04 성격'); await A.shot('04-persona'); await human();
    await A.tap('#optPersona [data-id="quirky"]'); await A.waitStep(5); mark('05 쓰는 곳'); await A.shot('05-use'); await human();
    await A.tap('#optUse [data-id="friends"]'); await A.waitStep(6); mark('06 꾸미기'); await human();
    await A.tap('#optAcc [data-id="ribbon"]'); await sleep(700); await A.shot('06-acc'); await human();
    await A.tap('#accNext'); await A.waitStep(7); mark('07 그림으로 알려 주기'); await A.shot('07-ref'); await human();

    // 시안 (실제 AI 1장)
    spend(1, 'base');
    const tb = Date.now();
    await A.tap('#refChoose [data-ref="skip"]');
    await sleep(1500); await A.shot('07b-loading');
    try { await A.waitStep(8, 180000); } catch (e) { const r = await apiStatus(A, 'base'); throw new Error(`${e.message} · base 응답 ${JSON.stringify(r)}`); }
    await A.until(`(() => { const i = document.querySelector('#baseStage img'); return i && i.complete && i.naturalWidth > 0; })()`, '시안 그림');
    const rb = await apiStatus(A, 'base');
    log.aiWaits.push({ what: 'base', from: sec(tb), to: sec(), sec: +((Date.now() - tb) / 1000).toFixed(1), status: rb && rb.status });
    mark('08 캐릭터 시안', { status: rb && rb.status, ms: rb && rb.ms });
    if (!rb || rb.status !== 200) throw new Error(`시안 실패: ${JSON.stringify(rb)}`);
    await sleep(1200); await A.shot('08-base'); await human(); await human();
    await A.tap('#likeBase'); await A.waitStep(9);
    const emos = await A.ev(`[...document.querySelectorAll('#emotions [aria-pressed="true"]')].map(b => b.dataset.id)`);
    mark('09 표정 고르기', { recommended: emos }); await A.shot('09-emotions'); await human(); await human();

    // 표정 3장 (실제 AI 3장)
    spend(3, 'pose x3');
    const tp = Date.now();
    await A.tap('#btnPoses');
    await sleep(1500); await A.shot('09b-loading');
    try { await A.waitStep(10, 240000); } catch (e) { const r = await apiStatus(A, 'pose'); throw new Error(`${e.message} · pose 응답 ${JSON.stringify(r)}`); }
    await A.until(`[...document.querySelectorAll('#caps .caprow img')].length === 3 && [...document.querySelectorAll('#caps .caprow img')].every(i => i.complete && i.naturalWidth > 0)`, '표정 3장 그림');
    const rp = await apiStatus(A, 'pose');
    log.aiWaits.push({ what: 'pose x3', from: sec(tp), to: sec(), sec: +((Date.now() - tp) / 1000).toFixed(1), status: rp && rp.status });
    const caps = await A.ev(`[...document.querySelectorAll('#caps input')].map(i => i.value)`);
    mark('10 글자 넣기', { status: rp && rp.status, ms: rp && rp.ms, captions: caps });
    if (!rp || rp.status !== 200) throw new Error(`표정 실패: ${JSON.stringify(rp)}`);
    await sleep(1200); await A.shot('10-captions'); await human(); await human();
    await A.tap('#capYes'); await A.waitStep(11);
    await A.until(`document.querySelector('#gifPreview').dataset.ready === '1'`, '움직임 미리보기', 60000);
    mark('11 움직임'); await A.shot('11-motion'); await human();
    await A.tap('#optMotion [data-id="kkadak"]');
    await sleep(500);
    await A.until(`document.querySelector('#gifPreview').dataset.ready === '1' && document.querySelector('#optMotion [data-id="kkadak"]').getAttribute('aria-pressed') === 'true'`, '까딱까딱 미리보기', 60000);
    await sleep(1500); await A.shot('11b-kkadak'); await human();
    await A.tap('#btnGif'); await A.waitStep(12, 60000);
    await A.until(`document.querySelectorAll('#downloads a').length === 4 && !document.querySelector('#saveAll').hidden`, '완성 파일', 60000);
    await A.until(`!document.querySelector('#pidDone').hidden && /[A-Z0-9]{3}-[A-Z0-9]{3}/.test(document.querySelector('#pidDone').textContent)`, '완성 화면 번호', 20000);
    const pid = (await A.ev(`document.querySelector('#pidDone').textContent`)).match(/[A-Z0-9]{3}-[A-Z0-9]{3}/)[0];
    log.emoticonId = pid;
    mark('12 완성', { id: pid }); await sleep(1500); await A.shot('12-done'); await human(); await human();

    await A.tap('#saveAll');
    const z = await takeZip(DL);
    log.zip = z;
    const nPng = z.files.filter((f) => f.format === 'PNG').length, nGif = z.files.filter((f) => f.format === 'GIF').length;
    mark('12b 한 번에 저장', { zip: z.zipName, bytes: z.bytes, files: z.files.length, png: nPng, gif: nGif, crcBad: z.bad, assets: z.assetsSummary });
    if (z.bad !== null || z.files.length !== 4 || nPng !== 3 || nGif !== 1) throw new Error(`zip 이상: ${JSON.stringify(z.files)}`);
    await A.shot('12b-saved'); await human();
    // 저장(서버) 끝날 때까지 잠깐
    await sleep(2500);
    log.apiA = await A.api();
    await A.s('Page.stopScreencast').catch(() => {});

    // ---------------- B: 다른 새 컨텍스트에서 번호로 ----------------
    Bp = await B.page('B');
    await Bp.s('Page.navigate', { url: APP });
    await Bp.until(`document.readyState === 'complete' && !!document.querySelector('#optStylesPop .opt') && (window.__api||[]).some(r => r.url.startsWith('/api/generate') && r.status === 200)`, 'B 페이지 로드', 45000);
    await Bp.until(`document.querySelector('#findBtn').textContent === '번호로 찾기'`, 'B 찾기 버튼(서버 저장소)', 15000);
    const bCards = await Bp.ev(`document.querySelectorAll('#mineCards .pcard').length`);
    mark('B0 새 컨텍스트 시작 화면', { storedCards: bCards });
    await Bp.shot('20-other-start'); await human();
    await Bp.tap('#agree'); await human();
    await Bp.type('#findId', pid); await human();
    await Bp.shot('20b-other-typed');
    await Bp.tap('#findBtn');
    try { await Bp.waitStep(20, 30000); } catch (e) { const r = (await Bp.api()).filter((x) => x.url.includes('/api/project')); throw new Error(`${e.message} · project 응답 ${JSON.stringify(r)} · 버튼 «${await Bp.ev(`document.querySelector('#findBtn').textContent`)}»`); }
    mark('B1 어디부터 고칠까요', { menu: await Bp.ev(`[...document.querySelectorAll('#editSteps .opt')].map(b => b.innerText.replace(/\\n/g, ' · '))`) });
    await sleep(800); await Bp.shot('20c-other-found'); await human();
    await Bp.tap('#editSteps [data-id="resume"]'); await Bp.waitStep(12, 60000);
    await Bp.until(`document.querySelectorAll('#downloads a').length === 4 && (() => { const i = document.querySelector('#gifStage img'); return i && i.complete && i.naturalWidth > 0; })()`, 'B 완성 그림', 60000);
    const bInfo = await Bp.ev(`({ id: (document.querySelector('#pidDone').textContent.match(/[A-Z0-9]{3}-[A-Z0-9]{3}/) || [''])[0], gif: (() => { const i = document.querySelector('#gifStage img'); return i.naturalWidth + 'x' + i.naturalHeight; })(), pngs: [...document.querySelectorAll('#thumbs img')].filter(i => i.naturalWidth > 0).length })`);
    const genB = (await Bp.api()).filter((r) => r.url.startsWith('/api/generate') && r.method === 'POST').length;
    log.otherContext = { ...bInfo, generatePosts: genB };
    mark('B2 완성 화면 (다른 컨텍스트)', { ...bInfo, generatePosts: genB });
    await sleep(2500); await Bp.shot('21-other-done'); await human(); await human();
    log.apiB = await Bp.api();
    log.result = 'success';
  } catch (e) {
    log.result = 'fail';
    log.error = e.message;
    console.error('실패:', e.message);
    for (const P of [Bp, A]) { if (!P) continue; try { await P.shot(`zz-fail-${P.name}`); log[`api${P.name}`] = await P.api(); } catch (_) {} }
  } finally {
    await B.close();
    log.endedAt = new Date().toISOString();
    log.totalSec = sec();
    log.imagesSpentTotal = budget.images;
    saveLog();
  }
  console.log(`프레임 ${B.frames.length}장 → mp4`);
  if (B.frames.length) {
    const dur = encode(B.frames, path.join(DEMO, 'raw-run.mp4'));
    log.raw = { file: 'docs/demo/raw-run.mp4', sec: +dur.toFixed(1), frames: B.frames.length, firstFrameTs: Math.min(...B.frames.map((f) => f.ts)), t0: T0 / 1000 };
    saveLog();
  }
  console.log(`결과: ${log.result} · ${log.totalSec}초 · 이미지 누적 ${budget.images}장`);
  if (log.result !== 'success') process.exit(1);
}
main().catch((e) => { console.error('실패:', e.message); process.exit(1); });
