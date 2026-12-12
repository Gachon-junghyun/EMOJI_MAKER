// Upstash Redis REST (npm 설치 없이 fetch). 공식 문서 확인: docs/SOURCES.md «6. Upstash Redis REST»
//   주소·토큰: Vercel «Upstash for Redis» 연결이 넣는 KV_REST_API_URL / KV_REST_API_TOKEN, 또는 UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN.
//   요청: POST {url}/pipeline, 본문 = [["SET","k","v","EX",60], ["GET","k"], …], 헤더 Authorization: Bearer {token}
//   응답: [{ "result": … } | { "error": "…" }, …] (명령 순서대로)
//   토큰은 서버에서만 쓴다 — 브라우저로 보내는 응답·오류 글에 넣지 않는다.
'use strict';

function kvConfig(env = process.env) {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return { url: String(url).replace(/\/+$/, ''), token: String(token) };
}

/** 명령 여러 개를 한 번에. 하나라도 오류면 throw (오류 글에 토큰·주소를 넣지 않는다) */
async function pipeline(cfg, cmds) {
  let r;
  try {
    r = await fetch(`${cfg.url}/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(cmds),
    });
  } catch (e) {
    throw Object.assign(new Error('저장소에 연결하지 못했어요'), { status: 502 });
  }
  if (!r.ok) throw Object.assign(new Error(`저장소 오류 (${r.status})`), { status: 502 });
  const j = await r.json();
  if (!Array.isArray(j)) throw Object.assign(new Error('저장소 응답을 읽지 못했어요'), { status: 502 });
  return j.map((x) => {
    if (x && x.error) throw Object.assign(new Error('저장소 명령이 거절됐어요'), { status: 502, detail: String(x.error).slice(0, 80) });
    return x ? x.result : null;
  });
}

module.exports = { kvConfig, pipeline };
