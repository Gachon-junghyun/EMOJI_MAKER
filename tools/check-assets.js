// 결과물 검사: node tools/check-assets.js [폴더=out]
//   PNG: 크기, 정사각형 여부, 알파 채널 유무, 투명 픽셀 비율, 네 모서리 투명 여부, 캐릭터(알파>=16) 중심 위치(글자 자리 tEXt Caption-Box 는 뺌), AI 표시(tEXt)
//   GIF: 크기, 프레임 수(≤24), 용량, 프레임별 투명 인덱스 사용, 네 모서리가 모든 프레임에서 투명인지(LZW 디코드), 주석(AI 표시)
'use strict';
const fs = require('fs');
const path = require('path');
const { decodePNG, readText } = require('../lib/png');

const dir = path.resolve(process.argv[2] || 'out');
let fail = 0;
const ok = (cond, msg) => { console.log(`  ${cond ? 'OK ' : 'NG '} ${msg}`); if (!cond) fail++; };

function checkPNG(file) {
  const buf = fs.readFileSync(file);
  const { w, h, colorType, rgba } = decodePNG(buf);
  console.log(`\n[PNG] ${path.basename(file)}  ${w}x${h}  ${(buf.length / 1024).toFixed(1)}KB`);
  ok(w === h, `정사각형 (${w}x${h})`);
  ok(colorType === 6 && rgba, `RGBA 알파 채널 (colorType=${colorType})`);
  if (!rgba) return;
  // 글자를 얹은 PNG 는 글자 자리(tEXt Caption-Box, 비율)를 «캐릭터 중심» 계산에서 뺀다 — 사용자가 글자를 옆·아래로 옮길 수 있어서
  const t = readText(buf);
  const cb = /^[\d.]+(,[\d.]+){3}$/.test(t['Caption-Box'] || '') ? t['Caption-Box'].split(',').map(Number) : null;
  const inCap = (x, y) => cb && x >= cb[0] * w && x <= cb[2] * w && y >= cb[1] * h && y <= cb[3] * h;
  let zero = 0, minA = 255, maxA = 0, x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = rgba[(y * w + x) * 4 + 3];
    if (a === 0) zero++;
    minA = Math.min(minA, a); maxA = Math.max(maxA, a);
    const inBadge = x > w * 0.78 && y > h * 0.9; // 오른쪽 아래 «AI 생성» 배지 자리는 캐릭터 위치 계산에서 뺀다
    if (a >= 16 && !inBadge && !inCap(x, y)) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  }
  const corners = [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]].map(([x, y]) => rgba[(y * w + x) * 4 + 3]);
  ok(minA === 0 && maxA === 255, `알파 범위 ${minA}..${maxA}`);
  ok(corners.every((a) => a === 0), `네 모서리 투명 (알파 ${corners.join(',')})`);
  console.log(`      투명 픽셀 ${(zero / (w * h) * 100).toFixed(1)}%`);
  const cxp = ((x0 + x1) / 2 / w * 100).toFixed(1), cyp = ((y0 + y1) / 2 / h * 100).toFixed(1);
  if (cb) {
    // 글자를 얹으면 캐릭터를 줄여 아래로 내린다(motion.js composeStill: 가로 가운데, 발밑 95%) → 그 자리인지 본다
    // 글자를 아래쪽으로 옮겼으면 캐릭터가 글자를 피해 위로 간다(머리 5%) — 그때는 위에 붙었는지 본다
    const foot = ((y1 + 1) / h * 100).toFixed(1), top = (y0 / h * 100).toFixed(1);
    const capLow = (cb[1] + cb[3]) / 2 >= 0.5;
    ok(Math.abs(cxp - 50) < 10 && (capLow ? Math.abs(top - 5) < 3 : Math.abs(foot - 95) < 3),
      `캐릭터 자리 (가로 가운데 ${cxp}%, ${capLow ? `글자가 아래라 위에 · 머리 ${top}%` : `발밑 ${foot}%`}) · 경계 ${x1 - x0 + 1}x${y1 - y0 + 1} · 글자 자리 (${cb.map((v) => Math.round(v * 100)).join(',')})% 뺌`);
  } else ok(Math.abs(cxp - 50) < 10 && Math.abs(cyp - 50) < 12, `캐릭터 중심 (${cxp}%, ${cyp}%) · 경계 ${x1 - x0 + 1}x${y1 - y0 + 1}`);
  ok(/AI-generated/i.test(t.Comment || ''), `AI 생성 표시(tEXt Comment): "${(t.Comment || '').slice(0, 40)}"`);
}

