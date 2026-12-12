// 서버 함수: /api/project — 만들던 이모티콘을 «이모티콘 번호»로 저장하고 다른 기기에서 불러와 이어서 고치기
//   GET                      → { db: true|false, ttlDays }  저장소(Upstash Redis)가 연결됐는지 (안 됐으면 브라우저가 «이 브라우저 저장만»)
//   POST                     → { id }  새 번호 (예: "K7P-2QX")
//   GET    ?id=K7P-2QX       → { id, meta }       — 번호로 찾기 (IP 당 시간당 30번)
//   GET    ?id=…&img=base    → { dataUrl }        — 그림 한 장
//   PUT    ?id=… { meta }    → { ok, savedAt }    — 설문 답·글자·움직임·짝꿍 설정 (그림 없음, 64KB 이하). meta.imgs 에 없는 그림은 지운다
//   PUT    ?id=… { img, dataUrl } → { ok }        — 그림 한 장 (PNG, ref 는 2MB · 나머지 1MB 이하)
//   DELETE ?id=…             → { ok }
// 키: proj:<번호>:meta (JSON) · proj:<번호>:img:<이름> (PNG data URL). 모두 30일 만료, 저장할 때마다 다시 30일.
// 번호를 아는 사람은 보고 고칠 수 있다(링크와 같은 성질). 맞혀 보기를 막으려고 번호는 31글자 × 6자리(약 8.9억 가지)이고,
// 번호로 찾기·없는 번호에 대한 요청은 IP 당 시간당 30번까지 (저장소에 센다 → 서버리스 인스턴스가 여러 개여도 같이 센다).
'use strict';
const crypto = require('crypto');
const { kvConfig, pipeline } = require('../lib/kv');

const TTL = 30 * 24 * 3600;                 // 30일
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // 헷갈리는 0·O·1·I·L 뺌 (31자)
// 이전 버전(고치기·다시 뽑기 전 그림): 기준 vb0~vb4 · 표정 i 마다 vp<i>_0~vp<i>_4 (최대 5개씩, 0 이 바로 전)
const VERSIONS = 5;
const IMG_NAMES = ['ref', 'base', 'pose0', 'pose1', 'pose2', 'tilt', 'pbase', 'ppose0', 'ppose1', 'ppose2',
  ...Array.from({ length: VERSIONS }, (_, k) => `vb${k}`),
  ...[0, 1, 2].flatMap((i) => Array.from({ length: VERSIONS }, (_, k) => `vp${i}_${k}`))]; // 그림 장수 상한 = 10 + 5 + 15 = 30
const MAX_META = 64 * 1024;
const MAX_IMG = 1024 * 1024, MAX_REF = 2 * 1024 * 1024; // 디코드한 PNG 바이트
const MAX_BODY = 3 * 1024 * 1024;           // 그림 한 장 요청 (base64 2MB → 약 2.7MB)
const FIND_PER_HOUR = Number(process.env.PROJECT_FIND_PER_HOUR || 30);
const NEW_PER_HOUR = Number(process.env.PROJECT_NEW_PER_HOUR || 30);

const metaKey = (id) => `proj:${id}:meta`;
const imgKey = (id, name) => `proj:${id}:img:${name}`;

/** 사용자가 적은 번호 → "K7P-2QX" (대소문자·빈칸·하이픈 상관없이). 아니면 null */
function normId(s) {
  const t = String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (t.length !== 6 || [...t].some((c) => !ALPHABET.includes(c))) return null;
  return `${t.slice(0, 3)}-${t.slice(3)}`;
}
function newId() {
  let t = '';
  for (let i = 0; i < 6; i++) t += ALPHABET[crypto.randomInt(ALPHABET.length)];
  return `${t.slice(0, 3)}-${t.slice(3)}`;
}

function send(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj));
}
const fail = (status, msg, extra) => Object.assign(new Error(msg), { status, extra });

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body; // Vercel 이 미리 파싱한 경우
  if (typeof req.body === 'string') return JSON.parse(req.body);
  let size = 0; const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) throw fail(413, '한 번에 보내는 그림이 너무 커요');
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

const clientIp = (req) => String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'local').split(',')[0].trim();
const hourKey = (kind, ip) => `rl:${kind}:${ip}:${Math.floor(Date.now() / 3600e3)}`;
/** 시간당 횟수 세기 (저장소에). 넘었으면 429 */
async function count(cfg, kind, ip, limit, n = 1) {
  const k = hourKey(kind, ip);
  const [v] = await pipeline(cfg, [['INCRBY', k, n], ['EXPIRE', k, 3600]]);
  if (Number(v) > limit) throw fail(429, '잠시 뒤에 다시 찾아 주세요', { limit: kind });
}
async function overLimit(cfg, kind, ip, limit) {
  const [v] = await pipeline(cfg, [['GET', hourKey(kind, ip)]]);
  return Number(v || 0) >= limit;
}

