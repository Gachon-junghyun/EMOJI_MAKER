// 나만의 이모티콘 — 설문형 단계 화면. 한 화면에 질문 하나, 고르면 다음으로.
//   0 시작·동의 → 1 종류 → 2 색 → 3 그림체(견본 23장) → 3.5 그림체 자세히(선택, 한 줄) → 4 성격 → 5 쓰는 곳(+기타 직접 적기) → 6 꾸미기 → 7 그림(선택)
//   → 8 캐릭터 시안(고치기) → 9 표정 3개 고르기 → 10 글자 넣기 → 11 움직임 고르기·GIF 미리보기 → 12 완성·내려받기
//   → (선택) 13 짝꿍 고르기 → 14 짝꿍 완성(둘이 나란히, 각각 저장)
//   20 어디부터 고칠까요? — 시작 화면 «내 이모티콘» 카드·«번호로 찾기»·완성 화면 «고치기»에서. 고른 단계로 바로 간다.
// 저장: 단계를 넘어갈 때마다 자동으로 이 브라우저(IndexedDB) + 서버 저장소(/api/project, 있을 때만)에 «이모티콘 번호»로 (public/store.js)
// 서버(/api/generate)·공급자·GIF·그림판 기능은 그대로 쓰고 화면 흐름만 여기서 맡는다.
import { makeGif, labeledPng, renderStill, composeStill, captionLayout, ensureCaptionFont, loadImage, alphaBBox, MOTIONS, CAPTION_COLORS, CAPTION_SIZES, CAPTION_DEFAULT } from './motion.js';
import { setupRefPad } from './refpad.js';
import * as store from './store.js';
import { makeZip } from './zip.js';
import { SPECIES, COLORS, PERSONAS, USES, ACCESSORIES, CAPTION_MAX, USE_TEXT_MAX, STYLE_EXTRA_MAX, surveyToPrompt, recommendEmotions, captionList, toneUse, cleanLine, colorLabel, suggestPartnerColor, partnerToPrompt, textMood, moodMismatch } from './survey.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const SAVE = new URLSearchParams(location.search).has('save'); // 로컬 검증용: node server.js --save 와 함께
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const DEFAULT_STYLE = 's21_softline'; // 얇은 선 말랑이 (카카오 «지금 인기» 상위 40 에서 가장 많은 그림체)

const S = {
  step: 0, busy: false, limited: false, mode: null, emoList: [],
  a: { species: null, speciesText: '', color: null, style: DEFAULT_STYLE, styleExtra: '', persona: null, use: null, useText: '', accessories: [], accNone: false, accDone: false },
  refView: null,             // 6단계 안에서: null(고르기) | 'draw' | 'upload'
  base: null, baseSig: null, baseNote: '', applied: [], revNotes: [], usedRef: null,
  emotions: [], emoFor: null, // 표정 추천을 어떤 답으로 했는지
  poses: [], posesSig: null, selected: [], gif: null,
  styles: [],                // public/styles.json (id·label) — 견본 카드
  motion: 'kkadak', tilt: null, tiltFor: null, // 움직임 · «고개 갸웃» AI 원화(기준 그림마다 1장)
  cap: { on: true, use: null, texts: [], idx: [], styles: [], for: null }, // 10단계 글자: 표정 그림마다 한 줄 + «다른 말» 순번 + 위치·크기·색 (for: 어떤 표정 세트에 맞춘 글인지)
  capEdit: null,             // 10단계 안에서 글자 옮기기 화면을 연 그림 번호 (null = 목록)
  pk: { kind: null, color: null, species: null },      // 13단계 짝꿍 고르기
  partner: null,                                        // { sig, base, poses, gif }
  // 저장 (이모티콘 번호)
  pid: null, created: null, projDb: false,   // 번호 · 처음 만든 시각 · 이 번호가 서버 저장소에도 있는지
  maxStep: 0, lastWork: 1, gifOn: false,     // 가장 멀리 간 단계 · 마지막으로 있던 단계 · 완성에 움직이는 그림을 넣었는지
  db: false, storageFull: false,             // 서버에 저장소가 연결됐는지 · 이 브라우저 저장 공간이 찼는지
  // 이전 버전: 고치기·다시 뽑기·표정 다시 그리기 때마다 바로 전 그림을 버리지 않고 보관 (최근 것이 앞, 최대 5개씩. 저장에 같이)
  vers: { base: [], pose: [] },              // base: [{dataUrl, at}] · pose[i]: [{id, label, dataUrl, say?, at}]
  cmp: null,                                 // 21 비교 화면: { kind: 'base'|'pose', i, k, ask }
  accHist: [], emoHist: [],                  // 6 꾸미기 · 9 표정 고르기 «방금 선택 되돌리기» (그 단계에 있는 동안만)
  filesP: null,                              // 완성 화면 파일 (한 번에 저장 · 카톡으로 보내기)
};
const VERSIONS = 5;
const pushVer = (list, v) => { list.unshift(v); if (list.length > VERSIONS) list.length = VERSIONS; };
const poseVers = (i) => (S.vers.pose[i] ||= []);
function keepPoseVersion(i) {
  const p = S.poses[i];
  if (p && p.dataUrl) pushVer(poseVers(i), { id: p.id, label: p.label, dataUrl: p.dataUrl, ...(p.say ? { say: p.say } : {}), at: Date.now() });
}
const isEmo = (id) => S.emoList.some((e) => e.id === id);
// 실제 AI 모드에서만 «AI 생성» 배지를 그림에 그린다 (데모 그림은 AI 가 그린 것이 아니다)
const badgeOn = () => !!(S.mode && !S.mode.demo) && $('#optBadge').checked;
// 표정 그림 i 에 얹을 글자 («글자 없이»면 빈 글)
const captionFor = (i) => (S.cap.on ? (S.cap.texts[i] || '').trim() : '');
// 표정 그림 i 의 글자 위치·크기·색 (10단계 «글자 옮기기»에서 고침. PNG·GIF·짝꿍 모두 같은 번호 그림에 같은 설정)
const capStyleFor = (i) => ({ ...CAPTION_DEFAULT, ...(S.cap.styles[i] || {}) });
// 서버로 보내는 그림체·사용자 글: 기준·고치기·표정·갸웃·짝꿍 모두 같은 요청 (서버가 다시 길이를 재고 따옴표로 감싼다)
const userFields = () => ({
  style: S.a.style,
  styleExtra: S.a.styleExtra || undefined,
  useText: S.a.use === 'custom' && S.a.useText ? S.a.useText : undefined,
});

// ---------- 공통 ----------
function toast(msg, ms = 3500) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms);
}
async function api(body) {
  const r = await fetch('/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: `서버 오류 (${r.status})` }));
  if (!r.ok) throw Object.assign(new Error(j.error || `서버 오류 (${r.status})`), { status: r.status });
  return j;
}

// ---------- 하루 한도 (서버 429) ----------
// 안내는 회색 설명 글이 아니라 «만들기» 버튼 자리에 쓴다: 만드는 버튼들의 글이 바뀌고 눌러도 아무 일도 없다.
const GEN_BUTTONS = ['#useDraw', '#useUpload', '#btnRevise', '#btnPoses', '#tiltAgain', '#btnPartner', '#refChoose [data-ref="skip"] .t'];
const LIMIT_TEXT = '오늘은 여기까지 만들 수 있어요';
function hitLimit(e) {
  if (e.status !== 429) return false;
  S.limited = true;
  renderLimit();
  return true;
}
function renderLimit() {
  if (!S.limited) return;
  for (const sel of GEN_BUTTONS) {
    const el = $(sel); if (!el) continue;
    el.textContent = LIMIT_TEXT;
    (el.closest('button') || el).setAttribute('aria-disabled', 'true');
  }
  $$('#poses .pose > .btn.again, #caps .redraw, #cmpRemake').forEach((b) => { b.textContent = LIMIT_TEXT; b.setAttribute('aria-disabled', 'true'); });
}
// 실제 모드 비용 보호: 만드는 중이거나(중복 클릭·Enter 반복) 한도에 걸렸으면 새 요청을 보내지 않는다
const blocked = () => S.busy || S.limited;
async function saveForCheck(name, blobOrUrl) {
  if (!SAVE) return;
  const blob = typeof blobOrUrl === 'string' ? await (await fetch(blobOrUrl)).blob() : blobOrUrl;
  await fetch(`/__save?name=${encodeURIComponent(name)}`, { method: 'POST', body: blob }).catch(() => {});
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// 짧은 문자열 해시 (같은 입력이면 다시 만들지 않으려고)
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };

// ---------- 생성 중 화면 ----------
// 걸리는 시간·모드 안내 글은 두지 않는다 (통통 튀는 캐릭터가 «만드는 중»을 보여 준다)
function loading(on, title = '만드는 중…') {
  S.busy = on;
  $('#loading').hidden = !on;
  $('#app').classList.toggle('is-busy', on);
  if (on) $('#loadTitle').textContent = title;
}

// ---------- 진행 표시 ----------
const GROUPS = [
  { name: '캐릭터', steps: [1, 2, 3, 3.5, 4, 5, 6, 7] }, // 3.5 그림체 자세히는 3번 질문의 이어짐 (단계 수는 7개 그대로)
  { name: '시안', steps: [8] },
  { name: '표정', steps: [9, 10, 11] },
  { name: '완성', steps: [12, 13, 14] },
];
function renderProgress() {
  const g = GROUPS.findIndex((x) => x.steps.includes(S.step));
  $('#progress').hidden = S.step === 0 || S.step >= 20;
  $$('#progress li').forEach((li, i) => {
    li.className = i < g ? 'done' : i === g ? 'now' : '';
    if (i === g) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
  });
  if (g < 0) return;
  const grp = GROUPS[g];
  const whole = grp.steps.filter(Number.isInteger);
  $('#stageName').textContent = grp.steps.length > 1 && g === 0
    ? `${grp.name} · ${whole.indexOf(Math.floor(S.step)) + 1}/${whole.length}`
    : grp.name;
}

// ---------- 단계 이동 (뒤로 가기 = 브라우저 뒤로 가기와 같다) ----------
function canShow(n) {
  const a = S.a;
  if (n <= 0) return true;
  if (n === 20) return !!S.pid && $('#agree').checked; // 어디부터 고칠까요? (불러온 이모티콘이 있을 때)
  if (n === 21) return !!(S.cmp && verList().length && (S.cmp.kind === 'base' ? S.base : S.poses[S.cmp.i] && S.poses[S.cmp.i].dataUrl)); // 이전 버전 비교
  if (!$('#agree').checked) return false;
  if (n >= 2 && !a.species && !a.speciesText) return false;
  if (n >= 3 && !a.color) return false;
  if (n > 3 && !a.style) return false;
  if (n >= 5 && !a.persona) return false;
  if (n >= 6 && !a.use) return false;
  if (n >= 6 && a.use === 'custom' && !a.useText) return false;
  if (n >= 7 && !a.accDone) return false;
  if (n >= 8 && !S.base) return false;
  if (n >= 10 && !S.poses.some((p) => p.dataUrl)) return false;
  if (n >= 14 && !(S.partner && S.partner.poses.some((p) => p.dataUrl))) return false;
  return true;
}
function show(n, dir = 1) {
  const prev = S.step;
  S.step = n;
  if (prev !== n) { $('#toast').hidden = true; S.accHist = []; S.emoHist = []; } // 앞 단계 안내·«방금 선택 되돌리기» 기록은 지운다
  for (const sec of $$('.screen')) {
    const on = Number(sec.dataset.step) === n;
    sec.hidden = !on;
    sec.classList.remove('in-fwd', 'in-back');
    if (on && prev !== n && !REDUCED) { void sec.offsetWidth; sec.classList.add(dir > 0 ? 'in-fwd' : 'in-back'); }
  }
  $('#back').hidden = n === 0;
  renderProgress();
  if (n >= 1 && n <= 14) { S.lastWork = n; S.maxStep = Math.max(S.maxStep, n); scheduleSave(); } // 단계를 넘어갈 때마다 자동 저장
  renderPid();
  RENDER[n]?.();
  window.scrollTo(0, 0);
  qEl(n)?.focus({ preventScroll: true });
}
// 질문 제목 (3.5 단계는 id «q3_5»)
const qEl = (n) => document.getElementById(`q${String(n).replace('.', '_')}`);
function go(n) {
  if (S.busy) return;
  history.pushState({ step: n }, '');
  show(n, n >= S.step ? 1 : -1);
}
window.addEventListener('popstate', (e) => {
  let n = e.state && typeof e.state.step === 'number' ? e.state.step : 0;
  if (S.busy) { history.pushState({ step: S.step }, ''); return; } // 만드는 중에는 그대로
  if (n === 21 && !canShow(21)) n = S.cmp && S.cmp.kind === 'base' ? 8 : 10;
  if (n === 20 && !canShow(20)) n = 0;
  while (n > 0 && !canShow(n)) n = Number.isInteger(n) ? n - 1 : Math.floor(n);
  if (S.step === 7 && S.refView && n === 7) S.refView = null;
  S.capEdit = null; // 글자 옮기기 화면은 뒤로 가기·앞으로 가기에서 닫는다
  show(n, n >= S.step ? 1 : -1);
});
$('#back').addEventListener('click', () => {
  if (S.busy) return;
  if (S.step === 7 && S.refView) { S.refView = null; RENDER[7](); $('#q7').focus(); return; } // 그림판 → 방법 고르기
  if (S.step === 8 && !$('#reviseBox').hidden) { toggleRevise(false); return; }
  if (S.step === 10 && S.capEdit != null) { closeCapEdit(); return; } // 글자 옮기기 → 글자 목록
  history.back();
});
// 새 이모티콘으로: 답·그림·번호를 모두 비운다 (저장된 이모티콘은 그대로 남는다)
function resetState() {
  clearTimeout(saveTimer); savedSeq = changeSeq;
  Object.assign(S.a, { species: null, speciesText: '', color: null, style: DEFAULT_STYLE, styleExtra: '', persona: null, use: null, useText: '', accessories: [], accNone: false, accDone: false });
  Object.assign(S, { refView: null, base: null, baseSig: null, poses: [], posesSig: null, selected: [], gif: null, emoFor: null, emotions: [], motion: 'kkadak', tilt: null, tiltFor: null,
    cap: { on: true, use: null, texts: [], idx: [], styles: [], for: null }, capEdit: null, pk: { kind: null, color: null, species: null }, partner: null, usedRef: null,
    pid: null, created: null, projDb: false, maxStep: 0, lastWork: 1, gifOn: false, vers: { base: [], pose: [] }, cmp: null, filesP: null });
  refpad.reset();
  $('#speciesText').value = ''; $('#revision').value = ''; $('#styleExtra').value = ''; $('#useText').value = '';
  $('#optSpeed').value = '70'; $('#optBadge').checked = true;
}
function restart() {
  if (S.busy) return;
  resetState();
  go(1);
}
$$('.restart').forEach((b) => b.addEventListener('click', restart));

// ---------- 선택 카드 만들기 ----------
function optButton({ id, t, pressed, onPick, key }) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'opt'; b.dataset.id = id;
  b.innerHTML = `<span class="t">${esc(t)}</span>`;
  b.setAttribute('aria-pressed', pressed ? 'true' : 'false');
  if (key) b.dataset.key = key;
  b.addEventListener('click', onPick);
  return b;
}
// 하나 고르면 표시를 보여 주고 바로 다음으로
function pickAndNext(box, btn, next) {
  $$('.opt', box).forEach((x) => x.setAttribute('aria-pressed', x === btn ? 'true' : 'false'));
  setTimeout(() => go(next), REDUCED ? 0 : 180);
}

