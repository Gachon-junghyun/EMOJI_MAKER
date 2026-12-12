// 설문 화면의 선택지와 «답 → 공급자 프롬프트» 변환. 브라우저(app.js)와 node 시험에서 같이 쓴다.
// 공급자는 원래 글 두 칸(taste: 취향, situation: 상황)을 받는다. 설문 답을 여기서 그 두 칸으로 바꾸고,
// 실제 AI 에는 영어 지시(styleHint)를, 데모 모드에는 구조화된 선택(choices: 종류·색·장식)을 함께 보낸다.
// 성격·쓰는 곳은 데모 그림에는 넣지 않고 표정 추천(recommendEmotions)과 말투 문구(PHRASES)에만 쓴다.

export const SPECIES = [
  { id: 'bear', ko: '곰', en: 'a bear cub' },
  { id: 'cat', ko: '고양이', en: 'a cat' },
  { id: 'bunny', ko: '토끼', en: 'a bunny' },
  { id: 'puppy', ko: '강아지', en: 'a puppy' },
  { id: 'chick', ko: '병아리', en: 'a baby chick' },
  { id: 'blob', ko: '말랑이', en: 'a round squishy jelly-like blob creature' },
];

// 데모 모드 색 이름(lib/demo-draw.js COLORS)과 같은 id
export const COLORS = [
  { id: 'pink', ko: '분홍', hex: '#ffb6cb', en: 'pastel pink' },
  { id: 'orange', ko: '주황', hex: '#ffbe82', en: 'soft orange' },
  { id: 'yellow', ko: '노랑', hex: '#ffe278', en: 'butter yellow' },
  { id: 'mint', ko: '민트', hex: '#a0e8d6', en: 'mint' },
  { id: 'blue', ko: '하늘색', hex: '#96c8ff', en: 'sky blue' },
  { id: 'purple', ko: '보라', hex: '#cdb4fa', en: 'lavender purple' },
  { id: 'brown', ko: '갈색', hex: '#cda078', en: 'warm light brown' },
  { id: 'white', ko: '하양', hex: '#fafaf6', en: 'off-white' },
];

// 성격 → 얼굴·기본 포즈 분위기 (실제 AI), 표정 추천 (데모·실제 공통)
export const PERSONAS = [
  { id: 'cute', ko: '귀여움', desc: '애교 많고 사랑스러워요', en: 'cute and affectionate, sparkly eyes, sweet smile', emotions: ['joy', 'love', 'thanks'] },
  { id: 'chic', ko: '시크', desc: '무심한 듯 쿨해요', en: 'cool and nonchalant, half-lidded calm eyes, small confident smile', emotions: ['ok', 'sleepy', 'surprise'] },
  { id: 'quirky', ko: '엉뚱', desc: '장난기 많고 예측 불가', en: 'quirky and playful, a little goofy, mischievous grin', emotions: ['surprise', 'joy', 'angry'] },
  { id: 'gentle', ko: '순둥', desc: '순하고 느긋해요', en: 'gentle and easygoing, soft droopy eyes, relaxed smile', emotions: ['thanks', 'sleepy', 'joy'] },
  { id: 'bold', ko: '씩씩', desc: '밝고 힘이 넘쳐요', en: 'bold and energetic, bright eyes, big cheerful grin', emotions: ['ok', 'joy', 'angry'] },
];

// 쓰는 곳 → 분위기(실제 AI) + 표정 추천 조정 + 카드 아래 «이럴 때 보내요» 말투
export const USES = [
  { id: 'friends', ko: '친구 단톡', desc: '편하고 장난스럽게', ko2: '친구 단톡방 리액션용, 편하고 장난스러운 분위기', en: 'reactions in a group chat with close friends — casual and playful' },
  { id: 'couple', ko: '연인', desc: '다정하고 애교 있게', ko2: '연인과의 대화용, 다정하고 애교 있는 분위기', en: 'chatting with a partner — sweet and affectionate' },
  { id: 'family', ko: '가족', desc: '따뜻하고 예의 바르게', ko2: '가족 단톡방 인사용, 따뜻하고 예의 바른 분위기', en: 'a family group chat — warm and polite' },
  { id: 'work', ko: '회사 동료', desc: '무난하고 깔끔하게', ko2: '회사 동료와의 대화용, 무난하고 깔끔한 분위기', en: 'messaging coworkers — friendly but neat and professional' },
];

