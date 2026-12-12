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
// 글자색: 진한 남색(기본) · 흰색 · 검정 · 빨강 · 분홍. 외곽선은 흰색 그대로 — 흰 글자만 흰 외곽선이면 안 보여서 남색 외곽선.
export const CAPTION_COLORS = [
  { id: 'navy', ko: '남색', hex: CAPTION_INK },
  { id: 'white', ko: '흰색', hex: '#ffffff', stroke: CAPTION_INK },
  { id: 'black', ko: '검정', hex: '#111111' },
  { id: 'red', ko: '빨강', hex: '#e0262f' },
  { id: 'pink', ko: '분홍', hex: '#ff4f9a' },
];
// 글자 크기: 보통 = 예전 크기 (360 기준 54px). 길면 가로 92% 안에 들게 줄인다.
export const CAPTION_SIZES = [{ id: 's', ko: '작게', k: 0.72 }, { id: 'm', ko: '보통', k: 1 }, { id: 'l', ko: '크게', k: 1.3 }];
// 글자 위치: 그림 크기에 대한 비율(0~1)로 글자 가운데. 처음 위치 = 위쪽 띠(높이 25%) 가운데 (예전과 같은 자리)
export const CAPTION_DEFAULT = { x: 0.5, y: 0.13, size: 'm', color: 'navy' };
const CAP_FONT = (px) => `400 ${px}px Jua, Pretendard, system-ui, sans-serif`;
const cleanCaption = (t) => String(t || '').replace(/\s+/g, ' ').trim();
export async function ensureCaptionFont(texts) {
  const s = texts.map(cleanCaption).join('') || '가';
  if (!document.fonts) return;
  await Promise.all([document.fonts.load('400 40px Jua', s), document.fonts.load('500 40px Pretendard', s)]).catch(() => {});
}
/** 글자 크기: 크기 배율 × (360 기준 54px), 가로 92% 를 넘으면 줄인다 (최소 360 기준 25px) */
function captionSize(ctx, W, text, k = 1) {
  let px = Math.round(W * 0.15 * k);
  const min = Math.round(W * 0.07);
  ctx.font = CAP_FONT(px);
  const w = ctx.measureText(text).width + px * 0.22;
  if (w > W * 0.92) px = Math.max(min, Math.floor(px * (W * 0.92) / w));
  return px;
}
/**
 * 글자가 차지할 자리: 글자 가운데를 (x, y) 비율에 두되 외곽선까지 그림 밖으로 나가지 않게 막는다.
 * @returns {{px, cx, cy, x, y, w, h, top, bottom, lw}} cx·cy 픽셀, x·y 막은 뒤 비율, w·h 외곽선 포함 크기
 */
