// 나만의 이모티콘 — 설문형 단계 화면. 한 화면에 질문 하나, 고르면 다음으로.
//   0 시작·동의 → 1 종류 → 2 색 → 3 그림체(견본 20장) → 4 성격 → 5 쓰는 곳 → 6 꾸미기 → 7 그림(선택)
//   → 8 캐릭터 시안(고치기) → 9 표정 3개 고르기 → 10 움직임 고르기·GIF 미리보기 → 11 완성·내려받기
// 서버(/api/generate)·공급자·GIF·그림판 기능은 그대로 쓰고 화면 흐름만 여기서 맡는다.
import { makeGif, labeledPng, MOTIONS } from './motion.js';
import { setupRefPad } from './refpad.js';
import { SPECIES, COLORS, PERSONAS, USES, ACCESSORIES, surveyToPrompt, recommendEmotions } from './survey.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const SAVE = new URLSearchParams(location.search).has('save'); // 로컬 검증용: node server.js --save 와 함께
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const LAST = 11;
const DEFAULT_STYLE = 's01_kawaii'; // 기본 귀여움

const S = {
  step: 0, busy: false, limited: false, mode: null, emoList: [],
  a: { species: null, speciesText: '', color: null, style: DEFAULT_STYLE, persona: null, use: null, accessories: [], accNone: false, accDone: false },
  refView: null,             // 6단계 안에서: null(고르기) | 'draw' | 'upload'
  base: null, baseSig: null, baseNote: '', applied: [], revNotes: [], usedRef: null,
  emotions: [], emoFor: null, // 표정 추천을 어떤 답으로 했는지
  poses: [], posesSig: null, selected: [], gif: null,
  styles: [],                // public/styles.json (id·label) — 견본 카드
  motion: 'kkadak', tilt: null, tiltFor: null, // 움직임 · «고개 갸웃» AI 원화(기준 그림마다 1장)
};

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
const GEN_BUTTONS = ['#useDraw', '#useUpload', '#btnRevise', '#btnPoses', '#tiltAgain','#refChoose [data-ref="skip"] .t'];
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
  $$('#poses .pose > .btn.small').forEach((b) => { b.textContent = LIMIT_TEXT; b.setAttribute('aria-disabled', 'true'); });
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
  { name: '캐릭터', steps: [1, 2, 3, 4, 5, 6, 7] },
  { name: '시안', steps: [8] },
  { name: '표정', steps: [9, 10] },
  { name: '완성', steps: [11] },
];
function renderProgress() {
  const g = GROUPS.findIndex((x) => x.steps.includes(S.step));
  $('#progress').hidden = S.step === 0;
  $$('#progress li').forEach((li, i) => {
    li.className = i < g ? 'done' : i === g ? 'now' : '';
    if (i === g) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
  });
  if (g < 0) return;
  const grp = GROUPS[g];
  $('#stageName').textContent = grp.steps.length > 1 && g === 0
    ? `${grp.name} · ${grp.steps.indexOf(S.step) + 1}/${grp.steps.length}`
    : grp.name;
}