export const ACCESSORIES = [
  { id: 'hat', ko: '모자', en: 'a small round hat' },
  { id: 'ribbon', ko: '리본', en: 'a ribbon bow on the head' },
  { id: 'leaf', ko: '새싹', en: 'a tiny sprout with two leaves on top of the head' },
  { id: 'glasses', ko: '안경', en: 'round glasses' },
];

// 표정 카드 아래 «이럴 때 보내요» — 쓰는 곳(말투)마다 다르게
export const PHRASES = {
  joy: { friends: 'ㅋㅋㅋ 완전 좋아', couple: '너무 좋아 히히', family: '좋은 일 있어요!', work: '좋습니다!' },
  sad: { friends: '나 오늘 망함…', couple: '시무룩…', family: '조금 속상해요', work: '아쉽네요…' },
  surprise: { friends: '헐 진짜?', couple: '헉 정말?!', family: '어머나!', work: '앗, 확인했습니다!' },
  angry: { friends: '아 진짜 열받아', couple: '흥 삐졌어', family: '이건 좀…', work: '음… 다시 볼게요' },
  love: { friends: '사랑한다 친구야', couple: '사랑해', family: '사랑해요', work: '최고예요!' },
  sleepy: { friends: '졸려 죽겠다', couple: '잘 자 내 꿈 꿔', family: '먼저 잘게요', work: '퇴근하겠습니다' },
  thanks: { friends: 'ㄱㅅㄱㅅ', couple: '고마워 진짜', family: '감사합니다', work: '감사합니다!' },
  ok: { friends: 'ㅇㅋㅇㅋ', couple: '알겠어!', family: '네 알겠어요', work: '넵 확인했습니다' },
};

// 그림 위에 얹는 짧은 글 추천 (표정 × 쓰는 곳, 2~5자). 카카오 «지금 인기» 상위작 상당수가 «간다!»·«울먹»·«좋았스!» 처럼
// 짧은 글자를 얹는다(README «카카오 인기 분석»). 글자는 AI 가 아니라 브라우저가 Jua 글꼴로 그린다(motion.js drawCaption).
export const CAPTIONS = {
  joy: { friends: '개좋아!', couple: '좋아♥', family: '좋아요', work: '넵!' },
  sad: { friends: '울먹', couple: '시무룩', family: '속상해요', work: '아쉽네요' },
  surprise: { friends: '헐!', couple: '헉!?', family: '어머나!', work: '앗!' },
  angry: { friends: '킹받네', couple: '흥!', family: '이건좀…', work: '음…' },
  love: { friends: '사랑해', couple: '사랑해♥', family: '사랑해요', work: '최고예요' },
  sleepy: { friends: '졸려…', couple: '잘자♥', family: '잘게요', work: '퇴근!' },
  thanks: { friends: 'ㄱㅅㄱㅅ', couple: '고마워♥', family: '감사해요', work: '감사합니다' },
  ok: { friends: 'ㅇㅋ!', couple: '알겠어♥', family: '네네!', work: '확인!' },
};
export const CAPTION_MAX = 8; // 직접 고칠 때 최대 글자 수 (360px GIF 에서 읽히는 크기를 지키려고)
/** 표정 id · 쓰는 곳 id → 추천 글 (모르는 표정이면 빈 글) */
export function recommendCaption(emotion, use) {
  const row = CAPTIONS[emotion];
  return row ? row[use] || row.friends : '';
}

/** 화면 읽기용 색 이름: «하늘색»·«갈색»처럼 이미 «색»으로 끝나면 덧붙이지 않는다 */
export const colorLabel = (c) => (/색$/.test(c.ko) ? c.ko : `${c.ko}색`);

// 짝꿍 색 추천: 같은 동물이면 처음에 골라 둘 다른 색 (커플 짝 버전에서 흔한 분홍↔하늘 같은 짝)
const PARTNER_COLOR = { pink: 'blue', blue: 'pink', yellow: 'mint', mint: 'yellow', orange: 'purple', purple: 'orange', brown: 'white', white: 'brown' };
export function suggestPartnerColor(color) {
  return PARTNER_COLOR[color] || 'pink';
}

const find = (list, id) => list.find((x) => x.id === id) || null;

/**
 * 짝꿍 고르기 → 공급자 입력
 * @param {object} a 내 설문 답 (species·speciesText·color)
 * @param {{kind:'color'|'species', color?:string, species?:string}} p
 * @returns {{hint:string, choices:{species:string|null, color:string|null}}}
 *   hint: 실제 AI 에 보내는 영어 한 줄 (lib/prompts.js partnerPrompt) · choices: 데모가 그림에 그대로 반영
 */