function checkPng(dataUrl, name) {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw fail(400, '그림은 PNG 여야 해요');
  const max = name === 'ref' ? MAX_REF : MAX_IMG;
  if (m[1].length * 3 / 4 > max + 3) throw fail(413, '그림이 너무 커요');
  const head = Buffer.from(m[1].slice(0, 12), 'base64');
  if (head.length < 8 || head.readUInt32BE(0) !== 0x89504e47) throw fail(400, '그림을 읽을 수 없어요');
}
function checkMeta(meta) {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) throw fail(400, '저장할 내용이 없어요');
  const json = JSON.stringify(meta);
  if (json.length > MAX_META) throw fail(413, '저장할 내용이 너무 커요');
  const imgs = meta.imgs && typeof meta.imgs === 'object' ? meta.imgs : {};
  for (const k of Object.keys(imgs)) if (!IMG_NAMES.includes(k)) throw fail(400, '모르는 그림 이름이에요');
  return { json, names: Object.keys(imgs) };
}

module.exports = async function handler(req, res) {
  const cfg = kvConfig();
  const url = new URL(req.url, 'http://localhost');
  const q = req.query && typeof req.query === 'object' ? { ...Object.fromEntries(url.searchParams), ...req.query } : Object.fromEntries(url.searchParams);

  if (req.method === 'GET' && !q.id) return send(res, 200, { db: !!cfg, ttlDays: TTL / 86400 });
  if (!cfg) return send(res, 503, { error: '이 서버에는 저장소가 없어요', db: false });

  try {
    const ip = clientIp(req);
    if (req.method === 'POST') {
      await count(cfg, 'new', ip, NEW_PER_HOUR);
      for (let i = 0; i < 5; i++) {
        const id = newId();
        const now = Date.now();
        const [ok] = await pipeline(cfg, [['SET', metaKey(id), JSON.stringify({ v: 1, createdAt: now, savedAt: now, imgs: {} }), 'NX', 'EX', TTL]]);
        if (ok === 'OK') return send(res, 201, { id });
      }
      throw fail(503, '번호를 만들지 못했어요. 다시 눌러 주세요');
    }

    const id = normId(q.id);
    if (!id) throw fail(400, '번호는 6자리예요 (예: K7P-2QX)');
    const miss = async () => { await count(cfg, 'find', ip, FIND_PER_HOUR); throw fail(404, '못 찾았어요'); };

    if (req.method === 'GET' && !q.img) {
      // 번호로 찾기: 찾을 때마다 센다 (맞혀 보기 막기)
      await count(cfg, 'find', ip, FIND_PER_HOUR);
      const [m, ttl] = await pipeline(cfg, [['GET', metaKey(id)], ['TTL', metaKey(id)]]);
      if (m == null) throw fail(404, '못 찾았어요');
      return send(res, 200, { id, meta: JSON.parse(m), ttl });
    }

    // 나머지는 «있는 번호»면 세지 않고, 없는 번호면 센다. 이미 한도를 넘은 IP 는 바로 429
    if (await overLimit(cfg, 'find', ip, FIND_PER_HOUR)) throw fail(429, '잠시 뒤에 다시 찾아 주세요', { limit: 'find' });

    if (req.method === 'GET') {
      if (!IMG_NAMES.includes(q.img)) throw fail(400, '모르는 그림 이름이에요');
      const [v] = await pipeline(cfg, [['GET', imgKey(id, q.img)]]);
      if (v == null) return await miss();
      return send(res, 200, { dataUrl: v });
    }

    if (req.method === 'PUT') {
      const body = await readBody(req);
      if (body.img != null) {
        if (!IMG_NAMES.includes(body.img)) throw fail(400, '모르는 그림 이름이에요');
        checkPng(body.dataUrl, body.img);
        const [exists] = await pipeline(cfg, [['EXISTS', metaKey(id)]]);
        if (!Number(exists)) return await miss();
        await pipeline(cfg, [['SET', imgKey(id, body.img), body.dataUrl, 'EX', TTL]]);
        return send(res, 200, { ok: true });
      }
      const meta = { ...body.meta, savedAt: Date.now() };
      const { json, names } = checkMeta(meta);
      // XX: 이미 있는 번호에만 쓴다 (없는 번호로 새로 만들지 않음 — 새 번호는 POST 로만)
      const [ok] = await pipeline(cfg, [['SET', metaKey(id), json, 'XX', 'EX', TTL]]);
      if (ok !== 'OK') return await miss();
      // 그림 만료도 다시 30일, meta 에 없는 그림은 지운다 (예: 시안을 다시 만들어 표정이 없어짐)
      const cmds = IMG_NAMES.map((n) => (names.includes(n) ? ['EXPIRE', imgKey(id, n), TTL] : ['DEL', imgKey(id, n)]));
      await pipeline(cfg, cmds);
      return send(res, 200, { ok: true, savedAt: meta.savedAt });
    }

    if (req.method === 'DELETE') {
      const r = await pipeline(cfg, [['DEL', metaKey(id)], ...IMG_NAMES.map((n) => ['DEL', imgKey(id, n)])]);
      if (!Number(r[0])) return await miss();
      return send(res, 200, { ok: true });
    }

    return send(res, 405, { error: 'GET · POST · PUT · DELETE 만 돼요' });
  } catch (err) {
    const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
    if (status >= 500) console.error('[project]', err.message, err.detail || '');
    if (status === 429) res.setHeader('Retry-After', String(3600 - Math.floor((Date.now() / 1000) % 3600)));
    return send(res, status, { error: err instanceof SyntaxError ? 'JSON 형식이 잘못됐어요' : err.message, ...(err.extra || {}) });
  }
};
module.exports.normId = normId;
module.exports.ALPHABET = ALPHABET;
module.exports.IMG_NAMES = IMG_NAMES;
