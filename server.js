// 의존성 없는 로컬 서버: node server.js  (PORT 기본 3000)
//   public/ 정적 파일 + /api/generate · /api/project (api/*.js 를 그대로 호출)
//   node server.js --save  → 브라우저에서 만든 PNG/GIF 를 ./out 에 저장하는 검증용 엔드포인트(/__save)를 켠다 (로컬 전용)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

// .env.local / .env 가 있으면 환경변수로 읽는다 (키는 파일에만, 코드에는 절대 쓰지 않는다. 두 파일 모두 .gitignore)
for (const f of ['.env.local', '.env']) {
  const p = path.join(__dirname, f);
  if (!fs.existsSync(p)) continue;
  for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const generate = require('./api/generate');
const project = require('./api/project');
const { getProvider } = require('./lib/providers');

const PORT = Number(process.env.PORT || 3000);
const PUBLIC = path.join(__dirname, 'public');
const SAVE = process.argv.includes('--save');
const OUT = path.join(__dirname, 'out');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.md': 'text/plain; charset=utf-8', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.webp': 'image/webp', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/generate') return generate(req, res);
  if (url.pathname === '/api/project') return project(req, res);

  if (url.pathname === '/__save' && SAVE && req.method === 'POST') {
    const name = path.basename(url.searchParams.get('name') || '').replace(/[^\w.-]/g, '_');
    if (!/\.(png|gif)$/.test(name)) { res.statusCode = 400; return res.end('bad name'); }
    const chunks = []; for await (const c of req) chunks.push(c);
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, name), Buffer.concat(chunks));
    res.statusCode = 200; return res.end('ok');
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') { res.statusCode = 405; return res.end(); }
  let p = decodeURIComponent(url.pathname);
  if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC)) { res.statusCode = 403; return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.statusCode = 404; return res.end('not found'); }
    res.setHeader('Content-Type', TYPES[path.extname(file)] || 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.end(data);
  });
});

server.listen(PORT, () => {
  const p = getProvider();
  console.log(`이모티콘 메이커: http://localhost:${PORT}`);
  console.log(`모드: ${p.label}`);
  console.log(`저장: ${require('./lib/kv').kvConfig() ? '저장소(Upstash Redis) — 번호로 다른 기기에서도 찾기' : '이 브라우저 저장만'}`);
  if (SAVE) console.log(`검증 저장 켜짐 → ${OUT}`);
});
