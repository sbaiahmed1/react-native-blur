// Checks the built site in dist/ for the rules a reader would notice. Exits 1 on any problem.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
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
  'search is configured under the base path': (html) =>
    /<pagefind-config\b[^>]*bundle-path="\/react-native-blur\/pagefind\/"[^>]*base-url="\/react-native-blur\/"/.test(html)
      ? []
      : ['no pagefind-config with the base path'],
  'no dark-only text classes in the page chrome': (html) =>
    /class="[^"]*\btext-white\b/.test(chrome(html)) ? ['text-white class'] : [],
};

// The landing page's <main>, checked once the new hero is in.
function main(html) {
  return html.match(/<main\b[\s\S]*<\/main>/)?.[0] ?? '';
}

const landingChecks = {
  'one h1': (html) => ((html.match(/<h1\b/g) ?? []).length === 1 ? [] : ['not exactly one h1']),
  'no dashes, curly quotes or middle dots in the landing': (html) =>
    [...visibleText(main(html)).matchAll(/[\u2013\u2014\u201C\u201D\u00B7]|&middot;|&mdash;|&ndash;/g)].map(
      (m) => `found ${JSON.stringify(m[0])}`
    ),
  'two muted inline looping videos with posters and no autoplay attribute': (html) => {
    const videos = html.match(/<video\b[^>]*>/g) ?? [];
    if (videos.length !== 2) return [`${videos.length} videos`];
    return videos
      .filter((v) => !/\bposter=/.test(v) || !/\bmuted\b/.test(v) || !/\bplaysinline\b/.test(v) || !/\bloop\b/.test(v) || /\bautoplay\b/.test(v))
      .map((v) => `bad video tag ${v.slice(0, 80)}`);
  },
  'a picker with five tabs': (html) => {
    const list = (html.match(/role="tablist"/g) ?? []).length;
    const tabs = (html.match(/<button\b[^>]*role="tab"/g) ?? []).length;
    return list >= 1 && tabs === 5 ? [] : [`tablist ${list}, tabs ${tabs}`];
  },
  'no glass panels in the landing': (html) =>
    /class="[^"]*\bglass-panel/.test(main(html)) ? ['found a glass-panel'] : [],
  'no emoji and no "only" claim in the landing': (html) => {
    const text = visibleText(main(html));
    return [
      ...[...text.matchAll(/\p{Extended_Pictographic}/gu)].map((m) => `emoji ${m[0]}`),
      ...(/\bthe only\b/i.test(text) ? ['says "the only"'] : []),
    ];
  },
  'links the migration guide': (html) =>
    main(html).includes('href="/react-native-blur/docs/migration"') ? [] : ['no link to /react-native-blur/docs/migration'],
  'a how-it-draws table with one row per platform': (html) => {
    const table = main(html).match(/<table\b[^>]*data-table="how-it-draws"[\s\S]*?<\/table>/)?.[0];
    if (!table) return ['no how-it-draws table'];
    const rows = (table.match(/<tbody[\s\S]*<\/tbody>/)?.[0].match(/<tr\b/g) ?? []).length;
    return rows === 3 ? [] : [`${rows} rows`];
  },
  'a comparison table without a TypeScript row': (html) => {
    const table = main(html).match(/<table\b[^>]*data-table="compare"[\s\S]*?<\/table>/)?.[0];
    if (!table) return ['no comparison table'];
    return /TypeScript/.test(table) ? ['has a TypeScript row'] : [];
  },
  'the iOS-only films have no Android phone': (html) =>
    ['vibrancy', 'container'].filter(
      (id) => !new RegExp(`data-film="${id}"[^>]*data-android="none"`).test(html)
    ).map((id) => `${id} lacks data-android="none"`),
};

const COMPONENT_PAGES = ['blur-view', 'progressive-blur-view', 'vibrancy-view', 'liquid-glass-view', 'liquid-glass-container', 'blur-switch'];
const FILM_PAGES = COMPONENT_PAGES.filter((slug) => slug !== 'blur-switch');

function article(html) {
  return html.match(/<article\b[\s\S]*<\/article>/)?.[0] ?? '';
}

