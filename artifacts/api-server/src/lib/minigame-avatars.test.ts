import test from "node:test";
import assert from "node:assert/strict";
import { isMiniAvatarPath } from "./minigame-avatars";
const uid = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const file = "11111111-2222-3333-4444-555555555555";
test("only the authenticated room participant's avatar namespace can be signed", () => {
  for (const ext of ["png", "jpg", "jpeg", "webp"]) assert(isMiniAvatarPath(`${uid}/avatars/${file}.${ext}`, uid));
  for (const path of [
    `${uid}/cards/${file}.png`, `${uid}/avatars/../cards/${file}.png`,
    `${uid}/avatars/%2e%2e/${file}.png`, `${uid}/avatars/${file}.svg`,
    `00000000-bbbb-cccc-dddd-eeeeeeeeeeee/avatars/${file}.png`,
    `https://example.com/${uid}/avatars/${file}.png`, `${uid}/avatars/${file}.png?token=bad`,
  ]) assert.equal(isMiniAvatarPath(path, uid), false);
  assert.equal(isMiniAvatarPath(`${uid}/avatars/${file}.png`, null), false);
  assert.equal(isMiniAvatarPath(null, uid), false);
  assert.equal(isMiniAvatarPath(`${uid}/avatars/${file}.png`, ".*"), false);
});
