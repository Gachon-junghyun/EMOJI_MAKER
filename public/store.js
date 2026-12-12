// 만들던 이모티콘 저장 — 이 브라우저(IndexedDB) + 서버 저장소(/api/project, 있을 때만).
//   IndexedDB «my-emoticon»: projects (id, meta, updatedAt, createdAt, db: 서버에도 있는지, remote: 서버에 올린 그림 해시)
//                            images   (k = "<번호>:<그림 이름>", dataUrl)  — 그림은 장마다 따로 (목록을 빨리 그리려고)
//   서버 저장소가 없으면(/api/project GET → db:false) 이 브라우저에만 저장하고, 번호로 찾기도 이 브라우저 안에서만 한다.
export const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // 서버 api/project.js 와 같음 (0·O·1·I·L 뺌)
export const KEEP_DAYS = 30;

/** 사용자가 적은 번호 → "K7P-2QX" (대소문자·빈칸·하이픈 상관없이). 아니면 null */
export function normId(s) {
  const t = String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (t.length !== 6 || [...t].some((c) => !ALPHABET.includes(c))) return null;
  return `${t.slice(0, 3)}-${t.slice(3)}`;
}
/** 입력칸에 적는 동안: 대문자로, 3자 뒤에 하이픈 */
export function formatIdInput(s) {
  const t = String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  return t.length > 3 ? `${t.slice(0, 3)}-${t.slice(3)}` : t;
}
export function localId() {
  const r = crypto.getRandomValues(new Uint32Array(6));
  const t = [...r].map((x) => ALPHABET[x % ALPHABET.length]).join('');
  return `${t.slice(0, 3)}-${t.slice(3)}`;
}

// ---------- IndexedDB ----------
let dbp = null;
function idb() {
  if (!dbp) {
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open('my-emoticon', 1);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('images')) db.createObjectStore('images', { keyPath: 'k' });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  return dbp;
}
async function tx(stores, mode, fn) {
  const db = await idb();
  return new Promise((res, rej) => {
    const t = db.transaction(stores, mode);
    let out;
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new DOMException('abort', 'AbortError'));
    const req = fn(...[].concat(stores).map((s) => t.objectStore(s)));
    if (req && 'onsuccess' in req) req.onsuccess = () => { out = req.result; };
  });
}
export const listProjects = async () => (await tx('projects', 'readonly', (s) => s.getAll()) || []).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
export const getProject = (id) => tx('projects', 'readonly', (s) => s.get(id));
export const putProject = (rec) => tx('projects', 'readwrite', (s) => s.put(rec));
export const putImage = (id, name, dataUrl) => tx('images', 'readwrite', (s) => s.put({ k: `${id}:${name}`, dataUrl }));
export const delImage = (id, name) => tx('images', 'readwrite', (s) => s.delete(`${id}:${name}`));
export async function getImages(id, names) {
  const out = {};
  await tx('images', 'readonly', (s) => { for (const n of names) { const r = s.get(`${id}:${n}`); r.onsuccess = () => { if (r.result) out[n] = r.result.dataUrl; }; } });
  return out;
}
export const getImage = async (id, name) => (await getImages(id, [name]))[name] || null;
export function deleteLocal(id) {
  return tx(['projects', 'images'], 'readwrite', (p, im) => { p.delete(id); im.delete(IDBKeyRange.bound(`${id}:`, `${id}:￿`)); });
}
/** 브라우저 저장 공간 (모르면 null) */
export async function estimate() {
  try { const e = await navigator.storage?.estimate?.(); return e && e.quota ? { usage: e.usage || 0, quota: e.quota } : null; } catch { return null; }
}

// ---------- 서버 저장소 (/api/project) ----------
async function call(method, qs = '', body) {
  const r = await fetch(`/api/project${qs}`, {
    method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `서버 오류 (${r.status})`), { status: r.status });
  return j;
}
const q = (id, extra = '') => `?id=${encodeURIComponent(id)}${extra}`;
export const remote = {
  info: () => call('GET').catch(() => ({ db: false })),
  create: () => call('POST').then((j) => j.id),
  get: (id) => call('GET', q(id)),
  img: (id, name) => call('GET', q(id, `&img=${encodeURIComponent(name)}`)).then((j) => j.dataUrl),
  putMeta: (id, meta) => call('PUT', q(id), { meta }),
  putImg: (id, name, dataUrl) => call('PUT', q(id), { img: name, dataUrl }),
  del: (id) => call('DELETE', q(id)),
};
