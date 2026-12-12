// 데모 모드용: 코드로 그리는 간단한 이모티콘 캐릭터 (SDF 래스터라이저, 안티앨리어싱, 투명 배경)
'use strict';

const S = 512; // 캔버스 크기

// ---------- 작은 래스터라이저 ----------
class Canvas {
  constructor(size) {
    this.w = this.h = size;
    this.px = new Float32Array(size * size * 4); // 비프리멀티플라이 RGBA 0..1
    this.rot = 0; this.pivot = [size / 2, size / 2]; this.dy = 0;
  }
  // 전체 그림에 기울기(rot, 라디안)와 세로 이동(dy)을 준다
  setTransform(rot, pivot, dy = 0) { this.rot = rot; this.pivot = pivot; this.dy = dy; }
  _local(x, y) {
    y -= this.dy;
    if (!this.rot) return [x, y];
    const [px, py] = this.pivot, c = Math.cos(-this.rot), s = Math.sin(-this.rot);
    const dx = x - px, dy = y - py;
    return [px + dx * c - dy * s, py + dx * s + dy * c];
  }
  /** sdf(x,y) < 0 이 안쪽. bbox=[x0,y0,x1,y1] (로컬 좌표). color=[r,g,b] 0..255, alpha 0..1 */
  fill(sdf, bbox, color, alpha = 1) {
    let [x0, y0, x1, y1] = bbox;
    if (this.rot || this.dy) { x0 = 0; y0 = 0; x1 = this.w; y1 = this.h; }
    x0 = Math.max(0, Math.floor(x0 - 2)); y0 = Math.max(0, Math.floor(y0 - 2));
    x1 = Math.min(this.w, Math.ceil(x1 + 2)); y1 = Math.min(this.h, Math.ceil(y1 + 2));
    const r = color[0] / 255, g = color[1] / 255, b = color[2] / 255;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const [lx, ly] = this._local(x + 0.5, y + 0.5);
        const d = sdf(lx, ly);
        if (d >= 0.5) continue;
        const cov = Math.min(1, 0.5 - d) * alpha;
        const i = (y * this.w + x) * 4, p = this.px;
        const da = p[i + 3], oa = cov + da * (1 - cov);
        p[i] = (r * cov + p[i] * da * (1 - cov)) / oa;
        p[i + 1] = (g * cov + p[i + 1] * da * (1 - cov)) / oa;
        p[i + 2] = (b * cov + p[i + 2] * da * (1 - cov)) / oa;
        p[i + 3] = oa;
      }
    }
  }
  toRGBA() {
    const out = new Uint8Array(this.px.length);
    for (let i = 0; i < out.length; i++) out[i] = Math.round(Math.max(0, Math.min(1, this.px[i])) * 255);
    // 완전 투명 픽셀은 RGB 도 0 으로 (깨끗한 투명)
    for (let i = 0; i < out.length; i += 4) if (out[i + 3] === 0) out[i] = out[i + 1] = out[i + 2] = 0;
    return out;
  }
}