// 1. 종류
const spBox = $('#optSpecies');
for (const sp of SPECIES) {
  spBox.appendChild(optButton({ id: sp.id, t: sp.ko, onPick: (e) => {
    S.a.species = sp.id; S.a.speciesText = ''; $('#speciesCustom').hidden = true;
    pickAndNext(spBox, e.currentTarget, 2);
  } }));
}
const spCustom = optButton({ id: 'custom', t: '직접 쓰기', onPick: () => {
  $$('.opt', spBox).forEach((x) => x.setAttribute('aria-pressed', x === spCustom ? 'true' : 'false'));
  $('#speciesCustom').hidden = false; $('#speciesText').focus();
} });
spCustom.classList.add('wide');
spBox.appendChild(spCustom);
function speciesNext() {
  const v = $('#speciesText').value.trim();
  if (v.length < 1) return toast('어떤 친구인지 한 단어라도 적어 주세요.');
  S.a.species = null; S.a.speciesText = v; go(2);
}
$('#speciesNext').addEventListener('click', speciesNext);
$('#speciesText').addEventListener('keydown', (e) => { if (e.key === 'Enter') speciesNext(); });

// 2. 색 (짝꿍 색 고르기도 같은 원을 쓴다)
function colorButton(c, onPick) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'color'; b.dataset.id = c.id;
  b.setAttribute('aria-label', colorLabel(c)); // «하늘색색»·«갈색색» 처럼 겹치지 않게
  b.innerHTML = `<span class="sw" style="background:${c.hex}"></span><span class="nm">${c.ko}</span>`;
  b.addEventListener('click', () => onPick(b));
  return b;
}
const colBox = $('#optColors');
for (const c of COLORS) {
  colBox.appendChild(colorButton(c, (b) => {
    S.a.color = c.id;
    $$('.color', colBox).forEach((x) => x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
    $('.custom-color').classList.remove('on');
    setTimeout(() => go(3), REDUCED ? 0 : 180);
  }));
}
$('#colorInput').addEventListener('input', () => { $('#colorNext').hidden = false; $('.custom-color').classList.add('on'); });
$('#colorInput').addEventListener('change', () => { $('#colorNext').hidden = false; $('.custom-color').classList.add('on'); });
$('#colorNext').addEventListener('click', () => {
  S.a.color = $('#colorInput').value.toLowerCase();
  $$('.color', colBox).forEach((x) => x.setAttribute('aria-pressed', 'false'));
  go(3);
});

// 3. 그림체: 견본 그림(lazy) + 한글 이름만. 고르면 바로 다음.
//   두 묶음: 위 «요즘 많이 쓰는 그림체»(styles.json popular, 파일 순서 = 화면 순서) · 아래 «더 다양한 그림체»
const stBox = $('#optStyles');
function buildStyles() {
  const pop = $('#optStylesPop'), more = $('#optStylesMore');
  pop.innerHTML = ''; more.innerHTML = '';
  for (const st of S.styles) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'opt scard'; b.dataset.id = st.id;
    b.innerHTML = `<img src="img/styles/${esc(st.id)}.webp" alt="" width="360" height="360" loading="lazy" decoding="async"><span class="t">${esc(st.label)}</span>`;
    b.addEventListener('click', () => { S.a.style = st.id; pickAndNext(stBox, b, 3.5); });
    (st.popular ? pop : more).appendChild(b);
  }
  RENDER[3]?.();
}

// 4. 성격 · 5. 쓰는 곳
function singleList(box, list, key, next) {
  for (const it of list) {
    box.appendChild(optButton({ id: it.id, t: it.ko, onPick: (e) => { S.a[key] = it.id; pickAndNext(box, e.currentTarget, next); } }));
  }
}
singleList($('#optPersona'), PERSONAS, 'persona', 5);

// 3.5 그림체 자세히 (선택): 선·느낌을 한 줄로. 적으면 그림체 문구 뒤에 사용자 요청으로 붙는다(기준·표정·고치기·짝꿍 모두).
// 예시는 입력칸 안 흐린 예시 글로만. 비워도 된다(«건너뛰기»). 적었을 때만 «이 느낌으로» 버튼이 보인다.
const seInput = $('#styleExtra');
seInput.maxLength = STYLE_EXTRA_MAX;
function renderStyleExtraBtn() { $('#styleExtraNext').hidden = !cleanLine(seInput.value, STYLE_EXTRA_MAX); }
seInput.addEventListener('input', renderStyleExtraBtn);
function styleExtraNext() {
  const v = cleanLine(seInput.value, STYLE_EXTRA_MAX);
  if (!v) return seInput.focus();
  S.a.styleExtra = v; seInput.value = v; go(4);
}
$('#styleExtraNext').addEventListener('click', styleExtraNext);
seInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') styleExtraNext(); });
$('#styleSkip').addEventListener('click', () => { S.a.styleExtra = ''; seInput.value = ''; go(4); });

// 5. 쓰는 곳: 4개 + «기타 — 직접 적기»(한 줄, 60자). 적은 상황은 실제 AI 분위기·표정 연기와 글자 추천 말투에 쓴다.
// 비어 있으면 다음 버튼 글이 «어떤 상황인지 적어 주세요»로 바뀌고 넘어가지 않는다(회색 안내 글 대신).
const useBox = $('#optUse');
for (const it of USES) {
  useBox.appendChild(optButton({ id: it.id, t: it.ko, onPick: (e) => { S.a.use = it.id; $('#useCustom').hidden = true; pickAndNext(useBox, e.currentTarget, 6); } }));
}
const useCustomBtn = optButton({ id: 'custom', t: '기타 — 직접 적기', onPick: () => {
  $$('.opt', useBox).forEach((x) => x.setAttribute('aria-pressed', x === useCustomBtn ? 'true' : 'false'));
  $('#useCustom').hidden = false; renderUseNext(); $('#useText').focus();
} });
useCustomBtn.setAttribute('aria-controls', 'useCustom');
useBox.appendChild(useCustomBtn);
const useInput = $('#useText');
useInput.maxLength = USE_TEXT_MAX;
function renderUseNext() {
  const ok = !!cleanLine(useInput.value, USE_TEXT_MAX);
  const b = $('#useNext');
  b.textContent = ok ? '다음' : '어떤 상황인지 적어 주세요';
  b.setAttribute('aria-disabled', String(!ok));
}
useInput.addEventListener('input', renderUseNext);
function useNext() {
  const v = cleanLine(useInput.value, USE_TEXT_MAX);
  if (!v) { renderUseNext(); return useInput.focus(); }
  S.a.use = 'custom'; S.a.useText = v; useInput.value = v; go(6);
}
$('#useNext').addEventListener('click', useNext);
useInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') useNext(); });

// 6. 꾸미기 (여러 개). «없음»은 다른 꾸밈과 같이 못 고르는 선택지 — 눌러도 바로 넘어가지 않고 «다음»으로만 넘어간다.
// 잘못 눌렀을 때: «방금 선택 되돌리기»로 바로 전 선택 상태로 (모자·안경 고른 뒤 «없음»을 눌러도 되살릴 수 있게). 여러 번 되돌릴 수 있다.
const accBox = $('#optAcc');
function accChange(fn, focusId) {
  S.accHist.push({ list: [...S.a.accessories], none: !!S.a.accNone });
  fn();
  RENDER[6]();
  $(`#optAcc [data-id="${focusId}"]`)?.focus();
}
for (const ac of ACCESSORIES) {
  accBox.appendChild(optButton({ id: ac.id, t: ac.ko, onPick: () => accChange(() => {
    const has = S.a.accessories.includes(ac.id);
    S.a.accessories = has ? S.a.accessories.filter((x) => x !== ac.id) : [...S.a.accessories, ac.id];
    S.a.accNone = false;
  }, ac.id) }));
}
const accNone = optButton({ id: 'none', t: '없음', onPick: () => accChange(() => { S.a.accNone = !S.a.accNone; if (S.a.accNone) S.a.accessories = []; }, 'none') });
accNone.classList.add('wide');
accBox.appendChild(accNone);
function accNext() {
  if (!S.a.accessories.length && !S.a.accNone) return $('#optAcc .opt')?.focus();
  S.a.accDone = true; go(7);
}
$('#accNext').addEventListener('click', accNext);
$('#accUndo').addEventListener('click', () => {
  const prev = S.accHist.pop();
  if (!prev) return;
  S.a.accessories = prev.list; S.a.accNone = prev.none;
  RENDER[6]();
  (S.accHist.length ? $('#accUndo') : $('#accNext')).focus();
});

