// 결과 그림 줄이기 단위 시험: node tools/resize-test.js [저장 폴더=out/resize-test]
//   입력: docs/real-test 의 실제 AI 원본 PNG(1024) + 데모 공급자 그림(512) → resizePNG(512)
//   확인: 512×512 · RGBA · 네 모서리 알파 0 · 보이지 않는 픽셀(알파<3) 비율이 원본과 3%p 안 · tEXt 유지 · 크기 전·후(KB)
//   실제 AI 호출은 하지 않는다. 결과를 저장 폴더에 써서 tools/check-assets.js 로 다시 검사할 수 있다.
'use strict';
const fs = require('fs');
const path = require('path');
const { decodePNG, readText, resizePNG, encodePNG } = require('../lib/png');
const { demo } = require('../lib/providers');

const outDir = path.resolve(process.argv[2] || 'out/resize-test');
fs.mkdirSync(outDir, { recursive: true });
let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.log('  NG', m); } };
// 투명 비율은 «눈에 안 보이는 픽셀»(알파 3 미만) 기준: 실제 AI 원본에 흩어진 알파 2 점을 원본 쪽에서도 투명으로 센다
const transp = (d) => { let z = 0; for (let i = 3; i < d.rgba.length; i += 4) if (d.rgba[i] < 3) z++; return z / (d.w * d.h); };
const corners = (d) => [[0, 0], [d.w - 1, 0], [0, d.h - 1], [d.w - 1, d.h - 1]].map(([x, y]) => d.rgba[(y * d.w + x) * 4 + 3]);

function test(name, buf, saveName) {
  const t0 = Date.now();
  const small = resizePNG(buf, 512);
  const ms = Date.now() - t0;
  const a = decodePNG(buf), b = decodePNG(small);
  console.log(`${name.padEnd(34)} ${a.w}→${b.w}px  ${(buf.length / 1024).toFixed(0).padStart(5)}KB → ${(small.length / 1024).toFixed(0).padStart(4)}KB  투명 ${(transp(a) * 100).toFixed(1)}%→${(transp(b) * 100).toFixed(1)}%  ${ms}ms`);
  ok(b.w === 512 && b.h === 512, `${name}: 512x512 (${b.w}x${b.h})`);
  ok(b.colorType === 6 && b.rgba, `${name}: RGBA`);
  ok(corners(b).every((v) => v === 0), `${name}: 모서리 투명 ${corners(b)}`);
  ok(Math.abs(transp(a) - transp(b)) < 0.03, `${name}: 투명 비율 비슷`);
  ok(JSON.stringify(readText(buf)) === JSON.stringify(readText(small)), `${name}: tEXt 유지`);
  if (saveName) {
    // check-assets 가 보는 AI 표시는 브라우저가 내려받을 때 넣는다 → 여기서도 같은 Comment 를 붙여 저장
    const t = { ...readText(small), Comment: 'AI-generated image (resize-test)' };
    fs.writeFileSync(path.join(outDir, saveName), encodePNG(b.w, b.h, b.rgba, t));
  }
  return [buf.length, small.length];
}

