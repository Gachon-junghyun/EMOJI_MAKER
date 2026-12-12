// 글자 → 감정 추정 사전 검사 (public/survey.js textMood · moodMismatch). node tools/mood-check.js
//   1) 추천 글(표정 × 쓰는 곳 + «다른 말» 목록)은 모두 자기 표정과 «맞음» — 처음 화면에 «이 말에 맞게 다시 그리기»가 뜨지 않게
//   2) 사용자 시험 그대로: «개좋아!»(기쁨) → «출근 싫어» 로 바꾸면 «안 맞음», 다시 그릴 표정은 화남(짜증)
'use strict';
(async () => {
  const S = await import('../public/survey.js');
  let fail = 0;
  const ok = (c, m) => { console.log(`  ${c ? 'OK ' : 'NG '} ${m}`); if (!c) fail++; };
  const bad = [];
  let n = 0;
  for (const e of Object.keys(S.CAPTIONS)) for (const u of ['friends', 'couple', 'family', 'work']) {
    for (const t of S.captionList(e, u)) { n++; const m = S.moodMismatch(t, e); if (m) bad.push(`${e}/${u} «${t}» → ${m.id}`); }
  }
  ok(!bad.length, `추천 글 ${n}개가 자기 표정과 맞음${bad.length ? ': ' + bad.join(', ') : ''}`);
  const cases = [
    ['출근 싫어', 'joy', 'angry'], ['월요일…', 'joy', 'angry'], ['킹받네', 'joy', 'angry'], ['안 좋아', 'joy', 'sad'],
    ['ㅠㅠ', 'joy', 'sad'], ['잘자', 'joy', 'sleepy'], ['고마워', 'angry', 'thanks'], ['사랑해', 'sad', 'love'],
    ['헐 대박', 'sleepy', 'surprise'], ['개좋아!', 'sad', 'joy'], ['싫어', 'love', 'angry'],
  ];
  for (const [t, now, want] of cases) {
    const m = S.moodMismatch(t, now);
    ok(m && m.emotion === want, `«${t}» (지금 ${now}) → 안 맞음, 다시 그릴 표정 ${m ? m.emotion : '없음'} (원함 ${want})`);
  }
  for (const [t, now] of [['개좋아!', 'joy'], ['출근 싫어', 'angry'], ['출근 싫어', 'sad'], ['음…', 'joy'], ['', 'joy'], ['ㅇㅋ', 'joy']]) {
    ok(!S.moodMismatch(t, now), `«${t}» (지금 ${now}) → 맞음 / 모름`);
  }
  console.log(`\n결과: ${fail ? `실패 ${fail}건` : '모두 통과'}`);
  process.exit(fail ? 1 : 0);
})();