const docsChecks = {
  'platform pills on component pages': (html, slug) =>
    !COMPONENT_PAGES.includes(slug) || /data-pill=/.test(html) ? [] : ['no platform pills'],
  'a preview stage with iOS, Android and Web tabs on film pages': (html, slug) => {
    if (!FILM_PAGES.includes(slug)) return [];
    if (!/data-preview-stage/.test(html)) return ['no preview stage'];
    return ['ios', 'android', 'web']
      .filter((tab) => !new RegExp(`<button\\b[^>]*role="tab"[^>]*data-tab="${tab}"`).test(html))
      .map((tab) => `no ${tab} tab`);
  },
  'a how-it-draws line per platform on film pages': (html, slug) => {
    if (!FILM_PAGES.includes(slug)) return [];
    const list = html.match(/<ul\b[^>]*data-how-it-draws[\s\S]*?<\/ul>/)?.[0] ?? '';
    const items = (list.match(/<li\b/g) ?? []).length;
    return items === 3 ? [] : [`${items} how-it-draws lines`];
  },
  'no iframe loads before the Web tab is chosen': (html) =>
    /<iframe\b[^>]*\ssrc=/.test(html) ? ['iframe has a src'] : [],
  'every code block has a copy button': (html) => {
    const body = article(html);
    const blocks = (body.match(/<pre\b/g) ?? []).length;
    const buttons = (body.match(/data-copy-code/g) ?? []).length;
    return blocks === buttons ? [] : [`${blocks} code blocks, ${buttons} copy buttons`];
  },
  'every table in the article comes from a table component': (html) =>
    (article(html).match(/<table\b(?![^>]*data-table=)[^>]*>/g) ?? []).map((t) => `raw ${t.slice(0, 60)}`),
  'the sidebar groups guides before components': (html) => {
    const nav = html.match(/<nav\b[^>]*data-sidebar[\s\S]*?<\/nav>/)?.[0] ?? '';
    const issues = ['Get started', 'Guides', 'Components', 'Reference'].filter((g) => !nav.includes(`>${g}<`)).map((g) => `no ${g} group`);
    const guide = nav.indexOf('/docs/reanimated"');
    const component = nav.indexOf('/docs/blur-view"');
    if (guide === -1 || component === -1 || guide > component) issues.push('Reanimated guide is not before the components');
    return issues;
  },
  'no arrows in the page links': (html) =>
    /&larr;|&rarr;|←|→/.test(visibleText(html)) ? ['arrow in a link'] : [],
  'no dashes, curly quotes or middle dots in the article': (html) =>
    [...visibleText(article(html)).matchAll(/[\u2013\u2014\u201C\u201D\u00B7]|&middot;|&mdash;|&ndash;/g)].map(
      (m) => `found ${JSON.stringify(m[0])}`
    ),
  'no dark-only classes in the article': (html) =>
    /class="[^"]*\b(text-white|glass-panel|text-amber)/.test(article(html)) ? ['dark-only class'] : [],
  'an edit link to the page source': (html, slug) =>
    html.includes(`/edit/main/website/src/content/docs/${slug}.mdx"`) ? [] : ['no edit link'],
};

function filmSizes() {
  const dir = join(DIST, 'media/film');
  return readdirSync(dir)
    .filter((name) => statSync(join(dir, name)).size > 716800)
    .map((name) => `media/film/${name} is over 700 KB`);
}

// Pagefind stores each indexed page as a gzipped JSON fragment behind a short signature.
function searchFragments() {
  const dir = join(DIST, 'pagefind/fragment');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).map((name) => {
    const text = gunzipSync(readFileSync(join(dir, name))).toString('utf8');
    return JSON.parse(text.slice(text.indexOf('{')));
  });
}

function searchChecks() {
  const issues = [];
  for (const file of ['pagefind/pagefind.js', 'pagefind/pagefind-component-ui.js']) {
    if (!existsSync(join(DIST, file))) issues.push(`no ${file}`);
  }
  const hit = searchFragments().find((f) => f.content?.includes('startOffset'));
  if (!hit) issues.push('no indexed page mentions startOffset');
  else if (!`${BASE}${hit.url.replace(/^\//, '')}`.startsWith(`${BASE}docs/`)) issues.push(`startOffset result is ${hit.url}`);
  if (process.env.EXAMPLE_EXPORT === '1' && !existsSync(join(DIST, 'example/film/blur.html'))) {
    issues.push('no example/film/blur.html');
  }
  return issues;
}

const problems = [];
problems.push(...searchChecks().map((issue) => `search: ${issue}`));
const landing = readFileSync(join(DIST, 'index.html'), 'utf8');
for (const [name, check] of Object.entries(landingChecks)) {
  for (const issue of check(landing)) problems.push(`index.html: ${name}: ${issue}`);
}
problems.push(...filmSizes());
const docsDir = join(DIST, 'docs');
for (const slug of readdirSync(docsDir).filter((name) => statSync(join(docsDir, name)).isDirectory())) {
  const html = readFileSync(join(docsDir, slug, 'index.html'), 'utf8');
  for (const [name, check] of Object.entries(docsChecks)) {
    for (const issue of check(html, slug)) problems.push(`docs/${slug}: ${name}: ${issue}`);
  }
}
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
