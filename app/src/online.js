// The online copy of a house. Only the locked house leaves this device, under an
// address made from the key. The key, the name and what is inside never do.
//
// In the store a house that is kept online has `online`:
//   place    fingerprint of the address, to notice the same house twice
//   base     the online version that this copy follows ('' before the first upload)
//   edits    how many saves the house had at that version
//   sending  { version, edits } of an upload whose answer has not been seen yet
//   old      [{ secret, base }] addresses of before a key change, still to be removed
import { isMadeKey, seal, unseal } from './crypto.js';

export const MOST = 20 * 1024 * 1024; // the same as in server/houses.js

const refuse = (code, message) => Object.assign(new Error(message), { code });
const SAY = {
  CHANGED: 'This house was changed on another device. Leave and come back to see it.',
  FULL: 'There is no room online right now. Your house is safe here.',
  BIG: 'This house is too big to keep online. Delete one of your own 3D models to make room.',
  OFFLINE: 'The online copy cannot be reached. Check the internet and try again.',
};
const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha = async (text) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));

/** The secret address of a house. The key cannot be worked out from it. */
export async function addressOf(key) {
  const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), 'HKDF', false, ['deriveBits']);
  const info = new TextEncoder().encode('mykeyhome online address 1');
  const bits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info }, raw, 256);
  return btoa(String.fromCharCode(...new Uint8Array(bits))).replaceAll('+', '-').replaceAll('/', '_').replace('=', '');
}

