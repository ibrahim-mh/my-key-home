// What the boy and the girl can wear and look like. Only choices here, no 3D.
// A look: every key below, plus face: the drawing (see surface.js) and faceAt.

export const PEOPLE = ['boy', 'girl'];

export const CHOICES = {
  wear: { hoodie: 'Hoodie', shirt: 'T-shirt', dress: 'Dress', skirt: 'Skirt', gown: 'Long dress' },
  hair: { short: 'Short', ponytail: 'Ponytail', long: 'Long', bun: 'Bun', curly: 'Curly', none: 'No hair' },
  hat: { none: 'No hat', cap: 'Cap', beanie: 'Beanie', crown: 'Crown', bow: 'Bow' },
  eyes: { dots: 'Small', big: 'Big', happy: 'Happy', none: 'No eyes' },
  mouth: { none: 'No mouth', smile: 'Smile', open: 'Laugh', small: 'Small' },
};
const COLOURED = ['top', 'bottom', 'shoes', 'hairColour', 'hatColour', 'skin'];
export const MAKEUP = ['lips', 'cheeks', 'lids', 'lashes']; // a colour, or null for none

const same = { hat: 'none', hatColour: '#c22f2f', skin: '#c98f6b', eyes: 'dots', mouth: 'none', lips: null, cheeks: null, lids: null, lashes: null, face: [], faceAt: null };
export const FIRST = {
  boy: { ...same, wear: 'hoodie', top: '#e8a33a', bottom: '#2f4858', shoes: '#f6efe3', hair: 'short', hairColour: '#3a2a22' },
  girl: { ...same, wear: 'dress', top: '#8f63c9', bottom: '#f1e4d3', shoes: '#d8574a', hair: 'ponytail', hairColour: '#6e3b22' },
};

const isColour = (c) => /^#[0-9a-f]{6}$/i.test(c);

/** A whole look from what a house has saved. Anything missing or unknown is as it was at first. */
export function lookOf(who, saved) {
  const look = { ...(FIRST[who] ?? FIRST.boy) };
  if (!saved) return look;
  for (const k of Object.keys(CHOICES)) if (Object.hasOwn(CHOICES[k], saved[k])) look[k] = saved[k];
  for (const k of COLOURED) if (isColour(saved[k])) look[k] = saved[k];
  for (const k of MAKEUP) if (isColour(saved[k])) look[k] = saved[k];
  if (Array.isArray(saved.face)) look.face = saved.face;
  look.faceAt = saved.faceAt ?? null;
  return look;
}