// ---------- SDF 도형 ----------
const len = (x, y) => Math.hypot(x, y);
const sdCircle = (cx, cy, r) => (x, y) => len(x - cx, y - cy) - r;
function sdEllipse(cx, cy, rx, ry, ang = 0) {
  const c = Math.cos(-ang), s = Math.sin(-ang);
  return (x, y) => {
    const dx = x - cx, dy = y - cy;
    const ux = dx * c - dy * s, uy = dx * s + dy * c;
    const k = len(ux / rx, uy / ry);
    if (k < 1e-6) return -Math.min(rx, ry);
    // 기울기로 나눈 근사 거리 → 납작한 타원에서도 외곽선 두께가 고르다
    const g = len(ux / (rx * rx), uy / (ry * ry)) / k;
    return (k - 1) / g;
  };
}
function sdSegment(ax, ay, bx, by, r) {
  return (x, y) => {
    const pax = x - ax, pay = y - ay, bax = bx - ax, bay = by - ay;
    const h = Math.max(0, Math.min(1, (pax * bax + pay * bay) / (bax * bax + bay * bay || 1)));
    return len(pax - bax * h, pay - bay * h) - r;
  };
}
// 원호 선: 중심(cx,cy), 반지름 R, 각도 a0..a1 (라디안, 화면좌표: y 아래로), 두께 w
function sdArc(cx, cy, R, a0, a1, w) {
  const e0 = [cx + R * Math.cos(a0), cy + R * Math.sin(a0)], e1 = [cx + R * Math.cos(a1), cy + R * Math.sin(a1)];
  return (x, y) => {
    let a = Math.atan2(y - cy, x - cx);
    while (a < a0) a += Math.PI * 2;
    if (a <= a1) return Math.abs(len(x - cx, y - cy) - R) - w / 2;
    return Math.min(len(x - e0[0], y - e0[1]), len(x - e1[0], y - e1[1])) - w / 2;
  };
}
function sdPolygon(pts) {
  return (x, y) => {
    let d = (x - pts[0][0]) ** 2 + (y - pts[0][1]) ** 2, s = 1;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i++) {
      const ex = pts[j][0] - pts[i][0], ey = pts[j][1] - pts[i][1];
      const wx = x - pts[i][0], wy = y - pts[i][1];
      const h = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey)));
      const bx = wx - ex * h, by = wy - ey * h;
      d = Math.min(d, bx * bx + by * by);
      const c1 = y >= pts[i][1], c2 = y < pts[j][1], c3 = ex * wy > ey * wx;
      if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
    }
    return s * Math.sqrt(d);
  };
}
const union = (...f) => (x, y) => { let m = Infinity; for (const g of f) m = Math.min(m, g(x, y)); return m; };
const grow = (f, r) => (x, y) => f(x, y) - r;
function sdHeart(cx, cy, s) {
  return union(sdCircle(cx - s * 0.5, cy - s * 0.2, s * 0.55), sdCircle(cx + s * 0.5, cy - s * 0.2, s * 0.55),
    sdPolygon([[cx - s * 1.02, cy], [cx + s * 1.02, cy], [cx, cy + s * 1.15]]));
}
function sdDrop(cx, cy, s) {
  return union(sdCircle(cx, cy, s), sdPolygon([[cx - s * 0.92, cy - s * 0.35], [cx + s * 0.92, cy - s * 0.35], [cx, cy - s * 2.1]]));
}

// ---------- 캐릭터 사양 (글 → 사양) ----------
const COLORS = {
  pink: [255, 182, 203], blue: [150, 200, 255], yellow: [255, 226, 120], green: [168, 222, 160],
  purple: [205, 180, 250], orange: [255, 190, 130], white: [250, 250, 246], brown: [205, 160, 120],
  gray: [200, 204, 212], mint: [160, 232, 214], black: [90, 92, 104],
};
const COLOR_WORDS = [
  [/분홍|핑크|pink/i, 'pink'], [/하늘|파랑|파란|blue|푸른/i, 'blue'], [/노랑|노란|yellow|레몬|병아리/i, 'yellow'],
  [/초록|녹색|연두|green/i, 'green'], [/보라|purple|라벤더/i, 'purple'], [/주황|오렌지|orange|귤/i, 'orange'],
  [/하양|하얀|흰|white/i, 'white'], [/갈색|브라운|brown|초코|커피/i, 'brown'], [/회색|그레이|gray|grey/i, 'gray'],
  [/민트|mint/i, 'mint'], [/검정|검은|까만|black/i, 'black'],
];
const SPECIES_WORDS = [
  [/고양이|냥|cat/i, 'cat'], [/곰|bear/i, 'bear'], [/토끼|bunny|rabbit/i, 'bunny'],
  [/병아리|새(?!싹)|chick|bird|오리/i, 'chick'], [/강아지|개|멍|puppy|dog/i, 'puppy'],
  [/말랑|젤리|슬라임|blob|jelly/i, 'blob'],
];
const ACC_WORDS = [[/리본|ribbon|bow/i, 'ribbon'], [/모자|hat|cap/i, 'hat'], [/새싹|잎|leaf|sprout/i, 'leaf'], [/안경|glasses/i, 'glasses']];
const SPECIES = ['cat', 'bear', 'bunny', 'chick', 'puppy', 'blob'];
const ACCESSORIES = ['hat', 'ribbon', 'leaf', 'glasses'];
/** 사양의 장식 목록 (옛 사양은 accessory 하나만 있다) */
function accList(spec) {
  if (Array.isArray(spec.accessories)) return spec.accessories.filter((a) => ACCESSORIES.includes(a));
  return spec.accessory && spec.accessory !== 'none' ? [spec.accessory] : [];
}

