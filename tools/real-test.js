// 실제 AI 모드 일관성 시험 (사수와 약속한 기준).
//   node tools/real-test.js gen <A|B|C> [--tag v1] [--port 3000]
//       화면과 같은 본문으로 /api/generate 를 부른다: base 1회 → pose(기쁨·슬픔·놀람) 1회(서버가 3장 병렬).
//       결과 PNG 를 docs/real-test/<tag>/<set>/ 에, 호출 기록을 docs/real-test/calls.json 에 남긴다.
//       이미지 생성 호출(장 수) 누적이 20 을 넘게 되면 부르지 않는다. 실패도 1회로 센다.
//   node tools/real-test.js analyze [--tag v1]
//       ②몸 색 거리 ④몸 비율 ⑤투명 배경을 재고, 세트별 비교 그림(체크무늬 위)과 results.json 을 만든다.
// 키는 server.js 가 .env.local 에서 읽는다. 이 스크립트는 키를 읽지도 출력하지도 않는다.
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { encodePNG, decodePNG } = require('../lib/png');

const ROOT = path.join(__dirname, '..');
const OUTDIR = path.join(ROOT, 'docs', 'real-test');
const CALLS = path.join(OUTDIR, 'calls.json');
const MAX_CALLS = 20;
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const TAG = arg('--tag', 'v1');
const PORT = Number(arg('--port', 3000));
const EMOS = ['joy', 'sad', 'surprise'];
const EMO_KO = { joy: '기쁨', sad: '슬픔', surprise: '놀람' };

// 사수와 약속한 세트 (화면 1~5 답과 같은 형태)
const SETS = {
  A: { name: '곰·민트·순둥·친구 단톡·모자', answers: { species: 'bear', color: 'mint', persona: 'gentle', use: 'friends', accessories: ['hat'] }, target: '#a0e8d6', accessory: '모자' },
  B: { name: '고양이·분홍·엉뚱·회사 동료·리본+안경', answers: { species: 'cat', color: 'pink', persona: 'quirky', use: 'work', accessories: ['ribbon', 'glasses'] }, target: '#ffb6cb', accessory: '리본+안경' },
  C: { name: '그림 레퍼런스·직접 쓰기 «말랑이»·노랑·귀여움·연인·없음', answers: { species: null, speciesText: '말랑이', color: 'yellow', persona: 'cute', use: 'couple', accessories: [] }, target: '#ffe278', accessory: '없음', reference: true },
};

// ---------- 그림판 낙서 레퍼런스 (세트 C) ----------
// 그림판으로 그린 것처럼: 흰 바탕, 안티에일리어싱 없는 굵은 검은 선, 노란 동그란 몸 + 짧은 귀 두 개 + 점 눈
function makeDoodle(S = 512) {
  const rgba = new Uint8Array(S * S * 4).fill(255);
  const put = (x, y, c) => { if (x < 0 || y < 0 || x >= S || y >= S) return; const i = (y * S + x) * 4; rgba[i] = c[0]; rgba[i + 1] = c[1]; rgba[i + 2] = c[2]; rgba[i + 3] = 255; };
  const Y = [255, 221, 51], K = [20, 20, 20];
  const body = { cx: 256, cy: 290, r: 150 };
  const ears = [{ cx: 175, cy: 150, rx: 34, ry: 46 }, { cx: 337, cy: 150, rx: 34, ry: 46 }];
  const inEll = (x, y, e, d = 0) => ((x - e.cx) / (e.rx + d)) ** 2 + ((y - e.cy) / (e.ry + d)) ** 2 <= 1;
  const inBody = (x, y, d = 0) => (x - body.cx) ** 2 + (y - body.cy) ** 2 <= (body.r + d) ** 2;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    // 약간 삐뚤빼뚤한 선 굵기 (손으로 그린 느낌)
    const wob = 6 + Math.round(2 * Math.sin(x * 0.05) + 1.5 * Math.cos(y * 0.07));
    const earOut = ears.some((e) => inEll(x, y, e, wob)), earIn = ears.some((e) => inEll(x, y, e));
    if (inBody(x, y)) put(x, y, Y);
    else if (inBody(x, y, wob)) put(x, y, K);
    else if (earIn) put(x, y, Y);
    else if (earOut) put(x, y, K);
  }
  // 몸 위로 귀 선이 들어오지 않게 몸을 다시 칠함 → 귀는 몸 뒤에
  for (const [ex, ey] of [[205, 265], [307, 265]]) for (let y = -11; y <= 11; y++) for (let x = -11; x <= 11; x++) if (x * x + y * y <= 121) put(ex + x, ey + y, K);
  // 짧은 웃는 입 (선 몇 픽셀)
  for (let x = -18; x <= 18; x++) { const y = Math.round(330 - (x * x) / 40); for (let t = 0; t < 5; t++) put(256 + x, y + t, K); }
  return encodePNG(S, S, rgba);
}

