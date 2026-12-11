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

function basePrompt(taste, situation) {
  return [
    'Design a brand-new emoticon character from the user description below (the user may write in Korean).',
    `User taste / character description: """${taste}"""`,
    situation ? `Where the user wants to use it / mood: """${situation}"""` : '',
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
