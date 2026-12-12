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

const FORMAT =
  'Format: one single character only, full body, centered in a square canvas with even padding on all sides, facing the viewer. Isolated on a transparent background. No ground, no shadow, no frame, no outer glow, no white outline around the silhouette.';

const STYLE =
  'Style: cute messenger emoticon / sticker character, chibi proportions (big head, small body), clean bold dark outlines, flat soft colors, simple shapes that stay readable when shown at 360x360 pixels.';

// 그림 레퍼런스(사용자가 그린 낙서·자기 그림)를 입력 이미지로 함께 넣을 때 덧붙이는 지시.
// 문서 팁(docs/SOURCES.md): 투명 배경을 원하면 «white/solid background» 같은 배경 지시를 넣지 말 것 → 배경은 «무시하라»고만 한다.
const REFERENCE =
  'The attached image is a rough reference drawn or made by the user (it may be a quick doodle). Follow its shape, composition/pose and colors, and redraw it as a clean-line emoticon character: tidy bold outlines, smooth flat colors, cute and polished. Ignore the paper, canvas or background of the reference and any stray marks. Do not add any text or letters.';

// styleHint: 설문 화면(종류·색·성격·쓰는 곳·장식)에서 만든 영어 지시. public/survey.js 의 surveyToPrompt 참고.
function basePrompt(taste, situation, { withReference = false, styleHint = '' } = {}) {
  return [
    withReference
      ? 'Design a brand-new emoticon character based on the attached reference drawing and the user description below (the user may write in Korean).'
      : 'Design a brand-new emoticon character from the user description below (the user may write in Korean).',
    withReference ? REFERENCE : '',
    taste ? `User taste / character description: """${taste}"""` : '',
    situation ? `Where the user wants to use it / mood: """${situation}"""` : '',
    styleHint ? `The user picked these options step by step (follow them): ${styleHint}` : '',
    STYLE,
    'Pose: neutral, friendly default pose with a gentle smile.',
    FORMAT,
    SAFETY,
  ].filter(Boolean).join('\n');
}

function revisePrompt(revision) {
  return [
    'The attached image is the reference character. Recreate exactly the same character (same identity, face shape, colors, outfit, proportions, line style, framing and scale).',
    `Apply ONLY this one change requested by the user (may be Korean): """${revision}"""`,
    'Do not change anything else.',
    FORMAT,
    SAFETY,
  ].join('\n');
}

function posePrompt(emotionId, customText) {
  const e = EMOTIONS[emotionId];
  const what = e ? e.en : `expressing: """${customText || emotionId}"""`;
  return [
    'The attached image is the reference character. Keep the character exactly the same: same identity, head and body shape, colors, markings, outfit, accessories, proportions, line thickness and art style. It must be clearly recognisable as the same character.',
    `Change ONLY the facial expression and body pose to: ${what}.`,
    'Keep the same overall size and centering as the reference so the images can be used as a matching emoticon set.',
    FORMAT,
    SAFETY,
  ].join('\n');
}

module.exports = { EMOTIONS, basePrompt, revisePrompt, posePrompt };
