export const COLOURS = [
  ['Black', '#22303a'], ['White', '#fffdf7'], ['Brown', '#7a4a2b'], ['Red', '#c22f2f'],
  ['Orange', '#e8762c'], ['Yellow', '#f2c230'], ['Light green', '#8cc152'], ['Green', '#1f7a4d'],
  ['Sky blue', '#6ec1e4'], ['Blue', '#1f5fb0'], ['Purple', '#74497f'], ['Pink', '#ef7fa8'],
];

/** Round colour buttons for a toolbar. */
export const swatches = (palette = COLOURS) => palette.map(([name, c]) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.colour = c;
  b.style.setProperty('--c', c);
  b.setAttribute('aria-label', name);
  return b;
});
