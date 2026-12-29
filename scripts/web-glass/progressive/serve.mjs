// Serves the built lab page. Usage: node serve.mjs [port]
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildLab, sourceFlag } from './build.mjs';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
};

/**
 * Serves `dist` on `port` and returns the server. `/current` answers with
 * `state.query`: a page opened with `poll=1` moves to that scene by itself,
 * which is how a script walks Safari on a simulator through its scenes.
 */
export function startServer(dist, port, state = { query: '' }) {
  const server = http.createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    if (url.pathname === '/current') {
      response.writeHead(200, {
        'content-type': 'text/plain',
        'cache-control': 'no-store',
      });
      response.end(state.query);
      return;
    }
    const name = url.pathname === '/' ? 'lab.html' : url.pathname.slice(1);
    const file = path.join(dist, path.normalize(name));
    if (!file.startsWith(dist) || !fs.existsSync(file)) {
      response.writeHead(404).end('not found');
      return;
    }
    response.writeHead(200, {
      'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
      'cache-control': 'no-store',
    });
    fs.createReadStream(file).pipe(response);
  });
  return new Promise((resolve) =>
    server.listen(port, '0.0.0.0', () => resolve(server))
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.argv[2] ?? 8831);
  await startServer(await buildLab(sourceFlag()), port);
  console.log(`progressive lab on http://localhost:${port}/lab.html`);
}