// ---------- 호출 기록 ----------
const loadCalls = () => (fs.existsSync(CALLS) ? JSON.parse(fs.readFileSync(CALLS, 'utf8')) : []);
const saveCalls = (c) => fs.writeFileSync(CALLS, JSON.stringify(c, null, 2));
const used = (c) => c.reduce((n, x) => n + x.images, 0);

async function post(body) {
  const t0 = Date.now();
  const r = await fetch(`http://localhost:${PORT}/api/generate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: `JSON 아님 (${r.status})` }));
  return { status: r.status, ms: Date.now() - t0, j };
}

async function gen(setId) {
  const set = SETS[setId];
  if (!set) throw new Error('세트는 A|B|C');
  fs.mkdirSync(OUTDIR, { recursive: true });
  const calls = loadCalls();
  if (used(calls) + 4 > MAX_CALLS) throw new Error(`호출 한도: 이미 ${used(calls)}회, 4회 더 부르면 ${MAX_CALLS} 초과`);
  // 결제·권한·한도 오류가 한 번이라도 났으면 사람이 풀기 전까지 더 부르지 않는다 (--force-after-billing 로만 다시)
  const stop = calls.find((c) => [401, 402, 403, 429].includes(c.status) || /billing|credit|quota|permission/i.test(c.error || ''));
  if (stop && !process.argv.includes('--force-after-billing')) throw new Error(`이전 호출 #${stop.n} 이 ${stop.status} 로 실패 — 결제·권한을 사람이 확인한 뒤 --force-after-billing 로 다시`);
  const mode = await (await fetch(`http://localhost:${PORT}/api/generate`)).json();
  console.log('모드:', mode.mode.label, '데모?', mode.mode.demo);
  if (mode.mode.demo) throw new Error('데모 모드로 떠 있음 — 실제 AI 모드가 아니다');

  const dir = path.join(OUTDIR, TAG, setId);
  fs.mkdirSync(dir, { recursive: true });
  const { surveyToPrompt } = await import(pathToFileURL(path.join(ROOT, 'public', 'survey.js')).href);
  const p = surveyToPrompt(set.answers);
  let reference;
  if (set.reference) {
    const png = makeDoodle();
    fs.writeFileSync(path.join(dir, 'reference.png'), png);
    reference = `data:image/png;base64,${png.toString('base64')}`;
  }
  // app.js makeBase 와 같은 본문
  const baseBody = { action: 'base', taste: p.taste, situation: p.situation, styleHint: p.styleHint, choices: p.choices, reference };
  const b = await post(baseBody);
  const bImg = b.j.images && b.j.images[0];
  calls.push({ n: calls.length + 1, tag: TAG, set: setId, action: 'base', status: b.status, ms: b.ms, images: 1, ok: !!(bImg && bImg.dataUrl), mode: b.j.mode && b.j.mode.id, model: b.j.mode && b.j.mode.model, error: b.j.error, usage: bImg && bImg.usage });
  saveCalls(calls);
  console.log(`base: ${b.status} ${(b.ms / 1000).toFixed(1)}s`, b.j.error || '', bImg && bImg.usage ? JSON.stringify(bImg.usage) : '(usage 없음)');
  if (!bImg || !bImg.dataUrl) { process.exitCode = 2; return; }
  const basePng = Buffer.from(bImg.dataUrl.split(',')[1], 'base64');
  fs.writeFileSync(path.join(dir, '0_base.png'), basePng);

  // app.js «표정 3개 만들기» 와 같은 본문
  const ps = await post({ action: 'pose', baseImage: bImg.dataUrl, emotions: EMOS });
  const imgs = ps.j.images || [];
  calls.push({ n: calls.length + 1, tag: TAG, set: setId, action: 'pose×3', status: ps.status, ms: ps.ms, images: 3, ok: imgs.filter((x) => x.dataUrl).length, error: ps.j.error || imgs.filter((x) => x.error).map((x) => `${x.id}: ${x.error}`).join(' / ') || undefined, usage: imgs.map((x) => x.usage || null) });
  saveCalls(calls);
  console.log(`pose×3: ${ps.status} ${(ps.ms / 1000).toFixed(1)}s`, ps.j.error || '');
  imgs.forEach((x, i) => {
    if (x.dataUrl) fs.writeFileSync(path.join(dir, `${i + 1}_${x.id}.png`), Buffer.from(x.dataUrl.split(',')[1], 'base64'));
    else console.log(`  ${x.id} 실패: ${x.error}`);
  });
  console.log(`누적 이미지 호출: ${used(calls)}/${MAX_CALLS}`);
}

// ---------- 재기 ----------
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function measure(buf) {
  const d = decodePNG(buf);
  const { w, h, rgba } = d;
  if (!rgba) return { w, h, colorType: d.colorType, error: '디코드 못 하는 PNG 형식' };
  let zero = 0, low = 0, x0 = w, y0 = h, x1 = -1, y1 = -1;
  const hist = new Map();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, a = rgba[i + 3];
    if (a === 0) zero++;
    if (a < 16) { low++; continue; }
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    if (a < 200) continue;
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mx < 90) continue;                    // 검은 윤곽선·눈
    if (mn > 235) continue;                   // 하이라이트·흰 부분(흰 바탕이 남았을 때도 몸 색으로 잡히지 않게)
    const k = (r >> 4) << 8 | (g >> 4) << 4 | (b >> 4);
    const e = hist.get(k) || [0, 0, 0, 0];
    e[0]++; e[1] += r; e[2] += g; e[3] += b; hist.set(k, e);
  }
  // 가장 많은 칸 + 이웃 칸(±1)을 합쳐 평균 → 주된 몸 색
  let best = null;
  for (const [k, e] of hist) if (!best || e[0] > best[1][0]) best = [k, e];
  let body = null;
  if (best) {
    const [bk] = best, br = bk >> 8, bg = (bk >> 4) & 15, bb = bk & 15;
    let n = 0, R = 0, G = 0, B = 0;
    for (const [k, e] of hist) {
      if (Math.abs((k >> 8) - br) <= 1 && Math.abs(((k >> 4) & 15) - bg) <= 1 && Math.abs((k & 15) - bb) <= 1) { n += e[0]; R += e[1]; G += e[2]; B += e[3]; }
    }
    body = [Math.round(R / n), Math.round(G / n), Math.round(B / n)];
  }
  const corners = [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]].map(([x, y]) => rgba[(y * w + x) * 4 + 3]);
  const cornerRGB = [0, 0, 0].map((_, c) => rgba[c]);
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  return {
    w, h, colorType: d.colorType,
    corners, cornersTransparent: corners.every((a) => a === 0), cornerRGB,
    transparentPct: +(zero / (w * h) * 100).toFixed(1), nearTransparentPct: +(low / (w * h) * 100).toFixed(1),
    bbox: { x0, y0, w: bw, h: bh }, aspect: +(bw / bh).toFixed(3), fillPct: +((w * h - low) / (w * h) * 100).toFixed(1),
    bodyRGB: body,
  };
}

