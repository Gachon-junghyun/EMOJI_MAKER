// 시험용 가짜 Upstash Redis REST 서버 (로컬, 메모리). 실제 Upstash 에는 연결하지 않는다.
//   node tools/fake-upstash.js [--port=8079] [--token=test-token]
//   서버를 이쪽으로: KV_REST_API_URL=http://127.0.0.1:8079 KV_REST_API_TOKEN=test-token node server.js
// 흉내 내는 것 (docs/SOURCES.md «6. Upstash Redis REST» 에서 확인한 형식):
//   POST /            본문 ["SET","k","v","EX",60]          → { result }
//   POST /pipeline    본문 [["SET",…],["GET",…]]             → [{ result } | { error }, …]
//   GET  /set/k/v …   (경로 형식)                            → { result }
//   Authorization: Bearer <token> 이 없거나 다르면 401, 요청 본문이 10MB(무료 등급 최대 요청 크기)를 넘으면 400
//   명령: SET(NX·XX·EX·PX) GET DEL EXISTS EXPIRE TTL INCR INCRBY KEYS DBSIZE STRLEN FLUSHALL
//   시험 도구가 볼 수 있게 GET /__stats (토큰 필요) → { keys, bytes, requests, maxRequest }
'use strict';
const http = require('http');

const arg = (k, d) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || `--${k}=${d}`).split('=').slice(1).join('=');
const PORT = Number(arg('port', 8079));
const TOKEN = arg('token', 'test-token');
const MAX_REQUEST = 10 * 1024 * 1024;

const db = new Map(); // key → { v: string, exp: ms | 0 }
const stats = { requests: 0, commands: 0, maxRequest: 0 };
const alive = (k) => { const e = db.get(k); if (!e) return null; if (e.exp && e.exp <= Date.now()) { db.delete(k); return null; } return e; };
const glob = (p) => new RegExp(`^${p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`);

function exec(cmd) {
  if (!Array.isArray(cmd) || !cmd.length) throw new Error('ERR empty command');
  stats.commands++;
  const [name, ...a] = cmd.map((x) => (typeof x === 'string' ? x : String(x)));
  switch (name.toUpperCase()) {
    case 'SET': {
      const [k, v, ...opt] = a;
      if (k == null || v == null) throw new Error("ERR wrong number of arguments for 'set' command");
      let exp = 0, nx = false, xx = false;
      for (let i = 0; i < opt.length; i++) {
        const o = opt[i].toUpperCase();
        if (o === 'NX') nx = true; else if (o === 'XX') xx = true;
        else if (o === 'EX') exp = Date.now() + Number(opt[++i]) * 1000;
        else if (o === 'PX') exp = Date.now() + Number(opt[++i]);
        else throw new Error('ERR syntax error');
      }
      const has = !!alive(k);
      if ((nx && has) || (xx && !has)) return null;
      db.set(k, { v, exp });
      return 'OK';
    }
    case 'GET': { const e = alive(a[0]); return e ? e.v : null; }
    case 'STRLEN': { const e = alive(a[0]); return e ? e.v.length : 0; }
    case 'DEL': return a.reduce((n, k) => n + (alive(k) && db.delete(k) ? 1 : 0), 0);
    case 'EXISTS': return a.reduce((n, k) => n + (alive(k) ? 1 : 0), 0);
    case 'EXPIRE': { const e = alive(a[0]); if (!e) return 0; e.exp = Date.now() + Number(a[1]) * 1000; return 1; }
    case 'TTL': { const e = alive(a[0]); if (!e) return -2; return e.exp ? Math.ceil((e.exp - Date.now()) / 1000) : -1; }
    case 'INCR': case 'INCRBY': {
      const e = alive(a[0]); const n = Number(e ? e.v : 0) + (name.toUpperCase() === 'INCR' ? 1 : Number(a[1]));
      if (!Number.isFinite(n)) throw new Error('ERR value is not an integer or out of range');
      db.set(a[0], { v: String(n), exp: e ? e.exp : 0 }); return n;
    }
    case 'KEYS': { const re = glob(a[0] || '*'); return [...db.keys()].filter((k) => alive(k) && re.test(k)); }
    case 'DBSIZE': return [...db.keys()].filter((k) => alive(k)).length;
    case 'FLUSHALL': db.clear(); return 'OK';
    default: throw new Error(`ERR unknown command '${name}'`);
  }
}
const run = (cmd) => { try { return { result: exec(cmd) }; } catch (e) { return { error: e.message }; } };

http.createServer(async (req, res) => {
  stats.requests++;
  const out = (status, obj) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(obj)); };
  const url = new URL(req.url, 'http://x');
  const auth = req.headers.authorization || '';
  const tok = auth.startsWith('Bearer ') ? auth.slice(7) : url.searchParams.get('_token');
  if (tok !== TOKEN) return out(401, { error: 'Unauthorized' });
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; chunks.push(c); }
  stats.maxRequest = Math.max(stats.maxRequest, size);
  if (size > MAX_REQUEST) return out(400, { error: 'ERR max request size exceeded' });
  const body = Buffer.concat(chunks).toString('utf8');
  if (url.pathname === '/__stats') {
    let bytes = 0; for (const [k, e] of db) if (alive(k)) bytes += k.length + e.v.length;
    return out(200, { keys: [...db.keys()].filter((k) => alive(k)).length, bytes, ...stats });
  }
  try {
    if (url.pathname === '/pipeline') { const cmds = JSON.parse(body); return out(200, cmds.map(run)); }
    if (url.pathname === '/' && req.method === 'POST') { const r = run(JSON.parse(body)); return out(r.error ? 400 : 200, r); }
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    if (req.method === 'POST' && body) parts.push(body);
    const r = run(parts);
    return out(r.error ? 400 : 200, r);
  } catch (e) { return out(400, { error: 'ERR ' + e.message }); }
}).listen(PORT, '127.0.0.1', () => console.log(`가짜 Upstash: http://127.0.0.1:${PORT} (토큰은 --token 값)`));
