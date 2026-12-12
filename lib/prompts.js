// 이미지 모델에 보낼 프롬프트를 한곳에서 만든다. (공급자가 바뀌어도 같은 지시를 쓴다)
'use strict';

const EMOTIONS = {
  joy: { ko: '기쁨', en: 'very happy: eyes closed in a big smile (^ ^), wide open laughing mouth, both arms raised up in celebration' },
  sad: { ko: '슬픔', en: 'sad: droopy eyes with a single tear, small frowning mouth, arms hanging down, shoulders slumped' },
  surprise: { ko: '놀람', en: 'surprised: wide round eyes, small round "O" mouth, arms thrown out to both sides, a small exclamation mark next to the head' },
  angry: { ko: '화남', en: 'angry: furrowed V-shaped eyebrows, gritted teeth, fists clenched at the sides, a small red anger mark' },
  love: { ko: '사랑', en: 'in love: heart-shaped eyes, blushing cheeks, gentle smile, hugging itself with both arms, small hearts floating around' },
  sleepy: { ko: '졸림', en: 'sleepy: eyes closed as two calm lines, tiny relaxed mouth, head tilted to one side, a small "z z" floating nearby' },
  thanks: { ko: '고마워', en: 'thankful: bowing slightly forward with a warm closed-eye smile, both hands together in front of the chest' },
  ok: { ko: '오케이', en: 'confident OK: winking, cheerful smile, one hand making a thumbs-up' },
};

const SAFETY =
  'It must be an original character. Do not depict any real person, celebrity, public figure, or any existing copyrighted or trademarked character. No text, letters, logos or watermarks in the image.';

const FORMAT_BASE =
  'Format: one single character only, full body, centered in a square canvas with even padding on all sides, facing the viewer. Isolated on a transparent background. No ground, no shadow, no frame, no outer glow';
const FORMAT = `${FORMAT_BASE}, no white outline around the silhouette.`;
// 그림체에 따라 FORMAT 을 고른다: «광택 스티커»는 흰 테두리가 그림체 자체라 «흰 테두리 금지»를 빼고,
// 바탕 종이·배경이 들어가기 쉬운 그림체(실사풍·수채화·연필 등, styles.json isolate)는 투명 배경과 충돌하지 않게 한 줄 더한다.
function formatFor(style) {
  const f = style && style.border ? `${FORMAT_BASE}.` : FORMAT;
  return style && style.isolate ? `${f} No paper background, isolated character.` : f;
}

const STYLE =
  'Style: cute messenger emoticon / sticker character, chibi proportions (big head, small body), clean bold dark outlines, flat soft colors, simple shapes that stay readable when shown at 360x360 pixels.';

// 그림체(public/styles.json — 브라우저 카드와 서버가 같이 쓰는 한 곳). 고른 그림체 문구를 프롬프트 맨 앞에 둔다.
const STYLES = require('../public/styles.json');
const STYLE_BY_ID = new Map(STYLES.map((x) => [x.id, x]));
const styleById = (id) => STYLE_BY_ID.get(String(id || '')) || null;
const styleLead = (style) => (style ? `Art style (most important — draw the whole image in this style): ${style.prompt}` : '');
// 고른 그림체가 있으면 원래 STYLE(굵은 윤곽·납작한 색)이 그림체와 부딪치지 않게 쓰임새만 남긴다. «기본 귀여움»은 원래 STYLE 그대로.
const STYLE_USE =
  'Use: a messenger emoticon / sticker character with simple shapes that stay readable when shown at 360x360 pixels, drawn entirely in the art style above.';
const styleBody = (style) => (!style || style.id === 's01_kawaii' ? STYLE : STYLE_USE);

// 그림 레퍼런스(사용자가 그린 낙서·자기 그림)를 입력 이미지로 함께 넣을 때 덧붙이는 지시.
// 문서 팁(docs/SOURCES.md): 투명 배경을 원하면 «white/solid background» 같은 배경 지시를 넣지 말 것 → 배경은 «무시하라»고만 한다.
const REFERENCE =
  'The attached image is a rough reference drawn or made by the user (it may be a quick doodle). Follow its shape, composition/pose and colors, and redraw it as a clean-line emoticon character: tidy bold outlines, smooth flat colors, cute and polished. Ignore the paper, canvas or background of the reference and any stray marks. Do not add any text or letters.';

