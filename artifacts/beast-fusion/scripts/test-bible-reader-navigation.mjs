import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const server = await createServer({
  root,
  configFile: false,
  server: { middlewareMode: true },
  appType: 'custom',
  esbuild: { jsx: 'automatic' },
  cacheDir: '/tmp/beast-fusion-bible-navigation-vite-cache',
  optimizeDeps: { noDiscovery: true, entries: [], include: [] },
});

try {
  const { BibleFullscreen } = await server.ssrLoadModule('/src/components/bible-fullscreen.tsx');
  const render = props => renderToStaticMarkup(createElement(BibleFullscreen, {
    title: 'Genesis 1',
    children: createElement('p', null, 'Bible passage'),
    ...props,
  }));

  const firstChapter = render({ next() {} });
  assert.match(firstChapter, /<button[^>]*disabled=""[^>]*data-testid="button-bible-reader-previous"/);
  assert.match(firstChapter, /data-testid="button-bible-reader-next"/);
  assert.match(firstChapter, />Previous<\/span>/);
  assert.match(firstChapter, />Next<\/span>/);

  const middleChapter = render({ previous() {}, next() {} });
  assert.doesNotMatch(middleChapter, /<button[^>]*disabled=""[^>]*data-testid="button-bible-reader-(?:previous|next)"/);

  const lastChapter = render({ previous() {} });
  assert.match(lastChapter, /<button[^>]*disabled=""[^>]*data-testid="button-bible-reader-next"/);

  const devotional = render({ readingKind: 'devotional', previous() {}, next() {} });
  assert.doesNotMatch(devotional, /button-bible-reader-(?:previous|next)/);
  console.log('PASS Bible reader chapter navigation is visible outside fullscreen, respects chapter boundaries, and stays hidden for devotionals.');
} finally {
  await server.close();
}
