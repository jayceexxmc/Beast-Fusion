import assert from "node:assert/strict";
import test from "node:test";
import { buildTrophyWarsUpgradePrompt } from "./trophy-wars-upgrade-art";

test("upgrade prompt keeps the original trophy recognizable and adds the player's direction", () => {
  const prompt = buildTrophyWarsUpgradePrompt("Forest Guardian", "Add bright crystal leaves and a silver ring.");
  assert.match(prompt, /Forest Guardian/);
  assert.match(prompt, /bright crystal leaves and a silver ring/);
  assert.match(prompt, /one complete trophy, centered and fully visible/);
});

test("upgrade prompt strips control characters and rejects short directions", () => {
  const prompt = buildTrophyWarsUpgradePrompt("Moon Owl", "Add glowing wings\nand a carved moon.");
  assert.doesNotMatch(prompt, /[\u0000-\u001f\u007f]/);
  assert.throws(() => buildTrophyWarsUpgradePrompt("Moon Owl", "glow"), /clear direction/);
});
