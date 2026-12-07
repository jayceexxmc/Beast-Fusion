import assert from "node:assert/strict";
import test from "node:test";
import {
  evaluateModerationBatch,
  hasKnownProfanity,
  normalizeForProfanityCheck,
} from "./profanity-filter";

test("normalizes accents, zero-width characters, confusables, and leetspeak", () => {
  assert.equal(normalizeForProfanityCheck("FÜCＫ"), "fuck");
  assert.equal(normalizeForProfanityCheck("f\u200Buсk"), "fuck");
  assert.equal(normalizeForProfanityCheck("sh1t"), "shit");
  assert.equal(normalizeForProfanityCheck("sh!t"), "shit");
  assert.equal(hasKnownProfanity("fuuuuck"), true);
  assert.equal(hasKnownProfanity("¡Qué mierda!"), true);
  assert.equal(hasKnownProfanity("блядь"), true);
});

test("does not block harmless words that only contain profanity-like substrings", () => {
  assert.equal(hasKnownProfanity("class assignment"), false);
  assert.equal(hasKnownProfanity("cockatoo"), false);
  assert.equal(hasKnownProfanity("Pussy willow"), false);
});

test("skips the model for local matches and preserves result order", async () => {
  const sentToModel: string[] = [];
  const results = await evaluateModerationBatch(
    [
      { kind: "username", text: "clear name" },
      { kind: "pet_nickname", text: "shit" },
      { kind: "fusion_name", text: "second safe name" },
    ],
    async (items) => {
      sentToModel.push(...items.map((item) => item.text));
      return [true, false];
    },
  );
  assert.deepEqual(results, [true, false, false]);
  assert.deepEqual(sentToModel, ["clear name", "second safe name"]);
});

test("fails closed when the language model is unavailable", async () => {
  await assert.rejects(
    evaluateModerationBatch(
      [{ kind: "custom_card_description", text: "safe to a human reader" }],
      async () => { throw new Error("provider unavailable"); },
    ),
    /provider unavailable/,
  );
});
