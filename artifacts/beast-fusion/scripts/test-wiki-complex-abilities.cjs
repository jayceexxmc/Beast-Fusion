const assert = require('node:assert/strict');

process.env.PORT ||= '3000';
process.env.BASE_PATH ||= '/beast-fusion';

(async () => {
  const { createServer } = await import('vite');
  const vite = await createServer({ configFile: 'vite.config.ts', server: { middlewareMode: true } });
  try {
    const { WIKI_ENTRIES } = await vite.ssrLoadModule('/src/lib/wiki-guide.ts');
    const { COMPLEX_ABILITIES, FAKIMAL_ABILITIES } = await vite.ssrLoadModule('/src/lib/complex-mode/rules.ts');
    const entry = WIKI_ENTRIES.find((item) => item.id === 'complex-mode');
    const section = entry?.sections?.find((item) => item.title.startsWith('Complex Mode abilities'));
    const expected = COMPLEX_ABILITIES
      .filter((ability) => !ability.fakimalOnly)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
      .map((ability) => `${ability.name} — ${ability.description}`);

    assert.ok(section, 'Complex Mode Wiki entry has an ability section.');
    assert.equal(section.items.length, expected.length);
    assert.deepEqual(section.items, expected);
    for (const ability of FAKIMAL_ABILITIES) {
      assert.ok(!section.items.some((item) => item.startsWith(`${ability.name} —`)), `${ability.name} stays out of the regular ability list.`);
    }
    console.log(`PASS: Wiki lists all ${expected.length} non-Fakimal Complex Mode abilities and excludes Fakimal-only abilities.`);
  } finally {
    await vite.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
