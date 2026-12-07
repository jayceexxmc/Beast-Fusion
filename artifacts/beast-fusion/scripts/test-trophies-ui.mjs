import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const server = await createServer({
  root, configFile: false, server: { middlewareMode: true },
  appType: 'custom', esbuild: { jsx: 'automatic' },
  cacheDir: '/tmp/beast-fusion-trophy-ui-vite-cache',
  optimizeDeps: { noDiscovery: true, entries: [], include: [] },
});
try {
  const { TrophyPrizeGrid, TrophyMachinePanel, TrophyCollectionPanel, TrophyProfileShowcase, TrophyTradePicker,
    TROPHY_PRIZE_PAGE_SIZE, sortTrophiesNewestFirst, getTrophyPrizePageItems } =
    await server.ssrLoadModule('/src/components/trophies-ui.tsx');
  const trophy = { id: 'frog', name: 'Test Frog', image_path: 'catalog/frog.png', image_url: 'https://example.test/frog.png', active: true, created_at: '' };
  const unowned = { ...trophy, id: 'bear', name: 'Test Bear' };
  const owned = { ...trophy, quantity: 5, invaluable_quantity: 1, monochrome_quantity: 1 };
  const specialOnly = { ...trophy, id: 'fox', name: 'Test Fox', created_at: '2026-01-02T00:00:00Z' };
  const retired = { ...trophy, id: 'retired', active: false };
  const privateTrophy = { ...trophy, id: 'private', is_public: false };
  const render = (Component, props) => renderToStaticMarkup(createElement(Component, props));
  const grid = render(TrophyPrizeGrid, { trophies: [trophy, unowned], owned: [owned] });
  assert.match(grid, /5 copies owned/);
  assert.match(grid, /Standard · 3 owned/);
  assert.match(grid, /Invaluable · 1 owned/);
  assert.match(grid, /Monochrome · 1 owned/);
  assert.match(grid, /trophy-available-card is-unowned[^>]*data-testid="card-available-trophy-bear"/);
  assert.match(grid, /0 copies owned · Unowned/);
  assert.match(grid, /trophy-art-frog-invaluable/);
  assert.match(grid, /trophy-invaluable-finish/);
  assert.match(grid, /trophy-art-frog-monochrome/);
  assert.match(grid, /trophy-monochrome-finish/);
  assert.match(grid, /--trophy-image:/);
  const datedTrophies = Array.from({ length: 19 }, (_, index) => ({
    ...trophy,
    id: `trophy-${index}`,
    name: `Trophy ${index}`,
    created_at: new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
  }));
  const newestFirst = sortTrophiesNewestFirst(datedTrophies);
  assert.equal(TROPHY_PRIZE_PAGE_SIZE, 9);
  assert.equal(newestFirst[0].id, 'trophy-18');
  assert.equal(newestFirst.at(-1).id, 'trophy-0');
  const firstPrizePage = getTrophyPrizePageItems(newestFirst, 0);
  assert.equal(firstPrizePage.items.length, 9);
  assert.equal(firstPrizePage.pageCount, 3);
  assert.equal(firstPrizePage.items[0].id, 'trophy-18');
  const lastPrizePage = getTrophyPrizePageItems(newestFirst, 2);
  assert.equal(lastPrizePage.items.length, 1);
  assert.equal(lastPrizePage.items[0].id, 'trophy-0');
  assert.equal(getTrophyPrizePageItems(newestFirst, 99).page, 2);
  const props = {
    balance: 10000, machine: null, machines: [], fallbackMachineImage: '', now: Date.parse('2026-01-01T00:00:00Z'),
    onSelectMachine() {}, busy: false, error: '', result: null,
    catalog: [trophy, specialOnly, retired, privateTrophy],
    owned: [
      owned,
      { ...specialOnly, quantity: 2, invaluable_quantity: 1, monochrome_quantity: 1 },
      { ...retired, quantity: 1 },
      { ...privateTrophy, quantity: 1 },
    ],
    catalogLoading: false, catalogError: false,
    spotlight: { status: 'available', active_count: 2, trophy },
    spotlightEnabled: true, spotlightLoading: false, spotlightReady: true, spotlightBusy: false,
    spotlightError: '', onToggleSpotlight() {}, onRoll() {}, onFreeRoll() {}, onDismiss() {},
  };
  const machine = render(TrophyMachinePanel, props);
  assert.match(machine, /Turn off spotlight/);
  assert.match(machine, /33% chance on each roll/);
  assert.match(machine, /Standard trophies collected/);
  assert.match(machine, /1 \/ 2/);
  assert.match(machine, /Each available trophy counts once; Invaluable and Monochrome versions don’t count/);
  const off = render(TrophyMachinePanel, { ...props, spotlightEnabled: false });
  assert.match(off, /Turn on spotlight/);
  assert.match(off, /all active trophies have equal odds/);
  const pending = render(TrophyMachinePanel, { ...props, spotlightReady: false });
  assert.match(pending, /disabled=""[^>]*data-testid="button-toggle-trophy-spotlight"/);
  const readyMachine = {
    id: 'machine-a', name: 'Test Machine', roll_cost: 2000, image_path: null,
    active: true, sort_order: 0, created_at: '', free_spin_ready_at: null,
  };
  const freeReady = render(TrophyMachinePanel, { ...props, machine: readyMachine, machines: [readyMachine] });
  assert.match(freeReady, /Free spin ready/);
  assert.match(freeReady, /Each Trophy Machine gives you one free spin every 12 hours/);
  assert.match(freeReady, /data-testid="button-trophy-free-roll"/);
  const cooling = render(TrophyMachinePanel, {
    ...props,
    now: Date.parse('2026-01-01T11:30:00Z'),
    machine: { ...readyMachine, free_spin_ready_at: '2026-01-01T12:00:00Z' },
    machines: [readyMachine],
  });
  assert.match(cooling, /Free spin in 30m 00s/);
  assert.match(cooling, /disabled=""[^>]*data-testid="button-trophy-free-roll"/);
  const reveal = render(TrophyMachinePanel, { ...props, result: { trophy, duplicate: true, quantity: 4, monochrome: true, monochrome_quantity: 1, invaluable_quantity: 1, coins_remaining: 0, already_applied: false } });
  assert.match(reveal, /You now own 1 Monochrome copy/);
  assert.match(reveal, /DUPLICATE · MONOCHROME/);
  assert.match(reveal, /trophy-art-frog-monochrome/);
  const freeReveal = render(TrophyMachinePanel, { ...props, result: { trophy, duplicate: false, quantity: 1, free_spin: true, coins_remaining: 10000, already_applied: false } });
  assert.match(freeReveal, /FREE SPIN · NEW TROPHY/);
  assert.match(freeReveal, /Free spin · no coins spent/);
  const collection = render(TrophyCollectionPanel, { trophies: [owned], favoriteIds: [], loading: false, busy: false, onToggleFavorite() {} });
  assert.match(collection, /1 Invaluable/);
  assert.match(collection, /1 Monochrome/);
  const profile = render(TrophyProfileShowcase, { trophies: [{ ...trophy, invaluable: true }] });
  assert.match(profile, /trophy-art-frog-invaluable/);
  const trade = render(TrophyTradePicker, { trophies: [owned], selected: [{ id: trophy.id, quantity: 2, invaluable_quantity: 1 }], onChange() {} });
  assert.match(trade, /3 available/);
  assert.match(trade, /1 available/);
  assert.match(trade, /Invaluable Test Frog/);
  assert.match(trade, /Monochrome Test Frog/);
  console.log('PASS: trophy ownership counts, red unowned markers, rarity previews/reveal, newest-first prize ordering, nine-item paging, spotlight, Collection, profile and trade forms.');
} finally {
  await server.close();
}