function hash(str) {
  let h = 2166136261;
  for (const ch of str) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function pickWord(table, text) {
  // 마지막에 나온 단어를 우선 (고칠 때 "파란색 말고 노란색" 같은 경우는 간단히 첫 매치)
  for (const [re, v] of table) if (re.test(text)) return v;
  return null;
}

function specFromPrompt(taste, situation) {
  const text = `${taste} ${situation || ''}`;
  const h = hash(text);
  const colorKeys = Object.keys(COLORS);
  const speciesKeys = ['cat', 'bear', 'bunny', 'chick', 'puppy', 'blob'];
  return {
    v: 1,
    color: pickWord(COLOR_WORDS, text) || colorKeys[h % 9],
    species: pickWord(SPECIES_WORDS, text) || speciesKeys[(h >>> 8) % speciesKeys.length],
    accessory: pickWord(ACC_WORDS, text) || ['none', 'ribbon', 'leaf', 'none'][(h >>> 16) % 4],
    eyeScale: 1,
    cheeks: true,
    bodyW: 1,
  };
}

/**
 * 설문 답(구조화된 선택)을 사양에 그대로 반영한다 — 글에서 낱말을 찾는 것보다 정확하다.
 *   choices = { species?: 'cat'|…|null, color?: 'pink'|…|'#rrggbb'|null, accessories?: ['hat',…] }
 * 반영한 항목을 한국어로 돌려준다.
 */
function applyChoices(spec, choices) {
  const s = { ...spec };
  const applied = [];
  if (!choices || typeof choices !== 'object') return { spec: s, applied };
  if (SPECIES.includes(choices.species)) { s.species = choices.species; applied.push(`종류 ${ko(s.species)}`); }
  const c = choices.color;
  if (typeof c === 'string' && COLORS[c]) { s.color = c; delete s.rgb; applied.push(`색 ${ko(c)}`); }
  else if (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)) {
    let rgb = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    const luma = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
    if (luma < 110) rgb = mix(rgb, [255, 255, 255], Math.min(0.6, (110 - luma) / 145)); // 얼굴 선이 보이게
    s.rgb = rgb; applied.push(`색 ${c.toLowerCase()}${luma < 110 ? ' (어두워서 조금 밝게)' : ''}`);
  }
  if (Array.isArray(choices.accessories)) {
    s.accessories = [...new Set(choices.accessories.filter((a) => ACCESSORIES.includes(a)))];
    s.accessory = s.accessories[0] || 'none';
    applied.push(s.accessories.length ? `장식 ${s.accessories.map(ko).join('·')}` : '장식 없음');
  }
  return { spec: s, applied };
}

/** 한 줄 수정 → 사양 변경. 반영 못한 경우 applied=false */
const KO = { pink: '분홍', blue: '하늘색', yellow: '노랑', green: '초록', purple: '보라', orange: '주황', white: '하양', brown: '갈색', gray: '회색', mint: '민트', black: '검정',
  cat: '고양이', bear: '곰', bunny: '토끼', chick: '병아리', puppy: '강아지', blob: '말랑이', ribbon: '리본', hat: '모자', leaf: '새싹', glasses: '안경' };
const ko = (k) => KO[k] || k;

function reviseSpec(spec, revision) {
  const s = { ...spec };
  const t = revision;
  const changes = [];
  if (/눈/.test(t) && /(크|키워|big|larger)/i.test(t)) { s.eyeScale = Math.min(2, s.eyeScale * 1.35); changes.push('눈 크게'); }
  else if (/눈/.test(t) && /(작|줄|small)/i.test(t)) { s.eyeScale = Math.max(0.5, s.eyeScale * 0.75); changes.push('눈 작게'); }
  if (/(통통|뚱뚱|넓|wide|chubby)/i.test(t)) { s.bodyW = Math.min(1.25, s.bodyW * 1.12); changes.push('몸 통통하게'); }
  if (/(날씬|홀쭉|slim)/i.test(t)) { s.bodyW = Math.max(0.8, s.bodyW * 0.9); changes.push('몸 날씬하게'); }
  if (/볼/.test(t) && /(빼|없|지워|remove)/i.test(t)) { s.cheeks = false; changes.push('볼터치 제거'); }
  else if (/볼/.test(t)) { s.cheeks = true; changes.push('볼터치'); }
  const c = pickWord(COLOR_WORDS, t); if (c && /(색|컬러|color|으로|로)/i.test(t)) { s.color = c; delete s.rgb; changes.push(`색 → ${ko(c)}`); }
  const sp = pickWord(SPECIES_WORDS, t); if (sp) { s.species = sp; changes.push(`종류 → ${ko(sp)}`); }
  if (/(액세서리|장식|리본|모자|새싹|잎|안경)/.test(t) && /(빼|없|지워|remove)/i.test(t)) {
    // «안경 빼 줘»처럼 하나를 말하면 그것만, «장식 다 빼»면 전부
    const one = pickWord(ACC_WORDS, t);
    s.accessories = one ? accList(s).filter((a) => a !== one) : [];
    s.accessory = s.accessories[0] || 'none';
    changes.push(one ? `${ko(one)} 빼기` : '장식 제거');
  } else {
    const a = pickWord(ACC_WORDS, t);
    if (a) { s.accessories = [...new Set([...accList(s), a])]; s.accessory = s.accessories[0]; changes.push(`장식 + ${ko(a)}`); }
  }
  return { spec: s, changes };
}

