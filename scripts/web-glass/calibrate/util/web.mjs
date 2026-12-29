// Builds the calibration page from a tree of library sources and serves it.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { BACKDROP_DIR, LAB, REPO, SCALE, SCENE_HEIGHT, FRAME_BAR, FRAME_GAP, CODE_HEIGHT, base64url } from './scenes.mjs';

const WEB = path.join(LAB, 'calibrate', 'web');
const modules = path.join(LAB, 'node_modules');

/**
 * Bundles calibrate/web/main.tsx with the library's web sources of `src` (a
 * checkout or a worktree of the repository) into a new temporary folder and
 * returns { dir, src, commit, dirty }. The scene components always come from
 * this checkout; only the library follows `src`.
 */
export async function buildPage({ src = REPO } = {}) {
  const root = path.resolve(src);
  const entry = path.join(root, 'src', 'index.web.tsx');
  if (!fs.existsSync(entry)) throw new Error(`${root} has no src/index.web.tsx: --src takes the root of a checkout`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rnblur-calibrate-'));
  const own = (name) => {
    const found = ['.ts', '.tsx'].some((extension) => fs.existsSync(path.join(root, 'src', `${name}${extension}`)));
    return found ? path.join(root, 'src', name) : path.join(WEB, 'missing.ts');
  };
  await build({
    entryPoints: [path.join(WEB, 'main.tsx')],
    outfile: path.join(dir, 'calibrate.js'),
    bundle: true,
    format: 'iife',
    target: ['chrome100', 'safari15', 'firefox100'],
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"', '__DEV__': 'false' },
    alias: {
      'react': path.join(modules, 'react'),
      'react-dom': path.join(modules, 'react-dom'),
      'react-native': path.join(modules, 'react-native-web'),
      '@sbaiahmed1/react-native-blur': entry,
      'rnblur-src/glassLook': own('glassLook'),
      'rnblur-src/glassSupport.web': own('glassSupport.web'),
    },
    resolveExtensions: ['.web.tsx', '.web.ts', '.tsx', '.ts', '.web.js', '.js', '.json'],
    logLevel: 'warning',
  });
  fs.copyFileSync(path.join(WEB, 'index.html'), path.join(dir, 'index.html'));
  const git = (...args) => {
    try {
      return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {
      return null;
    }
  };
  return { dir, src: root, commit: git('rev-parse', 'HEAD'), dirty: Boolean(git('status', '--porcelain', '--', 'src')) };
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png' };

/**
 * Serves a built page on 127.0.0.1, with the bundled backdrops under
 * /backdrops/. `remote` drives a page opened with `?remote=1`: `show` hands it
 * the next scene and `report` is what the page last said about itself.
 */
export function servePage({ dir, port = 0 }) {
  let command = { turn: 0 };
  let report = null;
  // Names this run, so a page left open by an earlier run on the same port
  // is not taken for this run's page.
  const session = Math.random().toString(36).slice(2);
  const server = http.createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    if (url.pathname === '/remote/next') {
      let body = '';
      request.on('data', (chunk) => (body += chunk));
      request.on('end', () => {
        const mine = url.searchParams.get('session') === session;
        try {
          if (mine) report = { ...JSON.parse(body), at: Date.now() };
        } catch {
          // A page that sends no report still gets its next scene.
        }
        response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        response.end(JSON.stringify(mine ? command : { turn: 0 }));
      });
      return;
    }
    const name = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
    const file = name.startsWith('backdrops/') ? path.join(BACKDROP_DIR, path.basename(name)) : path.join(dir, path.basename(name));
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
      response.writeHead(404).end('not found');
      return;
    }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(file).pipe(response);
  });
  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(port, '127.0.0.1', () => {
      resolve({
        url: `http://127.0.0.1:${server.address().port}/`,
        remote: {
          session,
          show(spec, code, draw) {
            command = { turn: command.turn + 1, spec, code, draw, markers: true };
            report = null;
          },
          hideMarkers() {
            command = { ...command, markers: false };
          },
          report: () => report,
        },
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

/** The page's URL for a look and a draw mode, without a scene. `remote` is the session of the server that hands it scenes. */
export function pageUrl(base, { look, draw, remote } = {}) {
  const url = new URL(base);
  if (look) url.searchParams.set('look', base64url(JSON.stringify(look)));
  if (draw === 'before') url.searchParams.set('draw', 'before');
  if (remote) url.searchParams.set('remote', remote);
  return url.href;
}

/** Reads a `--look` argument: JSON, or `@file` holding JSON. */
export function readLook(value) {
  if (!value) return null;
  const text = value.startsWith('@') ? fs.readFileSync(value.slice(1), 'utf8') : value;
  const look = JSON.parse(text);
  if (typeof look !== 'object' || look === null || Array.isArray(look)) throw new Error('--look takes a JSON object');
  return look;
}

/**
 * Whether the browser drew `backdrop-filter`, read from the page's probe in a
 * screenshot: stripes under the frame, whose right half lies under a blur.
 * Returns true or false, or null when the probe is not in the screenshot.
 */
export function drawsBackdropFilter(shot, frame) {
  const top = Math.round(frame.top + (SCENE_HEIGHT + FRAME_GAP + FRAME_BAR + CODE_HEIGHT + 8 + 3) * SCALE);
  const rows = 6 * SCALE;
  if (top + rows > shot.height) return null;
  const spread = (fromPt, toPt) => {
    let sum = 0;
    let squares = 0;
    let count = 0;
    for (let y = top; y < top + rows; y++) {
      for (let x = Math.round(frame.left + fromPt * SCALE); x < Math.round(frame.left + toPt * SCALE); x++) {
        const value = shot.data[(y * shot.width + x) * 4 + 1];
        sum += value;
        squares += value * value;
        count++;
      }
    }
    return Math.sqrt(Math.max(squares / count - (sum / count) ** 2, 0));
  };
  // The probe starts 4 pt into the scene's width and is 96 pt wide.
  const plain = spread(8, 48);
  const blurred = spread(60, 96);
  if (plain < 60) return null;
  return blurred < plain * 0.25;
}