// 단계에 들어올 때마다 고른 표시를 다시 그린다 (뒤로 왔을 때 이전 답이 보이게)
const pressed = (box, id) => $$('.opt, .color', box).forEach((x) => x.setAttribute('aria-pressed', x.dataset.id === id ? 'true' : 'false'));
const RENDER = {
  0: () => renderHome(),
  1: () => { pressed(spBox, S.a.speciesText ? 'custom' : S.a.species); $('#speciesCustom').hidden = !S.a.speciesText; },
  2: () => { const custom = /^#/.test(S.a.color || ''); pressed(colBox, custom ? '' : S.a.color); $('.custom-color').classList.toggle('on', custom); $('#colorNext').hidden = !custom; },
  3: () => pressed(stBox, S.a.style),
  3.5: () => { seInput.value = S.a.styleExtra || ''; renderStyleExtraBtn(); },
  4: () => pressed($('#optPersona'), S.a.persona),
  5: () => {
    pressed(useBox, S.a.use);
    const custom = S.a.use === 'custom';
    $('#useCustom').hidden = !custom;
    if (custom) useInput.value = S.a.useText;
    renderUseNext();
  },
  6: () => {
    $$('.opt', accBox).forEach((x) => x.setAttribute('aria-pressed',
      x.dataset.id === 'none' ? String(!!S.a.accNone && !S.a.accessories.length) : String(S.a.accessories.includes(x.dataset.id))));
    const n = S.a.accessories.length;
    $('#accNext').textContent = n ? `${n}개 골랐어요 · 다음` : S.a.accNone ? '꾸미기 없이 · 다음' : '꾸밀 걸 골라 주세요';
    $('#accNext').setAttribute('aria-disabled', String(!n && !S.a.accNone));
    $('#accUndo').hidden = !S.accHist.length;
  },
  7: () => {
    const v = S.refView;
    $('#refChoose').hidden = !!v; $('#refDraw').hidden = v !== 'draw'; $('#refUpload').hidden = v !== 'upload';
    $('#q7').textContent = v === 'draw' ? '쓱쓱 그려 주세요' : v === 'upload' ? '그림을 올려 주세요' : '그림으로 알려 줄래요?';
  },
  8: () => renderBase(),
  9: () => renderEmotions(),
  10: () => renderCaptions(),
  11: () => renderMotion(),
  12: () => renderFinal(),
  13: () => renderPartnerPick(),
  14: () => renderPartnerDone(),
  20: () => renderEditMenu(),
  21: () => renderCompare(),
};

// 숫자 키로 고르기 (1~9). 글 칸에 쓰는 중에는 무시
document.addEventListener('keydown', (e) => {
  if (S.busy || e.altKey || e.ctrlKey || e.metaKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
  if (!/^[1-9]$/.test(e.key)) return;
  const sec = $(`.screen[data-step="${S.step}"]`);
  const opts = $$('.opts .opt, .colors .color, .chips .chip', sec).filter((x) => x.offsetParent);
  const b = opts[Number(e.key) - 1];
  if (b) { e.preventDefault(); b.focus(); b.click(); }
});

// ---------- 0. 시작 ----------
$('#start').addEventListener('click', () => {
  if (!$('#agree').checked) { $('#agreeMsg').hidden = false; $('#agree').focus(); return; }
  restart(); // 불러온 이모티콘을 보다 왔어도 새로 만든다
});
$('#agree').addEventListener('change', () => { if ($('#agree').checked) $('#agreeMsg').hidden = true; });

// ---------- 7. 그림으로 알려 주기 ----------
const refpad = setupRefPad({ toast });
$$('#refChoose [data-ref]').forEach((b) => b.addEventListener('click', () => {
  const k = b.dataset.ref;
  if (k === 'skip') { S.usedRef = null; makeBase(null); return; }
  S.refView = k; RENDER[7](); $('#q7').focus();
}));
$('#useDraw').addEventListener('click', () => {
  const ref = refpad.usePad();
  if (!ref) return toast('그림판에 먼저 그려 주세요. 그리기 싫으면 뒤로 가서 «건너뛰기».');
  makeBase(ref);
});
$('#useUpload').addEventListener('click', () => {
  const ref = refpad.useFile();
  if (!ref) return toast('그림 파일을 먼저 골라 주세요.');
  makeBase(ref);
});

// ---------- 8. 캐릭터 시안 ----------
async function makeBase(ref) {
  if (blocked()) return;
  const p = surveyToPrompt(S.a);
  const sig = hash(JSON.stringify([p.taste, p.situation, p.styleHint, S.a.style, p.styleExtra, p.useText, ref ? hash(ref.dataUrl) : '']));
  if (S.base && S.baseSig === sig) return go(8); // 같은 답·같은 그림이면 다시 만들지 않는다 (뒤로 왔다가 그대로 넘어간 경우)
  loading(true, ref ? '그림을 따라 그리는 중…' : '캐릭터를 그리는 중…');
  try {
    const j = await api({ action: 'base', ...userFields(), taste: p.taste, situation: p.situation, styleHint: p.styleHint, choices: p.choices, reference: ref ? ref.dataUrl : undefined });
    setBase(j.images[0].dataUrl, j);
    S.vers.base = []; // 답을 바꿔 새로 그린 캐릭터: 예전 답의 버전은 이어서 쓰지 않는다
    S.baseSig = sig; S.usedRef = ref;
    if (SAVE) {
      if (ref) await saveForCheck('t_reference.png', ref.dataUrl);
      await saveForCheck('base.png', j.images[0].dataUrl);
    }
    loading(false); go(8);
  } catch (e) { loading(false); if (!hitLimit(e)) toast(e.message); }
}
function setBase(dataUrl, j) {
  S.base = dataUrl; S.baseNote = j.note || ''; S.applied = j.applied || []; S.revNotes = [];
  S.poses = []; S.posesSig = null; S.selected = []; S.gif = null; S.tilt = null; S.tiltFor = null; S.vers.pose = [];
}
function renderBase() {
  const st = $('#baseStage');
  st.innerHTML = '';
  const img = new Image(); img.src = S.base; img.alt = '만든 기준 캐릭터'; st.appendChild(img);
  $('#baseVers').hidden = !S.vers.base.length || !$('#reviseBox').hidden;
}
$('#baseVers').addEventListener('click', () => openCompare('base', 0));
function toggleRevise(on) {
  $('#reviseBox').hidden = !on;
  $('#openRevise').hidden = on; $('#likeBase').hidden = on;
  $('#baseVers').hidden = on || !S.vers.base.length;
  $('#openRevise').setAttribute('aria-expanded', String(on));
  if (on) $('#revision').focus();
}
$('#openRevise').addEventListener('click', () => toggleRevise(true));
$('#likeBase').addEventListener('click', () => go(9));
async function revise() {
  if (blocked()) return;
  const revision = $('#revision').value.trim();
  if (revision.length < 2) return toast('고칠 점을 한 줄로 적어 주세요. 예: 눈을 더 크게');
  loading(true, '고치는 중…');
  try {
    const j = await api({ action: 'revise', ...userFields(), baseImage: S.base, revision });
    const keep = S.applied, keepNote = S.baseNote, keepRev = S.revNotes;
    pushVer(S.vers.base, { dataUrl: S.base, at: Date.now() }); // 고치기 전 그림은 «이전 버전»으로
    setBase(j.images[0].dataUrl, j);
    S.applied = keep; S.baseNote = keepNote; S.revNotes = [...keepRev, j.note || revision];
    if (SAVE) await saveForCheck('base.png', j.images[0].dataUrl);
    $('#revision').value = '';
    toggleRevise(false); renderBase();
    scheduleSave();
    toast('고쳐서 다시 뽑았어요');
  } catch (e) { if (!hitLimit(e)) toast(e.message); } finally { loading(false); }
}
$('#btnRevise').addEventListener('click', revise);
$('#revision').addEventListener('keydown', (e) => { if (e.key === 'Enter') revise(); });

// ---------- 9. 표정 고르기 ----------
function renderEmotions() {
  const forKey = `${S.a.persona}|${toneUse(S.a)}`;
  if (S.emoFor !== forKey) { S.emotions = recommendEmotions(S.a); S.emoFor = forKey; }
  const box = $('#emotions'); box.innerHTML = '';
  for (const e of S.emoList) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip'; b.dataset.id = e.id; b.textContent = e.label;
    b.setAttribute('aria-pressed', String(S.emotions.includes(e.id)));
    b.addEventListener('click', () => {
      if (!S.emotions.includes(e.id) && S.emotions.length >= 3) return toast('3개까지 고를 수 있어요. 하나를 먼저 빼 주세요.');
      S.emoHist.push([...S.emotions]);
      S.emotions = S.emotions.includes(e.id) ? S.emotions.filter((x) => x !== e.id) : [...S.emotions, e.id];
      renderEmotions(); $(`.chip[data-id="${e.id}"]`)?.focus();
    });
    box.appendChild(b);
  }
  const n = S.emotions.length;
  $('#btnPoses').textContent = n === 3 ? '표정 3개 만들기' : `${3 - n}개 더 골라 주세요`;
  $('#btnPoses').setAttribute('aria-disabled', String(n !== 3));
  $('#emoUndo').hidden = !S.emoHist.length;
  renderLimit();
}
$('#emoUndo').addEventListener('click', () => {
  const prev = S.emoHist.pop();
  if (!prev) return;
  S.emotions = prev; renderEmotions();
  (S.emoHist.length ? $('#emoUndo') : $('#btnPoses')).focus();
});
$('#btnPoses').addEventListener('click', async () => {
  if (blocked()) return;
  if (S.emotions.length !== 3) return toast('표정을 정확히 3개 골라 주세요.');
  const sig = hash(S.base) + S.emotions.join(',');
  if (S.posesSig === sig && S.poses.some((p) => p.dataUrl)) return go(10);
  loading(true, '표정 3개를 만드는 중…');
  try {
    const j = await api({ action: 'pose', ...userFields(), baseImage: S.base, emotions: S.emotions });
    S.poses = j.images; S.posesSig = sig; S.gif = null; S.partner = null; S.vers.pose = [];
    S.selected = j.images.map((p, i) => (p.dataUrl ? i : -1)).filter((i) => i >= 0).slice(0, 2);
    loading(false);
    if (!S.poses.some((p) => p.dataUrl)) return toast('표정을 만들지 못했어요. 잠시 후 다시 눌러 주세요.');
    go(10); // 글자 넣기
  } catch (e) { loading(false); if (!hitLimit(e)) toast(e.message); }
});
// 기준 캐릭터를 이전 버전으로 되돌린 뒤 «표정도 다시 만들기»: 지금 표정 3장을 같은 표정(글에 맞춰 다시 그린 것은 같은 글)으로
// 되돌린 기준에서 다시 만든다. 글자·위치는 그대로 두고, 바뀌기 전 표정은 «이전 버전»으로 남긴다.
async function remakePoses() {
  if (blocked()) return;
  loading(true, '표정을 다시 만드는 중…');
  try {
    const out = S.poses.map((p) => ({ ...p }));
    const plain = S.poses.map((p, i) => ({ p, i })).filter((x) => !x.p.say && isEmo(x.p.id));
    if (plain.length) {
      const j = await api({ action: 'pose', ...userFields(), baseImage: S.base, emotions: plain.map((x) => x.p.id) });
      plain.forEach((x, k) => { if (j.images[k] && j.images[k].dataUrl) out[x.i] = j.images[k]; });
    }
    for (const [i, p] of S.poses.entries()) {
      if (!p.say) continue;
      const j = await api({ action: 'say', ...userFields(), baseImage: S.base, text: p.say, emotion: isEmo(p.id) ? p.id : undefined });
      const im = j.images[0];
      if (im && im.dataUrl) out[i] = { id: im.id === 'say' ? p.id : im.id, label: im.id === 'say' ? p.label : im.label, dataUrl: im.dataUrl, say: p.say };
    }
    S.poses.forEach((p, i) => { if (out[i].dataUrl !== p.dataUrl) keepPoseVersion(i); });
    S.poses = out; S.posesSig = hash(S.base) + S.emotions.join(','); S.cap.for = S.posesSig; // 글자는 그대로
    S.gif = null;
    loading(false);
    scheduleSave();
    go(10);
  } catch (e) { loading(false); if (!hitLimit(e)) toast(e.message); }
}

// ---------- 10. 글자 넣기 ----------
// 쓰는 곳(친구 단톡·연인·가족·회사)과 표정에 맞는 짧은 글(survey.js captionList)을 미리 넣어 보여 주고, 글 칸에서 고치거나
// «다른 말»(다음 추천으로 바꾸기, 표정마다 5~7개를 차례로) · «지우기». 쓰는 곳을 바꾸면 세 글을 그 쓰는 곳 추천으로 다시 채운다.
// «글자 없이»는 글을 지우지 않고 끄기만 한다(돌아와서 다시 켤 수 있게).
// 그림을 누르면 같은 화면 안에서 크게 보며 글자를 끌어 옮기고(손가락·마우스·화살표 키) 크기·색을 고른다.
function fillCaptions(use) {
  S.cap.use = use;
  S.cap.texts = S.poses.map((p) => captionList(p.id, use)[0]);
  S.cap.idx = S.poses.map(() => 0);
}
function nextCaption(i) {
  const list = captionList(S.poses[i].id, S.cap.use);
  const cur = (S.cap.texts[i] || '').trim();
  const at = list.indexOf(cur);
  const k = ((at >= 0 ? at : S.cap.idx[i] || 0) + 1) % list.length;
  S.cap.idx[i] = k; S.cap.texts[i] = list[k];
  return list[k];
}
function renderCaptions() {
  if (S.cap.for !== S.posesSig) { fillCaptions(S.cap.use || toneUse(S.a)); S.cap.styles = []; S.cap.for = S.posesSig; }
  const editing = S.capEdit != null && !!(S.poses[S.capEdit] && S.poses[S.capEdit].dataUrl);
  if (!editing) S.capEdit = null;
  $('#capList').hidden = editing; $('#capEdit').hidden = !editing;
  $('#q10').textContent = editing ? '글자를 옮겨 보세요' : '글자를 넣을까요?';
  if (editing) return renderCapEdit();
  const ub = $('#capUse'); ub.innerHTML = '';
  for (const u of USES) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip'; b.dataset.id = u.id; b.textContent = u.id === 'work' ? '회사' : u.ko;
    b.setAttribute('aria-pressed', String(S.cap.use === u.id));
    b.addEventListener('click', () => { fillCaptions(u.id); renderCaptions(); $(`#capUse [data-id="${u.id}"]`)?.focus(); });
    ub.appendChild(b);
  }
  const box = $('#caps'); box.innerHTML = '';
  S.poses.forEach((p, i) => {
    if (!p.dataUrl) return;
    const row = document.createElement('div');
    row.className = 'caprow'; row.dataset.i = String(i);
    row.innerHTML = `<button type="button" class="capimg" aria-label="${esc(p.label)} 그림 — 눌러서 글자 위치·크기·색 고치기"><span class="stage checker"><img alt=""></span></button>`
      + `<input maxlength="${CAPTION_MAX}" autocomplete="off" aria-label="${esc(p.label)} 그림에 넣을 글자" placeholder="글자 없음">`
      + `<span class="capbtns"><button type="button" class="btn small more">다른 말</button><button type="button" class="btn small clr">지우기</button></span>`
      + `<span class="capact"><button type="button" class="btn small redraw"></button><button type="button" class="btn small vers">이전 버전</button></span>`;
    const inp = $('input', row);
    inp.value = S.cap.texts[i] || '';
    // 글을 고치면 미리보기·«표정 다시 그리기» 버튼 글자를 바로 바꾸고, 조금 뒤 저장 (바로 새로고침해도 남게)
    const changed = () => { capPreview(i); renderRedraw(i); scheduleSave(700); };
    inp.addEventListener('input', () => { S.cap.texts[i] = inp.value; changed(); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
    const more = $('.more', row);
    more.setAttribute('aria-label', `${p.label} 글자 다른 말로 바꾸기`);
    more.addEventListener('click', () => { inp.value = nextCaption(i); changed(); });
    const clr = $('.clr', row);
    clr.setAttribute('aria-label', `${p.label} 글자 지우기`);
    clr.addEventListener('click', () => { S.cap.texts[i] = ''; inp.value = ''; changed(); inp.focus(); });
    $('.capimg', row).addEventListener('click', () => {
      if (!(S.cap.texts[i] || '').trim()) return inp.focus(); // 글이 없으면 먼저 글 칸으로
      openCapEdit(i);
    });
    $('.redraw', row).addEventListener('click', () => redrawPose(i));
    const vers = $('.vers', row);
    vers.hidden = !poseVers(i).length;
    vers.setAttribute('aria-label', `${p.label} 그림 이전 버전 보기`);
    vers.addEventListener('click', () => openCompare('pose', i));
    box.appendChild(row);
    renderRedraw(i);
    capPreview(i);
  });
  renderLimit();
}
// «표정 다시 그리기» 버튼: 글이 지금 표정과 안 맞으면(글 낱말로 추정 — survey.js textMood) 글자를 «이 말에 맞게 표정 다시 그리기»로 바꾸고
// 진하게. 맞거나 모르는 글이면 «표정 다시 그리기» (언제든 누를 수 있다). 이미 이 글에 맞춰 그린 그림이면 안 맞다고 하지 않는다.
function capMismatch(i) {
  const p = S.poses[i], t = (S.cap.texts[i] || '').trim();
  return p && t && p.say !== t ? moodMismatch(t, p.id) : null;
}
function renderRedraw(i) {
  const row = $(`#caps .caprow[data-i="${i}"]`);
  const b = row && $('.redraw', row);
  if (!b) return;
  const mm = capMismatch(i);
  row.dataset.mismatch = mm ? mm.id : '';
  b.classList.toggle('primary', !!mm);
  if (S.limited) { b.textContent = LIMIT_TEXT; b.setAttribute('aria-disabled', 'true'); return; }
  b.textContent = mm ? '이 말에 맞게 표정 다시 그리기' : '표정 다시 그리기';
  b.setAttribute('aria-label', `${S.poses[i].label} ${b.textContent}`);
}
// 표정 한 장 다시 그리기: 글이 있으면 «이 캐릭터가 '<글>'이라고 말하는 표정·몸짓»(action say, 실제 AI 1장 — 하루 한도 1장),
// 데모는 글로 추정한 감정의 데모 표정. 글이 없으면 같은 표정으로 다시 뽑기. 바꾸기 전 그림은 «이전 버전»으로 남는다.
async function redrawPose(i) {
  if (blocked()) return;
  const p = S.poses[i];
  if (!p || !p.dataUrl) return;
  const text = (S.cap.texts[i] || '').trim();
  const mood = textMood(text);
  loading(true, text ? `«${text}»에 맞게 그리는 중…` : `«${p.label}» 다시 그리는 중…`);
  try {
    let next;
    if (text) {
      const j = await api({ action: 'say', ...userFields(), baseImage: S.base, text, emotion: mood ? mood.emotion : isEmo(p.id) ? p.id : undefined });
      const im = j.images[0];
      next = { id: im.id === 'say' ? p.id : im.id, label: im.id === 'say' ? p.label : im.label, dataUrl: im.dataUrl, say: text };
    } else {
      const j = await api({ action: 'pose', ...userFields(), baseImage: S.base, emotions: [isEmo(p.id) ? p.id : 'joy'] });
      next = j.images[0];
    }
    if (!next.dataUrl) throw new Error('표정을 다시 그리지 못했어요. 잠시 후 다시 눌러 주세요.');
    keepPoseVersion(i);
    S.poses[i] = next; S.gif = null;
    scheduleSave();
  } catch (e) { if (!hitLimit(e)) toast(e.message); } finally {
    loading(false);
    if (S.step === 10) { renderCaptions(); $(`#caps .caprow[data-i="${i}"] .redraw`)?.focus(); }
  }
}
// 글자를 얹은 모습 미리보기 (저장할 PNG 와 같은 그리기 함수)
async function capPreview(i) {
  const run = (capPreview.runs ||= {})[i] = (capPreview.runs[i] || 0) + 1;
  const p = S.poses[i];
  const { canvas } = await renderStill(p.dataUrl, { caption: (S.cap.texts[i] || '').trim(), capStyle: capStyleFor(i) });
  if (capPreview.runs[i] !== run) return;
  const img = $(`#caps .caprow[data-i="${i}"] img`);
  if (img) img.src = canvas.toDataURL('image/png');
}
$('#capYes').addEventListener('click', () => { S.cap.on = true; S.gif = null; go(11); });
$('#capNo').addEventListener('click', () => { S.cap.on = false; S.gif = null; go(11); });
$('#capDone').addEventListener('click', () => scheduleSave());

// ---- 10단계 안: 글자 옮기기 (크게 보기) ----
// 글자 가운데 위치는 그림 크기에 대한 비율(0~1). 그릴 때 외곽선까지 그림 밖으로 나가지 않게 막고(motion.js captionLayout),
// 막힌 위치를 그대로 저장한다. 캐릭터 위에 겹쳐도 된다.
const ed = { i: null, img: null, box: null, drag: null, L: null };
const capCv = $('#capCanvas');
async function openCapEdit(i) {
  const p = S.poses[i];
  ed.img = await loadImage(p.dataUrl); ed.box = alphaBBox(ed.img); ed.i = i;
  await ensureCaptionFont([S.cap.texts[i] || '']);
  S.capEdit = i;
  renderCaptions();
  window.scrollTo(0, 0);
  $('#q10').focus({ preventScroll: true });
}
function closeCapEdit() {
  const i = S.capEdit;
  S.capEdit = null; ed.drag = null;
  renderCaptions();
  $(`#caps .caprow[data-i="${i}"] .capimg`)?.focus();
}
$('#capDone').addEventListener('click', closeCapEdit);
function setCapStyle(patch) {
  const i = S.capEdit;
  S.cap.styles[i] = { ...capStyleFor(i), ...patch };
  drawCapEdit();
  scheduleSave(700);
}
// 크게 보는 그림만 다시 그린다 (끌 때마다)
function drawCapEdit() {
  const i = S.capEdit;
  if (i == null || ed.i !== i) return;
  const W = ed.img.naturalWidth, H = ed.img.naturalHeight;
  if (capCv.width !== W) { capCv.width = W; capCv.height = H; }
  const ctx = capCv.getContext('2d');
  const text = (S.cap.texts[i] || '').trim();
  const st = capStyleFor(i);
  ed.L = captionLayout(ctx, W, H, text, st);
  // 그림 밖으로 나가지 않게 막힌 위치를 저장 (다음 끌기도 여기서 시작)
  S.cap.styles[i] = { ...st, x: +ed.L.x.toFixed(4), y: +ed.L.y.toFixed(4) };
  const { capBox, charBox } = composeStill(ctx, ed.img, ed.box, { caption: text, capStyle: S.cap.styles[i] });
  capCv.dataset.x = String(S.cap.styles[i].x); capCv.dataset.y = String(S.cap.styles[i].y);
  capCv.dataset.capBox = capBox ? capBox.map((v) => v.toFixed(3)).join(',') : '';
  capCv.dataset.charBox = charBox ? charBox.map((v) => v.toFixed(3)).join(',') : '';
  capCv.dataset.size = st.size; capCv.dataset.color = st.color;
}
function renderCapEdit() {
  const i = S.capEdit, p = S.poses[i], st = capStyleFor(i);
  capCv.setAttribute('aria-label', `${p.label} 그림의 글자 «${(S.cap.texts[i] || '').trim()}» — 끌거나 화살표 키로 옮겨요`);
  const sb = $('#capSizes'); sb.innerHTML = '';
  for (const z of CAPTION_SIZES) {
    sb.appendChild(optButton({ id: z.id, t: z.ko, pressed: st.size === z.id, onPick: () => { setCapStyle({ size: z.id }); renderCapEdit(); $(`#capSizes [data-id="${z.id}"]`)?.focus(); } }));
  }
  const cb = $('#capColors'); cb.innerHTML = '';
  for (const c of CAPTION_COLORS) {
    const b = colorButton(c, () => { setCapStyle({ color: c.id }); renderCapEdit(); $(`#capColors [data-id="${c.id}"]`)?.focus(); });
    b.setAttribute('aria-label', `글자색 ${c.ko}`);
    b.setAttribute('aria-pressed', String(st.color === c.id));
    cb.appendChild(b);
  }
  drawCapEdit();
}
const cvPoint = (e) => { const r = capCv.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; };
capCv.addEventListener('pointerdown', (e) => {
  if (S.capEdit == null || !ed.L) return;
  e.preventDefault();
  capCv.setPointerCapture?.(e.pointerId);
  capCv.focus({ preventScroll: true });
  const p = cvPoint(e), W = capCv.width, H = capCv.height, L = ed.L;
  // 글자 밖을 누르면 글자를 그 자리로 옮기고, 글자를 잡으면 잡은 자리 그대로 끈다
  const inside = Math.abs(p.x * W - L.cx) <= L.w / 2 && Math.abs(p.y * H - L.cy) <= L.h / 2;
  if (!inside) setCapStyle({ x: p.x, y: p.y });
  const st = capStyleFor(S.capEdit);
  ed.drag = { id: e.pointerId, px: p.x, py: p.y, sx: st.x, sy: st.y };
});
capCv.addEventListener('pointermove', (e) => {
  const d = ed.drag;
  if (!d || d.id !== e.pointerId) return;
  e.preventDefault();
  const p = cvPoint(e);
  setCapStyle({ x: d.sx + (p.x - d.px), y: d.sy + (p.y - d.py) });
});
const endDrag = (e) => { if (ed.drag && ed.drag.id === e.pointerId) ed.drag = null; };
capCv.addEventListener('pointerup', endDrag);
capCv.addEventListener('pointercancel', endDrag);
// 키보드: 화살표로 2%씩 (Shift 와 함께면 8%)
capCv.addEventListener('keydown', (e) => {
  const mv = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (!mv || S.capEdit == null) return;
  e.preventDefault();
  const k = e.shiftKey ? 0.08 : 0.02, st = capStyleFor(S.capEdit);
  setCapStyle({ x: st.x + mv[0] * k, y: st.y + mv[1] * k });
});
$('#capReset').addEventListener('click', () => { setCapStyle({ x: CAPTION_DEFAULT.x, y: CAPTION_DEFAULT.y }); });
// 세 장 모두 이 위치로: 위치·크기·색을 다른 그림에도 똑같이
$('#capAll').addEventListener('click', () => {
  const st = capStyleFor(S.capEdit);
  S.poses.forEach((_, j) => { S.cap.styles[j] = { ...st }; });
  scheduleSave();
  toast('세 장 모두 이 위치로 바꿨어요', 2200);
});

// ---------- 11. 움직임 고르기 · GIF 미리보기 ----------
// 움직임 카드를 고르면 바로 미리보기 GIF 가 바뀐다. 한 장 움직임(까딱까딱·통통·흔들흔들·두근두근·부들부들)은 표정 1장,
// «두 장 번갈아»는 2장, «고개 갸웃»은 기준 캐릭터(정면) + AI 가 그린 갸웃 1장(실제 AI 모드에서만 보인다).
const motionOf = (id) => MOTIONS.find((m) => m.id === id) || MOTIONS[0];
const motionList = () => MOTIONS.filter((m) => !m.ai || (S.mode && !S.mode.demo));
const needImages = (m) => (m.id === 'tilt' ? 0 : m.images); // 표정 카드에서 골라야 하는 장 수
const okIdx = () => S.poses.map((p, i) => (p.dataUrl ? i : -1)).filter((i) => i >= 0);
function fitSelection() {
  const need = needImages(motionOf(S.motion));
  S.selected = S.selected.filter((i) => S.poses[i] && S.poses[i].dataUrl);
  if (need && S.selected.length > need) S.selected = S.selected.slice(0, need);
  for (const i of okIdx()) if (S.selected.length < need && !S.selected.includes(i)) S.selected.push(i);
}
function renderMotion() {
  if (!motionList().some((m) => m.id === S.motion)) S.motion = 'kkadak';
  fitSelection();
  const m = motionOf(S.motion);
  const box = $('#optMotion'); box.innerHTML = '';
  for (const it of motionList()) {
    box.appendChild(optButton({ id: it.id, t: it.label, pressed: it.id === m.id, onPick: () => selectMotion(it.id) }));
  }
  $('#tiltAgain').hidden = !(m.id === 'tilt' && S.tilt);
  renderPoses();
  S.gifPromise = updatePreview();
}
async function selectMotion(id) {
  if (S.busy) return;
  if (id === 'tilt' && !(await ensureTilt(false))) return;
  S.motion = id;
  renderMotion();
  $(`#optMotion [data-id="${id}"]`)?.focus();
}
// «고개 갸웃» 원화: 기준 그림·그림체마다 한 번만 만든다 (하루 한도 1장). «갸웃 다시 뽑기»로만 다시 만든다.
async function ensureTilt(force) {
  const key = hash(S.base) + S.a.style + (S.a.styleExtra || '');
  if (!force && S.tilt && S.tiltFor === key) return true;
  if (blocked()) return false;
  loading(true, '고개를 갸웃하는 중…');
  try {
    const j = await api({ action: 'tilt', ...userFields(), baseImage: S.base });
    S.tilt = j.images[0].dataUrl; S.tiltFor = key;
    scheduleSave();
    return true;
  } catch (e) { if (!hitLimit(e)) toast(e.message); return false; } finally { loading(false); }
}
$('#tiltAgain').addEventListener('click', async () => { if (await ensureTilt(true)) renderMotion(); });

let previewUrl = null;
async function updatePreview() {
  const run = (updatePreview.run = (updatePreview.run || 0) + 1);
  const m = motionOf(S.motion);
  const st = $('#gifPreview');
  const srcs = m.id === 'tilt' ? (S.tilt ? [S.base, S.tilt] : []) : S.selected.map((i) => S.poses[i].dataUrl);
  const need = m.id === 'tilt' ? 2 : m.images;
  const btn = $('#btnGif');
  S.gif = null; st.dataset.ready = '0';
  if (srcs.length !== need) {
    btn.textContent = `${need - srcs.length}장 더 골라 주세요`; btn.setAttribute('aria-disabled', 'true');
    return;
  }
  btn.textContent = '이걸로 완성하기'; btn.setAttribute('aria-disabled', 'false');
  try {
    const caps = m.id === 'tilt' ? [] : S.selected.map(captionFor);
    const capSt = m.id === 'tilt' ? [] : S.selected.map(capStyleFor);
    const g = await makeGif(srcs, { motion: m.id, frameMs: Number($('#optSpeed').value), badge: badgeOn(), captions: caps, captionStyles: capSt });
    if (run !== updatePreview.run) return;
    S.gif = g;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(g.blob);
    const img = new Image(); img.src = previewUrl; img.alt = `${m.label} 미리보기`;
    st.replaceChildren(img);
    st.dataset.motion = m.id; st.dataset.ready = '1'; st.dataset.capPx = String(g.captionPx || 0);
    if (SAVE) await saveForCheck(`motion_${m.id}.gif`, g.blob);
  } catch (e) { if (run === updatePreview.run) toast(e.message); }
}
$('#optBadge').addEventListener('change', () => { S.gifPromise = updatePreview(); });
$('#optSpeed').addEventListener('change', () => { S.gifPromise = updatePreview(); });

function renderPoses() {
  const box = $('#poses'); box.innerHTML = '';
  const m = motionOf(S.motion), need = needImages(m);
  box.hidden = m.id === 'tilt';
  S.poses.forEach((p, i) => {
    const order = S.selected.indexOf(i);
    const card = document.createElement('div');
    card.className = 'pose' + (order >= 0 ? ' sel' : '');
    const pick = document.createElement('button');
    pick.type = 'button'; pick.className = 'pick';
    pick.setAttribute('aria-pressed', String(order >= 0));
    pick.setAttribute('aria-label', `${p.label}${order >= 0 ? `, 움직일 그림 ${order + 1}번째` : ''} — 눌러서 고르기`);
    pick.innerHTML = p.dataUrl
      ? `<span class="stage checker"><img alt="" src="${p.dataUrl}"></span><span class="badge" aria-hidden="true">${order >= 0 ? order + 1 : ''}</span>`
      : `<span class="err">못 만들었어요</span>`;
    pick.disabled = !p.dataUrl;
    pick.addEventListener('click', () => {
      if (need === 1) S.selected = [i]; // 한 장 움직임: 누른 그림 하나
      else {
        const k = S.selected.indexOf(i);
        if (k >= 0) S.selected.splice(k, 1);
        else { S.selected.push(i); if (S.selected.length > 2) S.selected.shift(); }
      }
      renderPoses(); S.gifPromise = updatePreview(); $$('#poses .pick')[i]?.focus();
    });
    const again = document.createElement('button');
    again.type = 'button'; again.className = 'btn small again'; again.textContent = '다시 뽑기';
    again.setAttribute('aria-label', `${p.label} 다시 뽑기`);
    again.addEventListener('click', () => redoPose(i));
    card.append(pick, again);
    if (poseVers(i).length) {
      const vb = document.createElement('button');
      vb.type = 'button'; vb.className = 'btn small vers'; vb.textContent = '이전 버전';
      vb.setAttribute('aria-label', `${p.label} 그림 이전 버전 보기`);
      vb.addEventListener('click', () => openCompare('pose', i));
      card.append(vb);
    }
    box.appendChild(card);
  });
  renderLimit();
}
async function redoPose(i) {
  if (blocked()) return;
  loading(true, `«${S.poses[i].label}» 다시 만드는 중…`);
  try {
    const old = S.poses[i];
    const j = old.say
      ? await api({ action: 'say', ...userFields(), baseImage: S.base, text: old.say, emotion: isEmo(old.id) ? old.id : undefined })
      : await api({ action: 'pose', ...userFields(), baseImage: S.base, emotions: [isEmo(old.id) ? old.id : 'joy'] });
    const im = j.images[0];
    if (im.dataUrl) { // 못 만들었으면 지금 그림을 그대로 둔다 (버리지 않는다)
      keepPoseVersion(i);
      S.poses[i] = old.say ? { id: im.id === 'say' ? old.id : im.id, label: im.id === 'say' ? old.label : im.label, dataUrl: im.dataUrl, say: old.say } : im;
    } else toast('다시 뽑지 못했어요. 잠시 후 다시 눌러 주세요.');
    if (!S.poses[i].dataUrl) S.selected = S.selected.filter((x) => x !== i);
    scheduleSave();
  } catch (e) { if (!hitLimit(e)) toast(e.message); } finally { loading(false); renderMotion(); }
}
// 미리보기가 곧 결과: 만들고 있던 미리보기를 기다렸다가 그대로 완성 화면으로
$('#btnGif').addEventListener('click', async () => {
  if (S.busy) return;
  await S.gifPromise;
  if (!S.gif) return toast(motionOf(S.motion).images === 2 ? '움직일 그림 2장을 눌러 골라 주세요.' : '움직일 그림을 눌러 골라 주세요.');
  await saveForCheck('emoticon.gif', S.gif.blob);
  S.gifOn = true;
  go(12);
});
$('#skipGif').addEventListener('click', () => { updatePreview.run = (updatePreview.run || 0) + 1; S.gif = null; S.gifOn = false; go(12); });
// 불러온 이모티콘: GIF 는 저장하지 않고 표정 그림·움직임 설정으로 브라우저에서 다시 만든다 (AI 호출 없음)
async function ensureGif() {
  if (S.gif || !S.gifOn) return;
  fitSelection();
  S.gifPromise = updatePreview();
  await S.gifPromise;
}

// ---------- 12. 완성 ----------
const urls = [];
const url = (b) => { const u = URL.createObjectURL(b); urls.push(u); return u; };
function dlLink(box, href, name, text, primary) {
  const a = document.createElement('a');
  a.href = href; a.download = name; a.className = `btn ${primary ? 'primary' : 'outline'} dl`;
  a.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 19.5h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg><span>${esc(text)}</span>`;
  box.appendChild(a);
  return a;
}
// 파일 이름에 못 쓰는 글자는 뺀다 (표정 이름이 사용자 글일 때)
const safeName = (s) => String(s).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim() || '표정';
// 한 캐릭터의 파일 (GIF + 글자 얹은 PNG 3장). prefix: 파일 이름 앞 («짝꿍_»), save: 검사용 저장 이름 앞 (화면에 그릴 때만)
async function buildSet({ gif, poses, prefix = '', save = null }, isLive = () => true) {
  const out = [];
  if (gif) out.push({ kind: 'gif', name: `나만의_이모티콘_${prefix}움직이는_AI생성.gif`, blob: gif.blob, label: '움직이는 이모티콘' });
  const ok = poses.map((p, i) => ({ p, i })).filter((x) => x.p.dataUrl);
  for (const [n, { p, i }] of ok.entries()) {
    const blob = await labeledPng(p.dataUrl, badgeOn(), captionFor(i), capStyleFor(i));
    if (!isLive()) return null;
    out.push({ kind: 'png', name: `나만의_이모티콘_${prefix}${n + 1}_${safeName(p.label)}_AI생성.png`, blob, label: p.label });
    if (save != null) saveForCheck(`${save}pose_${n + 1}_${p.id}.png`, blob);
  }
  return out;
}
// 하나씩 저장 (접힌 목록 안): 파일마다 링크. 돌려주는 값: PNG 의 object URL (작은 그림·큰 그림에 같이 쓴다)
function fillDownloads(box, set, who = '') {
  const pngs = [];
  for (const f of set) {
    const u = url(f.blob);
    dlLink(box, u, f.name, f.kind === 'gif' ? `${who}움직이는 이모티콘 저장` : `${who}${f.label} PNG 저장`, f === set[0]);
    if (f.kind === 'png') pngs.push({ u, label: f.label });
  }
  return pngs;
}
async function renderFinal() {
  await ensureGif();
  if (S.step !== 12) return;
  urls.splice(0).forEach((u) => URL.revokeObjectURL(u));
  const stage = $('#gifStage'); stage.innerHTML = '';
  const ok = S.poses.filter((p) => p.dataUrl);
  const main = new Image();
  main.src = S.gif ? url(S.gif.blob) : ok[0].dataUrl;
  main.alt = S.gif ? '움직이는 이모티콘 미리보기' : `${ok[0].label} 이모티콘`;
  stage.appendChild(main);
  $('#thumbs').innerHTML = '';
  const box = $('#downloads'); box.innerHTML = '';
  setEach(12, false);
  prepShare(12, null);
  const run = (renderFinal.run = (renderFinal.run || 0) + 1); // 연달아 불리면 마지막 것만
  const live = () => run === renderFinal.run && S.step === 12;
  const me = await buildSet({ gif: S.gif, poses: S.poses, save: '' }, live);
  if (!me || !live()) return;
  const pngs = fillDownloads(box, me);
  // 작은 그림 3장도 저장될 그대로(글자 포함)
  $('#thumbs').innerHTML = pngs.map((x) => `<span class="stage checker"><img src="${x.u}" alt="${esc(x.label)}"></span>`).join('');
  if (!S.gif) main.src = pngs[0].u;
  // 짝꿍을 만들었으면 «한 번에 저장»·«카톡으로 보내기»에 짝꿍 것도 같이
  S.filesP = (async () => [...me, ...(await partnerSet(live) || [])])();
  prepShare(12, S.filesP);
}

// ---- 한 번에 저장 (zip 하나) · 카톡으로 보내기 (Web Share API) · 하나씩 저장 (접기) ----
const SCREEN_IDS = { 12: { all: '#saveAll', share: '#shareKakao', each: '#eachToggle', list: '#downloads' }, 14: { all: '#saveAll14', share: '#shareKakao14', each: '#eachToggle14', list: '#eachList14' } };
function setEach(n, open) {
  const ids = SCREEN_IDS[n];
  $(ids.list).hidden = !open;
  $(ids.each).setAttribute('aria-expanded', String(open));
}
for (const n of [12, 14]) {
  const ids = SCREEN_IDS[n];
  $(ids.each).addEventListener('click', () => setEach(n, $(ids.list).hidden));
  $(ids.all).addEventListener('click', (e) => saveAll(e.currentTarget));
  $(ids.share).addEventListener('click', (e) => shareFiles(e.currentTarget));
}
const zipName = () => `나만의_이모티콘_${S.pid ? `${S.pid}_` : ''}AI생성.zip`;
function flash(btn, text, back) {
  btn.textContent = text;
  clearTimeout(btn._t); btn._t = setTimeout(() => { btn.textContent = back; }, 1800);
}
async function saveAll(btn) {
  if (!S.filesP || btn.dataset.busy) return;
  btn.dataset.busy = '1'; btn.textContent = '저장하는 중…';
  try {
    const files = await S.filesP;
    const zip = await makeZip(files.map((f) => ({ name: f.name, data: f.blob })));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(zip); a.download = zipName();
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    flash(btn, `${files.length}개 저장했어요`, '한 번에 저장');
  } catch (e) { flash(btn, '저장하지 못했어요 · 다시 눌러 주세요', '한 번에 저장'); } finally { delete btn.dataset.busy; }
}
// 공유 창에 넘길 파일: 움직이는 이모티콘 GIF + 표정 PNG (짝꿍 것까지). 다 못 넘기는 브라우저면 GIF 만. 그것도 안 되면 버튼을 숨긴다.
const asFile = (f) => new File([f.blob], f.name, { type: f.kind === 'gif' ? 'image/gif' : 'image/png' });
function shareable(files) {
  if (!navigator.share || !navigator.canShare) return null;
  const all = files.map(asFile);
  try {
    if (navigator.canShare({ files: all })) return all;
    const gifs = files.filter((f) => f.kind === 'gif').map(asFile);
    if (gifs.length && navigator.canShare({ files: gifs })) return gifs;
  } catch { /* canShare 가 파일을 모름 */ }
  return null;
}
let shareReady = null;
async function prepShare(n, filesP) {
  const btn = $(SCREEN_IDS[n].share);
  btn.hidden = true; shareReady = null;
  if (!filesP) return;
  const list = shareable(await filesP);
  if (S.step !== n || S.filesP !== filesP) return;
  shareReady = list; btn.hidden = !list;
}
async function shareFiles(btn) {
  if (!shareReady) return;
  try {
    await navigator.share({ files: shareReady, title: '나만의 이모티콘' });
  } catch (e) {
    if (e && e.name === 'AbortError') return; // 공유 창을 닫음
    flash(btn, '보내지 못했어요 · 한 번에 저장해 주세요', '카톡으로 보내기');
  }
}
$('#openPartner').addEventListener('click', () => go(13));
$('#openEdit').addEventListener('click', () => { if (S.pid) go(20); });

// ---------- 13. 짝꿍 고르기 ----------
// 카카오 «지금 인기» 200위 중 커플(남친·여친 짝 버전) 19개 — 짝 버전 수요가 커서 완성 뒤에 한 번 더 고를 수 있게 했다.
// «같은 동물, 다른 색» (색 8개 중 내 색 빼고) 또는 «다른 동물» (6종 중 내 동물 빼고). 같은 그림체로 짝꿍 기준 1장 + 같은 표정 3장.
const PK_KINDS = [{ id: 'color', t: '같은 동물, 다른 색' }, { id: 'species', t: '다른 동물' }];
function renderPartnerPick() {
  const P = S.pk;
  const kb = $('#optPartnerKind'); kb.innerHTML = '';
  for (const k of PK_KINDS) {
    kb.appendChild(optButton({ id: k.id, t: k.t, pressed: P.kind === k.id, onPick: () => {
      P.kind = k.id;
      if (k.id === 'color' && !P.color) P.color = suggestPartnerColor(S.a.color);
      if (k.id === 'species' && !P.species) P.species = SPECIES.find((x) => x.id !== S.a.species).id;
      renderPartnerPick(); $(`#optPartnerKind [data-id="${k.id}"]`)?.focus();
    } }));
  }
  const cb = $('#partnerColors'); cb.innerHTML = ''; cb.hidden = P.kind !== 'color';
  for (const c of COLORS.filter((x) => x.id !== S.a.color)) {
    const b = colorButton(c, () => { P.color = c.id; renderPartnerPick(); $(`#partnerColors [data-id="${c.id}"]`)?.focus(); });
    b.setAttribute('aria-pressed', String(P.color === c.id));
    cb.appendChild(b);
  }
  const sb = $('#partnerSpecies'); sb.innerHTML = ''; sb.hidden = P.kind !== 'species';
  for (const sp of SPECIES.filter((x) => x.id !== S.a.species)) {
    sb.appendChild(optButton({ id: sp.id, t: sp.ko, pressed: P.species === sp.id, onPick: () => { P.species = sp.id; renderPartnerPick(); $(`#partnerSpecies [data-id="${sp.id}"]`)?.focus(); } }));
  }
  const btn = $('#btnPartner');
  btn.textContent = P.kind ? '짝꿍 4장 더 만들기' : '어떤 짝꿍인지 골라 주세요';
  btn.setAttribute('aria-disabled', String(!P.kind));
  renderLimit();
}
async function makePartner() {
  if (blocked()) return;
  const P = S.pk;
  if (!P.kind) return toast('어떤 짝꿍인지 먼저 골라 주세요.');
  const { hint, choices } = partnerToPrompt(S.a, P);
  const ids = S.poses.map((p) => p.id); // 내 표정과 같은 3개
  const sig = hash(S.base) + S.a.style + (S.a.styleExtra || '') + JSON.stringify(choices) + ids.join(',');
  if (S.partner && S.partner.sig === sig && S.partner.poses.some((p) => p.dataUrl)) return go(14);
  loading(true, '짝꿍을 그리는 중…');
  try {
    // 짝꿍 기준이 이미 있으면(표정만 실패했던 경우) 다시 그리지 않는다 — 실제 모드 비용 보호
    if (!(S.partner && S.partner.sig === sig && S.partner.base)) {
      const j = await api({ action: 'partner', ...userFields(), baseImage: S.base, partnerHint: hint, choices });
      S.partner = { sig, base: j.images[0].dataUrl, poses: [], gif: null };
      if (SAVE) await saveForCheck('partner_base.png', S.partner.base);
    }
    $('#loadTitle').textContent = '짝꿍 표정 3개를 만드는 중…';
    const k = await api({ action: 'pose', ...userFields(), baseImage: S.partner.base, emotions: ids });
    S.partner.poses = k.images; S.partner.gif = null;
    loading(false);
    if (!S.partner.poses.some((p) => p.dataUrl)) return toast('짝꿍 표정을 만들지 못했어요. 잠시 후 다시 눌러 주세요.');
    go(14);
  } catch (e) { loading(false); if (!hitLimit(e)) toast(e.message); }
}
$('#btnPartner').addEventListener('click', makePartner);

