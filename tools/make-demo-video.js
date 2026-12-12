// docs/demo/raw-run.mp4 → docs/demo/demo-2min.mp4 (제출용 시연 영상, 1080×1920, H.264 yuv420p, 소리 없음)
//   먼저 node tools/demo-run.js 로 raw-run.mp4 · run-log.json 을 만든 뒤:
//   node tools/make-demo-video.js [--port=9230] [--speed=5]
//   카드·자막: HTML(Jua·Pretendard, public/fonts) 을 Chrome 9230 새 컨텍스트에서 렌더해 PNG → ffmpeg 로 합친다.
//   AI 기다리는 구간만 빨리 감고 나머지는 원속도. 구간 시각은 run-log.json(aiWaits·steps)과 out/demo-frames/list.txt 에서.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const args = process.argv.slice(2);
const opt = (k, d) => (args.find((a) => a.startsWith(`--${k}=`)) || `--${k}=${d}`).split('=').slice(1).join('=');
const PORT = Number(opt('port', 9230));
const SPEED = Number(opt('speed', 5));
const ROOT = path.join(__dirname, '..');
const DEMO = path.join(ROOT, 'docs', 'demo');
const WORK = path.join(ROOT, 'out', 'demo-video');
const RAW = path.join(DEMO, 'raw-run.mp4');
const OUT = path.join(DEMO, 'demo-2min.mp4');
const FONTS = 'file:///' + path.join(ROOT, 'public', 'fonts').replace(/\\/g, '/');
const SITE = 'emoji-maker-blond.vercel.app';
const GITHUB = 'github.com/Gachon-junghyun/EMOJI_MAKER';
const VW = 1080, VH = 1920, PX = 150, PY = 180, PW = 780, PH = 1688; // 폰 화면 자리 (원본 780×1688 그대로)
const FPS = 30;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ff = (a) => execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...a], { stdio: 'inherit' });
const ENC = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-r', String(FPS), '-an'];

