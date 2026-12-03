// Storage: uses the Electron bridge when present, IndexedDB otherwise (lets the UI run in a plain browser for testing).
const native = window.inkbookNative;
let dbp;
function idb() {
  dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open('inkbook', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function tx(mode, fn) {
  const db = await idb();
  return new Promise((res, rej) => {
    const t = db.transaction('kv', mode); const s = t.objectStore('kv');
    const r = fn(s); t.oncomplete = () => res(r?.result); t.onerror = () => rej(t.error);
  });
}
export const store = native ? {
  get: native.get, set: native.set, del: native.del, list: native.list,
  getBin: async k => { const b = await native.getBin(k); return b && new Uint8Array(b); },
  setBin: native.setBin,
} : {
  get: k => tx('readonly', s => s.get('j:' + k)).then(v => v ?? null),
  set: (k, v) => tx('readwrite', s => s.put(structuredClone(v), 'j:' + k)),
  del: k => tx('readwrite', s => { s.delete('j:' + k); s.delete('b:' + k); }),
  list: async p => (await tx('readonly', s => s.getAllKeys())).filter(k => k.startsWith('j:' + p)).map(k => k.slice(2)),
  getBin: k => tx('readonly', s => s.get('b:' + k)).then(v => v ?? null),
  setBin: (k, b) => tx('readwrite', s => s.put(new Uint8Array(b), 'b:' + k)),
};

// Returns [{name, data: Uint8Array}] chosen by the user.
export async function pickPdfs() {
  if (native) return (await native.openPdfs()).map(f => ({ name: f.name, data: new Uint8Array(f.data) }));
  return new Promise(res => {
    const inp = Object.assign(document.createElement('input'), { type: 'file', accept: '.pdf,application/pdf', multiple: true });
    inp.onchange = async () => res(await Promise.all([...inp.files].map(async f => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) }))));
    inp.click();
  });
}
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
