import { describe, expect, test } from 'vitest';

import { docsChecks, landingChecks, pageChecks, run, searchUrlIssues } from '../dist-checks.mjs';

const page = (head: string, body: string) => `<html><head>${head}</head><body>${body}</body></html>`;
const docs = (articleHtml: string) => page('', `<main><article>${articleHtml}</article></main>`);

describe('typography', () => {
  test('curly apostrophes, single quotes and ellipses in an article are problems', () => {
    const issues = run(docsChecks, docs('<p>It’s off by default ‘here’… and &rsquo;</p>'), 'blur-view');
    expect(issues.filter((i) => i.includes('found'))).toHaveLength(5);
  });

  test('curly apostrophes in the page chrome are problems', () => {
    expect(run(pageChecks, page('<title>Android’s blur</title>', '<main></main>')).some((i) => i.includes('found'))).toBe(true);
  });

  test('straight quotes and code are fine', () => {
    const issues = run(docsChecks, docs("<p>It's off</p><pre><code>don’t</code></pre>"), 'blur-view');
    expect(issues.filter((i) => i.includes('found'))).toEqual([]);
  });
});

describe('base path', () => {
  const bare = (html: string) => run(pageChecks, page('', html)).filter((i) => i.includes('bare path'));

  test('posters, lazy iframe sources and picker data attributes need the base', () => {
    expect(bare('<video poster="/media/a.jpg"></video>')).toHaveLength(1);
    expect(bare('<iframe data-src="/example/film/blur"></iframe>')).toHaveLength(1);
    expect(bare('<button data-ios-src="/media/a.mp4" data-ios-poster="/media/a.jpg" data-docs="/docs/blur-view/"></button>')).toHaveLength(3);
  });

  test('single-quoted links need the base too', () => {
    expect(bare("<a href='/docs/blur-view/'>x</a>")).toHaveLength(1);
  });

  test('paths under the base and protocol-relative URLs pass', () => {
    expect(bare('<video poster="/react-native-blur/media/a.jpg" data-src="/react-native-blur/x"></video><img src="//cdn.example.com/a.png">')).toEqual([]);
  });
});

describe('landing videos', () => {
  const videoIssues = (videos: string) =>
    run(landingChecks, page('', `<main>${videos}</main>`)).filter((i) => i.includes('video'));

  test('a class or data attribute that contains muted or poster does not count', () => {
    const fake = '<video class="text-muted" data-poster="/react-native-blur/a.jpg" playsinline loop></video>';
    expect(videoIssues(fake + fake)).toHaveLength(2);
  });

  test('two muted inline looping videos with posters pass', () => {
    const good = '<video poster="/react-native-blur/a.jpg" muted playsinline loop preload="auto"></video>';
    expect(videoIssues(good + good)).toEqual([]);
  });
});

describe('missing regions', () => {
  test('a docs page without an article fails instead of passing empty', () => {
    expect(run(docsChecks, page('', '<main><p>x</p></main>'), 'blur-view').some((i) => i.includes('no <article>'))).toBe(true);
  });

  test('a landing without a main element fails', () => {
    expect(run(landingChecks, page('', '<div>x</div>')).some((i) => i.includes('no <main>'))).toBe(true);
  });
});

describe('searchUrlIssues', () => {
  test('a result stored as /docs/... passes, since the search UI adds the base', () => {
    expect(searchUrlIssues('/docs/progressive-blur-view/')).toEqual([]);
  });

  test('a relative result or one that already has the base fails', () => {
    expect(searchUrlIssues('docs/progressive-blur-view/')).not.toEqual([]);
    expect(searchUrlIssues('/react-native-blur/docs/progressive-blur-view/')).not.toEqual([]);
  });
});