// ---------- 14. 짝꿍 완성: 둘이 나란히, 각각 저장 ----------
// 짝꿍 움직이는 이모티콘은 내가 고른 움직임·그림 번호·글자를 그대로 쓴다(«고개 갸웃»은 AI 원화가 하나 더 들어서 짝꿍은 «까딱까딱»).
// 짝꿍 GIF: 내 움직임·글자가 바뀌었으면 다시 (S.gif 가 바뀌면 새로). 움직이는 이모티콘을 건너뛰었으면 짝꿍도 없음.
async function ensurePartnerGif() {
  const pp = S.partner;
  if (!S.gif) { pp.gif = null; pp.gifFor = null; return; }
  if (pp.gifFor === S.gif && pp.gifP) return pp.gifP; // 만들고 있거나 만든 것 (완성·짝꿍 화면이 같이 불러도 한 번만)
  pp.gif = null; pp.gifFor = S.gif;
  const mine = S.gif;
  pp.gifP = (async () => {
    const mid = S.motion === 'tilt' ? 'kkadak' : S.motion;
    const need = mid === 'swap' ? 2 : 1;
    let sel = (S.motion === 'tilt' ? [] : S.selected).filter((i) => pp.poses[i] && pp.poses[i].dataUrl);
    for (const [i, p] of pp.poses.entries()) if (sel.length < need && p.dataUrl && !sel.includes(i)) sel.push(i);
    sel = sel.slice(0, need);
    if (sel.length !== need) return;
    const g = await makeGif(sel.map((i) => pp.poses[i].dataUrl), { motion: mid, frameMs: Number($('#optSpeed').value), badge: badgeOn(), captions: sel.map(captionFor), captionStyles: sel.map(capStyleFor) });
    if (pp.gifFor !== mine) return;
    pp.gif = g;
    saveForCheck('partner_emoticon.gif', g.blob);
  })();
  return pp.gifP;
}
/** 짝꿍 파일 (짝꿍을 안 만들었으면 null) */
async function partnerSet(live, save = null) {
  const pp = S.partner;
  if (!pp || !pp.poses.some((p) => p.dataUrl)) return null;
  await ensurePartnerGif();
  if (!live()) return null;
  return buildSet({ gif: pp.gif, poses: pp.poses, prefix: '짝꿍_', save }, live);
}
async function renderPartnerDone() {
  await ensureGif();
  if (S.step !== 14) return;
  urls.splice(0).forEach((u) => URL.revokeObjectURL(u));
  const run = (renderPartnerDone.run = (renderPartnerDone.run || 0) + 1);
  const live = () => run === renderPartnerDone.run && S.step === 14;
  setEach(14, false);
  prepShare(14, null);
  const pp = S.partner;
  await ensurePartnerGif();
  if (!live()) return;
  const stage = $('#pairStage'); stage.innerHTML = '';
  const mine = S.poses.find((p) => p.dataUrl), theirs = pp.poses.find((p) => p.dataUrl);
  const cell = (gif, pose, alt) => {
    const s = document.createElement('span'); s.className = 'stage checker';
    const img = new Image(); img.alt = alt; img.src = gif ? url(gif.blob) : pose.dataUrl;
    s.appendChild(img); stage.appendChild(s); return img;
  };
  const meImg = cell(S.gif, mine, '내 캐릭터'), pImg = cell(pp.gif, theirs, '짝꿍 캐릭터');
  const me = $('#dlMe'), pa = $('#dlPartner'); me.innerHTML = ''; pa.innerHTML = '';
  const setA = await buildSet({ gif: S.gif, poses: S.poses }, live);
  if (!setA || !live()) return;
  const setB = await partnerSet(live, 'partner_');
  if (!setB || !live()) return;
  const a = fillDownloads(me, setA), b = fillDownloads(pa, setB, '짝꿍 ');
  if (!S.gif && a[0]) meImg.src = a[0].u;
  if (!pp.gif && b[0]) pImg.src = b[0].u;
  S.filesP = Promise.resolve([...setA, ...setB]);
  prepShare(14, S.filesP);
}

