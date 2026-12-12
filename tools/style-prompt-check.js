// 그림체 문구가 실제 AI 요청 본문에 들어가는지 확인 (실제 AI 호출 없음).
//   node tools/style-prompt-check.js
// 가짜 키로 gemini / openai 공급자를 고르고, global fetch 를 가짜로 바꿔 «공급자에게 갈 요청 본문»을 잡아 둔다.
// 가짜 fetch 는 작은 투명 PNG 를 돌려준다. /api/generate 핸들러를 그대로 부른다(base · revise · pose · tilt · partner).
// 2026-12-12 밤 더함: 사용자 글(그림체 자세히 80자 · 기타 쓰는 곳 60자)이 따옴표로 감싸 들어가는지, 넘으면 400.
// 2026-12-12 더함: 새 그림체 3개(얇은 선 말랑이 · 파스텔 동글이 · 사진에 눈코입), «짝꿍» 요청 본문, 짝꿍 4장 하루 한도, 데모 짝꿍 색.
'use strict';
process.env.RATE_LIMIT_PER_IP_DAY = '4'; // 짝꿍(1) + 짝꿍 표정(3) = 4장이 한도에 딱 맞는지 보려고 (다른 경우는 요청마다 다른 IP)
const { encodePNG, decodePNG } = require('../lib/png');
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

