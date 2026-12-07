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
    const { SpecimenCard } = await vite.ssrLoadModule('/src/components/specimen-card.tsx');
    const card = (id, finish) => React.createElement(SpecimenCard, {
      item: {
        id,
        name: `${finish} Minigame Reward`,
        element: 'air',
        rarity: 'rare',
        power: 8,
        category: 'Animal',
        ...(finish === 'Golden' ? { is_golden: true } : { is_monochrome: true }),
      },
      imageUrl: 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E',
      artworkPreloaded: true,
      showFinishStamp: true,
      showMythicSweep: false,
      status: 'Added to your collection',
      testId: `card-${id}`,
    });
    const markup = renderToStaticMarkup(React.createElement(React.Fragment, null,
      card('golden', 'Golden'),
      card('monochrome', 'Monochrome'),
    ));
    assert.match(markup, /class="specimen[^"]*is-golden/);
    assert.match(markup, /class="specimen-finish-stamp specimen-finish-stamp-golden"/);
    assert.match(markup, /filter:grayscale\(1\) sepia\(1\)/);
    assert.match(markup, /class="specimen[^"]*is-monochrome/);
    assert.match(markup, /class="specimen-finish-stamp specimen-finish-stamp-monochrome"/);
    assert.match(markup, /filter:grayscale\(1\) contrast\(1\.18\)/);

    const rewardComponent = fs.readFileSync('src/components/minigame-win-card-reward.tsx', 'utf8');
    assert.match(rewardComponent, /import \{ SpecimenCard \}/);
    assert.match(rewardComponent, /showFinishStamp/);
    const beastdoku = fs.readFileSync('src/pages/beastdoku.tsx', 'utf8');
    assert.match(beastdoku, /<VariantAwardPreview[\s\S]*?variantId=\{variant\.id\}/);
    console.log('PASS: five-win rewards use full card faces with visible finishes, and Beastdoku shows an owned variant card.');
  } finally {
    await vite.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
