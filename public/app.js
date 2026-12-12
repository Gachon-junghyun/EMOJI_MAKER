// 골라티콘 — 설문형 단계 화면. 한 화면에 질문 하나, 고르면 다음으로.
//   0 시작·동의 → 1 종류 → 2 색 → 3 성격 → 4 쓰는 곳 → 5 꾸미기 → 6 그림(선택)
//   → 7 캐릭터 시안(고치기) → 8 표정 3개 고르기 → 9 표정 결과·GIF → 10 완성·내려받기
// 서버(/api/generate)·공급자·GIF·그림판 기능은 그대로 쓰고 화면 흐름만 여기서 맡는다.
import { makeGif, labeledPng } from './motion.js';
import { setupRefPad } from './refpad.js';
import { SPECIES, COLORS, PERSONAS, USES, ACCESSORIES, PHRASES, surveyToPrompt, recommendEmotions } from './survey.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const SAVE = new URLSearchParams(location.search).has('save'); // 로컬 검증용: node server.js --save 와 함께
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const LAST = 10;

const S = {
  step: 0, busy: false, mode: null, emoList: [],
  a: { species: null, speciesText: '', color: null, persona: null, use: null, accessories: [], accNone: false, accDone: false },
  refView: null,             // 6단계 안에서: null(고르기) | 'draw' | 'upload'
  base: null, baseSig: null, baseNote: '', applied: [], revNotes: [], usedRef: null,
  emotions: [], emoFor: null, // 표정 추천을 어떤 답으로 했는지
  poses: [], posesSig: null, selected: [], gif: null,
};

// ---------- 공통 ----------
function toast(msg, ms = 3500) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms);
}
async function api(body) {
  const r = await fetch('/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: `서버 오류 (${r.status})` }));
  if (!r.ok) throw new Error(j.error || `서버 오류 (${r.status})`);
  return j;
}
async function saveForCheck(name, blobOrUrl) {
  if (!SAVE) return;
  const blob = typeof blobOrUrl === 'string' ? await (await fetch(blobOrUrl)).blob() : blobOrUrl;
  await fetch(`/__save?name=${encodeURIComponent(name)}`, { method: 'POST', body: blob }).catch(() => {});
}
// 받침 있으면 «은», 없으면 «는» (한글이 아니면 «은(는)»)
const josa = (w) => { const c = w.trim().slice(-1).charCodeAt(0) - 0xac00; return c < 0 || c > 11171 ? '은(는)' : c % 28 ? '은' : '는'; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// 짧은 문자열 해시 (같은 입력이면 다시 만들지 않으려고)
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };

// ---------- 생성 중 화면 ----------
let loadTimer = null;
function loading(on, title = '만드는 중…', estimate = '') {
  S.busy = on;
  $('#loading').hidden = !on;
  $('#app').classList.toggle('is-busy', on);
  clearInterval(loadTimer);
  if (!on) return;
  $('#loadTitle').textContent = title;
  const t0 = Date.now();
  const tick = () => {
    const sec = Math.floor((Date.now() - t0) / 1000);
    $('#loadTime').textContent = sec >= 2 ? `${estimate} · ${sec}초째` : estimate;
  };
  tick(); loadTimer = setInterval(tick, 1000);
}
const est = (real, demo = '데모 모드: 보통 2~15초 걸려요') => (S.mode && !S.mode.demo ? real : demo);

// ---------- 진행 표시 ----------
const GROUPS = [
  { name: '캐릭터', steps: [1, 2, 3, 4, 5, 6] },
  { name: '시안', steps: [7] },
  { name: '표정', steps: [8, 9] },
  { name: '완성', steps: [10] },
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
  if (n >= 4 && !a.persona) return false;
  if (n >= 5 && !a.use) return false;
  if (n >= 6 && !a.accDone) return false;
  if (n >= 7 && !S.base) return false;
  if (n >= 9 && !S.poses.some((p) => p.dataUrl)) return false;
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
  if (S.step === 6 && S.refView && n === 6) S.refView = null;
  show(n, n >= S.step ? 1 : -1);
});
$('#back').addEventListener('click', () => {
  if (S.busy) return;
  if (S.step === 6 && S.refView) { S.refView = null; RENDER[6](); $('#q6').focus(); return; } // 그림판 → 방법 고르기
  if (S.step === 7 && !$('#reviseBox').hidden) { toggleRevise(false); return; }
  history.back();
});
function restart() {
  if (S.busy) return;
  Object.assign(S.a, { species: null, speciesText: '', color: null, persona: null, use: null, accessories: [], accNone: false, accDone: false });
  Object.assign(S, { refView: null, base: null, baseSig: null, poses: [], posesSig: null, selected: [], gif: null, emoFor: null });
  refpad.clear();
  $('#speciesText').value = ''; $('#revision').value = '';
  go(1);
}
$$('.restart').forEach((b) => b.addEventListener('click', restart));

