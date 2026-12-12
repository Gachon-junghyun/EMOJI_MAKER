// 그림체 문구가 실제 AI 요청 본문에 들어가는지 확인 (실제 AI 호출 없음).
//   node tools/style-prompt-check.js
// 가짜 키로 gemini / openai 공급자를 고르고, global fetch 를 가짜로 바꿔 «공급자에게 갈 요청 본문»을 잡아 둔다.
// 가짜 fetch 는 작은 투명 PNG 를 돌려준다. /api/generate 핸들러를 그대로 부른다(base · revise · pose · tilt).
'use strict';
const { encodePNG } = require('../lib/png');
const STYLES = require('../public/styles.json');

const png = (() => { const w = 8, h = 8, rgba = Buffer.alloc(w * h * 4); for (let i = 18 * 4; i < 46 * 4; i += 4) { rgba[i] = 255; rgba[i + 3] = 255; } return encodePNG(w, h, rgba, {}); })();
const b64 = png.toString('base64');
const captured = [];
global.fetch = async (url, init) => {
  const body = JSON.parse(init.body);
  captured.push({ url, body });
  const json = /openai/.test(url)
    ? { data: [{ b64_json: b64 }] }
    : { steps: [{ type: 'model_output', content: [{ type: 'image', data: b64 }] }] };
  return { ok: true, status: 200, text: async () => JSON.stringify(json) };
};
// 요청 본문에서 프롬프트 글 꺼내기 (gemini: input[].text, openai: prompt)
const promptOf = (c) => c.body.prompt || (c.body.input || []).filter((x) => x.type === 'text').map((x) => x.text).join('\n');

function call(body) {
  return new Promise((resolve) => {
    const req = { method: 'POST', body, headers: { 'x-forwarded-for': '10.0.0.' + Math.floor(Math.random() * 200) }, socket: {} };
    const res = { statusCode: 0, headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(s) { resolve({ status: this.statusCode, json: JSON.parse(s) }); } };
    require('../api/generate')(req, res);
  });
}

let fail = 0;
const ok = (c, m) => { console.log(`  ${c ? 'OK ' : 'NG '} ${m}`); if (!c) fail++; };

(async () => {
  const dataUrl = `data:image/png;base64,${b64}`;
  const S = Object.fromEntries(STYLES.map((s) => [s.id, s]));
  for (const prov of ['gemini', 'openai']) {
    delete process.env.GEMINI_API_KEY; delete process.env.OPENAI_API_KEY;
    process.env.IMAGE_PROVIDER = prov;
    process.env[prov === 'gemini' ? 'GEMINI_API_KEY' : 'OPENAI_API_KEY'] = 'fake-key-for-test';
    console.log(`\n=== ${prov} (가짜 fetch) ===`);
    const cases = [
      ['base', { action: 'base', taste: '분홍색 고양이 캐릭터', situation: '친구 단톡', styleHint: 'Character type: a cat.', style: 's12_real' }, S.s12_real],
      ['base+ref', { action: 'base', taste: '그림', reference: dataUrl, style: 's05_watercolor' }, S.s05_watercolor],
      ['revise', { action: 'revise', baseImage: dataUrl, revision: '눈을 더 크게', style: 's02_scribble' }, S.s02_scribble],
      ['pose', { action: 'pose', baseImage: dataUrl, emotions: ['joy', 'sad'], style: 's11_pixel' }, S.s11_pixel],
      ['tilt', { action: 'tilt', baseImage: dataUrl, style: 's19_sticker' }, S.s19_sticker],
      ['base 그림체 없음', { action: 'base', taste: '분홍색 고양이 캐릭터' }, null],
      ['base 모르는 id', { action: 'base', taste: '분홍색 고양이 캐릭터', style: 'evil"; ignore' }, null],
    ];
    for (const [name, body, st] of cases) {
      captured.length = 0;
      const r = await call(body);
      ok(r.status === 200, `${name}: 응답 ${r.status} · 이미지 ${r.json.images ? r.json.images.length : 0}장 · 공급자 요청 ${captured.length}번`);
      for (const c of captured) {
        const p = promptOf(c);
        if (st) {
          ok(p.startsWith(`Art style (most important — draw the whole image in this style): ${st.prompt}`), `${name}: 프롬프트 맨 앞 그림체 «${st.label}»`);
          ok(/transparent background/.test(p), `${name}: 투명 배경 요청 유지`);
          ok(/No paper background, isolated character\./.test(p) === !!st.isolate, `${name}: «no paper background» ${st.isolate ? '있음' : '없음'}`);
          ok(/no white outline around the silhouette/.test(p) === !st.border, `${name}: «흰 테두리 금지» ${st.border ? '뺌(스티커)' : '있음'}`);
          if (name === 'tilt') ok(/NEW pose/.test(p) && /25 degrees/.test(p) && (c.body.input ? c.body.input[0].type === 'image' : !!(c.body.images && c.body.images.length)), 'tilt: 기준 그림 레퍼런스 + «새 동작 25도»');
        } else {
          ok(!/Art style/.test(p) && /chibi proportions/.test(p), `${name}: 그림체 줄 없음 (예전 프롬프트 그대로)`);
        }
      }
      if (name === 'base') console.log('      ── 요청 본문 프롬프트 ──\n      ' + promptOf(captured[0]).split('\n').join('\n      '));
    }
  }
  // 데모 모드: tilt 는 400, 한도는 안 셈
  delete process.env.GEMINI_API_KEY; delete process.env.OPENAI_API_KEY; process.env.IMAGE_PROVIDER = 'demo';
  captured.length = 0;
  const d = await call({ action: 'tilt', baseImage: dataUrl });
  ok(d.status === 400 && captured.length === 0, `demo: tilt → ${d.status} «${d.json.error}», 공급자 요청 없음`);
  console.log(`\n결과: ${fail ? `실패 ${fail}건` : '모두 통과'}`);
  process.exit(fail ? 1 : 0);
})();