// ---------- 21. 이전 버전 비교 · 되돌리기 ----------
// 시안 화면·표정 카드의 «이전 버전» → 왼쪽 이전, 오른쪽 지금. 여러 개면 «더 이전»·«더 최근»으로 넘겨 본다.
// «이걸로 되돌리기»: 고른 이전 그림이 지금이 되고, 지금 그림은 이전 버전 목록 맨 앞으로 (다시 되돌릴 수 있게).
// 기준 캐릭터를 되돌렸고 그 뒤에 만든 표정이 있으면 «표정도 다시 만들까요?»를 버튼으로 묻는다 (질문 제목 + 두 버튼).
function verList() {
  const c = S.cmp;
  if (!c) return [];
  return c.kind === 'base' ? S.vers.base : poseVers(c.i);
}
function openCompare(kind, i) {
  if (S.busy) return;
  S.cmp = { kind, i, k: 0, ask: false };
  if (!verList().length) return;
  go(21);
}
function renderCompare() {
  const c = S.cmp, list = verList();
  if (!c || !list.length) return;
  c.k = Math.min(c.k, list.length - 1);
  const v = list[c.k];
  const now = c.kind === 'base' ? { dataUrl: S.base, label: '' } : S.poses[c.i];
  const pose = c.kind === 'pose';
  $('#q21').textContent = c.ask ? '표정도 다시 만들까요?' : pose ? '다시 그리기 전과 비교해요' : '고치기 전과 비교해요';
  $('#cmpOld').src = v.dataUrl; $('#cmpNow').src = now.dataUrl;
  const tag = (x) => (pose && x.label ? ` · ${x.label}` : '');
  $('#cmpOld').alt = `이전 그림${tag(v)}`; $('#cmpNow').alt = `지금 그림${tag(now)}`;
  $('#cmpOldT').textContent = (list.length > 1 ? `${c.k + 1}번 전` : '이전') + tag(v);
  $('#cmpNowT').textContent = (c.ask ? '되돌린 그림' : '지금') + tag(now);
  $('#cmpNav').hidden = list.length < 2 || c.ask;
  $('#cmpOlder').setAttribute('aria-disabled', String(c.k >= list.length - 1));
  $('#cmpNewer').setAttribute('aria-disabled', String(c.k <= 0));
  $('#cmpAct').hidden = c.ask; $('#cmpAsk').hidden = !c.ask;
  if (c.ask) { $('#cmpRemake').textContent = '네, 표정도 다시 만들기'; $('#cmpRemake').removeAttribute('aria-disabled'); renderLimit(); }
}
$('#cmpOlder').addEventListener('click', () => { const n = verList().length; if (S.cmp.k < n - 1) { S.cmp.k++; renderCompare(); } });
$('#cmpNewer').addEventListener('click', () => { if (S.cmp.k > 0) { S.cmp.k--; renderCompare(); } });
$('#cmpKeep').addEventListener('click', () => history.back());
$('#cmpRestore').addEventListener('click', () => {
  if (S.busy) return;
  const c = S.cmp, list = verList(), v = list[c.k];
  if (!v) return;
  list.splice(c.k, 1);
  if (c.kind === 'base') {
    pushVer(list, { dataUrl: S.base, at: Date.now() });
    S.base = v.dataUrl; S.tilt = null; S.tiltFor = null; S.gif = null;
    scheduleSave();
    if (S.poses.some((p) => p.dataUrl)) { c.ask = true; c.k = 0; renderCompare(); $('#q21').focus(); return; }
  } else {
    keepPoseVersion(c.i);
    const { at, ...p } = v; void at;
    S.poses[c.i] = p; S.gif = null;
    scheduleSave();
  }
  toast('되돌렸어요', 2200);
  history.back();
});
$('#cmpRemake').addEventListener('click', () => remakePoses());
$('#cmpNoRemake').addEventListener('click', () => { toast('되돌렸어요', 2200); history.back(); });

