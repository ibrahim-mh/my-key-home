// Writes the list of game files and a version into app/sw.js.
// Run it before putting the game online; phones use it to notice updates.
import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';

const app = new URL('../app/', import.meta.url);

export async function stamp() {
  const names = (await readdir(app, { recursive: true, withFileTypes: true }))
    .filter((f) => f.isFile())
    .map((f) => `${f.parentPath}/${f.name}`.replaceAll('\\', '/').split('/app/').at(-1).replace(/^\/+/, ''))
    .filter((f) => f !== 'sw.js' && !f.endsWith('.txt'))
    .sort();
  const hash = createHash('sha256');
  for (const f of names) hash.update(f).update(await readFile(new URL(f, app)));
  const files = ['./', ...names.filter((f) => f !== 'index.html')];
  return (await readFile(new URL('sw.js', app), 'utf8'))
    .replace(/^const VERSION = .*$/m, `const VERSION = '${hash.digest('hex').slice(0, 12)}';`)
    .replace(/^const FILES = .*$/m, `const FILES = ${JSON.stringify(files)};`);
}

if (process.argv[1] && import.meta.url.endsWith('/release.mjs') && process.argv[1].endsWith('release.mjs')) {
  await writeFile(new URL('sw.js', app), await stamp());
  console.log('Ready to go online.');
}