// ---------- 선택 카드 만들기 ----------
function optButton({ id, t, d, pressed, onPick, key }) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'opt'; b.dataset.id = id;
  b.innerHTML = `<span class="t">${esc(t)}</span>${d ? `<span class="d">${esc(d)}</span>` : ''}`;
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

// 3. 성격 · 4. 쓰는 곳
function singleList(box, list, key, next) {
  for (const it of list) {
    box.appendChild(optButton({ id: it.id, t: it.ko, d: it.desc, onPick: (e) => { S.a[key] = it.id; pickAndNext(box, e.currentTarget, next); } }));
  }
}
singleList($('#optPersona'), PERSONAS, 'persona', 4);
singleList($('#optUse'), USES, 'use', 5);

// 5. 꾸미기 (여러 개)
const accBox = $('#optAcc');
for (const ac of ACCESSORIES) {
  accBox.appendChild(optButton({ id: ac.id, t: ac.ko, onPick: () => {
    const has = S.a.accessories.includes(ac.id);
    S.a.accessories = has ? S.a.accessories.filter((x) => x !== ac.id) : [...S.a.accessories, ac.id];
    S.a.accNone = false; RENDER[5]();
  } }));
}
const accNone = optButton({ id: 'none', t: '없음', d: '꾸미지 않을래요', onPick: () => { S.a.accessories = []; S.a.accNone = true; RENDER[5](); setTimeout(() => accNext(), REDUCED ? 0 : 180); } });
accNone.classList.add('wide');
accBox.appendChild(accNone);
function accNext() {
  if (!S.a.accessories.length && !S.a.accNone) return toast('꾸밀 것을 고르거나 «없음»을 눌러 주세요.');
  S.a.accDone = true; go(6);
}
$('#accNext').addEventListener('click', accNext);

