// 움직이는 이모티콘(GIF) 만들기 — 브라우저에서. 두 포즈를 "번갈아" 보여 주고(모핑 없음)
// 통통 튀기·살짝 기울이기만 얹는다. 인코더: gifenc (MIT, vendor/gifenc.esm.js)
import { GIFEncoder, quantize, applyPalette } from './vendor/gifenc.esm.js';

export const GIF_SIZE = 360;

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('이미지를 불러오지 못했어요'));
    img.src = src;
  });
}

/** 알파 >= 16 인 픽셀의 경계 상자 (모델이 남기는 희미한 점 무시) */
export function alphaBBox(img) {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (data[(y * width + x) * 4 + 3] >= 16) {
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) return { x: 0, y: 0, w: width, h: height };
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** "AI 생성" 작은 표시를 오른쪽 아래에 그린다 */
export function drawAiBadge(ctx, W, H) {
  const s = Math.max(10, Math.round(W * 0.034));
  ctx.save();
  ctx.font = `700 ${s}px system-ui, "Malgun Gothic", sans-serif`;
  const text = 'AI 생성';
  const tw = ctx.measureText(text).width;
  const pad = Math.round(s * 0.35), bw = tw + pad * 2, bh = s + pad * 1.2;
  const x = W - bw - Math.round(W * 0.015), y = H - bh - Math.round(H * 0.015);
  ctx.fillStyle = 'rgba(40,40,48,0.78)';
  if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(x, y, bw, bh, bh / 2); ctx.fill(); } else ctx.fillRect(x, y, bw, bh);
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + pad, y + bh / 2 + 1);
  ctx.restore();
}

/**
 * @param {string[]} srcs 키프레임 2장 (data URL)
 * @param {{bounce:boolean, tilt:boolean, frameMs:number, framesPerKey:number, badge:boolean}} opt
 * @returns {Promise<{blob: Blob, bytes: Uint8Array, frames: number, width: number, height: number, previewFrames: ImageData[]}>}
 */
export async function makeGif(srcs, opt) {
  const W = GIF_SIZE, H = GIF_SIZE;
  const per = Math.max(2, Math.min(12, opt.framesPerKey || 8)); // 2장 × per ≤ 24 프레임
  const imgs = await Promise.all(srcs.map(loadImage));
  const boxes = imgs.map(alphaBBox);
  const hopRoom = opt.bounce ? H * 0.07 : 0;
  // 두 장을 같은 배율로 (크기가 튀지 않게), 캐릭터가 캔버스의 ~80% 를 차지
  const target = (H - hopRoom) * 0.8;
  const scale = Math.min(...boxes.map((b) => Math.min(target / b.w, target / b.h)));
  const baseline = H / 2 + (Math.max(...boxes.map((b) => b.h)) * scale) / 2 + hopRoom / 2; // 발 위치

  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';

  const frames = [];
  for (let k = 0; k < imgs.length; k++) {
    const img = imgs[k], b = boxes[k];
    for (let f = 0; f < per; f++) {
      const t = f / per; // 0..1
      const hop = opt.bounce ? Math.sin(Math.PI * t) : 0; // 떴다가 내려옴
      const land = opt.bounce ? Math.max(0, 1 - t * 4) : 0; // 키프레임 시작에 살짝 찌그러짐
      const sx = 1 + 0.05 * land, sy = 1 - 0.06 * land;
      const ang = opt.tilt ? (k === 0 ? -1 : 1) * (5 * Math.PI / 180) * Math.sin(Math.PI * t) : 0;
      ctx.clearRect(0, 0, W, H);
      ctx.save();
      ctx.translate(W / 2, baseline - hop * hopRoom);
      ctx.rotate(ang);
      ctx.scale(sx * scale, sy * scale);
      // 경계 상자 아래-가운데를 기준점에 맞춘다
      ctx.drawImage(img, b.x, b.y, b.w, b.h, -b.w / 2, -b.h, b.w, b.h);
      ctx.restore();
      if (opt.badge) drawAiBadge(ctx, W, H);
      frames.push(ctx.getImageData(0, 0, W, H));
    }
  }

  // 모든 프레임 공용 팔레트 (깜빡임·용량 줄이기). 1bit 알파 → 투명 인덱스 1개
  const all = new Uint8ClampedArray(frames.length * W * H * 4);
  frames.forEach((fr, i) => all.set(fr.data, i * W * H * 4));
  const palette = quantize(all, 256, { format: 'rgba4444', oneBitAlpha: true });
  const transparentIndex = palette.findIndex((p) => p[3] === 0);

  const gif = GIFEncoder();
  frames.forEach((fr, i) => {
    const index = applyPalette(fr.data, palette, 'rgba4444');
    gif.writeFrame(index, W, H, {
      palette: i === 0 ? palette : undefined,
      delay: opt.frameMs || 70,
      repeat: 0,
      transparent: transparentIndex >= 0,
      transparentIndex: Math.max(0, transparentIndex),
      dispose: 2, // 다음 프레임 전에 지움 (투명 배경 잔상 방지)
    });
  });
  gif.finish();
  const bytes = addGifComment(gif.bytes(), 'AI-generated image (AI 생성 이미지)');
  return { blob: new Blob([bytes], { type: 'image/gif' }), bytes, frames: frames.length, width: W, height: H, transparentIndex };
}

/** GIF 끝(0x3B) 앞에 Comment Extension 을 넣는다 */
function addGifComment(bytes, text) {
  const data = new TextEncoder().encode(text).slice(0, 255);
  const ext = new Uint8Array(3 + data.length + 1);
  ext[0] = 0x21; ext[1] = 0xfe; ext[2] = data.length; ext.set(data, 3); ext[3 + data.length] = 0;
  const out = new Uint8Array(bytes.length + ext.length);
  out.set(bytes.subarray(0, bytes.length - 1), 0);
  out.set(ext, bytes.length - 1);
  out[out.length - 1] = 0x3b;
  return out;
}

// ---------- PNG 에 "AI 생성" 표시 넣어 내려받기 ----------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

/** PNG 바이트의 IEND 앞에 tEXt 청크 추가 */
function addPngText(u8, key, value) {
  const kv = new TextEncoder().encode(`${key}\0${value}`); // 키/값 모두 ASCII 로 쓴다
  const chunk = new Uint8Array(12 + kv.length);
  const dv = new DataView(chunk.buffer);
  dv.setUint32(0, kv.length);
  chunk.set([0x74, 0x45, 0x58, 0x74], 4); // "tEXt"
  chunk.set(kv, 8);
  dv.setUint32(8 + kv.length, crc32(chunk.subarray(4, 8 + kv.length)));
  const iend = u8.length - 12;
  const out = new Uint8Array(u8.length + chunk.length);
  out.set(u8.subarray(0, iend), 0); out.set(chunk, iend); out.set(u8.subarray(iend), iend + chunk.length);
  return out;
}

/** 원본 PNG(data URL) → (선택) 보이는 배지 + 메타데이터 표시 PNG Blob */
export async function labeledPng(src, badge) {
  const img = await loadImage(src);
  const c = document.createElement('canvas');
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0);
  if (badge) drawAiBadge(ctx, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const u8 = new Uint8Array(await blob.arrayBuffer());
  const out = addPngText(u8, 'Comment', 'AI-generated image (Korean: AI saengseong). Created with an AI emoticon maker.');
  return new Blob([out], { type: 'image/png' });
}
