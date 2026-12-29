// Loads the library's own progressive blur maths (src/progressiveStack.ts)
// into Node, so the model and the scripts run what the package ships.
import { build } from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..', '..');

export async function loadStack() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'progressive-stack-'));
  const outfile = path.join(dir, 'progressiveStack.mjs');
  await build({
    entryPoints: [path.join(root, 'src', 'progressiveStack.ts')],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'warning',
  });
  return import(pathToFileURL(outfile).href);
}