// 체크무늬 위에 4장을 나란히 (각 256px)
function composite(files, outFile) {
  const T = 256, G = 8, W = files.length * T + (files.length + 1) * G, H = T + 2 * G;
  const out = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = ((x >> 4) + (y >> 4)) & 1 ? 204 : 255; const i = (y * W + x) * 4;
    out[i] = out[i + 1] = out[i + 2] = c; out[i + 3] = 255;
  }
  files.forEach((f, k) => {
    if (!f || !fs.existsSync(f)) return;
    const d = decodePNG(fs.readFileSync(f));
    if (!d.rgba) return;
    const s = d.w / T, ox = G + k * (T + G), oy = G;
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
      let R = 0, Gc = 0, B = 0, A = 0, n = 0;
      for (let yy = Math.floor(y * s); yy < Math.floor((y + 1) * s); yy++) for (let xx = Math.floor(x * s); xx < Math.floor((x + 1) * s); xx++) {
        const i = (yy * d.w + xx) * 4, a = d.rgba[i + 3] / 255;
        R += d.rgba[i] * a; Gc += d.rgba[i + 1] * a; B += d.rgba[i + 2] * a; A += a; n++;
      }
      const a = A / n, o = ((oy + y) * W + ox + x) * 4;
      if (A > 0) { out[o] = Math.round(R / A * a + out[o] * (1 - a)); out[o + 1] = Math.round(Gc / A * a + out[o + 1] * (1 - a)); out[o + 2] = Math.round(B / A * a + out[o + 2] * (1 - a)); }
    }
  });
  fs.writeFileSync(outFile, encodePNG(W, H, out));
}

