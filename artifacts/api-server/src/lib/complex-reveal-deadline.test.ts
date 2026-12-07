import assert from "node:assert/strict";
import test from "node:test";
import { isRevealDeadlineExpired } from "./complex-reveal-deadline";

test("expired finite reveal deadlines can be processed", () => {
  assert.equal(isRevealDeadlineExpired("2026-11-25T09:00:00.000Z", Date.parse("2026-11-25T09:01:00.000Z")), true);
});

test("future reveal deadlines stay open", () => {
  assert.equal(isRevealDeadlineExpired("2026-11-25T09:02:00.000Z", Date.parse("2026-11-25T09:01:00.000Z")), false);
});

test("Roguelite's untimed infinity deadline stays open", () => {
  assert.equal(isRevealDeadlineExpired("infinity", Date.parse("2026-11-25T09:01:00.000Z")), false);
});

test("missing or invalid reveal deadlines are not treated as expired", () => {
  assert.equal(isRevealDeadlineExpired(null, Date.parse("2026-11-25T09:01:00.000Z")), false);
  assert.equal(isRevealDeadlineExpired("not-a-date", Date.parse("2026-11-25T09:01:00.000Z")), false);
});
