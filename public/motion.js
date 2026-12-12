// 움직이는 이모티콘(GIF) 만들기 — 브라우저에서. 한 장을 코드로 움직이는 다섯 가지 + 두 장 번갈아 + 고개 갸웃(모핑 없음).
// 인코더: gifenc (MIT, vendor/gifenc.esm.js)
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

// ---------- 짧은 글자 얹기 (AI 가 아니라 코드로 그린다: 이미지 모델은 한글을 깨뜨린다) ----------
// 제목 글꼴 Jua(♥·… 는 Jua 에 없어 Pretendard 가 대신 그림), 흰 외곽선 + 진한 남색 글자, 캐릭터 위쪽 띠에.
// 글자가 있으면 캐릭터를 조금 줄이고 아래로 내려 띠와 겹치지 않게 한다 (캐릭터를 가리지 않음).
//   360 GIF: 띠 0~96px, 캐릭터는 236px 안·발밑 340px → 통통·까딱 움직여도 띠 아래
//   512 PNG: 같은 비율 (띠 0~0.24, 캐릭터 0.70 안·발밑 0.95)
export const CAPTION_INK = '#1d2045';
const CAP_FONT = (px) => `400 ${px}px Jua, Pretendard, system-ui, sans-serif`;
const cleanCaption = (t) => String(t || '').replace(/\s+/g, ' ').trim();
export async function ensureCaptionFont(texts) {
  const s = texts.map(cleanCaption).join('') || '가';
  if (!document.fonts) return;
  await Promise.all([document.fonts.load('400 40px Jua', s), document.fonts.load('500 40px Pretendard', s)]).catch(() => {});
}
/** 글자 크기: 띠 높이·가로 92% 안에서 가장 크게 (360 기준 최대 54px, 최소 36px) */
function captionSize(ctx, W, text) {
  let px = Math.round(W * 0.15);
  const min = Math.round(W * 0.1);
  ctx.font = CAP_FONT(px);
  const w = ctx.measureText(text).width + px * 0.22;
  if (w > W * 0.92) px = Math.max(min, Math.floor(px * (W * 0.92) / w));
  return px;
}
/** 띠(위쪽) 가운데에 글자를 그린다. 실제로 그려진 글자 높이(px)를 돌려준다 */
export function drawCaption(ctx, W, H, text) {
  const t = cleanCaption(text);
  if (!t) return 0;
  const band = H * 0.25;
  ctx.save();
  const px = captionSize(ctx, W, t);
  ctx.font = CAP_FONT(px);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  const y = band * 0.52;
  ctx.lineWidth = Math.max(4, px * 0.22);
  ctx.strokeStyle = '#ffffff';
  ctx.strokeText(t, W / 2, y);
  ctx.fillStyle = CAPTION_INK;
  ctx.fillText(t, W / 2, y);
  const m = ctx.measureText(t);
  ctx.restore();
  return Math.round((m.actualBoundingBoxAscent || px * 0.8) + (m.actualBoundingBoxDescent || 0));
}

// 움직임 고르기 (10단계 «글자를 넣을까요?» → 11단계 화면 «어떻게 움직일까요?»)
//   한 장으로 «몸 전체»를 코드로 움직이는 다섯 가지는 .ref/motion/motions.py 실험과 같은 수식 (16프레임, 70ms).
//   «머리만 잘라 돌리기»는 앞발·귀·수염이 잘려 실패해서 쓰지 않는다.
export const MOTIONS = [
  { id: 'kkadak', label: '까딱까딱', images: 1 },   // 발밑 축으로 좌우 짧게 꺾기
  { id: 'bounce', label: '통통', images: 1 },       // 위아래로 튀며 착지 때 살짝 눌림
  { id: 'sway', label: '흔들흔들', images: 1 },     // 발밑 축으로 부드럽게 좌우
  { id: 'heart', label: '두근두근', images: 1 },    // 가운데 기준 크기 맥박
  { id: 'shiver', label: '부들부들', images: 1 },   // 작은 떨림
  { id: 'swap', label: '두 장 번갈아', images: 2 }, // 표정 2장을 번갈아 + 통통·살짝 기울이기 (예전 방식)
  { id: 'tilt', label: '고개 갸웃', images: 2, ai: true }, // 기준(정면) + AI 갸웃 원화 1장 번갈아 — 실제 AI 모드만
];

const FIT = 270;      // 캐릭터 경계 상자를 이 크기 안에 맞춘다 (360 캔버스, 기울기·튀기·맥박 여유)
const FOOT_Y = 340;   // 발밑 기준선 (motions.py: 아래 여백 20px)
const N = 16;         // 한 장 움직임 프레임 수 (≤24)

