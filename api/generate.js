// 서버 함수 하나: /api/generate
//   GET  → 지금 모드(데모/실제 AI) 알려 주기
//   POST → { action: "base" | "revise" | "pose" | "tilt", ... } → { mode, images: [{ id, label, dataUrl }], note? }
//          base 는 reference(선택): 사용자가 그린/올린 그림 PNG data URL (디코드 후 2MB 이하, 넘으면 400)
//               styleHint(선택): 설문 답을 영어 지시로 바꾼 것 · choices(선택): { species, color, accessories } (데모가 그림에 반영)
//          모든 action 에 styleExtra(선택, 80자)·useText(선택, 60자): 사용자가 직접 적은 그림체 요청·쓰는 곳 (넘으면 400)
//          모든 action 에 style(선택): public/styles.json 의 id (예: "s12_real"). 모르는 id 는 버린다(예전 프롬프트 그대로).
//          say: baseImage + text(20자) + emotion(선택) → 그 글을 «말하는» 표정·몸짓 1장 (하루 한도 1장)
//          tilt: baseImage 를 레퍼런스로 «고개 갸웃» 1장 (실제 AI 만, 하루 한도 1장으로 셈)
//          partner: baseImage(내 캐릭터) + partnerHint(영어 한 줄) + choices({ species?, color? }) → 짝꿍 기준 1장 (1장으로 셈)
// 로컬은 server.js 가, 배포 시에는 Vercel 같은 곳이 이 파일을 (req, res) 함수로 그대로 부른다.
'use strict';
const { getProvider } = require('../lib/providers');
const { resizePNG } = require('../lib/png');
const { EMOTIONS, styleById, withUserText } = require('../lib/prompts');
const { SPECIES, ACCESSORIES, COLORS } = require('../lib/demo-draw');

const MAX_BODY = 12 * 1024 * 1024;
const MAX_TASTE = 300, MAX_SITUATION = 200, MAX_REVISION = 120, MAX_STYLE_HINT = 600, MAX_PARTNER_HINT = 300;
// 사용자가 직접 적는 한 줄 (브라우저 public/survey.js 와 같은 상한). 줄바꿈을 뺀 뒤 넘으면 400 — 잘라서 보내지 않는다.
const MAX_USE_TEXT = 60, MAX_STYLE_EXTRA = 80;
const MAX_SAY = 20; // «이 말에 맞게 표정 다시 그리기»의 글 (화면 글 칸은 8자, 넉넉히)
const MAX_REFERENCE = 2 * 1024 * 1024; // 그림 레퍼런스 상한 (브라우저에서 최대 1024px PNG 로 줄여 보낸다)

