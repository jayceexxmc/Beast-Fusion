import assert from "node:assert/strict";
import { test } from "node:test";
import { createECDH } from "node:crypto";
import { deriveVapidKeys } from "./web-push-service";

test("VAPID keys are stable and produce a valid P-256 public key", () => {
  const first = deriveVapidKeys("a-long-session-secret-for-testing");
  const second = deriveVapidKeys("a-long-session-secret-for-testing");
  assert.deepEqual(first, second);
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(Buffer.from(first.privateKey, "base64url"));
  assert.deepEqual(ecdh.getPublicKey(undefined, "uncompressed"), Buffer.from(first.publicKey, "base64url"));
});

test("VAPID keys are domain separated by the server secret", () => {
  assert.notEqual(
    deriveVapidKeys("first-session-secret").publicKey,
    deriveVapidKeys("second-session-secret").publicKey,
  );
});
