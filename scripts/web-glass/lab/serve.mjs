// Builds and serves the mirror lab: the page that exercises the glass mirror
// (src/glassMirror.web.ts) for Safari and Firefox. The bundle is rebuilt on
// every page load. Usage: node lab/serve.mjs [port]
import { build } from 'esbuild';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const lab = path.resolve(here, '..');
const root = path.resolve(lab, '..', '..');
const modules = path.join(lab, 'node_modules');
const port = Number(process.argv[2] ?? 8813);

async function bundle() {
  const result = await build({
    entryPoints: [path.join(here, 'mirror-lab.tsx')],
    bundle: true,
    write: false,
    format: 'iife',
    target: ['chrome100', 'safari15', 'firefox100'],
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"', '__DEV__': 'false' },
    alias: {
      'react': path.join(modules, 'react'),
      'react-dom': path.join(modules, 'react-dom'),
      'react-native': path.join(modules, 'react-native-web'),
      '@sbaiahmed1/react-native-blur': path.join(root, 'src', 'index.web.tsx'),
      '@lib': path.join(root, 'src'),
    },
    resolveExtensions: ['.web.tsx', '.web.ts', '.tsx', '.ts', '.web.js', '.js'],
    logLevel: 'warning',
  });
  return result.outputFiles[0].text;
}

http
  .createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    try {
      if (url.pathname === '/lab.js') {
        const text = await bundle();
        response.writeHead(200, {
          'content-type': 'text/javascript; charset=utf-8',
          'cache-control': 'no-store',
        });
        response.end(text);
        return;
      }
      if (url.pathname === '/' || url.pathname === '/index.html') {
        response.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
        });
        response.end(fs.readFileSync(path.join(here, 'index.html')));
        return;
      }
      response.writeHead(404).end('not found');
    } catch (error) {
      response.writeHead(500, { 'content-type': 'text/plain' });
      response.end(String(error));
    }
  })
  .listen(port, () => console.log(`mirror lab on http://localhost:${port}`));
