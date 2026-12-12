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

// «다른 말» 버튼으로 차례로 바꿔 보는 추천 (표정마다 말투 두 가지: 편한 말 = 친구 단톡·연인, 높임말 = 가족·회사).
// 맨 앞은 위 CAPTIONS(표정 × 쓰는 곳 추천 1개), 그다음 이 목록에서 겹치지 않는 것. 모두 8자 이하.
// ♥·♡·… 는 Jua 에 없어 Pretendard 가 대신 그린다(tools/caption-glyph-check.js 로 글꼴 두 개에 다 있는지 확인).
export const CAPTION_MORE = {
  joy: { casual: ['개좋아!', '신난다', 'ㅋㅋㅋ', '야호!', '히히', '좋아♥'], polite: ['좋아요', '신나요!', '기뻐요', '넵!', '최고예요'] },
  sad: { casual: ['힝..', '울먹', 'ㅠㅠ', '시무룩', '흑흑', '속상해'], polite: ['속상해요', '아쉽네요', '흑흑..', '슬퍼요ㅠ', '시무룩'] },
  surprise: { casual: ['헐!', '헉!?', '대박!!', '깜놀!', '뭐야?!', '어머나!'], polite: ['어머나!', '앗!', '헉!', '놀랐어요', '정말요?!'] },
  angry: { casual: ['킹받네', '흥!', '부글부글', '빡침!', '으으!', '이건좀…'], polite: ['이건좀…', '음…', '흠..', '곤란해요', '으으'] },
  love: { casual: ['사랑해', '사랑해♥', '쪽♥', '좋아해', '최고야', '하트뿅~'], polite: ['사랑해요', '최고예요', '감동이에요', '좋아요♥', '짱이에요'] },
  sleepy: { casual: ['잘자!', '쿨쿨', '졸려…', '잘자♥', '굿밤~', '하암..'], polite: ['잘게요', '주무세요~', '졸려요…', '굿밤!', '퇴근!'] },
  thanks: { casual: ['ㄱㅅㄱㅅ', '고마워!', '감동ㅠㅠ', '땡큐!', '고마워♥', '최고!'], polite: ['감사해요', '감사합니다', '고마워요!', '덕분이에요', '감동ㅠㅠ'] },
  ok: { casual: ['ㅇㅋ!', '오케이~', '콜!', '넵!', '알겠어♥', '좋아!'], polite: ['네네!', '확인!', '넵!', '알겠어요', '좋아요!'] },
};
const TONE = { friends: 'casual', couple: 'casual', family: 'polite', work: 'polite' };
/** 표정 id · 쓰는 곳 id → 차례로 보여 줄 추천 글 목록 (첫 번째가 기본 추천) */
export function captionList(emotion, use) {
  const row = CAPTIONS[emotion];
  if (!row) return [''];
  const more = (CAPTION_MORE[emotion] || {})[TONE[use] || 'casual'] || [];
  return [...new Set([row[use] || row.friends, ...more])];
}
/** 표정 id · 쓰는 곳 id → 추천 글 (모르는 표정이면 빈 글) */
export function recommendCaption(emotion, use) {
  return captionList(emotion, use)[0];
}

// ---------- 글자 → 감정 추정 (10단계 «이 말에 맞게 표정 다시 그리기») ----------
// 작은 낱말 사전. 위에서부터 먼저 걸리는 것 하나 (짜증·싫음을 맨 앞에: «출근 싫어»·«안 좋아» 가 웃음으로 안 가게).
//   emotion: 다시 그릴 때 쓸 표정 (lib/prompts.js EMOTIONS id) · fits: 이 글과 어울리는 표정들 (지금 표정이 여기 없으면 «안 맞음»)
// 추천 글(CAPTIONS·CAPTION_MORE)은 모두 자기 표정과 맞게 나온다 (tools/mood-check.js 로 확인).
export const MOODS = [
  { id: 'annoyed', ko: '짜증', emotion: 'angry', fits: ['angry', 'sad'],
    re: /싫|출근|월요일|짜증|킹받|빡|열받|화나|화남|흥|부글|아오|귀찮|야근|노노|안\s?돼|거절|그만|으으|곤란|극혐|ㅡㅡ|-_-/ },
  { id: 'sleepy', ko: '졸림', emotion: 'sleepy', fits: ['sleepy'], re: /잘\s?자|잘게|주무|졸려|졸리|졸림|쿨쿨|하암|굿밤|굿나잇|피곤|퇴근|zz/i },
  { id: 'ok', ko: '오케이', emotion: 'ok', fits: ['ok', 'joy', 'thanks'], re: /ㅇㅋ|오케이|\bok\b|콜|넵|네네|알겠|확인|접수|당연/i },
  { id: 'thanks', ko: '고마움', emotion: 'thanks', fits: ['thanks', 'love', 'joy'], re: /고마|감사|ㄱㅅ|땡큐|thx|덕분|감동/i },
  { id: 'sad', ko: '슬픔', emotion: 'sad', fits: ['sad'], re: /슬프|슬퍼|ㅠ|ㅜ|힝|울먹|울어|울고|엉엉|눈물|속상|시무룩|아쉽|흑|우울|안\s?좋|망했|망함/ },
  { id: 'surprise', ko: '놀람', emotion: 'surprise', fits: ['surprise'], re: /헐|헉|대박|깜놀|놀람|놀랐|놀라|뭐야|어머|앗|진짜\?|정말\?|정말요|\?!|!\?/ },
  { id: 'love', ko: '사랑', emotion: 'love', fits: ['love', 'joy', 'thanks'], re: /사랑|좋아해|하트|쪽|♥|♡|보고\s?싶|러브|뽀뽀/ },
  { id: 'joy', ko: '웃음', emotion: 'joy', fits: ['joy', 'ok', 'love', 'thanks'], re: /좋아|좋다|좋았|신나|신난|ㅋㅋ|ㅎㅎ|야호|히히|기뻐|기쁘|행복|최고|짱|굿|웃|럭키|축하/ },
];
/** 글 → 감정 (모르면 null) */
export function textMood(text) {
  const t = cleanLine(text, 40);
  if (!t) return null;
  return MOODS.find((m) => m.re.test(t)) || null;
}
/** 이 글이 지금 표정(emotion id)과 안 맞는지. 모르는 글·모르는 표정은 «맞음»으로 본다(괜히 다시 그리자고 하지 않게) */
export function moodMismatch(text, emotionId) {
  const m = textMood(text);
  if (!m) return null;
  return m.fits.includes(emotionId) ? null : m;
}