// ---------- 그림 레퍼런스 (데모 모드) ----------
// 사용자가 그린/올린 그림(RGBA)에서 «주된 색»과 «윤곽 비율»을 읽는다. AI 가 아니라 단순 통계다.
//   배경 = 알파 < 128 이거나 거의 흰색(세 채널 모두 ≥ 225). 나머지가 «그림».
//   주된 색: 4bit 양자화 히스토그램. 채도가 낮은 색(검은 선·회색)은 가중치를 0.15 로 낮춰
//            «검은 선으로 윤곽만 그리고 색칠한» 그림에서 선 색이 아니라 칠한 색이 뽑히게 한다.
//   비율: 그림 픽셀의 경계 상자 가로/세로, 그리고 상자 안을 얼마나 채웠는지(채움률).
function rgbSat(r, g, b) { const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx ? (mx - mn) / mx : 0; }
const hex = (c) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');

function analyzeReference(rgba, w, h) {
  const bins = new Map();
  let n = 0, x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, r = rgba[i], g = rgba[i + 1], b = rgba[i + 2], a = rgba[i + 3];
    if (a < 128 || (r >= 225 && g >= 225 && b >= 225)) continue;
    n++;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const wt = rgbSat(r, g, b) >= 0.2 && Math.max(r, g, b) >= 60 ? 1 : 0.15;
    bins.set(key, (bins.get(key) || 0) + wt);
  }
  if (n < Math.max(30, w * h * 0.0005)) return null; // 거의 빈 그림
  // 이웃 칸까지 합쳐 점수를 매긴다 (안티앨리어싱·JPEG 얼룩으로 한 색이 여러 칸에 흩어지는 것 보정)
  let bestKey = -1, bestScore = -1;
  for (const key of bins.keys()) {
    let s = 0;
    const R = key >> 8, G = (key >> 4) & 15, B = key & 15;
    for (let dr = -1; dr <= 1; dr++) for (let dg = -1; dg <= 1; dg++) for (let db = -1; db <= 1; db++) {
      const nb = bins.get(((R + dr) << 8) | ((G + dg) << 4) | (B + db));
      if (nb !== undefined && R + dr >= 0 && G + dg >= 0 && B + db >= 0 && R + dr < 16 && G + dg < 16 && B + db < 16) s += nb;
    }
    if (s > bestScore) { bestScore = s; bestKey = key; }
  }
  // 이긴 칸과 이웃 칸 안에서 가장 많이 나온 «정확한» 색 (평균을 내면 가장자리 안티앨리어싱 때문에 색이 옅어진다)
  const BR = bestKey >> 8, BG = (bestKey >> 4) & 15, BB_ = bestKey & 15;
  const exact = new Map();
  let nn = 0, sr = 0, sg = 0, sb = 0;
  for (let i = 0; i < w * h * 4; i += 4) {
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    if (rgba[i + 3] < 128 || (r >= 225 && g >= 225 && b >= 225)) continue;
    if (Math.abs((r >> 4) - BR) > 1 || Math.abs((g >> 4) - BG) > 1 || Math.abs((b >> 4) - BB_) > 1) continue;
    const k = (r << 16) | (g << 8) | b;
    exact.set(k, (exact.get(k) || 0) + 1);
    nn++; sr += r; sg += g; sb += b;
  }
  let top = 0, topN = 0;
  for (const [k, c] of exact) if (c > topN) { topN = c; top = k; }
  // 한 색이 이웃 칸 전체의 1/4 이상이면(그림판·단색 칠) 그 색, 아니면(사진·JPEG 얼룩) 평균
  const color = topN >= nn * 0.25 ? [top >> 16, (top >> 8) & 255, top & 255] : [sr / nn, sg / nn, sb / nn].map(Math.round);
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  return {
    color,
    colored: rgbSat(...color) >= 0.2,
    aspect: bw / bh,                 // 가로/세로
    fill: n / (bw * bh),             // 경계 상자 채움률 (꽉 찬 원 ≈ 0.785, 선만 그린 그림은 낮음)
    extent: Math.max(bw / w, bh / h), // 화면 대비 윤곽 크기
    pixels: n,
  };
}

