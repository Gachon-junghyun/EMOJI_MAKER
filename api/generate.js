// 서버 함수 하나: /api/generate
//   GET  → 지금 모드(데모/실제 AI) 알려 주기
//   POST → { action: "base" | "revise" | "pose", ... } → { mode, images: [{ id, label, dataUrl }], note? }
//          base 는 reference(선택): 사용자가 그린/올린 그림 PNG data URL (디코드 후 2MB 이하, 넘으면 400)
//               styleHint(선택): 설문 답을 영어 지시로 바꾼 것 · choices(선택): { species, color, accessories } (데모가 그림에 반영)
// 로컬은 server.js 가, 배포 시에는 Vercel 같은 곳이 이 파일을 (req, res) 함수로 그대로 부른다.
'use strict';
const { getProvider } = require('../lib/providers');
const { EMOTIONS } = require('../lib/prompts');
const { SPECIES, ACCESSORIES, COLORS } = require('../lib/demo-draw');

const MAX_BODY = 12 * 1024 * 1024;
const MAX_TASTE = 300, MAX_SITUATION = 200, MAX_REVISION = 120, MAX_STYLE_HINT = 600;
const MAX_REFERENCE = 2 * 1024 * 1024; // 그림 레퍼런스 상한 (브라우저에서 최대 1024px PNG 로 줄여 보낸다)

// 실제 AI 모드 비용 보호: IP 당 시간당 호출 수 제한 (메모리 기반, 서버리스에서는 인스턴스별 근사치)
const LIMIT_PER_HOUR = Number(process.env.RATE_LIMIT_PER_HOUR || 40);
const hits = new Map();
function allow(ip, cost) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 3600e3);
  if (arr.length + cost > LIMIT_PER_HOUR) { hits.set(ip, arr); return false; }
  for (let i = 0; i < cost; i++) arr.push(now);
  hits.set(ip, arr);
  return true;
}

function send(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj));
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body; // Vercel 이 미리 파싱한 경우
  if (typeof req.body === 'string') return JSON.parse(req.body);
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) throw Object.assign(new Error('요청이 너무 큽니다'), { status: 413 });
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