// ----- GIF -----
function lzwDecode(minCode, data, npix) {
  const out = new Uint8Array(npix);
  const clear = 1 << minCode, eoi = clear + 1;
  let size = minCode + 1, next = eoi + 1, prev = -1, op = 0;
  let dict = [];
  const reset = () => { dict = []; for (let i = 0; i < clear; i++) dict[i] = [i]; size = minCode + 1; next = eoi + 1; prev = -1; };
  reset();
  let bit = 0;
  while (bit + size <= data.length * 8 && op < npix) {
    let code = 0;
    for (let i = 0; i < size; i++, bit++) code |= ((data[bit >> 3] >> (bit & 7)) & 1) << i;
    if (code === clear) { reset(); continue; }
    if (code === eoi) break;
    let entry;
    if (code < next && dict[code]) entry = dict[code];
    else if (prev >= 0) entry = dict[prev].concat(dict[prev][0]);
    else break;
    for (const v of entry) if (op < npix) out[op++] = v;
    if (prev >= 0 && next < 4096) { dict[next++] = dict[prev].concat(entry[0]); if (next === 1 << size && size < 12) size++; }
    prev = code;
  }
  return out;
}

function checkGIF(file) {
  const b = fs.readFileSync(file);
  const W = b.readUInt16LE(6), H = b.readUInt16LE(8);
  console.log(`\n[GIF] ${path.basename(file)}  ${W}x${H}  ${(b.length / 1024).toFixed(1)}KB`);
  ok(b.toString('latin1', 0, 6) === 'GIF89a', 'GIF89a 헤더');
  let p = 13;
  if (b[10] & 0x80) p += 3 * (1 << ((b[10] & 7) + 1));
  let frames = 0, gce = null, loop = false, comment = '', transFrames = 0, cornerOk = 0, delays = [];
  while (p < b.length) {
    const t = b[p];
    if (t === 0x3b) break;
    if (t === 0x21) {
      const label = b[p + 1]; p += 2;
      const blocks = [];
      while (b[p] !== 0) { blocks.push(b.subarray(p + 1, p + 1 + b[p])); p += 1 + b[p]; }
      p++;
      const data = Buffer.concat(blocks);
      if (label === 0xf9) gce = { trans: !!(data[0] & 1), disposal: (data[0] >> 2) & 7, delay: data.readUInt16LE(1), ti: data[3] };
      if (label === 0xff && data.toString('latin1', 0, 11) === 'NETSCAPE2.0') loop = true;
      if (label === 0xfe) comment = data.toString('utf8');
    } else if (t === 0x2c) {
      const fw = b.readUInt16LE(p + 5), fh = b.readUInt16LE(p + 7), flags = b[p + 9];
      p += 10;
      if (flags & 0x80) p += 3 * (1 << ((flags & 7) + 1));
      const minCode = b[p++];
      const blocks = [];
      while (b[p] !== 0) { blocks.push(b.subarray(p + 1, p + 1 + b[p])); p += 1 + b[p]; }
      p++;
      frames++;
      if (gce) delays.push(gce.delay);
      if (gce && gce.trans) {
        transFrames++;
        const idx = lzwDecode(minCode, Buffer.concat(blocks), fw * fh);
        const cs = [0, fw - 1, (fh - 1) * fw, fh * fw - 1].map((i) => idx[i]);
        if (cs.every((v) => v === gce.ti)) cornerOk++;
      }
      gce = null;
    } else { console.log('  알 수 없는 블록', t); fail++; break; }
  }
  ok(W === 360 && H === 360, `크기 360x360`);
  ok(frames >= 2 && frames <= 24, `프레임 수 ${frames} (≤24)`);
  ok(loop, '무한 반복 (NETSCAPE2.0)');
  ok(transFrames === frames, `투명 인덱스 사용 프레임 ${transFrames}/${frames}`);
  ok(cornerOk === frames, `네 모서리 투명인 프레임 ${cornerOk}/${frames}`);
  ok(b.length < 500 * 1024, `용량 ${(b.length / 1024).toFixed(1)}KB (< 500KB)`);
  console.log(`      프레임 지연(1/100초): ${[...new Set(delays)].join(',')} · 한 바퀴 ${(delays.reduce((a, c) => a + c, 0) / 100).toFixed(2)}초`);
  ok(/AI/.test(comment), `AI 생성 표시(GIF 주석): "${comment}"`);
}

const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => !f.startsWith('t_')).sort() : [];
if (!files.length) { console.log(`검사할 파일이 없습니다: ${dir}`); process.exit(1); }
for (const f of files) {
  if (f.endsWith('.png')) checkPNG(path.join(dir, f));
  else if (f.endsWith('.gif')) checkGIF(path.join(dir, f));
}
console.log(`\n결과: ${fail ? `실패 ${fail}건` : '모두 통과'}`);
process.exit(fail ? 1 : 0);
