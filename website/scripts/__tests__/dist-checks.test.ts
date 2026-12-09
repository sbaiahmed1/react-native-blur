import { describe, expect, test } from 'vitest';

import { docsChecks, landingChecks, llmsIssues, markdownIssues, pageChecks, run, searchUrlIssues } from '../dist-checks.mjs';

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

describe('files for AI agents', () => {
  const site = 'https://sbaiahmed1.github.io/react-native-blur';

  test('llms.txt links every page, and only files that exist', () => {
    const text = `- [A](${site}/docs/a.md): x\n- [Old](${site}/docs/old.md): y\n- [Code](https://github.com/x)`;
    expect(llmsIssues(text, ['a', 'b'], (path) => path === 'docs/a.md')).toEqual([
      'no link to docs/b.md',
      `broken link ${site}/docs/old.md`,
    ]);
  });

  test('a Markdown copy links llms.txt first and has no JSX, import or relative link', () => {
    const bad = "# A\n\nimport B from 'b';\n\n<PropsTable rows={rows} />\n\n[x](/react-native-blur/docs/b)";
    expect(markdownIssues(bad)).toHaveLength(4);
  });

  test('JSX in code is fine in a Markdown copy', () => {
    const good = `> [llms.txt](${site}/llms.txt)\n\nUse \`<View>\`.\n\n\`\`\`tsx\nimport A from 'a';\n<A />\n\`\`\`\n`;
    expect(markdownIssues(good)).toEqual([]);
  });

  test.each(['```', '~~~', '    ```'])('code after a %s fence is fine in a Markdown copy', (fence) => {
    const good = `> [llms.txt](${site}/llms.txt)\n\n${fence}tsx\nimport A from 'a';\n<A />\n${fence}\n`;
    expect(markdownIssues(good)).toEqual([]);
  });

  test('a docs page needs the button that copies its own Markdown', () => {
    const issues = (button: string) => run(docsChecks, docs(button), 'blur-view').filter((i) => i.includes('Copy page'));
    expect(issues('<button data-copy-page="/react-native-blur/docs/blur-view.md">Copy page</button>')).toEqual([]);
    expect(issues('<button data-copy-page="/react-native-blur/docs/other.md">Copy page</button>')).toHaveLength(1);
  });
});

test('a page without a full address for its social image is a problem', () => {
  const issues = (content: string) =>
    run(pageChecks, page(`<meta property="og:image" content="${content}"><meta name="twitter:image" content="${content}">`, '')).filter((i) =>
      i.includes(':image')
    );
  expect(issues('https://sbaiahmed1.github.io/react-native-blur/og.png')).toEqual([]);
  expect(issues('/react-native-blur/og.png')).toHaveLength(2);
});