export function captionLayout(ctx, W, H, text, st = {}) {
  const t = cleanCaption(text);
  const o = { ...CAPTION_DEFAULT, ...st };
  const k = (CAPTION_SIZES.find((z) => z.id === o.size) || CAPTION_SIZES[1]).k;
  ctx.save();
  const px = captionSize(ctx, W, t, k);
  ctx.font = CAP_FONT(px);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const m = ctx.measureText(t);
  ctx.restore();
  const lw = Math.max(4, px * 0.22);
  const pad = lw / 2 + Math.max(3, W * 0.012); // 외곽선 + 가장자리 여유 (메신저가 모서리를 둥글게 잘라도 남게)
  const halfW = Math.max(m.actualBoundingBoxLeft || 0, m.actualBoundingBoxRight || 0, m.width / 2) + pad;
  const up = (m.actualBoundingBoxAscent || px * 0.5) + pad, down = (m.actualBoundingBoxDescent || px * 0.3) + pad;
  const clamp = (v, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
  const cx = clamp(Number(o.x) * W, halfW, W - halfW);
  const cy = clamp(Number(o.y) * H, up, H - down);
  return { px, cx, cy, x: cx / W, y: cy / H, w: halfW * 2, h: up + down, top: cy - up, bottom: cy + down, lw };
}
/**
 * 글자를 피해 캐릭터 자리 잡기. 원래는 캐릭터를 늘 아래(발밑)에 두고 글자는 위쪽 띠에 두었는데, 사용자가 글자를 아래로 옮기면
 * 굵은 흰 외곽선 글자가 캐릭터 팔·몸 가장자리를 덮어 «캐릭터가 잘려 보이는» 문제가 있었다 (docs/screens/custom-*-10d-caption-moved.png).
 * 글자 가운데가 아래 절반이면 캐릭터를 위(top)에 붙이고, 어느 쪽이든 글자와 겹치지 않을 만큼 줄인다(최소 min — 더 줄이진 않고 겹치게 둔다).
 * 글자가 기본 위치(위쪽 띠)면 예전과 같은 자리·크기.
 * @param L captionLayout 결과 (픽셀) · o: { fit, foot, top, min, gap } 픽셀
 * @returns {{ fit:number, below:boolean }} fit: 경계 상자를 맞출 크기 · below: 글자가 아래라 캐릭터를 위에 붙임
 */
export function capAvoid(L, H, o) {
  if (!L) return { fit: o.fit, below: false };
  const below = (L.top + L.bottom) / 2 >= H / 2;
  const room = below ? L.top - o.gap - o.top : o.foot - L.bottom - o.gap;
  return { fit: Math.max(o.min, Math.min(o.fit, room)), below };
}
/** 글자를 그린다 (흰 외곽선 + 고른 색). st: { x, y, size, color } — 없으면 위쪽 띠 가운데 남색. 그려진 글자 높이(px)를 돌려준다 */
export function drawCaption(ctx, W, H, text, st = {}) {
  const t = cleanCaption(text);
  if (!t) return 0;
  const L = captionLayout(ctx, W, H, t, st);
  const col = CAPTION_COLORS.find((c) => c.id === (st.color || CAPTION_DEFAULT.color)) || CAPTION_COLORS[0];
  ctx.save();
  ctx.font = CAP_FONT(L.px);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  ctx.lineWidth = L.lw;
  ctx.strokeStyle = col.stroke || '#ffffff';
  ctx.strokeText(t, L.cx, L.cy);
  ctx.fillStyle = col.hex;
  ctx.fillText(t, L.cx, L.cy);
  const m = ctx.measureText(t);
  ctx.restore();
  return Math.round((m.actualBoundingBoxAscent || L.px * 0.8) + (m.actualBoundingBoxDescent || 0));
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
const TOP_Y = 30;     // 글자가 아래쪽일 때 캐릭터 머리 위치 (통통 22px · 두 장 번갈아 25px 튀어도 안 잘리게)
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
  const capSt = opt.captionStyles || []; // 그림마다 글자 위치·크기·색 (10단계 편집)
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
  // 그림마다 글자를 피한 자리 (composeStill 과 같은 규칙, 360 기준: 기본 236 안·발밑 340, 글자가 아래면 위 30px 에 — 통통 튀어도 안 잘리게)
  const avoid = (k) => {
    if (!caps[k]) return { fit, below: false };
    return capAvoid(captionLayout(ctx, W, H, caps[k], capSt[k] || {}), H, { fit, foot: FOOT_Y, top: TOP_Y, min: 180, gap: 4 });
  };
  const push = (k = 0) => {
    if (caps[k]) capPx = Math.max(capPx, drawCaption(ctx, W, H, caps[k], capSt[k]));
    if (opt.badge) drawAiBadge(ctx, W, H);
    frames.push(ctx.getImageData(0, 0, W, H));
  };

  if (motion === 'swap') {
    // 예전 방식: 두 그림을 같은 배율·같은 발 위치로 번갈아, 통통 튀고 살짝 기울인다
    const per = 8;
    const hopRoom = H * 0.07;
    const places = imgs.map((_, k) => avoid(k));
    const scale = Math.min(...boxes.map((b, k) => { const t = withCap ? places[k].fit : (H - hopRoom) * 0.8; return Math.min(t / b.w, t / b.h); }));
    const mid = H / 2 + (Math.max(...boxes.map((b) => b.h)) * scale) / 2 + hopRoom / 2;
    for (let k = 0; k < imgs.length; k++) {
      const img = imgs[k], b = boxes[k];
      const baseline = !withCap ? mid : places[k].below ? TOP_Y + b.h * scale : FOOT_Y;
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
    const P = avoid(0);
    const s = Math.min(P.fit / b.w, P.fit / b.h);
    const h = b.h * s;
    const foot = P.below ? TOP_Y + h : FOOT_Y;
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
      ctx.translate(W / 2 + dx, foot + dy - pivotY);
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
 * 저장할 한 장 그리기: 글자가 있으면 캐릭터를 아래쪽(경계 상자를 가로세로 70% 안, 발밑 95%)에 다시 놓고 글자를 얹는다
 * (글자 위치·크기·색은 capStyle — 기본은 위쪽 띠 가운데). 글자가 없으면 원본 그대로. badge 는 실제 AI 모드에서만 켠다(app.js).
 * composeStill: 이미 불러온 그림으로 바로 그리기 (10단계 글자 옮기기 화면이 끌 때마다 다시 그린다. 글꼴은 미리 불러 둘 것)
 */
export function composeStill(ctx, img, box, { badge = false, caption = '', capStyle = null } = {}) {
  const W = ctx.canvas.width, H = ctx.canvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.imageSmoothingQuality = 'high';
  const cap = cleanCaption(caption);
  let capPx = 0, capBox = null, charBox = null;
  if (cap) {
    const b = box || alphaBBox(img);
    const L = captionLayout(ctx, W, H, cap, capStyle || {});
    // 기본: 가로세로 70% 안, 발밑 95%. 글자가 아래쪽이면 위 5% 에 붙인다. 글자와 안 겹치게 줄이되 50% 까지만.
    const P = capAvoid(L, H, { fit: W * 0.7, foot: H * 0.95, top: H * 0.05, min: W * 0.5, gap: H * 0.012 });
    const s = Math.min(P.fit / b.w, P.fit / b.h);
    const w = b.w * s, h = b.h * s, x = W / 2 - w / 2, y = P.below ? H * 0.05 : H * 0.95 - h;
    ctx.drawImage(img, b.x, b.y, b.w, b.h, x, y, w, h);
    capPx = drawCaption(ctx, W, H, cap, capStyle || {});
    capBox = [(L.cx - L.w / 2) / W, L.top / H, (L.cx + L.w / 2) / W, L.bottom / H]; // 글자 자리 (외곽선 포함, 비율)
    charBox = [x / W, y / H, (x + w) / W, (y + h) / H]; // 캐릭터 자리 (경계 상자, 비율)
  } else ctx.drawImage(img, 0, 0, W, H);
  if (badge) drawAiBadge(ctx, W, H);
  return { capPx, capBox, charBox };
}
export async function renderStill(src, { badge = false, caption = '', capStyle = null } = {}) {
  const img = await loadImage(src);
  const c = document.createElement('canvas');
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  const cap = cleanCaption(caption);
  if (cap) await ensureCaptionFont([cap]);
  const { capPx, capBox } = composeStill(c.getContext('2d'), img, null, { badge, caption: cap, capStyle });
  return { canvas: c, captionPx: capPx, capBox };
}

/** 원본 PNG(data URL) → (선택) 글자 + 보이는 배지 + 메타데이터 표시 PNG Blob */
export async function labeledPng(src, badge, caption = '', capStyle = null) {
  const { canvas: c, capBox } = await renderStill(src, { badge, caption, capStyle });
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const u8 = new Uint8Array(await blob.arrayBuffer());
  let out = addPngText(u8, 'Comment', 'AI-generated image (Korean: AI saengseong). Created with an AI emoticon maker.');
  // 글자 자리(비율 x0,y0,x1,y1) — tools/check-assets.js 가 «캐릭터 중심»을 잴 때 사용자가 옮긴 글자를 빼려고
  if (capBox) out = addPngText(out, 'Caption-Box', capBox.map((v) => v.toFixed(4)).join(','));
  return new Blob([out], { type: 'image/png' });
}
