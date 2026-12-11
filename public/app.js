import { makeGif, labeledPng } from './motion.js';
import { setupRefPad } from './refpad.js';

const $ = (s) => document.querySelector(s);
const SAVE = new URLSearchParams(location.search).has('save'); // 로컬 검증용: node server.js --save 와 함께

const state = { base: null, poses: [], selected: [], gif: null, mode: null };

// ---------- 공통 ----------
function toast(msg, ms = 4000) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms);
}
function busy(on, text = '만드는 중…') { $('#busy').hidden = !on; $('#busyText').textContent = text; }
function enable(id, on) { $(id).setAttribute('aria-disabled', on ? 'false' : 'true'); }
function needAgree() {
  if ($('#agree').checked) return true;
  toast('위 «사용 전 확인»에 체크해 주세요.');
  $('#agree').focus();
  return false;
}
async function api(body) {
  const r = await fetch('/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: `서버 오류 (${r.status})` }));
  if (!r.ok) throw new Error(j.error || `서버 오류 (${r.status})`);
  return j;
}
function showImg(stage, src, alt) {
  stage.innerHTML = '';
  const img = new Image(); img.src = src; img.alt = alt; stage.appendChild(img);
}
async function saveForCheck(name, blob) {
  if (!SAVE) return;
  await fetch(`/__save?name=${encodeURIComponent(name)}`, { method: 'POST', body: blob }).catch(() => {});
}

// ---------- 모드 / 감정 목록 ----------
async function init() {
  try {
    const r = await fetch('/api/generate');
    const j = await r.json();
    state.mode = j.mode;
    const m = $('#mode');
    m.textContent = j.mode.demo ? '데모 모드 · 키 없음 (코드로 그린 캐릭터)' : `실제 AI 모드 · ${j.mode.model}`;
    m.className = `mode ${j.mode.demo ? 'demo' : 'real'}`;
    m.title = j.mode.label;
    const box = $('#emotions');
    const defaults = ['joy', 'sad', 'surprise'];
    for (const e of j.emotions) {
      const l = document.createElement('label');
      l.innerHTML = `<input type="checkbox" value="${e.id}" ${defaults.includes(e.id) ? 'checked' : ''}> ${e.label}`;
      box.appendChild(l);
    }
    box.addEventListener('change', (ev) => {
      const checked = [...box.querySelectorAll('input:checked')];
      if (checked.length > 3) { ev.target.checked = false; toast('3개까지만 고를 수 있어요.'); }
    });
  } catch (e) {
    $('#mode').textContent = '서버 연결 실패';
  }
}

// ---------- ① ----------
// «그림으로 알려 주기»: 그림판 또는 올린 파일 중 마지막에 고른 하나 (선택 사항)
const refpad = setupRefPad({ toast });

document.querySelectorAll('.ex').forEach((b) => b.addEventListener('click', () => {
  $('#taste').value = b.dataset.t; $('#situation').value = b.dataset.s;
}));

function setBase(dataUrl, note) {
  state.base = dataUrl;
  showImg($('#baseStage'), dataUrl, '기준 캐릭터');
  $('#reviseRow').hidden = false;
  $('#baseNote').textContent = note || '마음에 들면 아래 2단계로, 아니면 한 줄로 고쳐 다시 뽑아 보세요.';
  $('#baseNote').classList.toggle('refnote', /^데모 모드(에서 반영|:)/.test(note || ''));
  enable('#step2', true);
}

$('#btnBase').addEventListener('click', async () => {
  if (!needAgree()) return;
  const taste = $('#taste').value.trim();
  const ref = refpad.get();
  if (taste.length < 2 && !ref) return toast('캐릭터 취향을 한 줄 이상 적거나, 그림으로 알려 주세요.');
  busy(true, ref ? '그림을 따라 캐릭터를 다듬는 중…' : '캐릭터를 그리는 중…');
  try {
    const j = await api({ action: 'base', taste, situation: $('#situation').value.trim(), reference: ref ? ref.dataUrl : undefined });
    setBase(j.images[0].dataUrl, j.note);
    state.refInfo = j.reference || null;
    if (SAVE) {
      if (ref) saveForCheck('t_reference.png', await (await fetch(ref.dataUrl)).blob());
      saveForCheck('base.png', await (await fetch(j.images[0].dataUrl)).blob());
    }
    resetAfterBase();
  } catch (e) { toast(e.message); } finally { busy(false); }
});

$('#btnRevise').addEventListener('click', async () => {
  if (!needAgree() || !state.base) return;
  const revision = $('#revision').value.trim();
  if (revision.length < 2) return toast('고칠 점을 한 줄로 적어 주세요. 예: 눈을 더 크게');
  busy(true, '기준 그림을 넣고 고치는 중…');
  try {
    const j = await api({ action: 'revise', baseImage: state.base, revision });
    setBase(j.images[0].dataUrl, j.note);
    resetAfterBase();
  } catch (e) { toast(e.message); } finally { busy(false); }
});
$('#revision').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#btnRevise').click(); });

function resetAfterBase() {
  state.poses = []; state.selected = []; state.gif = null;
  $('#poses').innerHTML = ''; $('#downloads').innerHTML = '';
  $('#gifStage').innerHTML = '<span class="ph">GIF 미리보기</span>'; $('#gifInfo').textContent = '';
  enable('#step3', false); enable('#step4', false);
}

// ---------- ② ----------
$('#btnPoses').addEventListener('click', async () => {
  if (!needAgree() || !state.base) return;
  const emotions = [...document.querySelectorAll('#emotions input:checked')].map((i) => i.value);
  if (emotions.length !== 3) return toast('표정·포즈를 정확히 3개 골라 주세요.');
  busy(true, '같은 캐릭터로 표정 3종을 만드는 중…');
  try {
    const j = await api({ action: 'pose', baseImage: state.base, emotions });
    state.poses = j.images;
    state.selected = j.images.map((p, i) => (p.dataUrl ? i : -1)).filter((i) => i >= 0).slice(0, 2);
    renderPoses();
    enable('#step3', state.poses.some((p) => p.dataUrl));
    renderDownloads();
  } catch (e) { toast(e.message); } finally { busy(false); }
});

function renderPoses() {
  const box = $('#poses'); box.innerHTML = '';
  state.poses.forEach((p, i) => {
    const card = document.createElement('div');
    card.className = 'pose' + (state.selected.includes(i) ? ' sel' : '');
    card.tabIndex = 0; card.setAttribute('role', 'button');
    card.setAttribute('aria-pressed', state.selected.includes(i));
    const order = state.selected.indexOf(i);
    card.innerHTML = p.dataUrl
      ? `<div class="stage checker"><img alt="${p.label}" src="${p.dataUrl}"></div>`
      : `<div class="err">실패: ${p.error || ''}</div>`;
    const cap = document.createElement('div'); cap.className = 'cap';
    cap.innerHTML = `<span>${p.label} <span class="order">${order >= 0 ? `GIF ${order + 1}번째` : ''}</span></span>`;
    const again = document.createElement('button'); again.textContent = '다시 뽑기'; again.type = 'button';
    again.addEventListener('click', (ev) => { ev.stopPropagation(); redoPose(i); });
    cap.appendChild(again); card.appendChild(cap);
    const toggle = () => {
      if (!p.dataUrl) return;
      const k = state.selected.indexOf(i);
      if (k >= 0) state.selected.splice(k, 1);
      else { state.selected.push(i); if (state.selected.length > 2) state.selected.shift(); }
      renderPoses();
    };
    card.addEventListener('click', toggle);
    card.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); toggle(); } });
    box.appendChild(card);
  });
}

