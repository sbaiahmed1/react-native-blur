// Dev server for the trial page: rebuilds the demo when a source file changes
// and serves scripts/web-glass/dist. Usage: node serve.mjs [port]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const dist = path.join(here, 'dist');
const port = Number(process.argv[2] ?? 8790);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

let building = null;
let again = false;
function rebuild() {
  if (building) {
    again = true;
    return building;
  }
  building = new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(here, 'build.mjs')], {
      stdio: 'inherit',
    });
    child.on('exit', () => {
      building = null;
      if (again) {
        again = false;
        rebuild();
      }
      resolve();
    });
  });
  return building;
}

await rebuild();
let timer;
for (const dir of [path.join(root, 'src'), path.join(here, 'demo'), path.join(here, 'page')]) {
  fs.watch(dir, { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(rebuild, 120);
  });
}

http
  .createServer(async (request, response) => {
    if (building) await building;
    const url = new URL(request.url ?? '/', 'http://localhost');
    const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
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
  })
  .listen(port, () => console.log(`trial page on http://localhost:${port}`));
