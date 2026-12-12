// 이미지 공급자 인터페이스.
// 모든 공급자는 같은 세 가지 일을 한다:
//   createBase({ taste, situation, reference?, styleHint?, choices? }) → { png: Buffer, note? }
//       styleHint: 설문 답을 영어 지시로 바꾼 것 (실제 AI 용) · choices: { species, color, accessories } (데모가 그림에 그대로 반영)
//       reference: { png: Buffer } — 사용자가 그린/올린 그림 (선택). 있으면 그 형태·구도·색을 따라 그린다.
//   revise({ basePng, revision })                → { png, note? }
//   pose({ basePng, emotion, customText })       → { png, note? }
//   say({ basePng, text, emotion? })             → { png }  사용자가 얹은 글을 «말하는» 표정 1장 (데모: emotion 의 데모 표정)
//   tilt({ basePng })                            → { png }  «고개 갸웃» 원화 1장 (실제 AI 만. 데모는 400)
//   partner({ basePng, hint, choices })          → { png }  «짝꿍» 기준 1장 (실제 AI: 기준 그림 레퍼런스 + hint, 데모: 색·종류만 바꿔 그림)
//   모든 요청에 style(선택): public/styles.json 항목 하나 — 실제 AI 는 프롬프트 맨 앞에 그림체 문구를 넣는다. 데모는 무시.
// 공식 문서 확인 내용은 docs/SOURCES.md 참고.
'use strict';
const { encodePNG, decodePNG, readText } = require('./png');
const { drawCharacter, specFromPrompt, reviseSpec, applyChoices, analyzeReference, applyReference } = require('./demo-draw');
const { basePrompt, revisePrompt, posePrompt, sayPrompt, tiltPrompt, partnerPrompt } = require('./prompts');

// ---------------- 데모 (키 없음) ----------------
// 캐릭터 사양을 PNG tEXt 청크에 넣어 둔다 → "기준 그림을 다시 넣으면" 같은 캐릭터가 나온다.
const demo = {
  id: 'demo',
  label: '데모 모드 (코드로 그린 캐릭터, AI 호출 없음)',
  model: 'built-in-drawing',
  _png(spec, expr) {
    const { w, h, rgba } = drawCharacter(spec, expr);
    return encodePNG(w, h, rgba, {
      Software: 'emoji-maker demo',
      Comment: 'AI-generated (demo placeholder)',
      'emoji-spec': Buffer.from(JSON.stringify(spec)).toString('base64'),
    });
  },
  _spec(png) {
    try {
      const t = readText(png)['emoji-spec'];
      if (t) return JSON.parse(Buffer.from(t, 'base64').toString());
    } catch (_) { /* 다른 그림 */ }
    return specFromPrompt('기본 캐릭터');
  },
  async createBase({ taste, situation, reference, choices }) {
    const { spec, applied: picked } = applyChoices(specFromPrompt(taste || '그림 레퍼런스', situation), choices);
    const pickedNote = picked.length ? `데모 모드에서 그림에 반영: ${picked.join(' · ')}` : '';
    if (!reference) return { png: this._png(spec, 'neutral'), note: pickedNote || undefined, applied: picked };
    // 데모 모드: 그림에서 주된 색·윤곽 비율만 읽어 반영한다 (AI 가 아님)
    let ref = null;
    try {
      const d = decodePNG(reference.png);
      if (d.rgba) ref = analyzeReference(d.rgba, d.w, d.h);
    } catch (_) { /* 못 읽는 그림 */ }
    if (!ref) {
      return { png: this._png(spec, 'neutral'), note: `데모 모드: 그림이 거의 비어 있거나 읽을 수 없어 고른 답만 반영했어요.${pickedNote ? ` (${picked.join(' · ')})` : ''}`, applied: picked };
    }
    const { spec: s2, applied } = applyReference(spec, ref);
    return {
      png: this._png(s2, 'neutral'),
      note: `데모 모드에서 반영: 색, 비율 — ${applied.join(' · ')}. (모양·포즈·무늬는 실제 AI 모드에서 반영됩니다)`,
      applied: [...picked.filter((x) => !x.startsWith('색')), ...applied],
      reference: { applied: ['color', 'ratio'], color: ref.color, bodyColor: s2.rgb, aspect: ref.aspect, fill: ref.fill, bodyW: s2.bodyW },
    };
  },
  async revise({ basePng, revision }) {
    const { spec, changes } = reviseSpec(this._spec(basePng), revision);
    return {
      png: this._png(spec, 'neutral'),
      note: changes.length
        ? `데모 모드에서 반영: ${changes.join(', ')}`
        : '데모 모드는 눈 크기·색·종류(고양이/곰/토끼/강아지/병아리)·리본/모자/새싹·볼터치·통통/날씬만 고칠 수 있어요. 실제 AI 모드에서는 자유롭게 고칠 수 있습니다.',
    };
  },
  async pose({ basePng, emotion }) {
    return { png: this._png(this._spec(basePng), emotion) };
  },
  // «이 말에 맞게»: 데모는 글을 읽지 못하므로 브라우저가 글 낱말로 추정한 감정의 데모 표정으로 그린다
  async say({ basePng, emotion }) {
    return { png: this._png(this._spec(basePng), emotion || 'neutral') };
  },
  // 짝꿍: 기준 그림의 사양(종류·장식·비율)을 그대로 두고 고른 색(또는 종류)만 바꿔 그린다
  async partner({ basePng, choices }) {
    const { spec } = applyChoices(this._spec(basePng), { species: choices && choices.species, color: choices && choices.color });
    return { png: this._png(spec, 'neutral') };
  },
  // 데모는 고개만 기울인 원화를 그릴 수 없다 → 화면에서 «고개 갸웃»을 숨긴다
  async tilt() {
    throw Object.assign(new Error('고개 갸웃은 실제 AI 모드에서만 돼요'), { status: 400 });
  },
};

