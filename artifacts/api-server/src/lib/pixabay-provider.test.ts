import assert from "node:assert/strict";
import test from "node:test";
import { pixabayProviderFailure } from "./pixabay-provider";

test("invalid Pixabay credentials produce a clear admin error", () => {
  const failure = pixabayProviderFailure(400, "[ERROR 400] Invalid or missing API key.");
  assert.equal(failure.code, "invalid_key");
  assert.equal(failure.status, 503);
  assert.match(failure.message, /Update PIXABAY_API_KEY/);
});

test("rate limits retain their retryable status", () => {
  assert.equal(pixabayProviderFailure(429, "rate limit").status, 429);
});

test("provider response details never leak into an error message", () => {
  const privateDetail = "never-show-this-test-key";
  const failure = pixabayProviderFailure(400, `Invalid API key: ${privateDetail}`);
  assert.equal(failure.code, "invalid_key");
  assert.ok(!JSON.stringify(failure).includes(privateDetail));
  assert.equal(pixabayProviderFailure(500, privateDetail).code, "provider_error");
  assert.ok(!JSON.stringify(pixabayProviderFailure(500, privateDetail)).includes(privateDetail));
});