// ---------- 단계 이동 (뒤로 가기 = 브라우저 뒤로 가기와 같다) ----------
function canShow(n) {
  const a = S.a;
  if (n <= 0) return true;
  if (!$('#agree').checked) return false;
  if (n >= 2 && !a.species && !a.speciesText) return false;
  if (n >= 3 && !a.color) return false;
  if (n >= 4 && !a.style) return false;
  if (n >= 5 && !a.persona) return false;
  if (n >= 6 && !a.use) return false;
  if (n >= 7 && !a.accDone) return false;
  if (n >= 8 && !S.base) return false;
  if (n >= 10 && !S.poses.some((p) => p.dataUrl)) return false;
  return true;
}
function show(n, dir = 1) {
  const prev = S.step;
  S.step = n;
  if (prev !== n) $('#toast').hidden = true; // 앞 단계 안내는 지운다
  for (const sec of $$('.screen')) {
    const on = Number(sec.dataset.step) === n;
    sec.hidden = !on;
    sec.classList.remove('in-fwd', 'in-back');
    if (on && prev !== n && !REDUCED) { void sec.offsetWidth; sec.classList.add(dir > 0 ? 'in-fwd' : 'in-back'); }
  }
  $('#back').hidden = n === 0;
  renderProgress();
  RENDER[n]?.();
  window.scrollTo(0, 0);
  $(`#q${n}`)?.focus({ preventScroll: true });
}
function go(n) {
  if (S.busy) return;
  history.pushState({ step: n }, '');
  show(n, n >= S.step ? 1 : -1);
}
window.addEventListener('popstate', (e) => {
  let n = e.state && Number.isInteger(e.state.step) ? e.state.step : 0;
  if (S.busy) { history.pushState({ step: S.step }, ''); return; } // 만드는 중에는 그대로
  while (n > 0 && !canShow(n)) n--;
  if (S.step === 7 && S.refView && n === 7) S.refView = null;
  show(n, n >= S.step ? 1 : -1);
});
$('#back').addEventListener('click', () => {
  if (S.busy) return;
  if (S.step === 7 && S.refView) { S.refView = null; RENDER[7](); $('#q7').focus(); return; } // 그림판 → 방법 고르기
  if (S.step === 8 && !$('#reviseBox').hidden) { toggleRevise(false); return; }
  history.back();
});
function restart() {
  if (S.busy) return;
  Object.assign(S.a, { species: null, speciesText: '', color: null, style: DEFAULT_STYLE, persona: null, use: null, accessories: [], accNone: false, accDone: false });
  Object.assign(S, { refView: null, base: null, baseSig: null, poses: [], posesSig: null, selected: [], gif: null, emoFor: null, motion: 'kkadak', tilt: null, tiltFor: null });
  refpad.clear();
  $('#speciesText').value = ''; $('#revision').value = '';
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

// 2. 색
const colBox = $('#optColors');
for (const c of COLORS) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'color'; b.dataset.id = c.id;
  b.setAttribute('aria-label', `${c.ko}색`);
  b.innerHTML = `<span class="sw" style="background:${c.hex}"></span><span class="nm">${c.ko}</span>`;
  b.addEventListener('click', () => {
    S.a.color = c.id;
    $$('.color', colBox).forEach((x) => x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
    $('.custom-color').classList.remove('on');
    setTimeout(() => go(3), REDUCED ? 0 : 180);
  });
  colBox.appendChild(b);
}
$('#colorInput').addEventListener('input', () => { $('#colorNext').hidden = false; $('.custom-color').classList.add('on'); });
$('#colorInput').addEventListener('change', () => { $('#colorNext').hidden = false; $('.custom-color').classList.add('on'); });
$('#colorNext').addEventListener('click', () => {
  S.a.color = $('#colorInput').value.toLowerCase();
  $$('.color', colBox).forEach((x) => x.setAttribute('aria-pressed', 'false'));
  go(3);
});

// 3. 그림체: 견본 그림(lazy) + 한글 이름만. 고르면 바로 다음
const stBox = $('#optStyles');
function buildStyles() {
  stBox.innerHTML = '';
  for (const st of S.styles) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'opt scard'; b.dataset.id = st.id;
    b.innerHTML = `<img src="img/styles/${esc(st.id)}.webp" alt="" width="360" height="360" loading="lazy" decoding="async"><span class="t">${esc(st.label)}</span>`;
    b.addEventListener('click', () => { S.a.style = st.id; pickAndNext(stBox, b, 4); });
    stBox.appendChild(b);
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
singleList($('#optUse'), USES, 'use', 6);

// 6. 꾸미기 (여러 개)
const accBox = $('#optAcc');
for (const ac of ACCESSORIES) {
  accBox.appendChild(optButton({ id: ac.id, t: ac.ko, onPick: () => {
    const has = S.a.accessories.includes(ac.id);
    S.a.accessories = has ? S.a.accessories.filter((x) => x !== ac.id) : [...S.a.accessories, ac.id];
    S.a.accNone = false; RENDER[6]();
  } }));
}
const accNone = optButton({ id: 'none', t: '없음', onPick: () => { S.a.accessories = []; S.a.accNone = true; RENDER[6](); setTimeout(() => accNext(), REDUCED ? 0 : 180); } });
accNone.classList.add('wide');
accBox.appendChild(accNone);
function accNext() {
  if (!S.a.accessories.length && !S.a.accNone) return toast('꾸밀 것을 고르거나 «없음»을 눌러 주세요.');
  S.a.accDone = true; go(7);
}
$('#accNext').addEventListener('click', accNext);

// 단계에 들어올 때마다 고른 표시를 다시 그린다 (뒤로 왔을 때 이전 답이 보이게)
const pressed = (box, id) => $$('.opt, .color', box).forEach((x) => x.setAttribute('aria-pressed', x.dataset.id === id ? 'true' : 'false'));
const RENDER = {
  1: () => { pressed(spBox, S.a.speciesText ? 'custom' : S.a.species); $('#speciesCustom').hidden = !S.a.speciesText; },
  2: () => { const custom = /^#/.test(S.a.color || ''); pressed(colBox, custom ? '' : S.a.color); $('.custom-color').classList.toggle('on', custom); $('#colorNext').hidden = !custom; },
  3: () => pressed(stBox, S.a.style),
  4: () => pressed($('#optPersona'), S.a.persona),
  5: () => pressed($('#optUse'), S.a.use),
  6: () => {
    $$('.opt', accBox).forEach((x) => x.setAttribute('aria-pressed',
      x.dataset.id === 'none' ? String(!!S.a.accNone && !S.a.accessories.length) : String(S.a.accessories.includes(x.dataset.id))));
    $('#accNext').textContent = S.a.accessories.length ? `${S.a.accessories.length}개 골랐어요 · 다음` : '다음';
  },
  7: () => {
    const v = S.refView;
    $('#refChoose').hidden = !!v; $('#refDraw').hidden = v !== 'draw'; $('#refUpload').hidden = v !== 'upload';
    $('#q7').textContent = v === 'draw' ? '쓱쓱 그려 주세요' : v === 'upload' ? '그림을 올려 주세요' : '그림으로 알려 줄래요?';
  },
  8: () => renderBase(),
  9: () => renderEmotions(),
  10: () => renderMotion(),
  11: () => renderFinal(),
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
  go(1);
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
  const sig = hash(JSON.stringify([p.taste, p.situation, p.styleHint, S.a.style, ref ? hash(ref.dataUrl) : '']));
  if (S.base && S.baseSig === sig) return go(8); // 같은 답·같은 그림이면 다시 만들지 않는다 (뒤로 왔다가 그대로 넘어간 경우)
  loading(true, ref ? '그림을 따라 그리는 중…' : '캐릭터를 그리는 중…');
  try {
    const j = await api({ action: 'base', style: S.a.style, taste: p.taste, situation: p.situation, styleHint: p.styleHint, choices: p.choices, reference: ref ? ref.dataUrl : undefined });
    setBase(j.images[0].dataUrl, j);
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
  S.poses = []; S.posesSig = null; S.selected = []; S.gif = null; S.tilt = null; S.tiltFor = null;
}
function renderBase() {
  const st = $('#baseStage');
  st.innerHTML = '';
  const img = new Image(); img.src = S.base; img.alt = '만든 기준 캐릭터'; st.appendChild(img);
}
function toggleRevise(on) {
  $('#reviseBox').hidden = !on;
  $('#openRevise').hidden = on; $('#likeBase').hidden = on;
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
    const j = await api({ action: 'revise', style: S.a.style, baseImage: S.base, revision });
    const keep = S.applied, keepNote = S.baseNote, keepRev = S.revNotes;
    setBase(j.images[0].dataUrl, j);
    S.applied = keep; S.baseNote = keepNote; S.revNotes = [...keepRev, j.note || revision];
    if (SAVE) await saveForCheck('base.png', j.images[0].dataUrl);
    $('#revision').value = '';
    toggleRevise(false); renderBase();
    toast('고쳐서 다시 뽑았어요');
  } catch (e) { if (!hitLimit(e)) toast(e.message); } finally { loading(false); }
}
$('#btnRevise').addEventListener('click', revise);
$('#revision').addEventListener('keydown', (e) => { if (e.key === 'Enter') revise(); });

// ---------- 9. 표정 고르기 ----------
function renderEmotions() {
  const forKey = `${S.a.persona}|${S.a.use}`;
  if (S.emoFor !== forKey) { S.emotions = recommendEmotions(S.a); S.emoFor = forKey; }
  const box = $('#emotions'); box.innerHTML = '';
  for (const e of S.emoList) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip'; b.dataset.id = e.id; b.textContent = e.label;
    b.setAttribute('aria-pressed', String(S.emotions.includes(e.id)));
    b.addEventListener('click', () => {
      if (S.emotions.includes(e.id)) S.emotions = S.emotions.filter((x) => x !== e.id);
      else if (S.emotions.length >= 3) return toast('3개까지 고를 수 있어요. 하나를 먼저 빼 주세요.');
      else S.emotions = [...S.emotions, e.id];
      renderEmotions(); $(`.chip[data-id="${e.id}"]`)?.focus();
    });
    box.appendChild(b);
  }
  const n = S.emotions.length;
  $('#btnPoses').textContent = n === 3 ? '표정 3개 만들기' : `${3 - n}개 더 골라 주세요`;
  $('#btnPoses').setAttribute('aria-disabled', String(n !== 3));
  renderLimit();
}
$('#btnPoses').addEventListener('click', async () => {
  if (blocked()) return;
  if (S.emotions.length !== 3) return toast('표정을 정확히 3개 골라 주세요.');
  const sig = hash(S.base) + S.emotions.join(',');
  if (S.posesSig === sig && S.poses.some((p) => p.dataUrl)) return go(10);
  loading(true, '표정 3개를 만드는 중…');
  try {
    const j = await api({ action: 'pose', style: S.a.style, baseImage: S.base, emotions: S.emotions });
    S.poses = j.images; S.posesSig = sig; S.gif = null;
    S.selected = j.images.map((p, i) => (p.dataUrl ? i : -1)).filter((i) => i >= 0).slice(0, 2);
    loading(false);
    if (!S.poses.some((p) => p.dataUrl)) return toast('표정을 만들지 못했어요. 잠시 후 다시 눌러 주세요.');
    go(10);
  } catch (e) { loading(false); if (!hitLimit(e)) toast(e.message); }
});

// ---------- 10. 움직임 고르기 · GIF 미리보기 ----------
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
  const key = hash(S.base) + S.a.style;
  if (!force && S.tilt && S.tiltFor === key) return true;
  if (blocked()) return false;
  loading(true, '고개를 갸웃하는 중…');
  try {
    const j = await api({ action: 'tilt', style: S.a.style, baseImage: S.base });
    S.tilt = j.images[0].dataUrl; S.tiltFor = key;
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
    const g = await makeGif(srcs, { motion: m.id, frameMs: Number($('#optSpeed').value), badge: $('#optBadge').checked });
    if (run !== updatePreview.run) return;
    S.gif = g;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(g.blob);
    const img = new Image(); img.src = previewUrl; img.alt = `${m.label} 미리보기`;
    st.replaceChildren(img);
    st.dataset.motion = m.id; st.dataset.ready = '1';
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
    again.type = 'button'; again.className = 'btn small'; again.textContent = '다시 뽑기';
    again.setAttribute('aria-label', `${p.label} 다시 뽑기`);
    again.addEventListener('click', () => redoPose(i));
    card.append(pick, again);
    box.appendChild(card);
  });
  renderLimit();
}
async function redoPose(i) {
  if (blocked()) return;
  loading(true, `«${S.poses[i].label}» 다시 만드는 중…`);
  try {
    const j = await api({ action: 'pose', style: S.a.style, baseImage: S.base, emotions: [S.poses[i].id] });
    S.poses[i] = j.images[0];
    if (!S.poses[i].dataUrl) S.selected = S.selected.filter((x) => x !== i);
  } catch (e) { if (!hitLimit(e)) toast(e.message); } finally { loading(false); renderMotion(); }
}
// 미리보기가 곧 결과: 만들고 있던 미리보기를 기다렸다가 그대로 완성 화면으로
$('#btnGif').addEventListener('click', async () => {
  if (S.busy) return;
  await S.gifPromise;
  if (!S.gif) return toast(motionOf(S.motion).images === 2 ? '움직일 그림 2장을 눌러 골라 주세요.' : '움직일 그림을 눌러 골라 주세요.');
  await saveForCheck('emoticon.gif', S.gif.blob);
  go(11);
});
$('#skipGif').addEventListener('click', () => { updatePreview.run = (updatePreview.run || 0) + 1; S.gif = null; go(11); });