async function redoPose(i) {
  if (!needAgree()) return;
  busy(true, `«${state.poses[i].label}» 다시 만드는 중…`);
  try {
    const j = await api({ action: 'pose', baseImage: state.base, emotions: [state.poses[i].id] });
    state.poses[i] = j.images[0];
    renderPoses(); renderDownloads();
  } catch (e) { toast(e.message); } finally { busy(false); }
}

// ---------- ③ ----------
$('#btnGif').addEventListener('click', async () => {
  if (state.selected.length !== 2) return toast('GIF 에 쓸 그림 2장을 눌러 골라 주세요.');
  busy(true, 'GIF 를 만드는 중… (브라우저에서)');
  try {
    const t0 = performance.now();
    const g = await makeGif(state.selected.map((i) => state.poses[i].dataUrl), {
      bounce: $('#optBounce').checked, tilt: $('#optTilt').checked,
      frameMs: Number($('#optSpeed').value), framesPerKey: 8, badge: $('#optBadge').checked,
    });
    state.gif = g;
    const url = URL.createObjectURL(g.blob);
    showImg($('#gifStage'), url, '움직이는 이모티콘 미리보기');
    $('#gifInfo').textContent = `${g.width}×${g.height} · ${g.frames}프레임 · ${(g.bytes.length / 1024).toFixed(1)}KB · 투명 배경 · ${Math.round(performance.now() - t0)}ms`;
    renderDownloads();
    saveForCheck('emoticon.gif', g.blob);
  } catch (e) { toast(e.message); } finally { busy(false); }
});

// ---------- ④ ----------
async function renderDownloads() {
  const box = $('#downloads'); box.innerHTML = '';
  const badge = $('#optBadge').checked;
  const ok = state.poses.filter((p) => p.dataUrl);
  // ②·③ 에서 연달아 부르면 두 번의 실행이 섞여 링크가 겹친다 → 마지막 실행만 남긴다
  const run = (renderDownloads.run = (renderDownloads.run || 0) + 1);
  for (const [n, p] of ok.entries()) {
    const blob = await labeledPng(p.dataUrl, badge);
    if (run !== renderDownloads.run) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `내이모티콘_${n + 1}_${p.label}_AI생성.png`;
    a.textContent = `⬇ ${p.label} PNG`;
    box.appendChild(a);
    saveForCheck(`pose_${n + 1}_${p.id}.png`, blob);
  }
  if (state.gif) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(state.gif.blob); a.download = '내이모티콘_움직이는_AI생성.gif';
    a.textContent = '⬇ 움직이는 GIF';
    box.appendChild(a);
  }
  enable('#step4', box.children.length > 0);
}
$('#optBadge').addEventListener('change', () => { if (state.poses.length) renderDownloads(); });

init();
