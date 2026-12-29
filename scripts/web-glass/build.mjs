// Builds the trial page into scripts/web-glass/dist: the demo app bundled from
// the library's own web sources, plus the page's static files.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const dist = path.join(here, 'dist');
const modules = path.join(here, 'node_modules');

fs.mkdirSync(dist, { recursive: true });

await build({
  entryPoints: [path.join(here, 'demo', 'main.tsx')],
  outfile: path.join(dist, 'demo.js'),
  bundle: true,
  format: 'iife',
  target: ['chrome100', 'safari15', 'firefox100'],
  jsx: 'automatic',
  minify: process.argv.includes('--minify'),
  define: { 'process.env.NODE_ENV': '"production"', '__DEV__': 'false' },
  // One copy of React for the library sources and the demo, and
  // react-native-web standing in for react-native.
  alias: {
    'react': path.join(modules, 'react'),
    'react-dom': path.join(modules, 'react-dom'),
    'react-native': path.join(modules, 'react-native-web'),
    '@sbaiahmed1/react-native-blur': path.join(root, 'src', 'index.web.tsx'),
  },
  resolveExtensions: ['.web.tsx', '.web.ts', '.tsx', '.ts', '.web.js', '.js'],
  logLevel: 'info',
});

for (const file of fs.readdirSync(path.join(here, 'page'))) {
  fs.copyFileSync(path.join(here, 'page', file), path.join(dist, file));
}
console.log('built', path.relative(root, dist));