/** 분석 결과를 캐릭터 사양에 반영. 반영한 항목을 돌려준다. */
function applyReference(spec, ref) {
  const s = { ...spec };
  const applied = [];
  if (!ref) return { spec: s, applied };
  // 색: 그대로 쓰되, 너무 어두우면 얼굴 선(진한 색)이 안 보이므로 밝기만 끌어올린다
  let c = ref.color.slice();
  const luma = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  if (luma < 110) c = mix(c, [255, 255, 255], Math.min(0.6, (110 - luma) / 145));
  s.rgb = c;
  applied.push(`색 ${hex(c)}${luma < 110 ? ' (어두워서 조금 밝게)' : ''}`);
  // 비율: 가로/세로 비율 + 채움률 → 몸 가로 배율 (0.85 길쭉 ~ 1.2 통통)
  const score = Math.log(ref.aspect) + (ref.fill > 0.6 ? 0.06 : 0);
  s.bodyW = Math.round(Math.max(0.85, Math.min(1.2, 1 + score * 0.9)) * 100) / 100;
  const shape = s.bodyW >= 1.06 ? '통통' : s.bodyW <= 0.94 ? '길쭉' : '보통';
  applied.push(`비율 ${shape} (그림 가로/세로 ${ref.aspect.toFixed(2)} → 몸 가로 ×${s.bodyW})`);
  s.ref = { color: hex(ref.color), aspect: Math.round(ref.aspect * 100) / 100 };
  return { spec: s, applied };
}

// ---------- 표정·포즈 ----------
const EXPR = {
  neutral: { eyes: 'dot', mouth: 'smile', arms: 'down', tilt: 0, squash: 1, extras: [] },
  joy: { eyes: 'happy', mouth: 'open', arms: 'up', tilt: 0, squash: 1.03, extras: ['sparkle'] },
  sad: { eyes: 'sad', mouth: 'frown', arms: 'droop', tilt: 0, squash: 0.95, extras: ['tear'] },
  surprise: { eyes: 'round', mouth: 'o', arms: 'out', tilt: 0, squash: 1.04, extras: ['bang'] },
  angry: { eyes: 'angry', mouth: 'grit', arms: 'fists', tilt: 0, squash: 0.98, extras: ['anger'], tint: [255, 120, 110] },
  love: { eyes: 'heart', mouth: 'smile', arms: 'hug', tilt: -0.06, squash: 1, extras: ['hearts'] },
  sleepy: { eyes: 'closed', mouth: 'small', arms: 'down', tilt: 0.12, squash: 0.97, extras: ['zzz'] },
  thanks: { eyes: 'happy', mouth: 'smile', arms: 'hug', tilt: 0.1, squash: 0.97, extras: ['sparkle'] },
  ok: { eyes: 'wink', mouth: 'open', arms: 'thumb', tilt: -0.05, squash: 1, extras: ['sparkle'] },
};

const INK = [62, 48, 58];
const shade = (c, k) => c.map((v) => Math.max(0, Math.min(255, Math.round(v * k))));
const mix = (a, b, t) => a.map((v, i) => Math.round(v * (1 - t) + b[i] * t));