export function partnerToPrompt(a = {}, p = {}) {
  if (p.kind === 'species') {
    const sp = find(SPECIES, p.species);
    return {
      hint: `A different species: ${sp ? sp.en : 'another cute animal'}. Keep the same main body color as the reference.`,
      choices: { species: sp ? sp.id : null, color: null },
    };
  }
  const col = find(COLORS, p.color);
  return {
    hint: `The same species as the reference, but with a different main body color: ${col ? `${col.en} (${col.hex})` : 'a different pastel color'}.`,
    choices: { species: null, color: col ? col.id : null },
  };
}

/**
 * 설문 답 → 공급자 입력
 * @param {{species?:string, speciesText?:string, color?:string, persona?:string, use?:string, accessories?:string[]}} a
 * @returns {{taste:string, situation:string, styleHint:string, choices:object, summary:string[]}}
 *   taste/situation: 한국어 설명문(공급자가 원래 받던 두 칸, 서버 상한 300/200자 안)
 *   styleHint: 실제 AI 에 덧붙이는 영어 지시 (lib/prompts.js basePrompt)
 *   choices: 데모 모드가 그림에 그대로 반영하는 값 (종류·색·장식)
 */
export function surveyToPrompt(a = {}) {
  const sp = find(SPECIES, a.species);
  const custom = (a.speciesText || '').trim().slice(0, 40);
  const isHex = /^#[0-9a-f]{6}$/i.test(a.color || '');
  const col = find(COLORS, a.color);
  const per = find(PERSONAS, a.persona);
  const use = find(USES, a.use);
  const accs = (a.accessories || []).map((id) => find(ACCESSORIES, id)).filter(Boolean);

  const what = sp ? sp.ko : custom || '동글동글한 동물';
  const colorKo = col ? `${col.ko.replace(/색$/, '')}색` : isHex ? `${a.color.toLowerCase()} 색` : '';
  const taste = [
    `${colorKo ? colorKo + ' ' : ''}${what} 캐릭터`,
    per ? `성격은 ${per.ko}(${per.desc})` : '',
    accs.length ? `꾸미기: ${accs.map((x) => x.ko).join(', ')}` : '',
  ].filter(Boolean).join('. ').slice(0, 300);
  const situation = use ? use.ko2.slice(0, 200) : '';

  const styleHint = [
    sp ? `Character type: ${sp.en}.` : custom ? `Character type (user's own words, may be Korean): "${custom}".` : '',
    col ? `Main body color: ${col.en} (${col.hex}).` : isHex ? `Main body color: ${a.color.toLowerCase()}.` : '',
    per ? `Personality: ${per.en} — show it in the face and the default pose.` : '',
    use ? `Usage: ${use.en}; match this mood.` : '',
    accs.length ? `Accessories: ${accs.map((x) => x.en).join(', ')}.` : 'No accessories.',
  ].filter(Boolean).join(' ');

  const choices = {
    species: sp ? sp.id : null,
    color: col ? col.id : isHex ? a.color.toLowerCase() : null,
    accessories: (a.accessories || []).filter((id) => find(ACCESSORIES, id)),
  };
  const summary = [
    `종류 ${what}`, colorKo ? `색 ${col ? col.ko : a.color.toLowerCase()}` : '', per ? `성격 ${per.ko}` : '',
    use ? `쓰는 곳 ${use.ko}` : '', accs.length ? `꾸미기 ${accs.map((x) => x.ko).join('·')}` : '꾸미기 없음',
  ].filter(Boolean);
  return { taste, situation, styleHint, choices, summary };
}

/** 성격·쓰는 곳 → 처음에 골라 둘 표정 3개 */
export function recommendEmotions(a = {}) {
  const per = find(PERSONAS, a.persona);
  const list = per ? per.emotions.slice() : ['joy', 'sad', 'surprise'];
  if (a.use === 'work' && list.includes('love')) list[list.indexOf('love')] = list.includes('ok') ? 'surprise' : 'ok';
  if (a.use === 'work' && list.includes('angry')) list[list.indexOf('angry')] = list.includes('thanks') ? 'surprise' : 'thanks';
  if (a.use === 'couple' && !list.includes('love')) list[2] = 'love';
  if (a.use === 'family' && !list.includes('thanks')) list[2] = 'thanks';
  for (const f of ['joy', 'thanks', 'ok', 'surprise']) if (new Set(list).size < 3) list.push(f);
  return [...new Set(list)].slice(0, 3);
}
