#!/usr/bin/env node
/**
 * Runs after `bob build`. Bob writes lib/module/package.json as
 * {"type":"module"}, and a bundler reads `sideEffects` from the package.json
 * nearest to a file, so the flag in the root package.json never reaches the
 * built modules. Without it, an app that imports only BlurView on the web
 * still bundles the whole glass engine.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const file = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'lib',
  'module',
  'package.json'
);
const manifest = JSON.parse(readFileSync(file, 'utf8'));
manifest.sideEffects = false;
writeFileSync(file, `${JSON.stringify(manifest)}\n`);
console.log('lib/module/package.json: sideEffects false');