export function createOnline({ server, store, fetch = (...a) => globalThis.fetch(...a) }) {
  async function ask(method, secret, { base = '', version, body, wait = 90_000 } = {}) {
    const headers = { Authorization: `Bearer ${secret}`, 'House-Base': base };
    if (version) headers['House-Version'] = version;
    let res, text;
    try {
      res = await fetch(`${server}/house`, {
        method, headers, body, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(wait),
      });
      if (method === 'GET' && res.ok) text = await res.text();
    } catch (cause) {
      throw Object.assign(refuse('OFFLINE', SAY.OFFLINE), { cause });
    }
    if (res.ok) {
      const version = res.headers.get('House-Version');
      // A damaged copy must never take the place of the house here.
      if (method === 'GET' && await sha(text) !== version) throw refuse('OFFLINE', SAY.OFFLINE);
      return { text, version };
    }
    if (res.status === 404) return null;
    const code = { 409: 'CHANGED', 413: 'BIG', 507: 'FULL', 429: 'FULL' }[res.status] ?? 'OFFLINE';
    throw refuse(code, SAY[code]);
  }

  // Only a house that is still kept online: it may have been taken off meanwhile.
  const note = (id, part) => store.patch(id, (h) => (h.online ? { online: { ...h.online, ...part } } : {}));

  /** What we follow now, after finding out whether an upload without an answer did arrive. */
  async function settle(id, secret) {
    const h = await store.read(id), there = await ask('HEAD', secret, { wait: 8000 });
    const { sending } = h.online;
    if (sending && there?.version === sending.version && h.online.base !== sending.version) {
      await note(id, { base: sending.version, edits: sending.edits, sending: null });
      return { h: await store.read(id), there };
    }
    return { h, there };
  }

  const online = {
    /** Whether the newest save still has to be sent. */
    async due(id) {
      const h = await store.read(id);
      return !!h?.online && (h.edits !== h.online.edits || !!h.online.old?.length);
    },

    /** Sends the newest save. Throws CHANGED if another device was first; nothing is overwritten then. */
    async push(id, secret) {
      let h = await store.read(id);
      if (!h?.online) return;
      if (h.edits !== h.online.edits) {
        if (h.online.sending) ({ h } = await settle(id, secret));
        const { sealed, edits, online: { base } } = h;
        if (sealed.length > MOST) throw refuse('BIG', SAY.BIG);
        const version = await sha(sealed);
        if (version !== base) {
          await note(id, { sending: { version, edits } });
          await ask('PUT', secret, { base, version, body: sealed });
        }
        await note(id, { base: version, edits, sending: null });
      }
      // The key was changed: now that the house is safe at its new address, clear the old one.
      for (const old of h.online.old ?? []) {
        try {
          await ask('DELETE', old.secret, { base: old.base });
        } catch (err) {
          if (err.code !== 'CHANGED') throw err; // newer changes with the old key: not ours to remove
        }
      }
      if (h.online.old?.length) await note(id, { old: [] });
    },

    /**
     * Brings in what other devices did. Returns
     * 'same', 'updated', 'gone' (no longer online) or 'both' (changed here and
     * there: the online one is now this house, and this device's one is a new house).
     */
    async pull(id, key) {
      const secret = await addressOf(key), { h, there } = await settle(id, secret);
      const { base, edits } = h.online;
      if ((there?.version ?? '') === base) return 'same';
      if (!there) {
        await store.patch(id, { online: undefined });
        return 'gone';
      }
      const got = await ask('GET', secret);
      if (!got) throw refuse('OFFLINE', SAY.OFFLINE); // removed this very moment
      const { house } = await unseal(key, got.text);
      const both = h.edits !== edits;
      if (both) await store.create(`${h.name} (this device)`, h.sealed, { key: h.key });
      await store.replace(id, h.sealed, got.text, h.key, {
        name: house.name || h.name,
        online: { ...h.online, base: got.version, edits: (h.edits ?? 0) + 1, sending: null },
      });
      return both ? 'both' : 'updated';
    },

    /** Puts the name inside the locked house, so that it comes along to another device. */
    async rename(id, key, name, more) {
      const before = await store.load(id), { lock, house } = await unseal(key, before);
      await store.replace(id, before, await seal(lock, { ...house, name }), key, { name, ...more });
    },

    async start(id, key) {
      if (!isMadeKey(key)) throw refuse('KEY', 'This house has a key that you made up yourself. Those can be guessed. Press "Change the key" first.');
      const secret = await addressOf(key), place = await sha(secret);
      if (await store.withPlace(place)) throw refuse('TWICE', 'Another house here is already kept online with this key. To keep both, change the key of this one first.');
      await online.rename(id, key, (await store.read(id)).name, { online: { place, base: '', edits: -1, sending: null, old: [] } });
      try {
        const found = await online.pull(id, key);
        await online.push(id, secret);
        return found;
      } catch (err) {
        // An upload without an answer may have arrived, so that one stays and tries again later.
        if (!(await store.read(id)).online?.sending || err.code !== 'OFFLINE') await store.patch(id, { online: undefined });
        throw err;
      }
    },

    /** Removes the online copy, after bringing in anything newer from it. */
    async stop(id, key) {
      const found = await online.pull(id, key);
      if (found === 'gone') return;
      const h = await store.read(id);
      const secrets = [{ secret: await addressOf(key), base: h.online.base }, ...h.online.old ?? []];
      for (const { secret, base } of secrets) await ask('DELETE', secret, { base });
      await store.patch(id, { online: undefined });
    },

    /** What to remember when the key changes. Call pull() first, so nothing newer is left behind. */
    async moved(id, oldKey, newKey) {
      const h = await store.read(id);
      if (!h.online) return undefined;
      const old = [...h.online.old ?? []];
      if (h.online.base) old.push({ secret: await addressOf(oldKey), base: h.online.base });
      return { place: await sha(await addressOf(newKey)), base: '', edits: -1, sending: null, old };
    },

    /** Finds a house by its key alone and adds it to this device. Returns its id here. */
    async bring(key, keep) {
      if (!isMadeKey(key)) throw refuse('KEY', 'That is not a whole key. It looks like K7QM-2F9D-XA4T-8RWE-51NC.');
      const secret = await addressOf(key), place = await sha(secret);
      const here = await store.withPlace(place);
      if (here) return here.id;
      const got = await ask('GET', secret);
      if (!got) throw refuse('NONE', 'No online house has this key. Check every letter. Only houses that were kept online can be found this way.');
      const { house } = await unseal(key, got.text);
      return store.create(house.name || 'My house', got.text, {
        key: keep ? key : undefined, online: { place, base: got.version, edits: 1, sending: null, old: [] },
      });
    },
  };
  return online;
}