// ---------- 저장 · 이어서 고치기 (이모티콘 번호) ----------
// 단계를 넘어갈 때마다(그리고 다시 뽑기·고치기 뒤에) 자동으로 저장한다. 처음 저장은 2단계(종류를 고른 뒤)에서 — 이때 번호가 생긴다.
//   이 브라우저: IndexedDB 에 설문 답·글자·움직임·짝꿍 설정(meta) + 그림 장마다 (public/store.js)
//   서버 저장소가 있으면: /api/project 에 그림 한 장씩(바뀐 것만) → meta 순서로. 다른 기기에서 번호로 불러온다.
// GIF 는 저장하지 않는다 — 표정 그림·움직임·글자 설정으로 브라우저가 다시 만든다(AI 호출 없음).
const imgHash = (u) => `${hash(u)}.${u.length}`;
let saveTimer = null, saveChain = Promise.resolve();
let changeSeq = 0, savedSeq = 0; // 저장 안 된 바뀐 것이 있는지 (창을 닫을 때 쓴다)
function scheduleSave(ms = 250) {
  if (!S.pid && S.step < 2) return;
  changeSeq++;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { saveChain = saveChain.then(saveNow).catch(() => {}); }, ms);
}
function snapshot() {
  const imgs = {};
  const put = (name, u) => { if (u) imgs[name] = u; };
  put('ref', S.usedRef && S.usedRef.dataUrl); put('base', S.base);
  S.poses.forEach((p, i) => put(`pose${i}`, p.dataUrl));
  put('tilt', S.tilt);
  if (S.partner) { put('pbase', S.partner.base); S.partner.poses.forEach((p, i) => put(`ppose${i}`, p.dataUrl)); }
  // 이전 버전: vb<k> (기준) · vp<i>_<k> (표정 i) — 0 이 바로 전
  S.vers.base.forEach((v, k) => put(`vb${k}`, v.dataUrl));
  S.poses.forEach((_, i) => poseVers(i).forEach((v, k) => put(`vp${i}_${k}`, v.dataUrl)));
  const lite = (list) => list.map((p) => ({ id: p.id, label: p.label, ...(p.say ? { say: p.say } : {}), ...(p.dataUrl ? {} : { error: p.error || '못 만들었어요' }) }));
  const meta = {
    v: 1, createdAt: S.created, step: S.lastWork, maxStep: S.maxStep,
    a: { ...S.a }, refSource: S.usedRef ? S.usedRef.source : null, baseSig: S.baseSig,
    emotions: S.emotions, emoFor: S.emoFor, poses: lite(S.poses), posesSig: S.posesSig,
    cap: { on: S.cap.on, use: S.cap.use, texts: S.cap.texts, idx: S.cap.idx, styles: S.cap.styles, for: S.cap.for },
    motion: S.motion, selected: S.selected, speed: $('#optSpeed').value, badge: $('#optBadge').checked, gifOn: S.gifOn, tiltFor: S.tiltFor,
    pk: S.pk, partner: S.partner ? { sig: S.partner.sig, poses: lite(S.partner.poses) } : null,
    vers: { base: S.vers.base.map((v) => ({ at: v.at })), pose: S.poses.map((_, i) => lite(poseVers(i)).map((x, k) => ({ ...x, at: poseVers(i)[k].at }))) },
    imgs: Object.fromEntries(Object.entries(imgs).map(([k, u]) => [k, imgHash(u)])),
  };
  return { meta, imgs };
}
async function saveNow() {
  if (!S.pid) {
    if (S.step < 2) return;
    if (S.db) { try { S.pid = await store.remote.create(); S.projDb = true; } catch { S.pid = null; } }
    if (!S.pid) { let id; do { id = store.localId(); } while (await store.getProject(id).catch(() => null)); S.pid = id; S.projDb = false; }
    S.created = Date.now();
    renderPid();
  }
  const id = S.pid;
  const seq = changeSeq;
  const { meta, imgs } = snapshot();
  meta.updatedAt = Date.now();
  let rec = (await store.getProject(id).catch(() => null)) || { id, createdAt: S.created, remote: {} };
  const before = (rec.meta && rec.meta.imgs) || {};
  try {
    for (const [n, u] of Object.entries(imgs)) if (before[n] !== meta.imgs[n]) await store.putImage(id, n, u);
    for (const n of Object.keys(before)) if (!(n in imgs)) await store.delImage(id, n);
    rec = { ...rec, meta, updatedAt: meta.updatedAt, db: S.projDb, remote: rec.remote || {} };
    await store.putProject(rec);
    savedSeq = Math.max(savedSeq, seq);
  } catch (e) {
    if (e && e.name === 'QuotaExceededError') S.storageFull = true;
  }
  if (!S.projDb) return;
  try {
    // 그림 먼저 (바뀐 것만, 한 장씩 — 요청 하나를 작게), 그다음 meta (meta 가 가리키는 그림이 늘 서버에 있게)
    for (const [n, u] of Object.entries(imgs)) {
      if (rec.remote[n] === meta.imgs[n]) continue;
      await store.remote.putImg(id, n, u);
      rec.remote[n] = meta.imgs[n];
    }
    await store.remote.putMeta(id, meta);
    rec.remote = Object.fromEntries(Object.entries(rec.remote).filter(([n]) => n in imgs));
    await store.putProject(rec).catch(() => {});
  } catch (e) {
    if (e.status === 404) { S.projDb = false; rec.db = false; await store.putProject(rec).catch(() => {}); } // 서버에서 지워졌거나 30일이 지남 → 이 브라우저에만
  }
}
// 창을 닫거나 다른 앱으로 갈 때 바로 저장. IndexedDB 쓰기는 비동기라 새로고침이 먼저 끝나면 잘린다 →
// 저장 안 된 것이 있으면 설문 답·글자·설정(meta, 그림 없음)을 localStorage 에 동기로 맡겨 두고, 다음에 열 때 넣는다 (applyPending).
const PENDING = 'my-emoticon-pending';
addEventListener('pagehide', () => {
  if (!S.pid || changeSeq === savedSeq) return;
  clearTimeout(saveTimer);
  try {
    const { meta } = snapshot();
    meta.updatedAt = Date.now();
    localStorage.setItem(PENDING, JSON.stringify({ id: S.pid, meta }));
  } catch { /* 저장 공간 없음 */ }
  saveChain = saveChain.then(saveNow).catch(() => {});
});
// 맡겨 둔 meta 넣기: 그림이 이미 저장된 것과 같을 때만 (글자·위치·움직임처럼 그림 없이 바뀐 것). 서버 저장소에도 올린다.
async function applyPending() {
  let p = null;
  try { p = JSON.parse(localStorage.getItem(PENDING) || 'null'); } catch { /* 깨짐 */ }
  if (!p || !p.id || !p.meta) return;
  try {
    const rec = await store.getProject(p.id);
    const same = (a = {}, b = {}) => { const k = Object.keys(a); return k.length === Object.keys(b).length && k.every((n) => a[n] === b[n]); };
    if (rec && rec.meta && (p.meta.updatedAt || 0) > (rec.meta.updatedAt || 0) && same(p.meta.imgs, rec.meta.imgs)) {
      await store.putProject({ ...rec, meta: p.meta, updatedAt: p.meta.updatedAt });
      if (rec.db && (await dbP)) await store.remote.putMeta(p.id, p.meta).catch(() => {});
    }
  } catch { /* 못 넣으면 그대로 (자동 저장된 것까지는 남아 있다) */ }
  localStorage.removeItem(PENDING);
}
const dbP = store.remote.info().then((j) => !!j.db);
const pendingP = applyPending();

