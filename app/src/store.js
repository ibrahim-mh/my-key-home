// Where the sealed (already encrypted) houses live on this device.
// Each house is { id, name, made, sealed }. Only the name is readable.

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
  return all.sort((a, b) => a.made.localeCompare(b.made)).map(({ id, name }) => ({ id, name }));
}

export const load = (id) =>
  change('readonly', (s, done) => { s.get(id).onsuccess = (e) => done(e.target.result?.sealed); });

export async function create(name, sealed) {
  const id = crypto.randomUUID();
  await change('readwrite', (s) => s.add({ id, name, made: new Date().toISOString(), sealed }));
  return id;
}

const patch = (id, part) => change('readwrite', (s) => {
  s.get(id).onsuccess = (e) => {
    if (e.target.result) s.put({ ...e.target.result, ...part });
    else s.transaction.abort();
  };
});

const tabs = new BroadcastChannel('gameapp');
export async function save(id, sealed) {
  await patch(id, { sealed });
  tabs.postMessage(id);
}
/** Swap the sealed house, but only if nobody saved it since we read `before`. */
export async function replace(id, before, sealed) {
  const done = await change('readwrite', (s, result) => {
    s.get(id).onsuccess = (e) => {
      const h = e.target.result, same = h?.sealed === before;
      if (same) s.put({ ...h, sealed });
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
