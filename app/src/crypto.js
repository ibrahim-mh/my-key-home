// Encrypts the whole house with the player's key.
// The format is plain, standard crypto (PBKDF2 + AES-GCM) and is described in
// README.md, so a saved copy can be opened even without this game.

// The game's first name. It must never change, or old saved copies stop opening.
export const FORMAT = 'gameapp-house';
const ITERATIONS = 600_000;

const toB64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
};
const fromB64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function deriveKey(passphrase, salt, iterations) {
  // NFKC so the same key typed on a different device or keyboard still matches.
  const raw = new TextEncoder().encode(passphrase.normalize('NFKC'));
  const base = await crypto.subtle.importKey('raw', raw, 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function createLock(passphrase) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { key: await deriveKey(passphrase, salt, ITERATIONS), salt, iterations: ITERATIONS };
}

export async function seal(lock, house) {
  const iv = crypto.getRandomValues(new Uint8Array(12)); // must be new on every save
  const plain = new TextEncoder().encode(JSON.stringify(house));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, lock.key, plain);
  return JSON.stringify({
    format: FORMAT,
    version: 1,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: lock.iterations, salt: toB64(lock.salt) },
    cipher: { name: 'AES-256-GCM', iv: toB64(iv) },
    data: toB64(new Uint8Array(data)),
  });
}

export function parseSealed(text) {
  let box;
  try {
    box = JSON.parse(text);
  } catch {
    throw new Error('That file is not a saved house.');
  }
  if (box?.format !== FORMAT) throw new Error('That file is not a saved house.');
  if (box.version !== 1) throw new Error('This house was saved by a newer version of the game.');
  const n = box.kdf?.iterations;
  if (!Number.isInteger(n) || n < 1000 || n > 20_000_000) throw new Error('This saved house is damaged.');
  return box;
}

/** Returns { lock, house }. Throws an error with code 'WRONG_KEY' if the key does not fit. */
export async function unseal(passphrase, text) {
  const box = parseSealed(text);
  let salt, iv, data;
  try {
    [salt, iv, data] = [box.kdf.salt, box.cipher.iv, box.data].map(fromB64);
  } catch {
    throw new Error('This saved house is damaged.');
  }
  const iterations = box.kdf.iterations;
  const key = await deriveKey(passphrase, salt, iterations);
  let plain;
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
  } catch {
    throw Object.assign(new Error('That key does not fit this house.'), { code: 'WRONG_KEY' });
  }
  return { lock: { key, salt, iterations }, house: JSON.parse(new TextDecoder().decode(plain)) };
}

/**
 * Lock the same house with a different key. The result is opened again with
 * the new key before it is handed back, so a bad save can never replace a good one.
 */
export async function changeKey(oldPassphrase, newPassphrase, text) {
  const { house } = await unseal(oldPassphrase, text);
  const sealed = await seal(await createLock(newPassphrase), house);
  const opened = await unseal(newPassphrase, sealed);
  if (JSON.stringify(opened.house) !== JSON.stringify(house)) {
    throw new Error('The key could not be changed. Your old key still works.');
  }
  return { sealed, ...opened };
}
