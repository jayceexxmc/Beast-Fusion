import assert from "node:assert/strict";
import test from "node:test";
import { addComplexCardAppearances, complexArtCandidates, complexArtTarget, visibleComplexCardIds } from "./complex-mode-appearance";

const player = "11111111-1111-4111-8111-111111111111";
const opponent = "22222222-2222-4222-8222-222222222222";
const cardA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const cardB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const cardC = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const cardD = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const cardE = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const cardF = "ffffffff-ffff-4fff-8fff-ffffffffffff";

test("Complex Mode art lookup includes the player's hand and visible match cards only", () => {
  const ids = visibleComplexCardIds(player, {
    self: { hand: [
      { cardId: cardA, ownerId: player, abilityId: "protector" },
      { cardId: cardD, ownerId: player, abilityId: "hidden" },
    ], match_deck: [{ cardId: cardE, ownerId: player, abilityId: "hidden" }] },
    board: [
      { cardId: cardB, ownerId: opponent, abilityId: "hidden", revealed: true },
      { cardId: cardC, ownerId: opponent, abilityId: "hidden", revealed: false },
      { cardId: "hidden", ownerId: opponent, abilityId: "hidden", revealed: false },
    ],
    destroyed: [
      { cardId: cardF, ownerId: player, abilityId: "herd", revealed: false },
      { cardId: cardE, ownerId: opponent, abilityId: "herd", revealed: true },
      { cardId: cardC, ownerId: opponent, abilityId: "hidden", revealed: false },
      { cardId: "hidden", ownerId: opponent, abilityId: "hidden", revealed: false },
    ],
  });
  assert.deepEqual(ids, [cardA, cardB, cardD, cardE, cardF]);
});

test("face-down staged cards do not preload their artwork before reveal", () => {
  const ids = visibleComplexCardIds(player, {
    self: { hand: [] },
    board: [{
      cardId: "hidden",
      ownerId: player,
      abilityId: "hidden",
      revealed: false,
    }],
    resolution_steps: [{
      self_hand: [],
      board: [{
        cardId: "hidden",
        ownerId: player,
        abilityId: "hidden",
        revealed: false,
      }],
    }],
  });
  assert.deepEqual(ids, []);
});

test("Autotomy tokens display the artwork of the first card that created them", async () => {
  const source = {
    instanceId: "autotomy-source",
    cardId: cardA,
    ownerId: player,
    abilityId: "autotomy",
    revealed: true,
  };
  const token = {
    instanceId: "autotomy-token-instance",
    cardId: "autotomy-token",
    ownerId: opponent,
    abilityId: "none",
    revealed: true,
    autotomySourceInstanceId: source.instanceId,
  };
  const projected = await addComplexCardAppearances(player, "match-id", {
    self: { hand: [] },
    board: [source, token],
  }, async <T>() => [{
    card_id: cardA,
    owner_id: player,
    name: "Autotomy Creature",
    category: "Animal",
    rarity: "rare",
    element: "Earth",
    secondary_element: null,
    tertiary_element: null,
    power: 6,
    crop_x: null,
    crop_y: null,
    crop_zoom: null,
    is_golden: false,
    is_monochrome: false,
    is_custom_card: false,
    species: null,
    scientific_name: null,
    art_seed: null,
    variant_id: null,
    variant_label: null,
    cosmetics: {},
    art_path: "shared:animals/autotomy.webp",
    fallback_art_path: null,
  }] as T);

  const cards = projected.board as Array<typeof source & { appearance?: { image_path?: string } }>;
  assert.deepEqual(cards[1]!.appearance, cards[0]!.appearance);
  assert.equal(cards[1]!.appearance?.image_path, "shared:animals/autotomy.webp");
});

test("Complex Mode animal cards use the current catalog name instead of an old snapshot", async () => {
  const staleName = "Bald-faced hornet (actually a yellowjacket)";
  const currentName = "Bald-faced Yellowjacket";
  const botCard = {
    instanceId: "roguelite-bot-card",
    cardId: cardB,
    ownerId: opponent,
    name: staleName,
    category: "Animal",
    abilityId: "sting",
    revealed: true,
  };
  const appearanceRow = {
    card_id: cardB,
    owner_id: player,
    name: currentName,
    category: "Animal",
    rarity: "epic",
    element: "Air",
    secondary_element: null,
    tertiary_element: null,
    power: 4,
    crop_x: null,
    crop_y: null,
    crop_zoom: null,
    is_golden: false,
    is_monochrome: false,
    is_custom_card: false,
    species: currentName,
    scientific_name: "Dolichovespula maculata",
    art_seed: null,
    variant_id: null,
    variant_label: null,
    cosmetics: { border: "jade", sticker: "paw" },
    art_path: null,
    fallback_art_path: null,
  };
  const rogueView = await addComplexCardAppearances(player, "roguelite-current-name-match", {
    ruleset: "roguelite",
    self: { hand: [] },
    board: [botCard],
  }, async <T>() => [appearanceRow] as T);
  const displayedRogueliteCard = rogueView.board[0] as typeof botCard & {
    appearance?: { cosmetics?: Record<string, string> };
  };
  assert.equal(displayedRogueliteCard.name, currentName);
  assert.deepEqual(displayedRogueliteCard.appearance?.cosmetics, appearanceRow.cosmetics);

  const standardView = await addComplexCardAppearances(player, "standard-snapshot-name-match", {
    ruleset: "standard",
    self: { hand: [] },
    board: [botCard],
  }, async <T>() => [appearanceRow] as T);
  assert.equal(standardView.board[0]?.name, currentName);

  const customCardView = await addComplexCardAppearances(player, "custom-card-name-match", {
    ruleset: "standard",
    self: { hand: [] },
    board: [{ ...botCard, category: "Fusion" }],
  }, async <T>() => [appearanceRow] as T);
  assert.equal(customCardView.board[0]?.name, staleName);
});

test("Complex Mode art paths allow shared art and owner-scoped private art only", () => {
  assert.deepEqual(complexArtTarget("shared:catalog/card.webp", player), {
    bucket: "catalog-art",
    path: "catalog/card.webp",
  });
  assert.deepEqual(complexArtTarget(`${player}/card/custom.webp`, player), {
    bucket: "card-art",
    path: `${player}/card/custom.webp`,
  });
  assert.equal(complexArtTarget(`${opponent}/card/private.webp`, player), null);
  assert.equal(complexArtTarget("shared:catalog/../private.webp", player), null);
});

test("Complex Mode falls back to approved catalog art when a card's own art path is unavailable", () => {
  assert.deepEqual(complexArtCandidates([
    `${opponent}/card/private.webp`,
    "shared:animals/otter.webp",
  ], player), [{
    sourcePath: "shared:animals/otter.webp",
    target: { bucket: "catalog-art", path: "animals/otter.webp" },
  }]);
  assert.deepEqual(complexArtCandidates([
    `${player}/card/custom.webp`,
    "shared:animals/otter.webp",
  ], player), [
    {
      sourcePath: `${player}/card/custom.webp`,
      target: { bucket: "card-art", path: `${player}/card/custom.webp` },
    },
    {
      sourcePath: "shared:animals/otter.webp",
      target: { bucket: "catalog-art", path: "animals/otter.webp" },
    },
  ]);
  assert.deepEqual(complexArtCandidates([null, undefined, ""], player), []);
});