// ---------------- 공통 HTTP ----------------
async function postJSON(url, headers, body, timeoutMs = 180000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const text = await r.text();
    let json; try { json = JSON.parse(text); } catch (_) { json = null; }
    if (!r.ok) {
      const msg = (json && json.error && (json.error.message || json.error.status)) || text.slice(0, 300);
      const err = new Error(`이미지 API 오류 (${r.status}): ${msg}`);
      err.status = r.status;
      throw err;
    }
    return json;
  } finally {
    clearTimeout(timer);
  }
}

// ---------------- Gemini (Nano Banana, Interactions API) ----------------
// 2026-12-11 확인: POST https://generativelanguage.googleapis.com/v1beta/interactions
//   헤더 x-goog-api-key, Api-Revision: 2026-05-20
//   response_format: { type:"image", background:"transparent", mime_type:"image/png", aspect_ratio:"1:1", image_size:"1K" }
//   투명 배경(native alpha)은 gemini-nano-banana-3 + v1beta 에서만.
//   응답: steps[] 중 type=="model_output" 의 content[] 중 type=="image" 의 data(base64)
function gemini(apiKey) {
  const model = process.env.GEMINI_IMAGE_MODEL || 'gemini-nano-banana-3';
  const call = async (input) => {
    const json = await postJSON(
      'https://generativelanguage.googleapis.com/v1beta/interactions',
      { 'x-goog-api-key': apiKey, 'Api-Revision': process.env.GEMINI_API_REVISION || '2026-05-20' },
      {
        model,
        input,
        response_format: { type: 'image', background: 'transparent', mime_type: 'image/png', aspect_ratio: '1:1', image_size: '1K' },
      }
    );
    const steps = (json && json.steps) || [];
    // 사용량(토큰) 정보가 있으면 같이 돌려준다 (비용 계산용, 이름이 바뀌어도 잡히게 몇 가지를 본다)
    const usage = (json && (json.usage || json.usage_metadata || json.usageMetadata)) || null;
    for (const s of steps) {
      if (s.type !== 'model_output') continue;
      for (const c of s.content || []) if (c.type === 'image' && c.data) return { png: Buffer.from(c.data, 'base64'), usage };
    }
    throw new Error('이미지 API 응답에 이미지가 없습니다 (안전 정책으로 거절되었을 수 있어요. 설명을 바꿔 보세요).');
  };
  // 2026-12-11 재확인: 입력 이미지는 input 배열에 { type:"image", data(base64), mime_type } (PNG/JPEG/WEBP/HEIC/HEIF),
  //   인라인 데이터 포함 요청 합계 20MB 이하, 캐릭터 일관성 참조는 최대 4장.
  const img = (png) => ({ type: 'image', mime_type: 'image/png', data: png.toString('base64') });
  return {
    id: 'gemini',
    label: `실제 AI 모드 · Gemini (${model})`,
    model,
    createBase: ({ taste, situation, reference, styleHint, style }) => call(reference
      ? [img(reference.png), { type: 'text', text: basePrompt(taste, situation, { withReference: true, styleHint, style }) }]
      : [{ type: 'text', text: basePrompt(taste, situation, { styleHint, style }) }]),
    revise: ({ basePng, revision, style }) => call([img(basePng), { type: 'text', text: revisePrompt(revision, style) }]),
    pose: ({ basePng, emotion, customText, style }) => call([img(basePng), { type: 'text', text: posePrompt(emotion, customText, style) }]),
    say: ({ basePng, text, emotion, style }) => call([img(basePng), { type: 'text', text: sayPrompt(text, emotion, style) }]),
    tilt: ({ basePng, style }) => call([img(basePng), { type: 'text', text: tiltPrompt(style) }]),
    partner: ({ basePng, hint, style }) => call([img(basePng), { type: 'text', text: partnerPrompt(hint, style) }]),
  };
}