/** 아래쪽 1/3 의 줄마다 가로 폭 평균과 가운데 (몸통 기준 맞추기용) */
function torso(img, b) {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const { data, width } = ctx.getImageData(0, 0, c.width, c.height);
  let sumW = 0, sumC = 0, rows = 0;
  for (let y = Math.round(b.y + b.h * 0.6); y < b.y + b.h; y++) {
    let x0 = -1, x1 = -1;
    for (let x = b.x; x < b.x + b.w; x++) if (data[(y * width + x) * 4 + 3] >= 16) { if (x0 < 0) x0 = x; x1 = x; }
    if (x0 >= 0) { sumW += x1 - x0 + 1; sumC += (x0 + x1) / 2; rows++; }
  }
  return rows ? { w: sumW / rows, cx: sumC / rows } : { w: b.w, cx: b.x + b.w / 2 };
}

/**
 * @param {string[]} srcs 한 장 움직임은 1장, «두 장 번갈아»·«고개 갸웃»은 2장 (갸웃: [정면 기준, 갸웃 원화])
 * @param {{motion:string, frameMs:number, badge:boolean}} opt
 */
export async function makeGif(srcs, opt) {
  const W = GIF_SIZE, H = GIF_SIZE;
  const motion = opt.motion || 'swap';
  // 글자: 그림마다 하나 (opt.captions[k]). «고개 갸웃»은 표정 그림이 아니라 기준 그림이라 글자를 넣지 않는다.
  const caps = motion === 'tilt' ? [] : (opt.captions || []).map(cleanCaption);
  const withCap = caps.some(Boolean);
  if (withCap) await ensureCaptionFont(caps);
  const fit = withCap ? 236 : FIT;
  const imgs = await Promise.all(srcs.map(loadImage));
  const boxes = imgs.map(alphaBBox);
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  const frames = [];
  let capPx = 0;
  const push = (k = 0) => {
    if (caps[k]) capPx = Math.max(capPx, drawCaption(ctx, W, H, caps[k]));
    if (opt.badge) drawAiBadge(ctx, W, H);
    frames.push(ctx.getImageData(0, 0, W, H));
  };

  if (motion === 'swap') {
    // 예전 방식: 두 그림을 같은 배율·같은 발 위치로 번갈아, 통통 튀고 살짝 기울인다
    const per = 8;
    const hopRoom = H * 0.07;
    const target = withCap ? fit : (H - hopRoom) * 0.8;
    const scale = Math.min(...boxes.map((b) => Math.min(target / b.w, target / b.h)));
    const baseline = withCap ? FOOT_Y : H / 2 + (Math.max(...boxes.map((b) => b.h)) * scale) / 2 + hopRoom / 2;
    for (let k = 0; k < imgs.length; k++) {
      const img = imgs[k], b = boxes[k];
      for (let f = 0; f < per; f++) {
        const t = f / per;
        const hop = Math.sin(Math.PI * t);
        const land = Math.max(0, 1 - t * 4);
        const sx = 1 + 0.05 * land, sy = 1 - 0.06 * land;
        const ang = (k === 0 ? -1 : 1) * (5 * Math.PI / 180) * Math.sin(Math.PI * t);
        ctx.clearRect(0, 0, W, H);
        ctx.save();
        ctx.translate(W / 2, baseline - hop * hopRoom);
        ctx.rotate(ang);
        ctx.scale(sx * scale, sy * scale);
        ctx.drawImage(img, b.x, b.y, b.w, b.h, -b.w / 2, -b.h, b.w, b.h);
        ctx.restore();
        push(k);
      }
    }
  } else if (motion === 'tilt') {
    // 고개 갸웃: 정면(기준) 1장 + AI 갸웃 1장. 발밑(경계 상자 아래)과 몸통 가운데(아래 1/3 의 가로 가운데)를 맞추고,
    // 크기는 몸통 폭으로 맞춘다(머리가 기울면 키가 줄고 물음표가 붙어 경계 상자로 맞추면 크기가 튄다).
    const [b0, b1] = boxes;
    const t0 = torso(imgs[0], b0), t1 = torso(imgs[1], b1);
    const s0 = Math.min(FIT / b0.w, FIT / b0.h);
    // 몸통 폭 비율(0.85~1.15) — 단, 캔버스 밖으로 넘치지 않게 위·좌우 여유로 한 번 더 줄인다
    const room = Math.min((FOOT_Y - 6) / b1.h, (W / 2 - 6) / Math.max(t1.cx - b1.x, b1.x + b1.w - t1.cx));
    const s1 = Math.min(room, s0 * Math.max(0.85, Math.min(1.15, t0.w / t1.w)));
    const place = [
      { img: imgs[0], s: s0, fx: t0.cx, fy: b0.y + b0.h },
      { img: imgs[1], s: s1, fx: t1.cx, fy: b1.y + b1.h },
    ];
    // 정면 4 · 갸웃 4 · 정면 4 · 갸웃 4 = 16프레임 → 까딱 두 번
    for (let f = 0; f < N; f++) {
      const p = place[Math.floor(f / 4) % 2];
      ctx.clearRect(0, 0, W, H);
      ctx.save();
      ctx.translate(W / 2, FOOT_Y);
      ctx.scale(p.s, p.s);
      ctx.drawImage(p.img, -p.fx, -p.fy);
      ctx.restore();
      push();
    }
  } else {
    // 한 장 움직임: 경계 상자를 FIT 안에 맞추고 발밑 가운데를 (W/2, FOOT_Y) 에 둔다
    const img = imgs[0], b = boxes[0];
    const s = Math.min(fit / b.w, fit / b.h);
    const h = b.h * s;
    const ease = (t) => Math.sin(t * 2 * Math.PI);
    const DEG = Math.PI / 180;
    for (let f = 0; f < N; f++) {
      const t = f / N;
      let ang = 0, dx = 0, dy = 0, sx = 1, sy = 1, pivotY = 0; // pivotY: 발밑에서 위로 (0 = 발밑, h/2 = 몸 가운데)
      if (motion === 'kkadak') {
        // 까딱까딱: 좌우로 짧게 끊어 꺾기 (motions.py 와 같은 식, 9°)
        ang = 9 * ((t * 4) % 2 < 1 ? 1 : -1) * Math.sqrt(Math.abs(Math.sin(t * 4 * Math.PI))) * DEG;
      } else if (motion === 'bounce') {
        const up = Math.abs(ease(t / 2));
        dy = -22 * up; sx = 1 + 0.06 * (1 - up); sy = 1 - 0.06 * (1 - up);
      } else if (motion === 'sway') {
        ang = 7 * ease(t) * DEG;
      } else if (motion === 'heart') {
        const k = 1 + 0.07 * Math.max(0, ease(t * 2)); sx = k; sy = k; pivotY = h / 2;
      } else if (motion === 'shiver') {
        dx = [-3, 3, -2, 2][f % 4]; dy = [1, -1, 0, 1][f % 4];
      }
      ctx.clearRect(0, 0, W, H);
      ctx.save();
      ctx.translate(W / 2 + dx, FOOT_Y + dy - pivotY);
      ctx.rotate(ang);
      ctx.scale(sx * s, sy * s);
      // 기준점(발밑 가운데 또는 몸 가운데)이 원점에 오도록
      ctx.drawImage(img, b.x, b.y, b.w, b.h, -b.w / 2, -b.h + pivotY / s, b.w, b.h);
      ctx.restore();
      push();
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
  return { blob: new Blob([bytes], { type: 'image/gif' }), bytes, frames: frames.length, width: W, height: H, transparentIndex, motion, captionPx: capPx };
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

/**
 * 저장할 한 장 그리기: 글자가 있으면 캐릭터를 아래쪽(경계 상자를 가로세로 70% 안, 발밑 95%)에 다시 놓고 위쪽 띠에 글자.
 * 글자가 없으면 원본 그대로. badge 는 실제 AI 모드에서만 켠다(app.js).
 */
export async function renderStill(src, { badge = false, caption = '' } = {}) {
  const img = await loadImage(src);
  const c = document.createElement('canvas');
  const W = (c.width = img.naturalWidth), H = (c.height = img.naturalHeight);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  const cap = cleanCaption(caption);
  let capPx = 0;
  if (cap) {
    await ensureCaptionFont([cap]);
    const b = alphaBBox(img);
    const s = Math.min((W * 0.7) / b.w, (H * 0.7) / b.h);
    ctx.drawImage(img, b.x, b.y, b.w, b.h, W / 2 - (b.w * s) / 2, H * 0.95 - b.h * s, b.w * s, b.h * s);
    capPx = drawCaption(ctx, W, H, cap);
  } else ctx.drawImage(img, 0, 0);
  if (badge) drawAiBadge(ctx, W, H);
  return { canvas: c, captionPx: capPx };
}

/** 원본 PNG(data URL) → (선택) 글자 + 보이는 배지 + 메타데이터 표시 PNG Blob */
export async function labeledPng(src, badge, caption = '') {
  const { canvas: c } = await renderStill(src, { badge, caption });
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const u8 = new Uint8Array(await blob.arrayBuffer());
  const out = addPngText(u8, 'Comment', 'AI-generated image (Korean: AI saengseong). Created with an AI emoticon maker.');
  return new Blob([out], { type: 'image/png' });
}