(async () => {
  const real = [];
  for (const set of ['v1/A', 'v1/B', 'v1/C', 'v1-repeat/C']) {
    const dir = path.join(__dirname, '..', 'docs/real-test', set);
    for (const f of fs.readdirSync(dir).filter((f) => /^\d_.*\.png$/.test(f))) {
      real.push(test(`real ${set}/${f}`, fs.readFileSync(path.join(dir, f)), `real_${set.replace(/\W/g, '-')}_${f}`));
    }
  }
  const base = (await demo.createBase({ taste: '분홍 고양이', situation: '', choices: { species: 'cat', color: 'pink', accessories: ['ribbon', 'glasses'] } })).png;
  const demoSizes = [test('demo base (이미 512, 그대로)', base, 'demo_base.png')];
  ok(resizePNG(base, 512) === base, 'demo: 이미 512 이면 원본 그대로');
  for (const e of ['joy', 'sad', 'surprise']) demoSizes.push(test(`demo ${e}`, (await demo.pose({ basePng: base, emotion: e })).png, `demo_${e}.png`));
  // 데모 그림을 1024 로 키운 입력도 줄여 본다 (실제 AI 크기와 같은 경로)
  const d = decodePNG(base), big = new Uint8Array(1024 * 1024 * 4);
  for (let y = 0; y < 1024; y++) for (let x = 0; x < 1024; x++) big.set(d.rgba.subarray(((y >> 1) * 512 + (x >> 1)) * 4, ((y >> 1) * 512 + (x >> 1)) * 4 + 4), (y * 1024 + x) * 4);
  test('demo base 1024 로 키운 것', encodePNG(1024, 1024, big, readText(base)));
  const avg = (xs, i) => xs.reduce((s, x) => s + x[i], 0) / xs.length / 1024;
  console.log(`\n실제 AI ${real.length}장 평균 ${avg(real, 0).toFixed(0)}KB → ${avg(real, 1).toFixed(0)}KB, 최대 ${(Math.max(...real.map((x) => x[1])) / 1024).toFixed(0)}KB`);
  console.log(`데모 ${demoSizes.length}장 평균 ${avg(demoSizes, 0).toFixed(0)}KB → ${avg(demoSizes, 1).toFixed(0)}KB`);

  // 서버 경로: 실제 AI 공급자 자리에 «원본 1024 PNG 를 돌려주는 가짜»를 끼워 /api/generate 핸들러를 그대로 부른다 (AI 호출 없음)
  const provPath = require.resolve('../lib/providers');
  const origs = ['0_base', '1_joy', '2_sad', '3_surprise'].map((n) => fs.readFileSync(path.join(__dirname, '..', 'docs/real-test/v1/B', `${n}.png`)));
  let k = 0;
  const fake = { id: 'gemini', label: '가짜 실제 모드(원본 파일)', model: 'stub', createBase: async () => ({ png: origs[0] }), revise: async () => ({ png: origs[0] }), pose: async () => ({ png: origs[1 + (k++ % 3)] }) };
  require.cache[provPath].exports = { ...require.cache[provPath].exports, getProvider: () => fake };
  delete require.cache[require.resolve('../api/generate')];
  const handler = require('../api/generate');
  const call = (body) => new Promise((resolve) => {
    const res = { headers: {}, setHeader(k2, v) { this.headers[k2] = v; }, end(txt) { resolve({ status: this.statusCode, txt }); } };
    handler({ method: 'POST', body, headers: { 'x-forwarded-for': 'resize-test' }, socket: {} }, res);
  });
  const fromUrl = (u) => Buffer.from(u.split(',')[1], 'base64');
  const r1 = await call({ action: 'base', taste: '분홍 고양이' });
  const baseOut = fromUrl(JSON.parse(r1.txt).images[0].dataUrl);
  const r2 = await call({ action: 'pose', baseImage: `data:image/png;base64,${baseOut.toString('base64')}`, emotions: ['joy', 'sad', 'surprise'] });
  const poses = JSON.parse(r2.txt).images.map((im) => fromUrl(im.dataUrl));
  for (const [i, b] of [baseOut, ...poses].entries()) { const d2 = decodePNG(b); ok(d2.w === 512 && d2.h === 512 && corners(d2).every((v) => v === 0), `서버 응답 ${i}: 512 투명 (${d2.w}x${d2.h})`); }
  console.log(`서버 응답(가짜 실제 모드): base ${r1.status} ${(r1.txt.length / 1024).toFixed(0)}KB JSON · pose ${r2.status} ${(r2.txt.length / 1024).toFixed(0)}KB JSON (원본 그대로였다면 약 ${((origs[1].length + origs[2].length + origs[3].length) * 4 / 3 / 1024).toFixed(0)}KB) · 그림 ${[baseOut, ...poses].map((b) => decodePNG(b).w).join('/')}px`);
  console.log(fail ? `NG ${fail}건` : '모두 통과');
  process.exit(fail ? 1 : 0);
})();
