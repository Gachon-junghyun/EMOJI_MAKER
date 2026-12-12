// «그림으로 알려 주기»: 그림판(마우스·터치) 또는 파일 올리기(PNG·JPG) → 정사각형 PNG 레퍼런스 한 장.
// 둘 중 마지막에 고른 것 하나만 레퍼런스로 쓴다. 어느 화면(그리기/올리기)을 보일지는 app.js 가 정한다.
const PAD = 512;          // 그림판 내부 해상도 (화면에서는 CSS 로 줄여 보인다)
const MAX_SIDE = 1024;    // 올린 파일을 줄이는 최대 크기
const MAX_BYTES = 1.9 * 1024 * 1024; // 서버 상한(2MB)보다 조금 작게
const SIZES = { thin: 5, mid: 12, thick: 26 };
const COLORS = ['#2d2630', '#ff6f91', '#ffb347', '#ffe066', '#7bd389', '#6cc3ff', '#a98bff', '#8b5a3c'];

// 그림판 도구 버튼: 손가락으로 그린 바로 뒤에 누르면 브라우저가 click 을 빠뜨리는 경우가 있다
// (Chrome 터치 에뮬레이션에서 약 2/10 확인). 손가락·펜은 손을 뗄 때(pointerup) 바로 처리하고,
// 그 직후의 click 은 무시한다. 마우스·키보드(Enter/Space)는 그대로 click.
function onPress(el, fn) {
  let at = 0;
  el.addEventListener('pointerup', (e) => {
    if (e.pointerType === 'mouse') return;
    if (!el.contains(document.elementFromPoint(e.clientX, e.clientY))) return; // 버튼 밖에서 뗐으면 취소
    at = Date.now(); fn();
  });
  el.addEventListener('click', () => { if (Date.now() - at > 700) fn(); });
}