// 단계에 들어올 때마다 고른 표시를 다시 그린다 (뒤로 왔을 때 이전 답이 보이게)
const pressed = (box, id) => $$('.opt, .color', box).forEach((x) => x.setAttribute('aria-pressed', x.dataset.id === id ? 'true' : 'false'));
const RENDER = {
  1: () => { pressed(spBox, S.a.speciesText ? 'custom' : S.a.species); $('#speciesCustom').hidden = !S.a.speciesText; },
  2: () => { const custom = /^#/.test(S.a.color || ''); pressed(colBox, custom ? '' : S.a.color); $('.custom-color').classList.toggle('on', custom); $('#colorNext').hidden = !custom; },
  3: () => pressed($('#optPersona'), S.a.persona),
  4: () => pressed($('#optUse'), S.a.use),
  5: () => {
    $$('.opt', accBox).forEach((x) => x.setAttribute('aria-pressed',
      x.dataset.id === 'none' ? String(!!S.a.accNone && !S.a.accessories.length) : String(S.a.accessories.includes(x.dataset.id))));
    $('#accNext').textContent = S.a.accessories.length ? `${S.a.accessories.length}개 골랐어요 · 다음` : '다음';
  },
  6: () => {
    const v = S.refView;
    $('#refChoose').hidden = !!v; $('#refDraw').hidden = v !== 'draw'; $('#refUpload').hidden = v !== 'upload';
    $('#refSub').textContent = v === 'draw' ? '대충 그려도 괜찮아요. 모양과 색을 따라 다듬어요.'
      : v === 'upload' ? '내가 그린 그림·내가 만든 그림 한 장만 올려 주세요. 사람 얼굴 사진·남의 캐릭터는 안 돼요.'
        : '안 해도 괜찮아요. 대충 그린 낙서 한 장이면 모양·색을 따라 다듬어요.';
    $('#q6').textContent = v === 'draw' ? '쓱쓱 그려 주세요' : v === 'upload' ? '그림을 올려 주세요' : '그림으로 알려 줄래요?';
  },
  7: () => renderBase(),
  8: () => renderEmotions(),
  9: () => renderPoses(),
  10: () => renderFinal(),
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
  if (!$('#agree').checked) { $('#agreeMsg').hidden = false; $('#consent').classList.add('need'); $('#agree').focus(); return; }
  go(1);
});
$('#agree').addEventListener('change', () => { if ($('#agree').checked) { $('#agreeMsg').hidden = true; $('#consent').classList.remove('need'); } });

