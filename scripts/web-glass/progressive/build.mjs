// Builds the progressive blur lab page: lab.tsx bundled with the library's own
// web sources through react-native-web. Every build gets a folder of its own
// in the temp directory, so two runs at once never serve each other's page.
// Usage: node build.mjs [--src <folder>]
// --src names another copy of the library's src folder, such as an export of
// an earlier commit, to measure what that one draws.
import { build } from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const lab = path.resolve(here, '..');
const root = path.resolve(lab, '..', '..');
const modules = path.join(lab, 'node_modules');

/** Builds the page from the library sources in `src` and returns the folder it is in. */
export async function buildLab(src = path.join(root, 'src')) {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'progressive-lab-'));
  await build({
    entryPoints: [path.join(here, 'lab.tsx'), path.join(here, 'perf.tsx')],
    outdir: dist,
    bundle: true,
    format: 'iife',
    target: ['chrome100', 'safari15', 'firefox100'],
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"', '__DEV__': 'false' },
    alias: {
      'react': path.join(modules, 'react'),
      'react-dom': path.join(modules, 'react-dom'),
      'react-native': path.join(modules, 'react-native-web'),
      '@sbaiahmed1/react-native-blur': path.join(src, 'index.web.tsx'),
      'library-src': src,
    },
    resolveExtensions: [
      '.web.tsx',
      '.web.ts',
      '.tsx',
      '.ts',
      '.web.js',
      '.js',
      '.mjs',
    ],
    logLevel: 'warning',
  });
  for (const page of ['lab.html', 'perf.html']) {
    fs.copyFileSync(path.join(here, page), path.join(dist, page));
  }
  return dist;
}

/** The folder `--src` names on the command line, if any. */
export function sourceFlag() {
  const at = process.argv.indexOf('--src');
  return at < 0 ? undefined : path.resolve(process.argv[at + 1]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log('built', await buildLab(sourceFlag()));
}
