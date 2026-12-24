// Where the sealed (already encrypted) houses live on this device.
// Each house is { id, name, made, sealed, key, edits, copied, online }.
// `key` is there only while the house is kept open on this browser: whoever can
// use the browser can then walk in. Locking the house removes it.
// `edits` counts saves and `copied` is that count at the last saved copy.
// `online` is there only while the house is kept online (see online.js).

const opening = new Promise((resolve, reject) => {
  const req = indexedDB.open('gameapp', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('houses', { keyPath: 'id' });
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
opening.catch(() => {}); // reported by whoever uses it first

/** Runs `work(store, done)` in one all-or-nothing step; resolves once it is on disk. */
async function change(mode, work) {
  const db = await opening;
  return new Promise((resolve, reject) => {
    const tx = db.transaction('houses', mode, { durability: 'strict' });
    let result;
    tx.oncomplete = () => resolve(result);
    tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Storage failed'));
    work(tx.objectStore('houses'), (r) => { result = r; });
  });
}

export async function list() {
  const all = await change('readonly', (s, done) => { s.getAll().onsuccess = (e) => done(e.target.result); });
  return all.sort((a, b) => a.made.localeCompare(b.made)).map(({ id, name, key, online }) => ({ id, name, kept: !!key, online: !!online }));
}

export const read = (id) => change('readonly', (s, done) => { s.get(id).onsuccess = (e) => done(e.target.result); });
export const load = async (id) => (await read(id))?.sealed;
export const keyOf = async (id) => (await read(id))?.key;

/** The house here that is kept online at this place, if any. */
export const withPlace = (place) => change('readonly', (s, done) => {
  s.getAll().onsuccess = (e) => done(e.target.result.find((h) => h.online?.place === place));
});

/** `key` keeps the house open on this browser. `copied`: it came from a saved copy. */
export async function create(name, sealed, { key, copied = false, online } = {}) {
  const id = crypto.randomUUID();
  await change('readwrite', (s) => s.add({ id, name, made: new Date().toISOString(), sealed, key, edits: 1, copied: copied ? 1 : 0, online }));
  return id;
}

export const patch = (id, part) => change('readwrite', (s) => {
  s.get(id).onsuccess = (e) => {
    const h = e.target.result;
    if (h) s.put({ ...h, ...(typeof part === 'function' ? part(h) : part) });
    else s.transaction.abort();
  };
});

const tabs = new BroadcastChannel('gameapp');
export async function save(id, sealed) {
  await patch(id, (h) => ({ sealed, edits: (h.edits ?? 0) + 1 }));
  tabs.postMessage(id);
}
export const keep = (id, key) => patch(id, { key });
export const forget = (id) => patch(id, { key: undefined });

/** How many saves the house has had, and whether the newest is in a saved copy. */
export async function copyState(id) {
  const h = await read(id);
  return { edits: h?.edits ?? 0, fresh: h?.copied !== undefined && h.copied === h.edits };
}
export const markCopied = (id, edits) => patch(id, { copied: edits });

/**
 * Swap the sealed house and its key together, but only if nobody saved it since
 * we read `before`. The new key is kept, so it cannot be lost before it is seen.
 * `more` changes other fields in the same step.
 */
export async function replace(id, before, sealed, key, more) {
  const done = await change('readwrite', (s, result) => {
    s.get(id).onsuccess = (e) => {
      const h = e.target.result, same = h?.sealed === before;
      if (same) s.put({ ...h, ...more, sealed, key, edits: (h.edits ?? 0) + 1 });
      result(same);
    };
  });
  if (!done) throw new Error('This house was just changed in another tab. Close that tab and try again.');
  tabs.postMessage(id); // a tab still using the old key must stop saving
}
export const rename = (id, name) => patch(id, { name });

/** Calls back when another tab saves a house. */
export function onChangedElsewhere(fn) {
  tabs.onmessage = (e) => fn(e.data);
}

/**
 * The first version kept its single house in localStorage. Move it over, and
 * only let go of the old one after reading the new one back unchanged.
 */
export async function adoptOldHouse() {
  for (const [slot, name] of [['gameapp.house', 'My house'], ['gameapp.house.before-import', 'Older house']]) {
    const sealed = localStorage.getItem(slot);
    if (!sealed) continue;
    await change('readwrite', (s) => {
      s.getAll().onsuccess = (e) => {
        if (e.target.result.some((h) => h.sealed === sealed)) return;
        s.add({ id: crypto.randomUUID(), name, made: new Date().toISOString(), sealed });
      };
    });
    const kept = await change('readonly', (s, done) => {
      s.getAll().onsuccess = (e) => done(e.target.result.some((h) => h.sealed === sealed));
    });
    if (kept && localStorage.getItem(slot) === sealed) localStorage.removeItem(slot);
  }
}

export async function giveCopy(name, sealed) {
  const day = new Date().toISOString().slice(0, 10);
  const safe = name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'house';
  const file = new File([sealed], `mykeyhome-${safe}-${day}.json`, { type: 'application/json' });
  // On phones the share sheet can put the file in Files or iCloud.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return 'shared';
    } catch (err) {
      if (err.name === 'AbortError') return 'cancelled';
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return 'downloaded';
}
