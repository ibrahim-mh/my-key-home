import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stamp } from '../scripts/release.mjs';

test('the offline list matches the game files (if not: npm run release)', async () => {
  assert.equal(await readFile(new URL('../app/sw.js', import.meta.url), 'utf8'), await stamp());
});