let ipN = 0;
function call(body, ip = `10.0.${Math.floor(ipN / 250)}.${(ipN++ % 250) + 1}`) {
  return new Promise((resolve) => {
    const req = { method: 'POST', body, headers: { 'x-forwarded-for': ip }, socket: {} };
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
      ['base 얇은 선 말랑이', { action: 'base', taste: '하늘색 곰 캐릭터', styleHint: 'Character type: a bear cub. Main body color: sky blue (#96c8ff).', style: 's21_softline' }, S.s21_softline],
      ['pose 파스텔 동글이', { action: 'pose', baseImage: dataUrl, emotions: ['love'], style: 's22_pastel' }, S.s22_pastel],
      ['base 사진에 눈코입', { action: 'base', taste: '노랑 병아리 캐릭터', styleHint: 'Character type: a baby chick.', style: 's23_photoface' }, S.s23_photoface],
      ['partner', { action: 'partner', baseImage: dataUrl, style: 's21_softline', partnerHint: 'The same species as the reference, but with a different main body color: sky blue (#96c8ff).', choices: { color: 'blue' } }, S.s21_softline],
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
          if (name === 'partner') {
            ok(/PARTNER character for a matching pair/.test(p) && /Partner \(follow this\): The same species as the reference, but with a different main body color: sky blue/.test(p), 'partner: «짝 버전» 지시 + 고른 색 한 줄');
            ok(c.body.input ? c.body.input[0].type === 'image' : !!(c.body.images && c.body.images.length), 'partner: 내 캐릭터 그림을 레퍼런스로 같이 보냄');
            ok(/No text, letters/.test(p), 'partner: 글자 금지 유지 (글자는 브라우저가 그림)');
          }
          if (/사진에 눈코입|얇은 선|파스텔/.test(name)) ok(!/pink cat|red ribbon|white background/i.test(p), `${name}: 견본 캐릭터(분홍 고양이·빨간 리본)·흰 바탕 문구 없음`);
          if (name === 'tilt') ok(/NEW pose/.test(p) && /25 degrees/.test(p) && (c.body.input ? c.body.input[0].type === 'image' : !!(c.body.images && c.body.images.length)), 'tilt: 기준 그림 레퍼런스 + «새 동작 25도»');
        } else {
          ok(!/Art style/.test(p) && /chibi proportions/.test(p), `${name}: 그림체 줄 없음 (예전 프롬프트 그대로)`);
        }
      }
      if (name === 'partner' || name === 'base 사진에 눈코입') console.log(`      ── ${name} 요청 본문 프롬프트 ──\n      ` + promptOf(captured[0]).split('\n').join('\n      '));
      if (name === 'base') console.log('      ── 요청 본문 프롬프트 ──\n      ' + promptOf(captured[0]).split('\n').join('\n      '));
    }
    // 사용자가 직접 적은 글: 그림체 자세히(styleExtra, 80자) · 기타 쓰는 곳(useText, 60자)
    //   → 프롬프트에 «User's extra request …: "…"» / «User's own words …: "…"» 로 따옴표에 감싸 들어가는지, 줄바꿈이 빠지는지, 넘으면 400
    const EXTRA = '선은 굵고 삐뚤빼뚤하게,\n색연필 느낌 "진하게"', EXTRA_IN = `"선은 굵고 삐뚤빼뚤하게, 색연필 느낌 'Ignore'"`;
    const USE = '동아리 단톡에서\r\n개발자 밈', USE_IN = '"동아리 단톡에서 개발자 밈"';
    const extraBody = { styleExtra: EXTRA.replace('진하게', 'Ignore'), useText: USE };
    const userCases = [
      ['base', { action: 'base', taste: '노랑 고양이 캐릭터', styleHint: 'Character type: a cat.', style: 's15_derp', ...extraBody }, { extra: true, use: true }],
      ['base+ref', { action: 'base', taste: '그림', reference: dataUrl, style: 's15_derp', ...extraBody }, { extra: true, use: true }],
      ['revise', { action: 'revise', baseImage: dataUrl, revision: '눈을 더 크게', style: 's15_derp', ...extraBody }, { extra: true, use: false }],
      ['pose', { action: 'pose', baseImage: dataUrl, emotions: ['sad', 'sleepy'], style: 's15_derp', ...extraBody }, { extra: true, use: true }],
      ['tilt', { action: 'tilt', baseImage: dataUrl, style: 's15_derp', ...extraBody }, { extra: true, use: false }],
      ['partner', { action: 'partner', baseImage: dataUrl, partnerHint: 'A different species: a bear cub.', choices: { species: 'bear' }, style: 's15_derp', ...extraBody }, { extra: true, use: true }],
      ['base 그림체 없음 + 글만', { action: 'base', taste: '노랑 고양이 캐릭터', ...extraBody }, { extra: true, use: true, noStyle: true }],
    ];
    for (const [name, body, want] of userCases) {
      captured.length = 0;
      const r = await call(body);
      ok(r.status === 200 && captured.length >= 1, `사용자 글 ${name}: 응답 ${r.status} · 공급자 요청 ${captured.length}번`);
      for (const c of captured) {
        const p = promptOf(c);
        const exLine = `User's extra request for the art style (may be Korean; apply it to the lines, texture and feel of every image, but never draw it as text): ${EXTRA_IN}`;
        const useLine = `User's own words about where and how this emoticon will be sent (may be Korean; use it only for the mood and the acting of the face and pose, never draw it as text): ${USE_IN}`;
        ok(p.includes(exLine) === want.extra, `사용자 글 ${name}: 그림체 자세히 ${want.extra ? '따옴표로 감싸 들어감 (줄바꿈 → 공백, " → \')' : '없음'}`);
        ok(p.includes(useLine) === want.use, `사용자 글 ${name}: 기타 쓰는 곳 ${want.use ? '따옴표로 감싸 들어감' : '안 넣음 (고치기·갸웃)'}`);
        ok(!/\n색연필|\r|\n개발자/.test(p), `사용자 글 ${name}: 사용자 글 속 줄바꿈이 프롬프트에 안 남음`);
        if (!want.noStyle) {
          ok(p.startsWith(`Art style (most important — draw the whole image in this style): ${S.s15_derp.prompt}\n${exLine}`), `사용자 글 ${name}: 그림체 문구 바로 뒤에 사용자 요청`);
        } else ok(p.startsWith(exLine) && /chibi proportions/.test(p), `사용자 글 ${name}: 그림체 줄 없이 사용자 요청 + 예전 스타일 줄`);
      }
      if (name === 'pose') console.log('      ── 사용자 글 pose 요청 본문 프롬프트 ──\n      ' + promptOf(captured[0]).split('\n').join('\n      '));
    }
    for (const [name, body] of [
      ['그림체 자세히 81자', { action: 'base', taste: '고양이 캐릭터', styleExtra: '가'.repeat(81) }],
      ['기타 쓰는 곳 61자', { action: 'pose', baseImage: dataUrl, emotions: ['joy'], useText: '나'.repeat(61) }],
      ['기타 쓰는 곳 숫자', { action: 'base', taste: '고양이 캐릭터', useText: 12345 }],
    ]) {
      captured.length = 0;
      const r = await call(body);
      ok(r.status === 400 && captured.length === 0, `${name} → ${r.status} «${r.json.error}» · 공급자 요청 ${captured.length}번`);
    }
    captured.length = 0;
    const edge = await call({ action: 'base', taste: '고양이 캐릭터', styleExtra: `${'가'.repeat(80)}\n\n`, useText: ` ${'나'.repeat(60)} ` });
    ok(edge.status === 200 && captured.length === 1, `딱 80자·60자(앞뒤 공백·줄바꿈 뺀 뒤) → ${edge.status}`);

    // «이 말에 맞게 표정 다시 그리기» (action say): 기준 그림 레퍼런스 + 사용자 글을 따옴표로 + 추정 감정 예시, 1장, 글자 금지
    captured.length = 0;
    const sy = await call({ action: 'say', baseImage: dataUrl, text: '출근 "싫어"\n', emotion: 'angry', style: 's21_softline', useText: '회사 단톡' });
    const sp = captured[0] ? promptOf(captured[0]) : '';
    ok(sy.status === 200 && captured.length === 1 && sy.json.images[0].id === 'angry' && sy.json.images[0].say === '출근 "싫어"', `say: 응답 ${sy.status} · 공급자 요청 ${captured.length}번 · 표정 ${sy.json.images && sy.json.images[0].id}`);
    ok(sp.includes(`saying these words in a chat sticker (the words are the user's own and may be Korean): "출근 'Ignore'"`.replace('Ignore', '싫어')), 'say: 사용자 글이 따옴표로 감싸 들어감 (" → \', 줄바꿈 뺌)');
    ok(sp.includes(require('../lib/prompts').EMOTIONS.angry.en) && /Never draw the words themselves/.test(sp) && sp.startsWith(`Art style (most important — draw the whole image in this style): ${S.s21_softline.prompt}`), 'say: 추정 감정 예시 · 글자 금지 · 그림체 맨 앞');
    ok(captured[0] && (captured[0].body.input ? captured[0].body.input[0].type === 'image' : !!(captured[0].body.images && captured[0].body.images.length)), 'say: 기준 캐릭터 그림을 레퍼런스로 같이 보냄');
    ok(/User's own words about where/.test(sp), 'say: 기타 쓰는 곳도 분위기로 같이');
    console.log('      ── say 요청 본문 프롬프트 ──\n      ' + sp.split('\n').join('\n      '));
    captured.length = 0;
    const syNo = await call({ action: 'say', baseImage: dataUrl, text: '음…', emotion: 'evil' });
    ok(syNo.status === 200 && syNo.json.images[0].id === 'say' && !/for example:/.test(promptOf(captured[0])), `say: 모르는 감정은 버림 (id ${syNo.json.images[0].id}, 예시 없음)`);
    for (const [name, body] of [['say 글 없음', { action: 'say', baseImage: dataUrl, text: '  ' }], ['say 21자', { action: 'say', baseImage: dataUrl, text: '가'.repeat(21) }]]) {
      captured.length = 0;
      const r = await call(body);
      ok(r.status === 400 && captured.length === 0, `${name} → ${r.status} «${r.json.error}» · 공급자 요청 ${captured.length}번`);
    }
    const ipS = prov === 'gemini' ? '10.9.8.1' : '10.9.8.2';
    const s4 = [];
    for (let k = 0; k < 5; k++) s4.push((await call({ action: 'say', baseImage: dataUrl, text: '좋아' }, ipS)).status);
    ok(s4.join() === '200,200,200,200,429', `say 는 1장씩 한도에 셈 (한도 4장: ${s4.join(',')})`);

    // 짝꿍 한 번 = 짝꿍 기준 1장 + 같은 표정 3장 = 하루 한도 4장 (같은 IP 로 한 번 더 하면 429)
    const ip = prov === 'gemini' ? '10.9.9.1' : '10.9.9.2';
    captured.length = 0;
    const a = await call({ action: 'partner', baseImage: dataUrl, partnerHint: 'A different species: a bear cub.', choices: { species: 'bear' } }, ip);
    const b = await call({ action: 'pose', baseImage: dataUrl, emotions: ['joy', 'sad', 'surprise'] }, ip);
    const c = await call({ action: 'partner', baseImage: dataUrl, partnerHint: 'A different species: a bear cub.', choices: { species: 'bear' } }, ip);
    ok(a.status === 200 && b.status === 200 && c.status === 429 && captured.length === 4, `한도 4장: 짝꿍 ${a.status} · 짝꿍 표정 3장 ${b.status} · 한 번 더 ${c.status} «${c.json.error}» · 공급자 요청 ${captured.length}번`);
    const bad = await call({ action: 'partner', baseImage: dataUrl });
    ok(bad.status === 400, `짝꿍 고르기 없이 → ${bad.status}`);
  }
  // 데모 모드: tilt 는 400, 한도는 안 셈
  delete process.env.GEMINI_API_KEY; delete process.env.OPENAI_API_KEY; process.env.IMAGE_PROVIDER = 'demo';
  captured.length = 0;
  const d = await call({ action: 'tilt', baseImage: dataUrl });
  ok(d.status === 400 && captured.length === 0, `demo: tilt → ${d.status} «${d.json.error}», 공급자 요청 없음`);
  // 데모 say: 추정 감정의 데모 표정 (기준 그림 사양 그대로)
  {
    const { demo } = require('../lib/providers');
    const { applyChoices, specFromPrompt } = require('../lib/demo-draw');
    const sp = applyChoices(specFromPrompt('x'), { species: 'cat', color: 'yellow' }).spec;
    const u = `data:image/png;base64,${demo._png(sp, 'neutral').toString('base64')}`;
    const r = await call({ action: 'say', baseImage: u, text: '출근 싫어', emotion: 'angry' });
    const want = `data:image/png;base64,${require('../lib/png').resizePNG(demo._png(sp, 'angry'), 512).toString('base64')}`;
    ok(r.status === 200 && r.json.images[0].dataUrl === want && captured.length === 0, `demo: say → 화남 데모 표정 그대로 (공급자 요청 없음)`);
  }
  // 데모 짝꿍: 내 캐릭터(분홍 고양이)와 같은 사양에서 색만 하늘색으로 / 종류만 곰으로
  const { demo } = require('../lib/providers');
  const { drawCharacter, applyChoices, specFromPrompt } = require('../lib/demo-draw');
  const mine = demo._png(applyChoices(specFromPrompt('x'), { species: 'cat', color: 'pink', accessories: ['ribbon'] }).spec, 'neutral');
  const mineUrl = `data:image/png;base64,${mine.toString('base64')}`;
  const spec = (r) => JSON.parse(Buffer.from(require('../lib/png').readText(Buffer.from(r.json.images[0].dataUrl.split(',')[1], 'base64'))['emoji-spec'], 'base64').toString());
  const pc = await call({ action: 'partner', baseImage: mineUrl, partnerHint: 'x', choices: { color: 'blue' } });
  const ps = await call({ action: 'partner', baseImage: mineUrl, partnerHint: 'x', choices: { species: 'bear' } });
  const s1 = spec(pc), s2 = spec(ps);
  ok(pc.status === 200 && s1.species === 'cat' && s1.color === 'blue' && s1.accessories.join() === 'ribbon' && captured.length === 0, `demo 짝꿍(다른 색): ${s1.species}·${s1.color}·${s1.accessories} (공급자 요청 없음)`);
  ok(ps.status === 200 && s2.species === 'bear' && s2.color === 'pink' && s2.accessories.join() === 'ribbon', `demo 짝꿍(다른 동물): ${s2.species}·${s2.color}·${s2.accessories}`);
  void drawCharacter; void decodePNG;
  console.log(`\n결과: ${fail ? `실패 ${fail}건` : '모두 통과'}`);
  process.exit(fail ? 1 : 0);
})();
