import assert from "node:assert/strict";
import { test } from "node:test";
import { moderatePlayerText } from "./ai-profanity-moderation";

test("temporary profanity-filter pause allows submitted text without calling the classifier", async () => {
  assert.deepEqual(
    await moderatePlayerText([
      { kind: "username", text: "sample" },
      { kind: "prayer_request", text: "sample request" },
    ]),
    [true, true],
  );
});