/** 번호로 불러오기: 이 브라우저 것 + (서버 저장소면) 서버에서 더 새 것이 있으면 바뀐 그림만 받아 온다 */
async function loadProject(id) {
  await pendingP;
  let rec = await store.getProject(id).catch(() => null);
  if (S.db && (!rec || rec.db)) {
    let j = null;
    try { j = await store.remote.get(id); } catch (e) {
      if (e.status === 429 || (e.status === 404 && !rec)) throw e;
      if (e.status === 404 && rec) { rec.db = false; await store.putProject(rec).catch(() => {}); }
    }
    if (j && (!rec || !rec.meta || (j.meta.updatedAt || 0) > (rec.meta.updatedAt || 0))) {
      const meta = j.meta, names = Object.keys(meta.imgs || {});
      const old = (rec && rec.meta && rec.meta.imgs) || {};
      const local = rec ? await store.getImages(id, names) : {};
      const imgs = {};
      await Promise.all(names.map(async (n) => { imgs[n] = old[n] === meta.imgs[n] && local[n] ? local[n] : await store.remote.img(id, n); }));
      rec = { id, meta, createdAt: meta.createdAt || Date.now(), updatedAt: meta.updatedAt || Date.now(), db: true, remote: { ...meta.imgs } };
      try { for (const n of names) await store.putImage(id, n, imgs[n]); await store.putProject(rec); } catch (e) { if (e && e.name === 'QuotaExceededError') S.storageFull = true; }
      return { meta, imgs, db: true };
    }
  }
  if (!rec || !rec.meta) throw Object.assign(new Error('못 찾았어요'), { status: 404 });
  return { meta: rec.meta, imgs: await store.getImages(id, Object.keys(rec.meta.imgs || {})), db: !!rec.db && S.db };
}
function restore(meta, imgs, id, db) {
  resetState();
  Object.assign(S.a, meta.a || {});
  Object.assign(S, { pid: id, projDb: db, created: meta.createdAt || Date.now(), maxStep: meta.maxStep || 1, lastWork: meta.step || 1 });
  S.base = imgs.base || null;
  S.baseSig = S.base ? meta.baseSig : null;
  S.usedRef = imgs.ref ? { source: meta.refSource === 'pad' ? 'pad' : 'file', dataUrl: imgs.ref, label: '' } : null;
  if (S.usedRef) refpad.restore(S.usedRef);
  S.emotions = meta.emotions || []; S.emoFor = meta.emoFor || null;
  const poses = (list, pre) => (list || []).map((p, i) => ({ id: p.id, label: p.label, ...(p.say ? { say: p.say } : {}),
    ...(imgs[pre + i] ? { dataUrl: imgs[pre + i] } : { error: p.error || '못 만들었어요' }) }));
  S.poses = S.base ? poses(meta.poses, 'pose') : [];
  // 이전 버전 (그림이 남아 있는 것만)
  const vers = meta.vers || {};
  S.vers.base = S.base ? (vers.base || []).map((v, k) => (imgs[`vb${k}`] ? { at: v.at, dataUrl: imgs[`vb${k}`] } : null)).filter(Boolean) : [];
  S.vers.pose = S.poses.map((_, i) => ((vers.pose || [])[i] || []).map((v, k) => (imgs[`vp${i}_${k}`] ? { ...v, dataUrl: imgs[`vp${i}_${k}`] } : null)).filter(Boolean));
  S.posesSig = S.poses.length ? meta.posesSig : null;
  if (meta.cap) S.cap = { on: meta.cap.on !== false, use: meta.cap.use || null, texts: meta.cap.texts || [], idx: meta.cap.idx || [], styles: meta.cap.styles || [], for: meta.cap.for || null };
  S.motion = meta.motion || 'kkadak'; S.selected = meta.selected || []; S.gifOn = !!meta.gifOn;
  S.tilt = imgs.tilt || null; S.tiltFor = S.tilt ? meta.tiltFor : null;
  $('#optSpeed').value = ['90', '70', '50'].includes(String(meta.speed)) ? String(meta.speed) : '70';
  $('#optBadge').checked = meta.badge !== false;
  S.pk = { kind: null, color: null, species: null, ...(meta.pk || {}) };
  S.partner = meta.partner && imgs.pbase ? { sig: meta.partner.sig, base: imgs.pbase, poses: poses(meta.partner.poses, 'ppose'), gif: null } : null;
  $('#speciesText').value = S.a.speciesText || '';
  if (/^#[0-9a-f]{6}$/i.test(S.a.color || '')) $('#colorInput').value = S.a.color;
}
async function openProject(id) {
  if (S.busy) return;
  loading(true, '불러오는 중…');
  try {
    const { meta, imgs, db } = await loadProject(id);
    restore(meta, imgs, id, db);
    $('#agree').checked = true;
    loading(false);
    go(20);
  } catch (e) { loading(false); throw e; }
}

// ---- 번호 표시: 머리 줄 이름 옆 · 완성 화면. 누르면 복사 ----
function renderPid() {
  const top = $('#pidTop'), done = $('#pidDone');
  top.hidden = !S.pid || S.step === 0;
  done.hidden = !S.pid;
  if (!S.pid) return;
  if (!top.dataset.copied) { top.textContent = S.pid; top.setAttribute('aria-label', `이모티콘 번호 ${S.pid} — 눌러서 복사`); }
  if (!done.dataset.copied) { done.textContent = `이모티콘 번호 ${S.pid}`; done.setAttribute('aria-label', `이모티콘 번호 ${S.pid} — 눌러서 복사`); }
}
async function copyPid(btn) {
  if (!S.pid) return;
  try { await navigator.clipboard.writeText(S.pid); } catch {
    const t = document.createElement('textarea'); t.value = S.pid; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
    document.body.appendChild(t); t.select(); try { document.execCommand('copy'); } catch { /* 복사 못 함 */ } t.remove();
  }
  btn.dataset.copied = '1'; btn.textContent = '복사했어요';
  clearTimeout(btn._t); btn._t = setTimeout(() => { delete btn.dataset.copied; renderPid(); }, 1600);
}
$('#pidTop').addEventListener('click', (e) => copyPid(e.currentTarget));
$('#pidDone').addEventListener('click', (e) => copyPid(e.currentTarget));

// ---- 0. 시작 화면: 내 이모티콘 · 번호로 찾기 · 지우기 ----
const two = (n) => String(n).padStart(2, '0');
const fmtDay = (t) => { const d = new Date(t || Date.now()); return `${d.getMonth() + 1}월 ${d.getDate()}일`; };
const fmtDate = (t) => { const d = new Date(t || Date.now()); return `${fmtDay(t)} ${two(d.getHours())}:${two(d.getMinutes())}`; };
let homeList = [];
async function renderHome() {
  const run = (renderHome.run = (renderHome.run || 0) + 1);
  await pendingP;
  let list = await store.listProjects().catch(() => []);
  // 30일 지난 것은 이 브라우저에서도 지운다 (서버 저장소도 30일 만료)
  const old = Date.now() - store.KEEP_DAYS * 86400e3;
  for (const r of list) if ((r.updatedAt || 0) < old) await store.deleteLocal(r.id).catch(() => {});
  list = list.filter((r) => (r.updatedAt || 0) >= old && r.meta);
  const thumbs = await Promise.all(list.map((r) => store.getImage(r.id, 'base').catch(() => null)));
  if (run !== renderHome.run) return;
  homeList = list;
  $('#mine').hidden = !list.length;
  $('#examples').hidden = !!list.length;
  $('#start').textContent = list.length ? '새로 만들기' : '시작하기';
  if (list.length) $('#agree').checked = true; // 이 브라우저에서 동의하고 만든 적이 있다
  const box = $('#mineCards'); box.innerHTML = '';
  list.forEach((r, k) => {
    const a = (r.meta && r.meta.a) || {};
    const row = document.createElement('div');
    row.className = 'pcard'; row.setAttribute('role', 'listitem'); row.dataset.id = r.id;
    const open = document.createElement('button');
    open.type = 'button'; open.className = 'popen';
    const sp = SPECIES.find((x) => x.id === a.species);
    const col = COLORS.find((x) => x.id === a.color);
    const fill = col ? col.hex : /^#[0-9a-f]{6}$/i.test(a.color || '') ? a.color : '#eceefc';
    open.innerHTML = (thumbs[k]
      ? `<span class="stage checker"><img alt="" src="${thumbs[k]}"></span>`
      : `<span class="stage nobase" style="background:${esc(fill)}"><span class="ptag">${esc(sp ? sp.ko : a.speciesText || '')}</span></span>`)
      + `<span class="pinfo"><span class="pnum">${esc(r.id)}</span><span class="pdate">${fmtDay(r.updatedAt)}</span></span>`;
    open.setAttribute('aria-label', `이모티콘 ${r.id}, ${fmtDate(r.updatedAt)} — 열어서 고치기`);
    open.addEventListener('click', () => openProject(r.id).catch((e) => toast(e.status === 429 ? '잠시 뒤에 다시 열어 주세요' : '열지 못했어요. 다시 눌러 주세요')));
    // 지우기: 한 번 더 눌러 확인 (버튼 글자가 «정말 지울까요?»로 바뀐다)
    const del = document.createElement('button');
    del.type = 'button'; del.className = 'btn small pdel'; del.textContent = '지우기';
    del.setAttribute('aria-label', `이모티콘 ${r.id} 지우기`);
    del.addEventListener('click', async () => {
      if (!del.dataset.armed) {
        del.dataset.armed = '1'; del.textContent = '정말 지울까요?'; del.setAttribute('aria-label', `이모티콘 ${r.id} 정말 지울까요? 한 번 더 누르면 지워요`);
        clearTimeout(del._t); del._t = setTimeout(() => { delete del.dataset.armed; del.textContent = '지우기'; del.setAttribute('aria-label', `이모티콘 ${r.id} 지우기`); }, 4000);
        return;
      }
      clearTimeout(del._t);
      await deleteProject(r.id);
    });
    row.append(open, del);
    box.appendChild(row);
  });
  renderCleanup();
}
async function deleteProject(id) {
  const rec = await store.getProject(id).catch(() => null);
  if (rec && rec.db && S.db) {
    try { await store.remote.del(id); } catch (e) { if (e.status !== 404) { toast('지우지 못했어요. 다시 눌러 주세요'); return; } }
  }
  await store.deleteLocal(id).catch(() => {});
  if (S.pid === id) resetState();
  S.storageFull = false;
  await renderHome();
  $('#mineCards .popen')?.focus();
}
// 이 브라우저 저장 공간이 거의 찼으면(80% 넘음, 또는 저장이 막힘) 오래된 것부터 지우자고 버튼 글자로 알린다
async function renderCleanup() {
  const est = await store.estimate();
  const near = !!est && est.usage / est.quota > 0.8;
  $('#cleanup').hidden = !((S.storageFull || near) && homeList.length);
}
$('#cleanup').addEventListener('click', async () => {
  const oldest = homeList[homeList.length - 1];
  if (oldest) await deleteProject(oldest.id);
});
// 번호로 찾기 — 서버 저장소가 없으면 이 브라우저 안에서만 찾는다 (버튼 글자 «이 브라우저에서 찾기»)
const findLabel = () => (S.db ? '번호로 찾기' : '이 브라우저에서 찾기');
function setFind(text, bad) {
  $('#findBtn').textContent = text || findLabel();
  $('#findId').setAttribute('aria-invalid', String(!!bad));
}
$('#findId').addEventListener('input', (e) => {
  const v = store.formatIdInput(e.target.value);
  if (v !== e.target.value) e.target.value = v;
  setFind();
});
$('#findForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (S.busy) return;
  const inp = $('#findId');
  const id = store.normId(inp.value);
  if (!id) { setFind('번호 6자리를 적어 주세요', true); inp.focus(); return; }
  if (!$('#agree').checked) { $('#agreeMsg').hidden = false; $('#agree').focus(); return; }
  setFind('찾는 중…');
  try {
    await openProject(id);
    inp.value = ''; setFind();
  } catch (err) {
    setFind(err.status === 429 ? '잠시 뒤에 다시 찾아 주세요' : err.status === 404 ? '못 찾았어요 · 번호를 확인해 주세요' : '찾지 못했어요 · 다시 눌러 주세요', true);
    inp.focus();
  }
});

