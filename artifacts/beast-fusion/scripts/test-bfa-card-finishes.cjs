const assert = require('node:assert/strict');
const fs = require('node:fs');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

(async () => {
  const { createServer } = await import('vite');
  const vite = await createServer({
    configFile: 'vite.config.ts',
    server: { middlewareMode: true },
  });
  try {
    const { BfaGradeSeal } = await vite.ssrLoadModule('/src/components/bfa-grade-seal.tsx');
    const markup = renderToStaticMarkup(React.createElement(React.Fragment, null,
      React.createElement(BfaGradeSeal, {
        card: { id: 'golden-card', name: 'Golden Test', element: 'earth', category: 'Animal', is_golden: true },
        grade: 8,
        testId: 'golden-grade-fixture',
      }),
      React.createElement(BfaGradeSeal, {
        card: { id: 'monochrome-card', name: 'Monochrome Test', element: 'earth', category: 'Animal', is_monochrome: true },
        grade: 8,
        testId: 'monochrome-grade-fixture',
      }),
    ));
    assert.match(markup, /class="[^"]*bfa-grade-seal[^"]*is-golden[^"]*"[^>]*data-finish="golden"/);
    assert.match(markup, /class="[^"]*bfa-grade-seal[^"]*is-monochrome[^"]*"[^>]*data-finish="monochrome"/);
    const css = fs.readFileSync('src/components/bfa-grade-seal.css', 'utf8');
    assert.match(css, /\.bfa-grade-seal\.is-golden[^}]*filter:\s*grayscale\(1\) sepia\(1\)/s);
    assert.match(css, /\.bfa-grade-seal\.is-monochrome[^}]*filter:\s*grayscale\(1\) contrast\(1\.18\)/s);
    console.log('PASS: graded card seals preserve Golden and Monochrome art filters.');
  } finally {
    await vite.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
