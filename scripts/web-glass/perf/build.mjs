// Builds the scroll test page as one self-contained HTML file: perf/page.tsx
// bundled with the web sources of a library checkout, inlined into
// perf/index.html. No network requests, so the file can be hosted anywhere.
//
// Usage: node perf/build.mjs [--src <repo or worktree>] [--out <dir>] [--no-minify]
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const lab = path.resolve(here, '..');
/** The checkout this script lives in. */
export const ownRoot = path.resolve(lab, '..', '..');

function git(root, ...args) {
  try {
    return execFileSync('git', ['-C', root, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

/** Which library sources a page was built from. */
export function describeSource(src) {
  return {
    path: src,
    branch: git(src, 'rev-parse', '--abbrev-ref', 'HEAD'),
    commit: git(src, 'rev-parse', '--short', 'HEAD'),
    // Changes to the library sources that are not committed.
    dirty: git(src, 'status', '--porcelain', '--', 'src') !== '',
  };
}

/**
 * Builds the page from the library sources in `src` into `out/index.html`.
 * React and react-native-web always come from this lab's node_modules, so a
 * worktree with no node_modules of its own still builds.
 */
export async function buildPerf({
  src = ownRoot,
  out = path.join(lab, 'dist', 'perf'),
  minify = true,
} = {}) {
  const modules = path.join(lab, 'node_modules');
  const entry = path.join(src, 'src', 'index.web.tsx');
  if (!fs.existsSync(entry)) throw new Error(`no library sources at ${entry}`);
  if (!fs.existsSync(path.join(modules, 'esbuild'))) {
    throw new Error(`run npm install in ${lab} first`);
  }
  const result = await build({
    entryPoints: [path.join(here, 'page.tsx')],
    bundle: true,
    write: false,
    format: 'iife',
    target: ['chrome100', 'safari15', 'firefox100'],
    jsx: 'automatic',
    minify,
    define: { 'process.env.NODE_ENV': '"production"', '__DEV__': 'false' },
    alias: {
      'react': path.join(modules, 'react'),
      'react-dom': path.join(modules, 'react-dom'),
      'react-native': path.join(modules, 'react-native-web'),
      '@sbaiahmed1/react-native-blur': entry,
    },
    nodePaths: [modules],
    resolveExtensions: ['.web.tsx', '.web.ts', '.tsx', '.ts', '.web.js', '.js'],
    logLevel: 'warning',
  });
  // Inline, the script must not hold anything the HTML parser reads as markup.
  const script = result.outputFiles[0].text
    .replace(/<\/script/gi, '<\\/script')
    .replace(/<!--/g, '<\\!--');
  const source = describeSource(src);
  const html = fs
    .readFileSync(path.join(here, 'index.html'), 'utf8')
    .replace(
      '<!--perf-script-->',
      () =>
        `<script>window.__perfSource=${JSON.stringify(source)};</script>\n<script>\n${script}</script>`
    );
  fs.mkdirSync(out, { recursive: true });
  const file = path.join(out, 'index.html');
  fs.writeFileSync(file, html);
  return { file, out, source, bytes: Buffer.byteLength(html) };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const value = (name) => {
    const index = args.indexOf(name);
    return index >= 0 ? args[index + 1] : undefined;
  };
  const built = await buildPerf({
    src: value('--src') ? path.resolve(value('--src')) : undefined,
    out: value('--out') ? path.resolve(value('--out')) : undefined,
    minify: !args.includes('--no-minify'),
  });
  console.log(
    `built ${built.file} (${Math.round(built.bytes / 1024)} KB) from ${
      built.source.path
    } at ${built.source.commit}${built.source.dirty ? ' with changes' : ''}`
  );
}