export function setupRefPad({ onChange, toast }) {
  const $ = (s) => document.querySelector(s);
  const cv = $('#pad'), ctx = cv.getContext('2d', { willReadFrequently: true });
  cv.width = cv.height = PAD;
  const st = { color: COLORS[1], size: 'mid', eraser: false, undo: [], drawing: false, last: null, dirty: false, ref: null, keep: null };
  // keep: 저장했다 불러온 그림판 그림 — 손대지 않으면 저장된 PNG 그대로 쓴다 (다시 인코딩한 PNG 가 달라 «다른 그림»으로 보고 다시 만들지 않게)

  const blank = () => { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, PAD, PAD); st.dirty = false; };
  blank();

  // ---- 도구 ----
  const sw = $('#padColors');
  for (const c of COLORS) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'swatch'; b.style.setProperty('--c', c); b.dataset.c = c;
    b.setAttribute('aria-label', `펜 색 ${COLORS.indexOf(c) + 1}`);
    onPress(b, () => { st.color = c; st.eraser = false; syncTools(); });
    sw.appendChild(b);
  }
  document.querySelectorAll('[data-size]').forEach((b) => onPress(b, () => { st.size = b.dataset.size; syncTools(); }));
  onPress($('#padEraser'), () => { st.eraser = !st.eraser; syncTools(); });
  onPress($('#padUndo'), () => {
    const snap = st.undo.pop();
    if (!snap) return;
    st.keep = null;
    ctx.putImageData(snap.img, 0, 0); st.dirty = snap.dirty;
    if (st.ref && st.ref.source === 'pad') usePad();
  });
  onPress($('#padClear'), () => {
    pushUndo(); blank(); st.keep = null;
    if (st.ref && st.ref.source === 'pad') clearRef();
  });
  function syncTools() {
    sw.querySelectorAll('.swatch').forEach((b) => b.setAttribute('aria-pressed', !st.eraser && b.dataset.c === st.color));
    document.querySelectorAll('[data-size]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.size === st.size));
    $('#padEraser').setAttribute('aria-pressed', st.eraser);
    cv.style.cursor = st.eraser ? 'cell' : 'crosshair';
  }
  syncTools();

  function pushUndo() {
    st.undo.push({ img: ctx.getImageData(0, 0, PAD, PAD), dirty: st.dirty });
    if (st.undo.length > 25) st.undo.shift();
  }

  // ---- 그리기 (Pointer Events: 마우스·터치·펜 공통) ----
  const pos = (e) => {
    const r = cv.getBoundingClientRect();
    return [(e.clientX - r.left) * PAD / r.width, (e.clientY - r.top) * PAD / r.height];
  };
  const stroke = (a, b) => {
    ctx.strokeStyle = st.eraser ? '#fff' : st.color;
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = SIZES[st.size] * (st.eraser ? 2 : 1);
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
  };
  cv.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button > 0) return;
    e.preventDefault();
    cv.setPointerCapture?.(e.pointerId);
    pushUndo();
    st.keep = null;
    st.drawing = true; st.last = pos(e);
    stroke(st.last, [st.last[0] + 0.01, st.last[1]]); // 점 하나
    if (!st.eraser) st.dirty = true;
  });
  cv.addEventListener('pointermove', (e) => {
    if (!st.drawing) return;
    e.preventDefault();
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const ev of evs.length ? evs : [e]) { const p = pos(ev); stroke(st.last, p); st.last = p; }
  });
  const end = () => {
    if (!st.drawing) return;
    st.drawing = false;
    if (st.dirty) usePad(); // 마지막에 그린 것이 레퍼런스가 된다
  };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);
  cv.addEventListener('lostpointercapture', end);

  function usePad() {
    if (st.keep) return setRef(st.keep);
    if (!st.dirty) return clearRef();
    setRef({ source: 'pad', dataUrl: cv.toDataURL('image/png'), label: '그림판에 그린 그림' });
  }

  // ---- 파일 올리기 ----
  $('#refFile').addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (!/^image\/(png|jpeg)$/.test(f.type)) return toast('PNG 또는 JPG 그림만 올릴 수 있어요.');
    if (f.size > 25 * 1024 * 1024) return toast('파일이 너무 커요 (25MB 이하).');
    try {
      const dataUrl = await squarePng(f);
      st.fileRef = { source: 'file', dataUrl, label: `올린 파일: ${f.name}` };
      setRef(st.fileRef);
    } catch (err) { toast(err.message || '그림을 읽지 못했어요.'); }
  });

  // ---- 미리보기 / 빼기 ----
  function setRef(ref) {
    st.ref = ref;
    $('#refPreview').hidden = false;
    $('#refThumb').src = ref.dataUrl;
    onChange?.(ref);
  }
  function clearRef() {
    if (st.ref && st.ref.source === 'file') st.fileRef = null;
    st.ref = null;
    $('#refPreview').hidden = true;
    $('#refThumb').removeAttribute('src');
    onChange?.(null);
  }
  $('#refRemove').addEventListener('click', clearRef);

  return {
    get: () => st.ref,
    clear: clearRef,
    /** 그림판 그림을 레퍼런스로 (비어 있으면 null) */
    usePad: () => { usePad(); return st.ref && st.ref.source === 'pad' ? st.ref : null; },
    /** 마지막에 올린 파일을 레퍼런스로 (없으면 null) */
    useFile: () => { if (st.fileRef) setRef(st.fileRef); return st.fileRef || null; },
    /** 새 이모티콘: 그림판·올린 그림 모두 비우기 */
    reset: () => { blank(); st.undo = []; st.keep = null; st.fileRef = null; clearRef(); },
    /** 저장했던 그림 레퍼런스 되살리기 (그림판 그림이면 그림판에 다시 그려 이어 그릴 수 있게) */
    restore: (ref) => {
      if (ref.source === 'pad') {
        const keep = { source: 'pad', dataUrl: ref.dataUrl, label: '그림판에 그린 그림' };
        st.keep = keep; st.dirty = true; setRef(keep);
        const img = new Image();
        img.onload = () => { if (st.keep !== keep) return; blank(); ctx.drawImage(img, 0, 0, PAD, PAD); st.dirty = true; };
        img.src = ref.dataUrl;
      } else {
        st.fileRef = { source: 'file', dataUrl: ref.dataUrl, label: '올린 그림' };
        setRef(st.fileRef);
      }
    },
  };
}

/** 파일 → 정사각형(긴 변 기준, 최대 1024px) 흰 바탕 PNG data URL. 서버 상한을 넘으면 크기를 줄여 다시 만든다. */
async function squarePng(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('그림을 읽지 못했어요.')); i.src = url;
    });
    let side = Math.min(MAX_SIDE, Math.max(img.naturalWidth, img.naturalHeight));
    for (let tries = 0; tries < 5; tries++) {
      const c = document.createElement('canvas'); c.width = c.height = side;
      const x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, side, side);
      const k = side / Math.max(img.naturalWidth, img.naturalHeight);
      const w = img.naturalWidth * k, h = img.naturalHeight * k;
      x.imageSmoothingQuality = 'high';
      x.drawImage(img, (side - w) / 2, (side - h) / 2, w, h);
      const dataUrl = c.toDataURL('image/png');
      if ((dataUrl.length - 22) * 0.75 <= MAX_BYTES) return dataUrl;
      side = Math.round(side * 0.75);
    }
    throw new Error('그림이 너무 복잡해서 줄이지 못했어요. 다른 그림을 써 주세요.');
  } finally { URL.revokeObjectURL(url); }
}