// 실제 AI 모드 비용 보호: 하루(한국 시간 자정 기준) 이미지 생성 장 수 제한.
//   IP 하나당 RATE_LIMIT_PER_IP_DAY(기본 15), 서버 전체 RATE_LIMIT_GLOBAL_DAY(기본 200).
//   base·revise·tilt 는 1장, pose 는 고른 표정 수만큼 센다. 공급자 호출이 실패한 장은 돌려준다(과금되지 않으므로).
//   메모리 카운터라 서버를 다시 켜면 0 이 되고, 서버리스에서는 인스턴스마다 따로 센다 (README «비용 보호» 참고).
//   RATE_LIMIT_DEMO=1 이면 데모 모드에서도 센다 (화면 시험용).
const LIMIT_IP = Number(process.env.RATE_LIMIT_PER_IP_DAY || 15);
const LIMIT_ALL = Number(process.env.RATE_LIMIT_GLOBAL_DAY || 200);
const LIMIT_IN_DEMO = process.env.RATE_LIMIT_DEMO === '1';
const quota = { day: '', all: 0, ip: new Map() };
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); // KST 날짜
function take(ip, n) {
  const d = today();
  if (quota.day !== d) { quota.day = d; quota.all = 0; quota.ip.clear(); }
  const mine = quota.ip.get(ip) || 0;
  if (mine + n > LIMIT_IP) return 'ip';
  if (quota.all + n > LIMIT_ALL) return 'global';
  quota.ip.set(ip, mine + n); quota.all += n;
  return null;
}
function giveBack(ip, n) {
  if (n <= 0) return;
  quota.ip.set(ip, Math.max(0, (quota.ip.get(ip) || 0) - n)); quota.all = Math.max(0, quota.all - n);
}
const LIMIT_MSG = '오늘은 여기까지 만들 수 있어요';
function limited(res, which) {
  // 다음 한국 시간 자정까지 남은 초
  const now = Date.now() + 9 * 3600e3, next = Math.ceil(now / 86400e3) * 86400e3;
  res.setHeader('Retry-After', String(Math.max(60, Math.round((next - now) / 1000))));
  return send(res, 429, { error: LIMIT_MSG, limit: which });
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
// 결과 그림은 512×512 로 줄여 돌려준다 (실제 AI 1024px PNG 가 장당 1.4~1.7MB 라 폰에서 느림). 투명·tEXt 유지.
const OUT_SIZE = 512;
const toDataUrl = (png) => `data:image/png;base64,${resizePNG(png, OUT_SIZE).toString('base64')}`;
/** 사용자 한 줄: 줄바꿈·제어 문자 → 공백 하나, 앞뒤 공백 제거. 글이 아니거나 max 를 넘으면 400 */
function userLine(v, max, what) {
  if (v == null || v === '') return '';
  if (typeof v !== 'string') throw Object.assign(new Error(`${what} 글은 글자로 보내 주세요`), { status: 400 });
  const s = v.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim();
  if (s.length > max) throw Object.assign(new Error(`${what} 글은 ${max}자까지 적을 수 있어요`), { status: 400 });
  return s;
}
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
    const counting = !mode.demo || LIMIT_IN_DEMO;
    // 그림체: 기준·고치기·표정·갸웃·짝꿍 모두 같은 그림체 + 같은 사용자 요청
    //   styleExtra(선택, 80자): «선이나 느낌을 더 적어 볼까요?» · useText(선택, 60자): 쓰는 곳 «기타 — 직접 적기»
    const style = withUserText(styleById(body.style), {
      extra: userLine(body.styleExtra, MAX_STYLE_EXTRA, '그림체 자세히'),
      useText: userLine(body.useText, MAX_USE_TEXT, '쓰는 곳'),
    });

    if (action === 'base') {
      const taste = clean(body.taste, MAX_TASTE), situation = clean(body.situation, MAX_SITUATION);
      const reference = referenceFromDataUrl(body.reference);
      // 그림을 넣었으면 글은 비어 있어도 된다
      if (taste.length < 2 && !reference) return send(res, 400, { error: '캐릭터 취향을 한 줄 이상 적거나 그림을 넣어 주세요' });
      const styleHint = clean(body.styleHint, MAX_STYLE_HINT), choices = cleanChoices(body.choices);
      const over = counting && take(ip, 1);
      if (over) return limited(res, over);
      let r;
      try { r = await provider.createBase({ taste, situation, reference, styleHint, choices, style }); } catch (e) { if (counting) giveBack(ip, 1); throw e; }
      return send(res, 200, { mode, images: [{ id: 'base', label: '기준 캐릭터', dataUrl: toDataUrl(r.png), usage: r.usage || undefined }], note: r.note, applied: r.applied, reference: r.reference });
    }

    if (action === 'revise') {
      const revision = clean(body.revision, MAX_REVISION);
      if (revision.length < 2) return send(res, 400, { error: '고칠 점을 한 줄로 적어 주세요' });
      const basePng = pngFromDataUrl(body.baseImage);
      const over = counting && take(ip, 1);
      if (over) return limited(res, over);
      let r;
      try { r = await provider.revise({ basePng, revision, style }); } catch (e) { if (counting) giveBack(ip, 1); throw e; }
      return send(res, 200, { mode, images: [{ id: 'base', label: '기준 캐릭터', dataUrl: toDataUrl(r.png) }], note: r.note });
    }

    if (action === 'pose') {
      const basePng = pngFromDataUrl(body.baseImage);
      const list = (Array.isArray(body.emotions) ? body.emotions : []).slice(0, 3).map((e) => clean(e, 40)).filter(Boolean);
      if (!list.length) return send(res, 400, { error: '감정·포즈를 골라 주세요' });
      const over = counting && take(ip, list.length);
      if (over) return limited(res, over);
      // 세 장 모두 "같은 기준 그림"을 참조로 넣어 병렬 생성 → 서로 닮게
      const results = await Promise.allSettled(list.map((emotion) =>
        provider.pose({ basePng, emotion: EMOTIONS[emotion] ? emotion : 'custom', customText: emotion, style })));
      if (counting) giveBack(ip, results.filter((r) => r.status === 'rejected').length);
      const images = results.map((r, i) => {
        const id = list[i];
        const label = EMOTIONS[id] ? EMOTIONS[id].ko : id;
        return r.status === 'fulfilled'
          ? { id, label, dataUrl: toDataUrl(r.value.png), usage: r.value.usage || undefined }
          : { id, label, error: r.reason.message };
      });
      return send(res, 200, { mode, images });
    }

    if (action === 'say') {
      // «이 말에 맞게 표정 다시 그리기»: 기준 그림 + 사용자가 얹은 글(20자) + (선택) 브라우저가 글로 추정한 감정 → 1장
      const basePng = pngFromDataUrl(body.baseImage);
      const text = userLine(body.text, MAX_SAY, '표정에 맞출');
      if (!text) return send(res, 400, { error: '그림에 얹을 글을 적어 주세요' });
      const emotion = EMOTIONS[body.emotion] ? body.emotion : null;
      const over = counting && take(ip, 1);
      if (over) return limited(res, over);
      let r;
      try { r = await provider.say({ basePng, text, emotion, style }); } catch (e) { if (counting) giveBack(ip, 1); throw e; }
      const id = emotion || 'say';
      return send(res, 200, { mode, images: [{ id, label: emotion ? EMOTIONS[emotion].ko : text, dataUrl: toDataUrl(r.png), say: text, usage: r.usage || undefined }] });
    }

    if (action === 'tilt') {
      if (mode.demo) return send(res, 400, { error: '고개 갸웃은 실제 AI 모드에서만 돼요' });
      const basePng = pngFromDataUrl(body.baseImage);
      const over = counting && take(ip, 1);
      if (over) return limited(res, over);
      let r;
      try { r = await provider.tilt({ basePng, style }); } catch (e) { if (counting) giveBack(ip, 1); throw e; }
      return send(res, 200, { mode, images: [{ id: 'tilt', label: '고개 갸웃', dataUrl: toDataUrl(r.png), usage: r.usage || undefined }] });
    }

    if (action === 'partner') {
      // 짝꿍 기준 1장 (짝꿍 표정 3장은 이 그림으로 pose 를 한 번 더 부른다 → 하루 한도 1 + 3 = 4장)
      const basePng = pngFromDataUrl(body.baseImage);
      const hint = clean(body.partnerHint, MAX_PARTNER_HINT);
      const choices = cleanChoices(body.choices) || {};
      if (hint.length < 2 && !choices.color && !choices.species) return send(res, 400, { error: '짝꿍을 어떻게 만들지 골라 주세요' });
      const over = counting && take(ip, 1);
      if (over) return limited(res, over);
      let r;
      try { r = await provider.partner({ basePng, hint, choices, style }); } catch (e) { if (counting) giveBack(ip, 1); throw e; }
      return send(res, 200, { mode, images: [{ id: 'partner', label: '짝꿍', dataUrl: toDataUrl(r.png), usage: r.usage || undefined }] });
    }

    return send(res, 400, { error: 'action 은 base | revise | pose | say | tilt | partner 중 하나' });
  } catch (err) {
    const status = err.status && err.status >= 400 && err.status < 600 ? (err.status >= 500 ? 502 : err.status) : 500;
    console.error('[generate]', err.message);
    return send(res, status, { error: err instanceof SyntaxError ? 'JSON 형식이 잘못됐습니다' : err.message });
  }
};