// ---------- 11. 완성 ----------
const urls = [];
async function renderFinal() {
  urls.splice(0).forEach((u) => URL.revokeObjectURL(u));
  const url = (b) => { const u = URL.createObjectURL(b); urls.push(u); return u; };
  const stage = $('#gifStage'); stage.innerHTML = '';
  const ok = S.poses.filter((p) => p.dataUrl);
  const main = new Image();
  main.src = S.gif ? url(S.gif.blob) : ok[0].dataUrl;
  main.alt = S.gif ? '움직이는 이모티콘 미리보기' : `${ok[0].label} 이모티콘`;
  stage.appendChild(main);
  $('#thumbs').innerHTML = ok.map((p) => `<span class="stage checker"><img src="${p.dataUrl}" alt="${esc(p.label)}"></span>`).join('');

  const box = $('#downloads'); box.innerHTML = '';
  const badge = $('#optBadge').checked;
  const run = (renderFinal.run = (renderFinal.run || 0) + 1); // 연달아 불리면 마지막 것만
  const dl = (href, name, text, primary) => {
    const a = document.createElement('a');
    a.href = href; a.download = name; a.className = `btn ${primary ? 'primary' : 'outline'} dl`;
    a.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 19.5h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg><span>${esc(text)}</span>`;
    box.appendChild(a);
  };
  if (S.gif) dl(url(S.gif.blob), '나만의_이모티콘_움직이는_AI생성.gif', '움직이는 이모티콘 저장', true);
  for (const [n, p] of ok.entries()) {
    const blob = await labeledPng(p.dataUrl, badge);
    if (run !== renderFinal.run) return;
    dl(url(blob), `나만의_이모티콘_${n + 1}_${p.label}_AI생성.png`, `${p.label} PNG 저장`, !S.gif && n === 0);
    saveForCheck(`pose_${n + 1}_${p.id}.png`, blob);
  }
}

// ---------- 시작 ----------
async function init() {
  history.replaceState({ step: 0 }, '');
  show(0);
  // 그림체 목록: 서버 프롬프트와 같은 파일(public/styles.json)에서 id·이름만 쓴다
  fetch('styles.json').then((r) => r.json()).then((list) => { S.styles = list.map(({ id, label }) => ({ id, label })); buildStyles(); })
    .catch(() => toast('그림체 목록을 불러오지 못했어요. 새로 고쳐 주세요.'));
  try {
    const j = await (await fetch('/api/generate')).json();
    S.mode = j.mode; S.emoList = j.emotions;
    // 서비스 이름 옆 색 글자 한 단어: 데모일 때만 «데모», 실제 AI 일 때는 아무것도 붙이지 않는다
    $('#mode').textContent = j.mode.demo ? '데모' : '';
  } catch (e) {
    toast('서버에 연결하지 못했어요. 잠시 후 새로 고쳐 주세요.');
  }
}
init();
