// Small static server for playing on this computer. Listens on localhost only.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('./app', import.meta.url));
const port = Number(process.argv[2] || process.env.PORT) || 5290;
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};

async function answer(req, res) {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = resolve(root, '.' + (path === '/' ? '/index.html' : path));
    if (!file.startsWith(root + sep)) throw new Error('outside app folder');
    const body = await readFile(file);
    res.writeHead(200, {
      'Content-Type': types[extname(file)] ?? 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  }
}

// "localhost" can mean either of these two addresses. Take both or neither,
// so the browser can never show another program where the houses should be.
const servers = ['127.0.0.1', '::1'].map((host) => ({ host, server: createServer(answer) }));
for (const { host, server } of servers) {
  await new Promise((done) => {
    server.once('error', (err) => {
      if (host === '::1' && ['EADDRNOTAVAIL', 'EAFNOSUPPORT'].includes(err.code)) return done(); // no IPv6 here
      console.error(err.code === 'EADDRINUSE'
        ? `Another program is already using http://localhost:${port}. Close it, then start MyKeyHome again.\nYour houses are safe. They only show up at this address.`
        : err);
      process.exit(1);
    });
    server.listen(port, host, done);
  });
}
console.log(`MyKeyHome: http://localhost:${port}`);