// styleHint: 설문 화면(종류·색·성격·쓰는 곳·장식)에서 만든 영어 지시. public/survey.js 의 surveyToPrompt 참고.
// style: styles.json 의 항목 하나 (없으면 예전 프롬프트와 같다)
function basePrompt(taste, situation, { withReference = false, styleHint = '', style = null } = {}) {
  return [
    styleLead(style),
    withReference
      ? 'Design a brand-new emoticon character based on the attached reference drawing and the user description below (the user may write in Korean).'
      : 'Design a brand-new emoticon character from the user description below (the user may write in Korean).',
    withReference ? REFERENCE : '',
    taste ? `User taste / character description: """${taste}"""` : '',
    situation ? `Where the user wants to use it / mood: """${situation}"""` : '',
    styleHint ? `The user picked these options step by step (follow them): ${styleHint}` : '',
    styleBody(style),
    'Pose: neutral, friendly default pose with a gentle smile.',
    formatFor(style),
    SAFETY,
  ].filter(Boolean).join('\n');
}

function revisePrompt(revision, style = null) {
  return [
    styleLead(style),
    'The attached image is the reference character. Recreate exactly the same character (same identity, face shape, colors, outfit, proportions, line style, framing and scale).',
    `Apply ONLY this one change requested by the user (may be Korean): """${revision}"""`,
    'Do not change anything else.',
    style ? 'Keep exactly the same art style as the reference.' : '',
    formatFor(style),
    SAFETY,
  ].filter(Boolean).join('\n');
}

function posePrompt(emotionId, customText, style = null) {
  const e = EMOTIONS[emotionId];
  const what = e ? e.en : `expressing: """${customText || emotionId}"""`;
  return [
    styleLead(style),
    'The attached image is the reference character. Keep the character exactly the same: same identity, head and body shape, colors, markings, outfit, accessories, proportions, line thickness and art style. It must be clearly recognisable as the same character.',
    `Change ONLY the facial expression and body pose to: ${what}.`,
    'Keep the same overall size and centering as the reference so the images can be used as a matching emoticon set.',
    formatFor(style),
    SAFETY,
  ].filter(Boolean).join('\n');
}

// «고개 갸웃»: 기준 캐릭터를 넣고 고개만 크게 기울인 1장. 브라우저가 기준 그림과 발밑·몸통 기준으로 맞춰 번갈아 보여 준다.
// 실험(.ref/motion/tilt_prompt.json): «레퍼런스와 같게, 머리만 기울여라»는 무시당해 3/3 정면 → «레퍼런스는 디자인만 참고, 새 동작» + 25도로 과장하니 성공.
function tiltPrompt(style = null) {
  return [
    styleLead(style),
    'Use the attached reference only for the character design (species, colors, markings, outfit, accessories, line style and art style).',
    "Draw a NEW pose: the character is tilting its whole head strongly to its side in a curious 'huh?' gesture — the head is clearly rotated about 25 degrees so that one ear (or one side of the head) is much lower than the other and the eyes form a slanted line, a small question mark floats near the head. Body upright, one paw raised.",
    'Keep the same overall size, body position and feet position as the reference.',
    formatFor(style),
    'It must be an original character. Do not depict any real person, celebrity, public figure, or any existing copyrighted or trademarked character. No text, letters, logos or watermarks except the small question mark.',
  ].filter(Boolean).join('\n');
}

// «짝꿍도 만들기»: 사용자의 기준 캐릭터를 레퍼런스로 넣고, 같은 그림체·같은 선·비율의 «짝 버전» 캐릭터 1장.
// hint: 브라우저(public/survey.js partnerToPrompt)가 만든 영어 한 줄 — 같은 종류·다른 색 또는 다른 종류.
// 짝꿍 표정 3장은 이 그림을 기준으로 기존 posePrompt 를 그대로 쓴다.
function partnerPrompt(hint, style = null) {
  return [
    styleLead(style),
    "The attached image is the user's emoticon character. Design its PARTNER character for a matching pair emoticon set (like a couple or best-friend version of the same series).",
    'Keep exactly the same art style, line style and line thickness, head-to-body proportions, overall size, level of detail and the same kind of accessories, so the two clearly look like a matching pair, but draw a different individual — not a copy.',
    hint ? `Partner (follow this): ${hint}` : '',
    'Pose: neutral, friendly default pose with a gentle smile, facing the viewer.',
    formatFor(style),
    SAFETY,
  ].filter(Boolean).join('\n');
}

module.exports = { EMOTIONS, STYLES, styleById, basePrompt, revisePrompt, posePrompt, tiltPrompt, partnerPrompt };