// ---------------- OpenAI (GPT Image, Image API) ----------------
// 2026-12-11 확인: 생성 POST /v1/images/generations, 참조 이미지 편집 POST /v1/images/edits (JSON: images:[{image_url}])
//   images 는 1~16장, 각 원소는 image_url(HTTPS 또는 base64 data URL) 또는 file_id 중 하나. 입력은 PNG/JPEG/WebP.
//   투명 배경: background:"transparent" + output_format:"png"
function openai(apiKey) {
  const model = process.env.OPENAI_IMAGE_MODEL || 'gpt-image-2.6-flare';
  const common = { model, size: '1024x1024', background: 'transparent', output_format: 'png', quality: process.env.OPENAI_IMAGE_QUALITY || 'medium' };
  const H = { Authorization: `Bearer ${apiKey}` };
  const pick = (json) => {
    const b64 = json && json.data && json.data[0] && json.data[0].b64_json;
    if (!b64) throw new Error('이미지 API 응답에 이미지가 없습니다.');
    return { png: Buffer.from(b64, 'base64') };
  };
  const edit = async (png, prompt) => pick(await postJSON('https://api.openai.com/v1/images/edits', H, {
    ...common, prompt, images: [{ image_url: `data:image/png;base64,${png.toString('base64')}` }],
  }));
  return {
    id: 'openai',
    label: `실제 AI 모드 · OpenAI (${model})`,
    model,
    createBase: async ({ taste, situation, reference, styleHint, style }) => (reference
      ? edit(reference.png, basePrompt(taste, situation, { withReference: true, styleHint, style }))
      : pick(await postJSON('https://api.openai.com/v1/images/generations', H, { ...common, prompt: basePrompt(taste, situation, { styleHint, style }) }))),
    revise: ({ basePng, revision, style }) => edit(basePng, revisePrompt(revision, style)),
    pose: ({ basePng, emotion, customText, style }) => edit(basePng, posePrompt(emotion, customText, style)),
    say: ({ basePng, text, emotion, style }) => edit(basePng, sayPrompt(text, emotion, style)),
    tilt: ({ basePng, style }) => edit(basePng, tiltPrompt(style)),
    partner: ({ basePng, hint, style }) => edit(basePng, partnerPrompt(hint, style)),
  };
}

/** 환경변수로 공급자를 고른다. IMAGE_PROVIDER=demo|gemini|openai 로 강제할 수 있다. */
function getProvider(env = process.env) {
  const want = (env.IMAGE_PROVIDER || '').toLowerCase();
  if (want === 'demo') return demo;
  if ((want === 'gemini' || !want) && env.GEMINI_API_KEY) return gemini(env.GEMINI_API_KEY);
  if ((want === 'openai' || !want) && env.OPENAI_API_KEY) return openai(env.OPENAI_API_KEY);
  return demo;
}

module.exports = { getProvider, demo };
