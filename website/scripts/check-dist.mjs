// Checks the built site in dist/ for the rules a reader would notice. Exits 1 on any problem.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
const BASE = '/react-native-blur/';
const SKIP = ['example/', 'pagefind/'];

function htmlFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    const rel = relative(DIST, path);
    if (SKIP.some((s) => rel.startsWith(s))) return [];
    if (statSync(path).isDirectory()) return htmlFiles(path);
    return name.endsWith('.html') ? [path] : [];
  });
}

// The page outside <main>: head, header and footer.
function chrome(html) {
  return html.replace(/<main\b[\s\S]*<\/main>/, ' ');
}

function visibleText(html) {
  return html
    .replace(/<(script|style|pre|code)\b[\s\S]*?<\/\1>/g, ' ')
    .replace(/<[^>]+>/g, ' ');
}

const pageChecks = {
  'no dashes, curly quotes or middle dots in the page chrome': (html) =>
    [...visibleText(chrome(html)).matchAll(/[\u2013\u2014\u201C\u201D\u00B7]|&middot;|&mdash;|&ndash;/g)].map(
      (m) => `found ${JSON.stringify(m[0])}`
    ),
  'every root-relative link and source is under the base path': (html) =>
    [...html.matchAll(/\s(?:href|src)="(\/[^"]*)"/g)]
      .map((m) => m[1])
      .filter((url) => !url.startsWith(BASE) && !url.startsWith('//'))
      .map((url) => `bare path ${url}`),
  'the theme is set by an inline script before any stylesheet': (html) => {
    const script = html.indexOf('dataset.theme');
    const sheet = html.search(/<link[^>]+rel="stylesheet"|<style/);
    return script !== -1 && (sheet === -1 || script < sheet)
      ? []
      : ['no theme script ahead of the styles'];
  },
  'no dark-only text classes in the page chrome': (html) =>
    /class="[^"]*\btext-white\b/.test(chrome(html)) ? ['text-white class'] : [],
};

const problems = [];
for (const file of htmlFiles(DIST)) {
  const html = readFileSync(file, 'utf8');
  for (const [name, check] of Object.entries(pageChecks)) {
    for (const issue of check(html)) {
      problems.push(`${relative(DIST, file)}: ${name}: ${issue}`);
    }
  }
}

if (problems.length) {
  console.error(problems.join('\n'));
  console.error(`\n${problems.length} problem(s)`);
  process.exit(1);
}
console.log('check-dist: all checks passed');
