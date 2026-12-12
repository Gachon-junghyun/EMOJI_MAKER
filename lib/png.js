// 의존성 없는 PNG 인코더/디코더 (RGBA 8bit). Node 내장 zlib만 쓴다.
'use strict';
const zlib = require('zlib');

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

/** rgba: Uint8Array(w*h*4). text: { key: value } → tEXt 청크(latin1 키, 값은 UTF-8 → base64 로 안전하게) */
function encodePNG(w, h, rgba, text = {}) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  }
  const parts = [SIG, chunk('IHDR', ihdr)];
  for (const [k, v] of Object.entries(text)) {
    parts.push(chunk('tEXt', Buffer.concat([Buffer.from(k, 'latin1'), Buffer.from([0]), Buffer.from(String(v), 'latin1')])));
  }
  parts.push(chunk('IDAT', zlib.deflateSync(raw, { level: 9 })));
  parts.push(chunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(parts);
}

function readChunks(buf) {
  if (!buf.subarray(0, 8).equals(SIG)) throw new Error('PNG 아님');
  const out = [];
  let p = 8;
  while (p + 8 <= buf.length) {
    const len = buf.readUInt32BE(p);
    const type = buf.toString('latin1', p + 4, p + 8);
    out.push({ type, data: buf.subarray(p + 8, p + 8 + len) });
    p += 12 + len;
    if (type === 'IEND') break;
  }
  return out;
}

function readText(buf) {
  const text = {};
  for (const c of readChunks(buf)) {
    if (c.type !== 'tEXt') continue;
    const z = c.data.indexOf(0);
    text[c.data.toString('latin1', 0, z)] = c.data.toString('latin1', z + 1);
  }
  return text;
}

/** 8bit RGBA / RGB 비인터레이스 PNG 만 디코드 (검증 도구용) */
function decodePNG(buf) {
  const chunks = readChunks(buf);
  const ih = chunks.find((c) => c.type === 'IHDR').data;
  const w = ih.readUInt32BE(0), h = ih.readUInt32BE(4), depth = ih[8], ctype = ih[9], interlace = ih[12];
  if (depth !== 8 || interlace !== 0 || (ctype !== 6 && ctype !== 2)) {
    return { w, h, colorType: ctype, depth, rgba: null };
  }
  const bpp = ctype === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(chunks.filter((c) => c.type === 'IDAT').map((c) => c.data)));
  const stride = w * bpp;
  const cur = Buffer.alloc(stride), prev = Buffer.alloc(stride);
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
      let v = line[x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      cur[x] = v & 0xff;
    }
    for (let x = 0; x < w; x++) {
      rgba[(y * w + x) * 4] = cur[x * bpp];
      rgba[(y * w + x) * 4 + 1] = cur[x * bpp + 1];
      rgba[(y * w + x) * 4 + 2] = cur[x * bpp + 2];
      rgba[(y * w + x) * 4 + 3] = bpp === 4 ? cur[x * bpp + 3] : 255;
    }
    cur.copy(prev);
  }
  return { w, h, colorType: ctype, depth, rgba };
}

/**
 * 결과 PNG 를 size×size 이하로 줄인다 (서버가 돌려주기 전에, 폰에서 받기 가볍게).
 *  - 정사각형 그대로 비율 유지, 넓이 평균(박스 필터)으로 줄인다. 알파를 곱해서 평균 → 투명 가장자리에 검은 테가 안 생긴다.
 *  - 줄인 뒤 알파 3 미만(불투명도 1% 남짓, 눈에 안 보임)은 0 으로. 실제 AI 원본에 흩어진 알파 2 점들이
 *    평균되며 알파 1 로 번져 «투명 아님»으로 세어지는 것을 막는다(모서리 검사·GIF 투명 인덱스).
 *  - tEXt 청크(AI 생성 표시, 데모 사양 등)는 그대로 옮긴다.
 *  - 그 밖의 청크는 버린다. Gemini 원본의 C2PA 출처 정보(caBX, 15~41KB)도 여기서 빠진다 — 픽셀이 바뀌면
 *    C2PA 의 해시 결합이 깨지므로 옮겨도 «검증 실패» 매니페스트가 될 뿐이다. AI 표시는 tEXt·배지·파일 이름으로 남는다.
 *  - 이미 size 이하이거나 못 읽는 형식(팔레트·16bit·인터레이스)이면 원본을 그대로 돌려준다.
 */
function resizePNG(buf, size = 512) {
  let d;
  try { d = decodePNG(buf); } catch (_) { return buf; }
  if (!d.rgba || (d.w <= size && d.h <= size)) return buf;
  const sc = size / Math.max(d.w, d.h);
  const W = Math.max(1, Math.round(d.w * sc)), H = Math.max(1, Math.round(d.h * sc));
  const src = d.rgba, sw = d.w, sh = d.h;
  const out = new Uint8Array(W * H * 4);
  const fx = sw / W, fy = sh / H;
  for (let oy = 0; oy < H; oy++) {
    const y0 = oy * fy, y1 = y0 + fy;
    for (let ox = 0; ox < W; ox++) {
      const x0 = ox * fx, x1 = x0 + fx;
      let r = 0, g = 0, b = 0, a = 0, wsum = 0;
      for (let y = Math.floor(y0); y < Math.min(sh, Math.ceil(y1)); y++) {
        const wy = Math.min(y + 1, y1) - Math.max(y, y0);
        for (let x = Math.floor(x0); x < Math.min(sw, Math.ceil(x1)); x++) {
          const wgt = wy * (Math.min(x + 1, x1) - Math.max(x, x0));
          const i = (y * sw + x) * 4, al = src[i + 3] * wgt;
          r += src[i] * al; g += src[i + 1] * al; b += src[i + 2] * al; a += al; wsum += wgt;
        }
      }
      const o = (oy * W + ox) * 4;
      const A = Math.round(a / wsum);
      if (A >= 3) { out[o] = Math.round(r / a); out[o + 1] = Math.round(g / a); out[o + 2] = Math.round(b / a); out[o + 3] = A; }
    }
  }
  return encodePNG(W, H, out, readText(buf));
}

module.exports = { encodePNG, decodePNG, readText, resizePNG, crc32 };