// ---------- 사용자가 직접 적는 한 줄 (이미지 프롬프트로 들어간다) ----------
export const USE_TEXT_MAX = 60;     // 쓰는 곳 «기타 — 직접 적기»
export const STYLE_EXTRA_MAX = 80;  // 그림체 «선이나 느낌을 더 적어 볼까요?»
/** 줄바꿈·제어 문자를 빼고 공백을 하나로, 최대 글자 수까지 (서버 api/generate.js 도 같은 규칙으로 다시 검사) */
export function cleanLine(s, max) {
  return String(s || '').replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
// 기타 상황 낱말 → 가까운 쓰는 곳 말투 (글자 추천·표정 추천용). 못 찾으면 친구 단톡(편한 말).
const USE_WORDS = [
  ['work', /회사|직장|동료|팀장|상사|부장|과장|업무|출근|퇴근|거래처|선배님|교수님|알바/],
  ['family', /엄마|아빠|부모|가족|효도|할머니|할아버지|이모|삼촌|고모|어머니|아버지|시댁|친정|형제|자매/],
  ['couple', /연인|애인|남친|여친|남자친구|여자친구|커플|자기|썸|신랑|신부|남편|아내|와이프|사랑/],
  ['friends', /친구|단톡|동아리|동기|학교|과팅|밈|게임|모임|반톡|친한/],
];
export function inferUse(text) {
  const t = String(text || '');
  for (const [id, re] of USE_WORDS) if (re.test(t)) return id;
  return 'friends';
}
/** 설문 답의 쓰는 곳 → 말투를 고를 때 쓸 4가지 중 하나 (기타면 적은 낱말로) */
export const toneUse = (a = {}) => (a.use === 'custom' ? inferUse(a.useText) : a.use || 'friends');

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
  // 기타 — 직접 적기: 적은 글은 styleHint 에 넣지 않고 따로 보낸다(서버가 길이를 다시 재고 따옴표로 감싸 프롬프트에 넣는다)
  const useText = a.use === 'custom' ? cleanLine(a.useText, USE_TEXT_MAX) : '';
  const styleExtra = cleanLine(a.styleExtra, STYLE_EXTRA_MAX);
  const accs = (a.accessories || []).map((id) => find(ACCESSORIES, id)).filter(Boolean);

  const what = sp ? sp.ko : custom || '동글동글한 동물';
  const colorKo = col ? `${col.ko.replace(/색$/, '')}색` : isHex ? `${a.color.toLowerCase()} 색` : '';
  const taste = [
    `${colorKo ? colorKo + ' ' : ''}${what} 캐릭터`,
    per ? `성격은 ${per.ko}(${per.desc})` : '',
    accs.length ? `꾸미기: ${accs.map((x) => x.ko).join(', ')}` : '',
  ].filter(Boolean).join('. ').slice(0, 300);
  const situation = use ? use.ko2.slice(0, 200) : useText ? '사용자가 직접 적은 상황(아래 따옴표)' : '';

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
    use ? `쓰는 곳 ${use.ko}` : useText ? `쓰는 곳 ${useText}` : '', accs.length ? `꾸미기 ${accs.map((x) => x.ko).join('·')}` : '꾸미기 없음',
  ].filter(Boolean);
  return { taste, situation, styleHint, choices, summary, useText, styleExtra };
}

/** 성격·쓰는 곳 → 처음에 골라 둘 표정 3개 */
export function recommendEmotions(a0 = {}) {
  const a = { ...a0, use: toneUse(a0) };
  const per = find(PERSONAS, a.persona);
  const list = per ? per.emotions.slice() : ['joy', 'sad', 'surprise'];
  if (a.use === 'work' && list.includes('love')) list[list.indexOf('love')] = list.includes('ok') ? 'surprise' : 'ok';
  if (a.use === 'work' && list.includes('angry')) list[list.indexOf('angry')] = list.includes('thanks') ? 'surprise' : 'thanks';
  if (a.use === 'couple' && !list.includes('love')) list[2] = 'love';
  if (a.use === 'family' && !list.includes('thanks')) list[2] = 'thanks';
  for (const f of ['joy', 'thanks', 'ok', 'surprise']) if (new Set(list).size < 3) list.push(f);
  return [...new Set(list)].slice(0, 3);
}
