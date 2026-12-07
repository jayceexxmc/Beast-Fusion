const assert = require('node:assert/strict');
const fs = require('node:fs');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

process.env.PORT ||= '3000';
process.env.BASE_PATH ||= '/beast-fusion';

(async () => {
  const { createServer } = await import('vite');
  const vite = await createServer({ configFile: 'vite.config.ts', server: { middlewareMode: true } });
  try {
    const { TrophyAwardReveal } = await vite.ssrLoadModule('/src/components/trophies-ui.tsx');
    const markup = renderToStaticMarkup(React.createElement(TrophyAwardReveal, {
      trophy: { id: 'event-trophy', name: 'Wizard Chinchilla', image_path: 'trophies/wizard-chinchilla.webp' },
      testId: 'panel-rogue-event-trophy-reward',
    }));
    assert.match(markup, /panel-rogue-event-trophy-reward/);
    assert.match(markup, /NEW TROPHY/);
    assert.match(markup, /Wizard Chinchilla/);
    assert.match(markup, /Added to your collection\./);
    assert.match(markup, /class="trophy-result-rays"/);
    assert.match(markup, /class="trophy-result-front-sparkles is-standard"/);
    assert.match(markup, /class="trophy-result-art-stage"/);

    const trophyUi = fs.readFileSync('src/components/trophies-ui.tsx', 'utf8');
    const roguePage = fs.readFileSync('src/pages/complex-roguelite.tsx', 'utf8');
    assert.match(trophyUi, /result && <TrophyAwardReveal/);
    assert.match(roguePage, /function RogueliteTrophyReward[\s\S]*?<TrophyAwardReveal/);
    console.log('PASS: Rogue Run trophy rewards share the Trophy Machine reveal art, rays, and sparkle layers.');
  } finally {
    await vite.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