// ---- 20. 어디부터 고칠까요? ----
// 앞 단계(종류~그림)를 바꾸면 그 뒤에 만든 그림이 달라져야 하므로 «이 단계부터 다시 만들어요»를 버튼 글자로 알린다.
// (실제 AI 모드에서는 다시 만드는 장수만큼 하루 한도에 센다 — 서버 /api/generate 가 원래대로 센다.) 글자·움직임은 다시 만들지 않고 바로.
const EDIT_STEPS = [[1, '종류'], [2, '색'], [3, '그림체'], [3.5, '그림체 자세히'], [4, '성격'], [5, '쓰는 곳'], [6, '꾸미기'], [7, '그림으로 알려 주기'],
  [8, '캐릭터 시안'], [9, '표정'], [10, '글자'], [11, '움직임'], [12, '완성 화면'], [13, '짝꿍']];
const stepTitle = (n) => (EDIT_STEPS.find(([k]) => k === n) || EDIT_STEPS.find(([k]) => k === Math.floor(n)) || [0, '처음'])[1];
function renderEditMenu() {
  const th = $('#editThumb');
  th.hidden = !S.base;
  th.innerHTML = S.base ? `<img alt="불러온 이모티콘의 기준 캐릭터" src="${S.base}">` : '';
  const box = $('#editSteps'); box.innerHTML = '';
  const add = (id, t, sub, n) => {
    const b = optButton({ id, t, onPick: () => go(n) });
    if (sub) b.insertAdjacentHTML('beforeend', `<span class="s">${esc(sub)}</span>`);
    box.appendChild(b);
  };
  const last = S.lastWork === 14 ? 12 : S.lastWork;
  if (last && canShow(last)) add('resume', '이어서 하기', `${stepTitle(last)}부터`, last);
  const hasPoses = S.poses.some((p) => p.dataUrl);
  for (const [n, t] of EDIT_STEPS) {
    if (n > Math.max(S.maxStep, 1) || !canShow(n)) continue;
    let sub = '';
    if (n <= 7 && S.base) sub = '이 단계부터 다시 만들어요';
    else if ((n === 8 || n === 9) && hasPoses) sub = '이 단계부터 다시 만들어요';
    else if (n === 10 || n === 11) sub = '다시 만들지 않고 바로 고쳐요';
    else if (n === 13 && S.partner) sub = '짝꿍만 다시 만들어요';
    add(String(n), t, sub, n);
  }
}

// ---------- 시작 ----------
async function init() {
  history.replaceState({ step: 0 }, '');
  show(0);
  // 서버 저장소가 있으면 번호로 다른 기기에서도 찾고, 없으면 이 브라우저 안에서만 (버튼 글자로만 알린다)
  dbP.then((db) => { S.db = db; setFind(); });
  // 그림체 목록: 서버 프롬프트와 같은 파일(public/styles.json)에서 id·이름만 쓴다
  fetch('styles.json').then((r) => r.json()).then((list) => { S.styles = list.map(({ id, label, popular }) => ({ id, label, popular: !!popular })); buildStyles(); })
    .catch(() => toast('그림체 목록을 불러오지 못했어요. 새로 고쳐 주세요.'));
  try {
    const j = await (await fetch('/api/generate')).json();
    S.mode = j.mode; S.emoList = j.emotions;
    // 서비스 이름 옆 색 글자 한 단어: 데모일 때만 «데모», 실제 AI 일 때는 아무것도 붙이지 않는다
    $('#mode').textContent = j.mode.demo ? '데모' : '';
    $('#badgeRow').hidden = !!j.mode.demo; // «AI 배지» 켜고 끄기는 실제 AI 모드에서만
  } catch (e) {
    toast('서버에 연결하지 못했어요. 잠시 후 새로 고쳐 주세요.');
  }
}
init();
