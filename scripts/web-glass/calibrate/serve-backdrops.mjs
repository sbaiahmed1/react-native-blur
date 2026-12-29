// Serves a folder of backdrop images on this Mac, for scenes that name their
// backdrop by URL: `"backdrop": { "uri": "http://127.0.0.1:8805/name.png" }`.
// The iOS simulator and every browser here reach it under that address.
// Nothing is cached, so a file that changes is seen at once.
//
//   node calibrate/serve-backdrops.mjs <dir> [port]
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const dir = path.resolve(process.argv[2] ?? '.');
const port = Number(process.argv[3] ?? 8805);
const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.json': 'application/json' };

http
  .createServer((request, response) => {
    const name = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname.slice(1));
    const file = path.join(dir, path.normalize(name));
    if (!file.startsWith(dir + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      response.writeHead(404).end('not found');
      return;
    }
    response.writeHead(200, {
      'content-type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
    });
    fs.createReadStream(file).pipe(response);
  })
  .listen(port, '127.0.0.1', () => console.log(`${dir} on http://127.0.0.1:${port}/`));