function pngFromDataUrl(s) {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(s || ''));
  if (!m) throw Object.assign(new Error('기준 그림(PNG)이 필요합니다'), { status: 400 });
  const buf = Buffer.from(m[1], 'base64');
  if (buf.length > 8 * 1024 * 1024) throw Object.assign(new Error('기준 그림이 너무 큽니다'), { status: 413 });
  return buf;
}
/** 그림 레퍼런스: PNG data URL 만 받는다 (브라우저가 PNG·JPG 를 정사각형 PNG 로 바꿔 보냄). 없으면 null. */
function referenceFromDataUrl(s) {
  if (s == null || s === '') return null;
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(s));
  if (!m) throw Object.assign(new Error('그림 레퍼런스는 PNG 여야 합니다'), { status: 400 });
  if (m[1].length * 3 / 4 > MAX_REFERENCE + 3) throw Object.assign(new Error('그림 레퍼런스가 너무 큽니다 (2MB 이하)'), { status: 400 });
  const buf = Buffer.from(m[1], 'base64');
  if (buf.length > MAX_REFERENCE) throw Object.assign(new Error('그림 레퍼런스가 너무 큽니다 (2MB 이하)'), { status: 400 });
  if (buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47) throw Object.assign(new Error('그림 레퍼런스를 읽을 수 없습니다'), { status: 400 });
  return { png: buf };
}
/** 설문 선택값: 정해진 값만 통과시킨다 (나머지는 버림) */
function cleanChoices(c) {
  if (!c || typeof c !== 'object') return null;
  const color = typeof c.color === 'string' && (COLORS[c.color] || /^#[0-9a-f]{6}$/i.test(c.color)) ? c.color : null;
  return {
    species: SPECIES.includes(c.species) ? c.species : null,
    color,
    accessories: Array.isArray(c.accessories) ? c.accessories.filter((a) => ACCESSORIES.includes(a)).slice(0, 4) : undefined,
  };
}
const toDataUrl = (png) => `data:image/png;base64,${png.toString('base64')}`;
const clean = (s, max) => String(s || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);

module.exports = async function handler(req, res) {
  const provider = getProvider();
  const mode = { id: provider.id, label: provider.label, model: provider.model, demo: provider.id === 'demo' };

  if (req.method === 'GET') {
    return send(res, 200, { mode, emotions: Object.entries(EMOTIONS).map(([id, e]) => ({ id, label: e.ko })) });
  }
  if (req.method !== 'POST') return send(res, 405, { error: 'POST 만 됩니다' });

  try {
    const body = await readBody(req);
    const action = body.action;
    const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'local').split(',')[0].trim();

    if (action === 'base') {
      const taste = clean(body.taste, MAX_TASTE), situation = clean(body.situation, MAX_SITUATION);
      const reference = referenceFromDataUrl(body.reference);
      // 그림을 넣었으면 글은 비어 있어도 된다
      if (taste.length < 2 && !reference) return send(res, 400, { error: '캐릭터 취향을 한 줄 이상 적거나 그림을 넣어 주세요' });
      if (!mode.demo && !allow(ip, 1)) return send(res, 429, { error: '잠시 후 다시 시도해 주세요 (시간당 호출 한도)' });
      const styleHint = clean(body.styleHint, MAX_STYLE_HINT), choices = cleanChoices(body.choices);
      const r = await provider.createBase({ taste, situation, reference, styleHint, choices });
      return send(res, 200, { mode, images: [{ id: 'base', label: '기준 캐릭터', dataUrl: toDataUrl(r.png) }], note: r.note, applied: r.applied, reference: r.reference });
    }

    if (action === 'revise') {
      const revision = clean(body.revision, MAX_REVISION);
      if (revision.length < 2) return send(res, 400, { error: '고칠 점을 한 줄로 적어 주세요' });
      const basePng = pngFromDataUrl(body.baseImage);
      if (!mode.demo && !allow(ip, 1)) return send(res, 429, { error: '잠시 후 다시 시도해 주세요 (시간당 호출 한도)' });
      const r = await provider.revise({ basePng, revision });
      return send(res, 200, { mode, images: [{ id: 'base', label: '기준 캐릭터', dataUrl: toDataUrl(r.png) }], note: r.note });
    }

    if (action === 'pose') {
      const basePng = pngFromDataUrl(body.baseImage);
      const list = (Array.isArray(body.emotions) ? body.emotions : []).slice(0, 3).map((e) => clean(e, 40)).filter(Boolean);
      if (!list.length) return send(res, 400, { error: '감정·포즈를 골라 주세요' });
      if (!mode.demo && !allow(ip, list.length)) return send(res, 429, { error: '잠시 후 다시 시도해 주세요 (시간당 호출 한도)' });
      // 세 장 모두 "같은 기준 그림"을 참조로 넣어 병렬 생성 → 서로 닮게
      const results = await Promise.allSettled(list.map((emotion) =>
        provider.pose({ basePng, emotion: EMOTIONS[emotion] ? emotion : 'custom', customText: emotion })));
      const images = results.map((r, i) => {
        const id = list[i];
        const label = EMOTIONS[id] ? EMOTIONS[id].ko : id;
        return r.status === 'fulfilled'
          ? { id, label, dataUrl: toDataUrl(r.value.png) }
          : { id, label, error: r.reason.message };
      });
      return send(res, 200, { mode, images });
    }

    return send(res, 400, { error: 'action 은 base | revise | pose 중 하나' });
  } catch (err) {
    const status = err.status && err.status >= 400 && err.status < 600 ? (err.status >= 500 ? 502 : err.status) : 500;
    console.error('[generate]', err.message);
    return send(res, status, { error: err instanceof SyntaxError ? 'JSON 형식이 잘못됐습니다' : err.message });
  }
};
