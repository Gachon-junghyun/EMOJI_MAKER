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

module.exports = { encodePNG, decodePNG, readText, crc32 };