function analyze() {
  const calls = loadCalls();
  const res = { tag: TAG, sets: {} };
  for (const [id, set] of Object.entries(SETS)) {
    const dir = path.join(OUTDIR, TAG, id);
    if (!fs.existsSync(path.join(dir, '0_base.png'))) continue;
    const files = ['0_base.png', '1_joy.png', '2_sad.png', '3_surprise.png'].map((f) => path.join(dir, f));
    const m = files.map((f) => (fs.existsSync(f) ? measure(fs.readFileSync(f)) : null));
    const base = m[0];
    const rows = m.map((x, i) => {
      if (!x || x.error) return { file: path.basename(files[i]), missing: !x, error: x && x.error };
      return {
        file: path.basename(files[i]),
        size: `${x.w}x${x.h}`, colorType: x.colorType,
        bodyRGB: x.bodyRGB,
        colorDistToBase: base.bodyRGB && x.bodyRGB ? +dist(base.bodyRGB, x.bodyRGB).toFixed(1) : null,
        colorDistToPicked: x.bodyRGB ? +dist(hex(set.target), x.bodyRGB).toFixed(1) : null,
        aspect: x.aspect, aspectDiffPct: +((x.aspect - base.aspect) / base.aspect * 100).toFixed(1),
        bbox: x.bbox,
        corners: x.corners, cornersTransparent: x.cornersTransparent, cornerRGB: x.cornerRGB,
        transparentPct: x.transparentPct, nearTransparentPct: x.nearTransparentPct,
      };
    });
    composite(files, path.join(OUTDIR, TAG, `${id}_compare.png`));
    // 지금 폴더의 그림을 만든 호출 = 그 세트·동작의 마지막 성공 호출 (앞의 402 같은 실패는 빼고)
    const cs = calls.filter((c) => c.tag === TAG && c.set === id && c.status === 200);
    const last = (a) => { const c = cs.filter((x) => x.action === a).pop(); return c ? +(c.ms / 1000).toFixed(1) : null; };
    res.sets[id] = {
      name: set.name, picked: set.target, accessory: set.accessory,
      timing: { baseSec: last('base'), pose3Sec: last('pose×3') },
      images: rows,
    };
  }
  const f = path.join(OUTDIR, TAG, 'measure.json');
  fs.writeFileSync(f, JSON.stringify(res, null, 2));
  console.log(JSON.stringify(res, null, 1));
}

const cmd = process.argv[2];
(cmd === 'gen' ? gen(process.argv[3]) : cmd === 'analyze' ? Promise.resolve(analyze()) : Promise.reject(new Error('gen <A|B|C> | analyze')))
  .catch((e) => { console.error('오류:', e.message); process.exitCode = 1; });