function drawCharacter(spec, exprId = 'neutral') {
  const e = EXPR[exprId] || EXPR.neutral;
  const cv = new Canvas(S);
  const OW = 7; // 외곽선 두께
  // spec.rgb: 그림 레퍼런스에서 뽑은 색 (있으면 글에서 고른 색보다 우선)
  let body = (Array.isArray(spec.rgb) && spec.rgb.length === 3 ? spec.rgb : null) || COLORS[spec.color] || COLORS.pink;
  if (e.tint) body = mix(body, e.tint, 0.18);
  const dark = shade(body, 0.8);

  const cx = 256, cy = 276; // 귀~발 전체가 세로 가운데에 오도록
  const rx = 138 * spec.bodyW, ry = 122 * e.squash;
  cv.setTransform(e.tilt, [cx, cy + ry], 0);

  // 귀 / 머리 장식 (몸 뒤)
  const ears = [];
  if (spec.species === 'cat') {
    ears.push(sdPolygon([[cx - 120, cy - 60], [cx - 104, cy - 170], [cx - 40, cy - 112]]));
    ears.push(sdPolygon([[cx + 120, cy - 60], [cx + 104, cy - 170], [cx + 40, cy - 112]]));
  } else if (spec.species === 'bear') {
    ears.push(sdCircle(cx - 92, cy - 98, 38), sdCircle(cx + 92, cy - 98, 38));
  } else if (spec.species === 'bunny') {
    ears.push(sdEllipse(cx - 50, cy - 165, 26, 72, -0.15), sdEllipse(cx + 50, cy - 165, 26, 72, 0.15));
  } else if (spec.species === 'puppy') {
    ears.push(sdEllipse(cx - 122, cy - 30, 34, 66, 0.35), sdEllipse(cx + 122, cy - 30, 34, 66, -0.35));
  } else if (spec.species === 'chick') {
    ears.push(sdEllipse(cx - 8, cy - 128, 12, 30, -0.4), sdEllipse(cx + 12, cy - 130, 10, 26, 0.45));
  }

  // 팔
  const arms = [];
  const ar = 22;
  const A = {
    down: [[cx - rx + 18, cy + 20, cx - rx - 8, cy + 70], [cx + rx - 18, cy + 20, cx + rx + 8, cy + 70]],
    droop: [[cx - rx + 22, cy + 30, cx - rx + 4, cy + 90], [cx + rx - 22, cy + 30, cx + rx - 4, cy + 90]],
    up: [[cx - rx + 20, cy - 10, cx - rx - 26, cy - 92], [cx + rx - 20, cy - 10, cx + rx + 26, cy - 92]],
    out: [[cx - rx + 20, cy + 10, cx - rx - 58, cy - 20], [cx + rx - 20, cy + 10, cx + rx + 58, cy - 20]],
    fists: [[cx - rx + 18, cy + 30, cx - rx - 16, cy + 60], [cx + rx - 18, cy + 30, cx + rx + 16, cy + 60]],
    hug: [[cx - rx + 16, cy + 30, cx - 40, cy + 70], [cx + rx - 16, cy + 30, cx + 40, cy + 70]],
    thumb: [[cx - rx + 18, cy + 20, cx - rx - 8, cy + 70], [cx + rx - 20, cy + 20, cx + rx + 40, cy - 30]],
  }[e.arms];
  for (const [ax, ay, bx, by] of A) arms.push(sdSegment(ax, ay, bx, by, ar));

  const bodyF = sdEllipse(cx, cy, rx, ry);
  const feet = [sdEllipse(cx - 58, cy + ry - 6, 40, 24), sdEllipse(cx + 58, cy + ry - 6, 40, 24)];
  const BB = [8, 8, 504, 504]; // 통통한 몸 + 벌린 팔이 잘리지 않게 넉넉히

  // 1) 외곽선(뒤): 귀+몸+발+팔 전체 실루엣을 키워서 진하게
  const behindArms = e.arms === 'hug' ? [] : arms;
  cv.fill(grow(union(bodyF, ...feet, ...ears, ...behindArms), OW), BB, INK);
  // 2) 채우기
  for (const f of ears) cv.fill(f, BB, body);
  if (spec.species === 'cat') {
    cv.fill(sdPolygon([[cx - 106, cy - 80], [cx - 100, cy - 140], [cx - 64, cy - 110]]), BB, [255, 160, 180]);
    cv.fill(sdPolygon([[cx + 106, cy - 80], [cx + 100, cy - 140], [cx + 64, cy - 110]]), BB, [255, 160, 180]);
  } else if (spec.species === 'bear') {
    cv.fill(sdCircle(cx - 92, cy - 98, 18), BB, dark); cv.fill(sdCircle(cx + 92, cy - 98, 18), BB, dark);
  } else if (spec.species === 'bunny') {
    cv.fill(sdEllipse(cx - 50, cy - 160, 11, 50, -0.15), BB, [255, 170, 190]);
    cv.fill(sdEllipse(cx + 50, cy - 160, 11, 50, 0.15), BB, [255, 170, 190]);
  } else if (spec.species === 'puppy') {
    for (const f of ears) cv.fill(f, BB, dark);
  }
  for (const f of feet) cv.fill(f, BB, dark);
  for (const f of behindArms) cv.fill(f, BB, body);
  cv.fill(bodyF, BB, body);
  // 배 하이라이트
  cv.fill(sdEllipse(cx, cy + 46, rx * 0.55, ry * 0.42), BB, mix(body, [255, 255, 255], 0.45));
  // 안는 팔(몸 앞)
  if (e.arms === 'hug') for (const f of arms) { cv.fill(grow(f, OW), BB, INK); cv.fill(f, BB, body); }
  // 엄지
  if (e.arms === 'thumb') { const t = sdSegment(cx + rx + 40, cy - 30, cx + rx + 44, cy - 62, 10); cv.fill(grow(t, OW), BB, INK); cv.fill(t, BB, body); cv.fill(sdSegment(cx + rx - 20, cy + 20, cx + rx + 40, cy - 30, ar), BB, body); }

  // 부리(병아리)
  const ey = cy - 18, ex = 54, es = 12 * spec.eyeScale;
  if (spec.species === 'chick') {
    const beak = sdPolygon([[cx - 18, ey + 34], [cx + 18, ey + 34], [cx, ey + 54]]);
    cv.fill(grow(beak, 3), BB, INK); cv.fill(beak, BB, [255, 150, 60]);
  }
  if (spec.species === 'puppy' || spec.species === 'bear') {
    cv.fill(sdEllipse(cx, ey + 34, 16, 11), BB, INK);
  }

  // 눈
  const eye = (sx) => {
    const x = cx + sx * ex;
    switch (e.eyes) {
      case 'happy': cv.fill(sdArc(x, ey + es * 0.6, es * 1.3, Math.PI * 1.1, Math.PI * 1.9, 7), BB, INK); break;
      case 'sad':
        cv.fill(sdCircle(x, ey + 4, es * 0.85), BB, INK);
        cv.fill(sdSegment(x - sx * 22, ey - 34, x + sx * 14, ey - 24, 4), BB, INK); break;
      case 'round':
        cv.fill(sdCircle(x, ey, es * 1.9), BB, INK); cv.fill(sdCircle(x, ey, es * 1.9 - 5), BB, [255, 255, 255]);
        cv.fill(sdCircle(x, ey + 2, es * 0.9), BB, INK); break;
      case 'angry':
        cv.fill(sdCircle(x, ey + 6, es * 0.95), BB, INK);
        cv.fill(sdSegment(x + sx * 26, ey - 36, x - sx * 14, ey - 18, 6), BB, INK); break;
      case 'heart': cv.fill(sdHeart(x, ey - 4, es * 1.35), BB, [235, 60, 90]); break;
      case 'closed': cv.fill(sdSegment(x - es * 1.3, ey + 4, x + es * 1.3, ey + 4, 3.5), BB, INK); break;
      case 'wink':
        if (sx < 0) { cv.fill(sdCircle(x, ey, es), BB, INK); cv.fill(sdCircle(x + es * 0.35, ey - es * 0.35, es * 0.33), BB, [255, 255, 255]); }
        else cv.fill(sdArc(x, ey + es * 0.6, es * 1.3, Math.PI * 1.1, Math.PI * 1.9, 7), BB, INK);
        break;
      default:
        cv.fill(sdCircle(x, ey, es), BB, INK);
        cv.fill(sdCircle(x + es * 0.35, ey - es * 0.35, es * 0.33), BB, [255, 255, 255]);
    }
  };
  eye(-1); eye(1);

  // 볼
  if (spec.cheeks || e.eyes === 'heart') {
    const ck = e.eyes === 'heart' ? [255, 120, 150] : [255, 150, 170];
    cv.fill(sdEllipse(cx - ex - 30, ey + 34, 20, 11), BB, ck, 0.75);
    cv.fill(sdEllipse(cx + ex + 30, ey + 34, 20, 11), BB, ck, 0.75);
  }

  // 입
  const my = ey + (spec.species === 'chick' ? 70 : 52);
  switch (e.mouth) {
    case 'open': {
      const m = (x, y) => Math.max(sdEllipse(cx, my - 4, 28, 26)(x, y), my - 4 - y);
      cv.fill(grow(m, 3), BB, INK); cv.fill(m, BB, [200, 70, 90]);
      cv.fill((x, y) => Math.max(sdEllipse(cx, my + 16, 15, 9)(x, y), -m(x, y) - 0.5), BB, [255, 140, 150]);
      break;
    }
    case 'frown': cv.fill(sdArc(cx, my + 22, 20, Math.PI * 1.15, Math.PI * 1.85, 6), BB, INK); break;
    case 'o': cv.fill(sdEllipse(cx, my + 4, 13, 17), BB, INK); cv.fill(sdEllipse(cx, my + 7, 7, 9), BB, [200, 70, 90]); break;
    case 'grit': {
      const m = (x, y) => Math.max(Math.abs(x - cx) - 26, Math.abs(y - my) - 11);
      cv.fill(grow(m, 4), BB, INK); cv.fill(m, BB, [255, 255, 255]);
      cv.fill(sdSegment(cx - 26, my, cx + 26, my, 1.6), BB, INK);
      break;
    }
    case 'small': cv.fill(sdArc(cx, my - 6, 8, Math.PI * 0.2, Math.PI * 0.8, 5), BB, INK); break;
    default:
      if (spec.species === 'cat') { cv.fill(sdArc(cx - 11, my - 8, 11, 0.1, Math.PI * 0.95, 5), BB, INK); cv.fill(sdArc(cx + 11, my - 8, 11, 0.05, Math.PI * 0.9, 5), BB, INK); }
      else cv.fill(sdArc(cx, my - 14, 20, Math.PI * 0.2, Math.PI * 0.8, 6), BB, INK);
  }

  // 머리 장식 (여러 개 가능: 모자 → 새싹은 모자 위로 → 리본은 맨 앞 → 안경은 눈 위)
  const acc = accList(spec);
  if (acc.includes('hat')) {
    const hx = cx - 20, hy = cy - ry + 6;
    const hat = union(sdEllipse(hx, hy, 70, 16), sdEllipse(hx, hy - 30, 46, 36));
    cv.fill(grow(hat, 5), BB, INK); cv.fill(hat, BB, [120, 140, 230]);
    cv.fill(sdEllipse(hx, hy - 8, 47, 7), BB, [255, 220, 120]);
  }
  if (acc.includes('leaf')) {
    const lx = acc.includes('hat') ? cx - 20 : cx, ly = acc.includes('hat') ? cy - ry - 58 : cy - ry - 4;
    const st = sdSegment(lx, ly + 6, lx, ly - 22, 4);
    const lf = union(sdEllipse(lx - 20, ly - 30, 22, 11, -0.5), sdEllipse(lx + 20, ly - 30, 22, 11, 0.5));
    cv.fill(grow(union(st, lf), 5), BB, INK); cv.fill(st, BB, [90, 160, 80]); cv.fill(lf, BB, [120, 200, 100]);
  }
  if (acc.includes('ribbon')) {
    const bx = cx + 70, by = cy - ry + 18;
    const rb = union(sdPolygon([[bx, by], [bx - 38, by - 24], [bx - 38, by + 24]]), sdPolygon([[bx, by], [bx + 38, by - 24], [bx + 38, by + 24]]), sdCircle(bx, by, 10));
    cv.fill(grow(rb, 5), BB, INK); cv.fill(rb, BB, [240, 80, 110]);
  }
  if (acc.includes('glasses')) {
    const ring = (x) => (px, py) => Math.abs(sdCircle(x, ey, 31)(px, py)) - 3.5;
    cv.fill(union(ring(cx - ex), ring(cx + ex), sdSegment(cx - ex + 31, ey - 2, cx + ex - 31, ey - 2, 3.5)), BB, INK);
  }

  // 효과 (기울기와 무관하게)
  cv.setTransform(0, [0, 0], 0);
  const has = (k) => e.extras.includes(k);
  if (has('tear')) { const d = sdDrop(cx - ex - 6, ey + 46, 11); cv.fill(grow(d, 3), BB, [70, 120, 190]); cv.fill(d, BB, [150, 210, 255]); }
  if (has('bang')) {
    const b1 = sdSegment(cx + 175, cy - 170, cx + 168, cy - 112, 9), b2 = sdCircle(cx + 165, cy - 88, 10);
    cv.fill(b1, BB, [240, 70, 70]); cv.fill(b2, BB, [240, 70, 70]);
  }
  if (has('anger')) {
    const ax = cx + 128, ay = cy - 130;
    for (const [a0, a1] of [[0, 1], [1, 2], [2, 3], [3, 4]]) {
      const ang = (a0 + 0.5) * Math.PI / 2;
      cv.fill(sdArc(ax + Math.cos(ang) * 28, ay + Math.sin(ang) * 28, 16, ang + Math.PI * 0.55, ang + Math.PI * 1.45, 7), BB, [230, 50, 60]);
    }
  }
  if (has('hearts')) for (const [x, y, s] of [[cx - 170, cy - 150, 18], [cx + 165, cy - 175, 22], [cx + 190, cy - 100, 13]]) cv.fill(sdHeart(x, y, s), BB, [240, 80, 120]);
  if (has('zzz')) for (const [x, y, s] of [[cx + 150, cy - 140, 18], [cx + 190, cy - 190, 13]]) {
    cv.fill(union(sdSegment(x - s, y - s, x + s, y - s, 3.5), sdSegment(x + s, y - s, x - s, y + s, 3.5), sdSegment(x - s, y + s, x + s, y + s, 3.5)), BB, [110, 120, 200]);
  }
  if (has('sparkle')) for (const [x, y, s] of [[cx - 175, cy - 140, 16], [cx + 180, cy - 150, 12]]) {
    cv.fill(sdPolygon([[x, y - s * 1.6], [x + s * 0.4, y - s * 0.4], [x + s * 1.6, y], [x + s * 0.4, y + s * 0.4], [x, y + s * 1.6], [x - s * 0.4, y + s * 0.4], [x - s * 1.6, y], [x - s * 0.4, y - s * 0.4]]), BB, [255, 200, 60]);
  }
  return { w: S, h: S, rgba: cv.toRGBA() };
}

module.exports = { drawCharacter, specFromPrompt, reviseSpec, applyChoices, analyzeReference, applyReference, EXPR, SPECIES, ACCESSORIES, COLORS };