// ---------- 6. 그림으로 알려 주기 ----------
const refpad = setupRefPad({ toast });
$$('#refChoose [data-ref]').forEach((b) => b.addEventListener('click', () => {
  const k = b.dataset.ref;
  if (k === 'skip') { S.usedRef = null; makeBase(null); return; }
  S.refView = k; RENDER[6](); $('#q6').focus();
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

// ---------- 7. 캐릭터 시안 ----------
async function makeBase(ref) {
  const p = surveyToPrompt(S.a);
  const sig = hash(JSON.stringify([p.taste, p.situation, p.styleHint, ref ? hash(ref.dataUrl) : '']));
  if (S.base && S.baseSig === sig) return go(7); // 같은 답·같은 그림이면 다시 만들지 않는다 (뒤로 왔다가 그대로 넘어간 경우)
  loading(true, ref ? '그림을 따라 캐릭터를 다듬는 중…' : '고른 답으로 캐릭터를 그리는 중…', est('보통 10~30초 걸려요'));
  try {
    const j = await api({ action: 'base', taste: p.taste, situation: p.situation, styleHint: p.styleHint, choices: p.choices, reference: ref ? ref.dataUrl : undefined });
    setBase(j.images[0].dataUrl, j);
    S.baseSig = sig; S.usedRef = ref;
    if (SAVE) {
      if (ref) await saveForCheck('t_reference.png', ref.dataUrl);
      await saveForCheck('base.png', j.images[0].dataUrl);
    }
    loading(false); go(7);
  } catch (e) { loading(false); toast(e.message); }
}
function setBase(dataUrl, j) {
  S.base = dataUrl; S.baseNote = j.note || ''; S.applied = j.applied || []; S.revNotes = [];
  S.poses = []; S.posesSig = null; S.selected = []; S.gif = null;
}
function renderBase() {
  const st = $('#baseStage');
  st.innerHTML = '';
  const img = new Image(); img.src = S.base; img.alt = '만든 기준 캐릭터'; st.appendChild(img);
  // 무엇이 반영됐는지: 그림 아래 작은 글 한 줄 + «무엇이 반영됐나요?» 를 누르면 자세히
  const p = surveyToPrompt(S.a);
  const demo = !S.mode || S.mode.demo;
  const lines = [];
  let short;
  if (demo) {
    const got = S.applied.length ? S.applied : p.summary.filter((x) => /^(종류|색|꾸미기)/.test(x));
    short = `데모 모드 · ${got.map((x) => x.replace(/\s*\(.*\)$/, '')).join(' · ')}${S.usedRef ? ' · 그림 참고' : ''}`;
    if (S.a.speciesText) short += ` · «${S.a.speciesText}»${josa(S.a.speciesText)} 비슷한 동물로`;
    lines.push(`<b>그림에 반영</b> ${esc(got.join(' · '))}`);
    if (S.a.speciesText) lines.push(`<b>직접 쓴 종류</b> «${esc(S.a.speciesText)}»${josa(S.a.speciesText)} 데모가 그릴 줄 몰라 비슷한 동물로 대신했어요 (실제 AI 모드에서 반영)`);
    if (S.usedRef) lines.push(`<b>그림 참고</b> 데모는 그림에서 색·비율만 읽어요 (모양·포즈는 실제 AI 모드에서)`);
    else if (/거의 비어/.test(S.baseNote)) lines.push(esc(S.baseNote));
    lines.push(`<b>성격·쓰는 곳</b> 데모에서는 표정 추천과 말투 문구에만 반영해요 (실제 AI 모드는 얼굴·분위기에도 반영)`);
  } else {
    short = `AI 생성 · ${p.summary.slice(0, 2).join(' · ')}${S.usedRef ? ' · 그림 참고' : ''}`;
    lines.push(`<b>AI 에 전달</b> ${esc(p.summary.join(' · '))}${S.usedRef ? ' · 그림 참고' : ''}`);
    if (S.baseNote) lines.push(esc(S.baseNote));
  }
  for (const n of S.revNotes) lines.push(`<b>고친 것</b> ${esc(n.replace(/^데모 모드에서 반영:\s*/, ''))}`);
  const box = $('#applied');
  const wasOpen = !!box.querySelector('details[open]');
  box.innerHTML = `<p class="line">${esc(short)}${S.revNotes.length ? ` · 고친 것 ${S.revNotes.length}번` : ''}</p>`
    + `<details class="more"${wasOpen ? ' open' : ''}><summary>무엇이 반영됐나요?</summary>${lines.map((l) => `<p>${l}</p>`).join('')}</details>`;
}
function toggleRevise(on) {
  $('#reviseBox').hidden = !on;
  $('#openRevise').hidden = on; $('#likeBase').hidden = on;
  $('#openRevise').setAttribute('aria-expanded', String(on));
  if (on) $('#revision').focus();
}
$('#openRevise').addEventListener('click', () => toggleRevise(true));
$('#likeBase').addEventListener('click', () => go(8));
async function revise() {
  const revision = $('#revision').value.trim();
  if (revision.length < 2) return toast('고칠 점을 한 줄로 적어 주세요. 예: 눈을 더 크게');
  loading(true, '기준 그림을 넣고 고치는 중…', est('보통 10~30초 걸려요'));
  try {
    const j = await api({ action: 'revise', baseImage: S.base, revision });
    const keep = S.applied, keepNote = S.baseNote, keepRev = S.revNotes;
    setBase(j.images[0].dataUrl, j);
    S.applied = keep; S.baseNote = keepNote; S.revNotes = [...keepRev, j.note || revision];
    if (SAVE) await saveForCheck('base.png', j.images[0].dataUrl);
    $('#revision').value = '';
    toggleRevise(false); renderBase();
    toast(j.note || '고쳐서 다시 뽑았어요.');
  } catch (e) { toast(e.message); } finally { loading(false); }
}
$('#btnRevise').addEventListener('click', revise);
$('#revision').addEventListener('keydown', (e) => { if (e.key === 'Enter') revise(); });

// ---------- 8. 표정 고르기 ----------
function renderEmotions() {
  const forKey = `${S.a.persona}|${S.a.use}`;
  if (S.emoFor !== forKey) { S.emotions = recommendEmotions(S.a); S.emoFor = forKey; }
  const per = PERSONAS.find((x) => x.id === S.a.persona), use = USES.find((x) => x.id === S.a.use);
  $('#emoHint').textContent = per && use ? `«${per.ko}» 성격, «${use.ko}»에 어울리는 3개를 골라 뒀어요. 바꿔도 돼요.` : '3개를 골라 주세요.';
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
  $('#emoCount').textContent = n === 3 ? '3개를 골랐어요' : `${n}개 골랐어요 · ${3 - n}개 더 골라 주세요`;
  $('#btnPoses').setAttribute('aria-disabled', String(n !== 3));
}
$('#btnPoses').addEventListener('click', async () => {
  if (S.emotions.length !== 3) return toast('표정을 정확히 3개 골라 주세요.');
  const sig = hash(S.base) + S.emotions.join(',');
  if (S.posesSig === sig && S.poses.some((p) => p.dataUrl)) return go(9);
  loading(true, '같은 캐릭터로 표정 3개를 만드는 중…', est('3장을 한꺼번에 만들어서 20~60초쯤 걸려요', '데모 모드: 3장이라 5~30초쯤 걸려요'));
  try {
    const j = await api({ action: 'pose', baseImage: S.base, emotions: S.emotions });
    S.poses = j.images; S.posesSig = sig; S.gif = null;
    S.selected = j.images.map((p, i) => (p.dataUrl ? i : -1)).filter((i) => i >= 0).slice(0, 2);
    loading(false);
    if (!S.poses.some((p) => p.dataUrl)) return toast('표정을 만들지 못했어요. 잠시 후 다시 눌러 주세요.');
    go(9);
  } catch (e) { loading(false); toast(e.message); }
});

// ---------- 9. 표정 결과 · GIF ----------
const phrase = (id) => (PHRASES[id] && PHRASES[id][S.a.use]) || '';
function renderPoses() {
  const box = $('#poses'); box.innerHTML = '';
  S.poses.forEach((p, i) => {
    const order = S.selected.indexOf(i);
    const card = document.createElement('div');
    card.className = 'pose' + (order >= 0 ? ' sel' : '');
    const pick = document.createElement('button');
    pick.type = 'button'; pick.className = 'pick';
    pick.setAttribute('aria-pressed', String(order >= 0));
    pick.setAttribute('aria-label', `${p.label}${order >= 0 ? `, 움직이는 이모티콘 ${order + 1}번째` : ''} — 눌러서 고르기`);
    pick.innerHTML = p.dataUrl
      ? `<span class="stage checker"><img alt="" src="${p.dataUrl}"></span><span class="badge" aria-hidden="true">${order >= 0 ? order + 1 : ''}</span>`
      : `<span class="err">못 만들었어요<br><small>${esc(p.error || '')}</small></span>`;
    pick.disabled = !p.dataUrl;
    pick.addEventListener('click', () => {
      const k = S.selected.indexOf(i);
      if (k >= 0) S.selected.splice(k, 1);
      else { S.selected.push(i); if (S.selected.length > 2) S.selected.shift(); }
      S.gif = null; renderPoses(); $$('#poses .pick')[i]?.focus();
    });
    const cap = document.createElement('div'); cap.className = 'cap';
    cap.innerHTML = `<b>${esc(p.label)}</b>${phrase(p.id) ? `<span class="say">«${esc(phrase(p.id))}»</span>` : ''}`;
    const again = document.createElement('button');
    again.type = 'button'; again.className = 'btn small'; again.textContent = '다시 뽑기';
    again.setAttribute('aria-label', `${p.label} 다시 뽑기`);
    again.addEventListener('click', () => redoPose(i));
    card.append(pick, cap, again);
    box.appendChild(card);
  });
  const n = S.selected.length;
  $('#pickCount').textContent = n === 2 ? '2장을 골랐어요 · 번갈아 움직여요' : `${n}장 골랐어요 · ${2 - n}장 더 눌러 주세요`;
  $('#btnGif').setAttribute('aria-disabled', String(n !== 2));
}
async function redoPose(i) {
  loading(true, `«${S.poses[i].label}» 다시 만드는 중…`, est('보통 10~30초 걸려요'));
  try {
    const j = await api({ action: 'pose', baseImage: S.base, emotions: [S.poses[i].id] });
    S.poses[i] = j.images[0]; S.gif = null;
    if (!S.poses[i].dataUrl) S.selected = S.selected.filter((x) => x !== i);
  } catch (e) { toast(e.message); } finally { loading(false); renderPoses(); }
}
$('#btnGif').addEventListener('click', async () => {
  if (S.selected.length !== 2) return toast('움직이는 이모티콘에 쓸 그림 2장을 눌러 골라 주세요.');
  loading(true, '움직이는 이모티콘을 만드는 중…', '브라우저에서 바로 만들어요 · 1~2초');
  try {
    const t0 = performance.now();
    const g = await makeGif(S.selected.map((i) => S.poses[i].dataUrl), {
      bounce: $('#optBounce').checked, tilt: $('#optTilt').checked,
      frameMs: Number($('#optSpeed').value), framesPerKey: 8, badge: $('#optBadge').checked,
    });
    g.ms = Math.round(performance.now() - t0);
    S.gif = g;
    await saveForCheck('emoticon.gif', g.blob);
    loading(false); go(10);
  } catch (e) { loading(false); toast(e.message); }
});
$('#skipGif').addEventListener('click', () => { S.gif = null; go(10); });
$('#optBadge').addEventListener('change', () => { S.gif = null; });

// ---------- 10. 완성 ----------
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
  $('#gifInfo').textContent = S.gif
    ? `${S.gif.width}×${S.gif.height} · ${S.gif.frames}프레임 · ${(S.gif.bytes.length / 1024).toFixed(0)}KB · 투명 배경`
    : '움직이는 이모티콘 없이 PNG 만 저장해요';
  $('#thumbs').innerHTML = ok.map((p) => `<figure><span class="stage checker"><img src="${p.dataUrl}" alt="${esc(p.label)}"></span><figcaption>${esc(p.label)}</figcaption></figure>`).join('');

  const box = $('#downloads'); box.innerHTML = '';
  const badge = $('#optBadge').checked;
  const run = (renderFinal.run = (renderFinal.run || 0) + 1); // 연달아 불리면 마지막 것만
  const dl = (href, name, text, primary) => {
    const a = document.createElement('a');
    a.href = href; a.download = name; a.className = `btn ${primary ? 'primary' : 'outline'} dl`;
    a.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 19.5h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg><span>${esc(text)}</span>`;
    box.appendChild(a);
  };
  if (S.gif) dl(url(S.gif.blob), '골라티콘_움직이는_AI생성.gif', '움직이는 이모티콘 GIF 저장', true);
  for (const [n, p] of ok.entries()) {
    const blob = await labeledPng(p.dataUrl, badge);
    if (run !== renderFinal.run) return;
    dl(url(blob), `골라티콘_${n + 1}_${p.label}_AI생성.png`, `${p.label} PNG 저장`, !S.gif && n === 0);
    saveForCheck(`pose_${n + 1}_${p.id}.png`, blob);
  }
}

// ---------- 시작 ----------
async function init() {
  history.replaceState({ step: 0 }, '');
  show(0);
  try {
    const j = await (await fetch('/api/generate')).json();
    S.mode = j.mode; S.emoList = j.emotions;
    const m = $('#mode');
    m.textContent = j.mode.demo ? '데모' : 'AI';
    m.className = `mode ${j.mode.demo ? 'demo' : 'real'}`;
    m.title = j.mode.demo ? '데모 모드: 키가 없어 AI 대신 코드로 그린 캐릭터를 보여 줘요' : j.mode.label;
    m.setAttribute('aria-label', m.title);
  } catch (e) {
    $('#mode').textContent = '연결 실패';
    toast('서버에 연결하지 못했어요. 잠시 후 새로 고쳐 주세요.');
  }
}
init();