const log = JSON.parse(fs.readFileSync(path.join(DEMO, 'run-log.json'), 'utf8'));
const off = log.raw.firstFrameTs - log.raw.t0; // 기록 시각(초) → 영상 시각
const vt = (s) => +(s - off).toFixed(2);
const step = (name) => log.steps.find((x) => x.name.startsWith(name)).t;
const wBase = log.aiWaits.find((w) => w.what === 'base'), wPose = log.aiWaits.find((w) => w.what.startsWith('pose'));
// B 컨텍스트가 시작하는 영상 시각 (demo-run.js 가 쓴 concat 목록에서)
function bStart() {
  const l = fs.readFileSync(path.join(ROOT, 'out', 'demo-frames', 'list.txt'), 'utf8').split('\n');
  let t = 0;
  for (let i = 1; i < l.length; i++) {
    const m = l[i].match(/\/(\w)-\d+\.jpg'/);
    if (!m) continue;
    if (m[1] === 'B') return t;
    const d = (l[i + 1] || '').match(/duration ([\d.]+)/); if (d) t += +d[1];
  }
  throw new Error('B 구간 없음');
}
const RAW_END = log.raw.sec, B0 = +bStart().toFixed(2);
const realSec = (w) => Math.round(w.sec);

// ---------- HTML 카드 ----------
const CSS = `@font-face{font-family:Jua;src:url(${FONTS}/jua-400.woff2)}
@font-face{font-family:Pretendard;font-weight:500;src:url(${FONTS}/Pretendard-Medium.subset.woff2)}
@font-face{font-family:Pretendard;font-weight:700;src:url(${FONTS}/Pretendard-Bold.subset.woff2)}
*{margin:0;box-sizing:border-box}html,body{width:${VW}px;height:${VH}px;overflow:hidden}
body{font-family:Pretendard,sans-serif;font-weight:500;color:#1d2045;-webkit-font-smoothing:antialiased}
.j{font-family:Jua,Pretendard,sans-serif;font-weight:400}`;
const page = (body, extra = '', bg = '#f5f6fc') => `<!doctype html><meta charset="utf-8"><style>${CSS}body{background:${bg}}${extra}</style><body>${body}</body>`;
const mark = 'file:///' + path.join(ROOT, 'public', 'brand-mark.png').replace(/\\/g, '/');

const cardCss = `.c{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:0 90px}
.n{font-size:44px;color:#4553d0;font-weight:700;letter-spacing:2px;margin-bottom:36px}
.t{font-size:104px;line-height:1.25}
.s{font-size:44px;line-height:1.5;margin-top:40px;color:#4a4f7a}
.u{margin-top:80px;font-size:40px;font-weight:700;color:#4553d0;border:3px solid #c9cdf0;border-radius:20px;padding:22px 40px;background:#fff}
.m{width:180px;height:180px;margin-bottom:40px}`;
const CARDS = {
  title: page(`<div class="c"><img class="m" src="${mark}"><div class="t j">나만의 이모티콘</div>
    <div class="s">질문에 고르기만 하면<br>AI가 내 캐릭터 이모티콘을 만들어 줘요</div><div class="u">${SITE}</div></div>`, cardCss),
  ch1: page(`<div class="c"><div class="n">1 / 4</div><div class="t j">고르기만 하면<br>캐릭터가</div><div class="s">고양이 · 분홍 · 얇은 선 말랑이<br>엉뚱 · 친구 단톡 · 리본</div></div>`, cardCss),
  ch2: page(`<div class="c"><div class="n">2 / 4</div><div class="t j">같은 캐릭터로<br>표정 3개</div><div class="s">성격·쓰는 곳에 맞춰 추천한 표정 그대로</div></div>`, cardCss),
  ch3: page(`<div class="c"><div class="n">3 / 4</div><div class="t j">글자·움직임까지</div><div class="s">추천 글자 그대로 · 움직임 «까딱까딱»<br>→ 한 번에 저장</div></div>`, cardCss),
  ch4: page(`<div class="c"><div class="n">4 / 4</div><div class="t j">번호로 다른 기기에서<br>이어 하기</div><div class="s">쿠키·저장소가 빈 새 브라우저에서<br>이모티콘 번호 ${log.emoticonId} 입력</div></div>`, cardCss),
  end: page(`<div class="c"><img class="m" src="${mark}"><div class="t j">나만의 이모티콘</div>
    <div class="u" style="margin-top:60px">${SITE}</div><div class="u" style="margin-top:28px;font-size:34px">${GITHUB}</div>
    <div class="s" style="font-size:34px;margin-top:70px">실제 배포 주소에서 녹화 · 그림은 실제 AI 생성<br>AI 기다리는 구간만 ${SPEED}배 빨리 감기</div></div>`, cardCss),
};
// 결과 파일 카드: 왼쪽 위 큰 자리에 GIF 를 ffmpeg 로 얹는다 (자리만 체크무늬)
const unz = path.join(ROOT, 'out', 'demo-dl', 'unzipped');
const pngs = fs.readdirSync(unz).filter((f) => f.endsWith('.png')).sort();
const fileUrl = (f) => 'file:///' + path.join(unz, f).replace(/\\/g, '/');
const GIF_BOX = { x: 270, y: 470, s: 540 };
CARDS.files = page(`<div style="position:absolute;top:170px;width:100%;text-align:center">
    <div class="j" style="font-size:84px">한 번에 저장</div><div style="font-size:40px;margin-top:20px;color:#4a4f7a">zip 하나에 움직이는 GIF 1개 + PNG 3장</div></div>
  <div class="ck" style="position:absolute;left:${GIF_BOX.x}px;top:${GIF_BOX.y}px;width:${GIF_BOX.s}px;height:${GIF_BOX.s}px"></div>
  <div style="position:absolute;top:1080px;width:100%;display:flex;justify-content:center;gap:30px">${pngs.map((f) => `<div class="ck" style="width:300px;height:300px"><img src="${fileUrl(f)}" style="width:300px;height:300px"></div>`).join('')}</div>
  <div style="position:absolute;top:1420px;width:100%;text-align:center;font-size:36px;line-height:1.6;color:#4a4f7a">${pngs.map((f) => f.replace(/_AI생성\.png$/, '').replace(/^나만의_이모티콘_/, '')).map((x) => x.replace('_', ' ')).join(' · ')}<br>
  파일마다 «AI 생성» 표시 · 투명 배경 · 메신저에 사진으로 보내기</div>`,
  `${cardCss}.ck{border-radius:28px;overflow:hidden;background:#fff;background-image:linear-gradient(45deg,#e9ebf5 25%,transparent 25%,transparent 75%,#e9ebf5 75%),linear-gradient(45deg,#e9ebf5 25%,transparent 25%,transparent 75%,#e9ebf5 75%);background-size:40px 40px;background-position:0 0,20px 20px;border:3px solid #dfe2f5}`);
// 폰 화면 둘레 (가운데 둥근 구멍은 투명) + 맨 위 한 줄
CARDS.frame = page(`<svg width="${VW}" height="${VH}" style="position:absolute;inset:0"><defs><mask id="h"><rect width="${VW}" height="${VH}" fill="#fff"/><rect x="${PX}" y="${PY}" width="${PW}" height="${PH}" rx="40" fill="#000"/></mask></defs>
  <rect width="${VW}" height="${VH}" fill="#e6e8f6" mask="url(#h)"/><rect x="${PX - 3}" y="${PY - 3}" width="${PW + 6}" height="${PH + 6}" rx="43" fill="none" stroke="#c9cdf0" stroke-width="4"/></svg>
  <div style="position:absolute;top:34px;width:100%;text-align:center;font-size:34px;font-weight:700;color:#4553d0">${SITE} · 실제 화면</div>`, '', 'transparent');
const pill = (text) => page(`<div style="position:absolute;top:90px;width:100%;display:flex;justify-content:center"><div style="background:#1d2045;color:#fff;font-size:40px;font-weight:700;border-radius:20px;padding:14px 34px">${text}</div></div>`, '', 'transparent');
CARDS.ffBase = pill(`AI가 캐릭터를 그리는 중 · 실제 약 ${realSec(wBase)}초 · ${SPEED}배 빨리`);
CARDS.ffPose = pill(`AI가 표정 3개를 그리는 중 · 실제 약 ${realSec(wPose)}초 · ${SPEED}배 빨리`);
CARDS.newBrowser = pill('새 브라우저 · 저장된 것 없음 → 번호로 찾기');

async function render() {
  const v = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
  const ws = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const wait = new Map();
  ws.onmessage = (m) => { const j = JSON.parse(m.data); if (j.id && wait.has(j.id)) { wait.get(j.id)(j); wait.delete(j.id); } };
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
    const i = ++id; wait.set(i, (j) => (j.error ? rej(new Error(`${method}: ${j.error.message}`)) : res(j.result)));
    ws.send(JSON.stringify({ id: i, method, params, sessionId }));
  });
  const { browserContextId } = await send('Target.createBrowserContext', { disposeOnDetach: false });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
  try {
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const s = (m, p) => send(m, p, sessionId);
    await s('Page.enable');
    await s('Emulation.setDeviceMetricsOverride', { width: VW, height: VH, deviceScaleFactor: 1, mobile: false });
    await s('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
    for (const [name, html] of Object.entries(CARDS)) {
      const f = path.join(WORK, `${name}.html`);
      fs.writeFileSync(f, html);
      await s('Page.navigate', { url: 'file:///' + f.replace(/\\/g, '/') });
      for (let k = 0; k < 50; k++) {
        const r = await s('Runtime.evaluate', { expression: `document.readyState==='complete' && document.fonts.status==='loaded' && [...document.images].every(i=>i.complete)`, returnByValue: true });
        if (r.result.value) break; await sleep(100);
      }
      const fl = await s('Runtime.evaluate', { expression: `document.fonts.check('40px Jua') && document.fonts.check('700 40px Pretendard')`, returnByValue: true });
      if (!fl.result.value) console.log(`  글꼴 경고: ${name}`);
      await sleep(200);
      const r = await s('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: VW, height: VH, scale: 1 } });
      fs.writeFileSync(path.join(WORK, `${name}.png`), Buffer.from(r.data, 'base64'));
    }
  } finally {
    await send('Target.closeTarget', { targetId }).catch(() => {});
    await send('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
    ws.close();
  }
}

// ---------- 조각 만들기 ----------
const segs = [];
const P = (n) => path.join(WORK, n);
function card(name, sec) {
  const o = P(`seg${String(segs.length).padStart(2, '0')}-${name}.mp4`);
  ff(['-loop', '1', '-framerate', String(FPS), '-t', String(sec), '-i', P(`${name}.png`),
    '-vf', `format=yuv420p,fade=t=in:st=0:d=0.3,fade=t=out:st=${(sec - 0.3).toFixed(2)}:d=0.3`, ...ENC, o]);
  segs.push({ o, sec, what: `카드 ${name}` });
}
function clip(from, to, { speed = 1, over = null } = {}) {
  const o = P(`seg${String(segs.length).padStart(2, '0')}-raw.mp4`);
  const inputs = ['-ss', from.toFixed(3), '-to', to.toFixed(3), '-i', RAW, '-i', P('frame.png')];
  let fc = `[0:v]setpts=(PTS-STARTPTS)/${speed},fps=${FPS},pad=${VW}:${VH}:${PX}:${PY}:color=#e6e8f6[v];[v][1:v]overlay=0:0[f]`;
  if (over) { inputs.push('-i', P(`${over}.png`)); fc += `;[f][2:v]overlay=0:0[g]`; }
  ff([...inputs, '-filter_complex', fc + (over ? ';[g]format=yuv420p[o]' : ';[f]format=yuv420p[o]'), '-map', '[o]', ...ENC, o]);
  segs.push({ o, sec: (to - from) / speed, what: `원본 ${from.toFixed(1)}~${to.toFixed(1)}초${speed !== 1 ? ` ×${speed}` : ''}` });
}
function files(sec) {
  const o = P(`seg${String(segs.length).padStart(2, '0')}-files.mp4`);
  const gif = path.join(unz, fs.readdirSync(unz).find((f) => f.endsWith('.gif')));
  ff(['-loop', '1', '-framerate', String(FPS), '-t', String(sec), '-i', P('files.png'), '-ignore_loop', '0', '-i', gif,
    '-filter_complex', `[1:v]scale=${GIF_BOX.s}:${GIF_BOX.s}:flags=neighbor[g];[0:v][g]overlay=${GIF_BOX.x}:${GIF_BOX.y}:shortest=0:eof_action=repeat,trim=duration=${sec},format=yuv420p,fade=t=in:st=0:d=0.3,fade=t=out:st=${(sec - 0.3).toFixed(2)}:d=0.3[o]`,
    '-map', '[o]', ...ENC, o]);
  segs.push({ o, sec, what: '결과 파일 카드' });
}

async function main() {
  fs.rmSync(WORK, { recursive: true, force: true }); fs.mkdirSync(WORK, { recursive: true });
  console.log('카드 렌더…'); await render();
  const baseA = vt(wBase.from) + 1.5, baseB = vt(wBase.to) - 0.8;   // 로딩 처음 1.5초·끝 0.8초는 원속도
  const poseA = vt(wPose.from) + 1.5, poseB = vt(wPose.to) - 0.8;
  const emo = vt(step('09')) - 1.0;                                      // 표정 고르기 화면 직전
  console.log({ baseA, baseB, poseA, poseB, emo, B0, RAW_END });
  card('title', 3);
  card('ch1', 4);
  clip(0, baseA);
  clip(baseA, baseB, { speed: SPEED, over: 'ffBase' });
  clip(baseB, emo);
  card('ch2', 4);
  clip(emo, poseA);
  clip(poseA, poseB, { speed: SPEED, over: 'ffPose' });
  card('ch3', 4);
  clip(poseB, B0);
  files(9);
  card('ch4', 4);
  clip(B0, B0 + 12, { over: 'newBrowser' });
  clip(B0 + 12, RAW_END);
  card('end', 5);
  const list = P('concat.txt');
  fs.writeFileSync(list, segs.map((x) => `file '${x.o.replace(/\\/g, '/')}'`).join('\n'));
  ff(['-f', 'concat', '-safe', '0', '-i', list, ...ENC, '-movflags', '+faststart', OUT]);
  let t = 0;
  const plan = segs.map((x) => { const r = `${t.toFixed(1).padStart(6)}s  ${x.what} (${x.sec.toFixed(1)}초)`; t += x.sec; return r; });
  fs.writeFileSync(path.join(DEMO, 'demo-2min-plan.txt'), plan.join('\n') + `\n합계 약 ${t.toFixed(1)}초\n`);
  console.log(plan.join('\n'), `\n합계 약 ${t.toFixed(1)}초`);
}
main().catch((e) => { console.error('실패:', e.message); process.exit(1); });
