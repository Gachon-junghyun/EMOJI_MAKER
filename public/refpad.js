// «그림으로 알려 주기»: 그림판(마우스·터치) 또는 파일 올리기(PNG·JPG) → 정사각형 PNG 레퍼런스 한 장.
// 둘 중 마지막에 고른 것 하나만 레퍼런스로 쓴다.
const PAD = 512;          // 그림판 내부 해상도 (화면에서는 CSS 로 줄여 보인다)
const MAX_SIDE = 1024;    // 올린 파일을 줄이는 최대 크기
const MAX_BYTES = 1.9 * 1024 * 1024; // 서버 상한(2MB)보다 조금 작게
const SIZES = { thin: 5, mid: 12, thick: 26 };
const COLORS = ['#2d2630', '#ff6f91', '#ffb347', '#ffe066', '#7bd389', '#6cc3ff', '#a98bff', '#8b5a3c'];

export function setupRefPad({ onChange, toast }) {
  const $ = (s) => document.querySelector(s);
  const cv = $('#pad'), ctx = cv.getContext('2d', { willReadFrequently: true });
  cv.width = cv.height = PAD;
  const st = { color: COLORS[1], size: 'mid', eraser: false, undo: [], drawing: false, last: null, dirty: false, ref: null };

  const blank = () => { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, PAD, PAD); st.dirty = false; };
  blank();

  // ---- 도구 ----
  const sw = $('#padColors');
  for (const c of COLORS) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'swatch'; b.style.background = c; b.dataset.c = c;
    b.setAttribute('aria-label', `색 ${c}`);
    b.addEventListener('click', () => { st.color = c; st.eraser = false; syncTools(); });
    sw.appendChild(b);
  }
  document.querySelectorAll('[data-size]').forEach((b) => b.addEventListener('click', () => { st.size = b.dataset.size; syncTools(); }));
  $('#padEraser').addEventListener('click', () => { st.eraser = !st.eraser; syncTools(); });
  $('#padUndo').addEventListener('click', () => {
    const snap = st.undo.pop();
    if (!snap) return;
    ctx.putImageData(snap.img, 0, 0); st.dirty = snap.dirty;
    if (st.ref && st.ref.source === 'pad') usePad();
  });
  $('#padClear').addEventListener('click', () => {
    pushUndo(); blank();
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
      setRef({ source: 'file', dataUrl, label: `올린 파일: ${f.name}` });
    } catch (err) { toast(err.message || '그림을 읽지 못했어요.'); }
  });

  // ---- 탭 (그리기 / 파일) ----
  document.querySelectorAll('.reftabs [role=tab]').forEach((t) => t.addEventListener('click', () => {
    document.querySelectorAll('.reftabs [role=tab]').forEach((x) => x.setAttribute('aria-selected', x === t));
    $('#refDraw').hidden = t.dataset.tab !== 'draw';
    $('#refUpload').hidden = t.dataset.tab !== 'upload';
  }));

  // ---- 미리보기 / 빼기 ----
  function setRef(ref) {
    st.ref = ref;
    $('#refPreview').hidden = false;
    $('#refThumb').src = ref.dataUrl;
    $('#refLabel').textContent = ref.label;
    onChange?.(ref);
  }
  function clearRef() {
    st.ref = null;
    $('#refPreview').hidden = true;
    $('#refThumb').removeAttribute('src');
    onChange?.(null);
  }
  $('#refRemove').addEventListener('click', clearRef);

  return { get: () => st.ref, clear: clearRef };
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
