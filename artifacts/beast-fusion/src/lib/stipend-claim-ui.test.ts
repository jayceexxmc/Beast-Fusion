import assert from 'node:assert/strict';
import test from 'node:test';
import { stipendClaimPresentation } from './stipend-claim-ui';

test('a successful claim stays disabled and loses its ready styling while server state catches up', () => {
  const presentation = stipendClaimPresentation(true, false, true);
  assert.equal(presentation.disabled, true);
  assert.equal(presentation.readyStyle, false);
  assert.equal(presentation.buttonLabel, 'Claimed');
  assert.equal(presentation.status, 'Claim recorded · updating cooldown');
});

test('a claim in progress shows progress instead of a second actionable claim', () => {
  const presentation = stipendClaimPresentation(true, true, true);
  assert.equal(presentation.disabled, true);
  assert.equal(presentation.buttonLabel, 'Claiming…');
  assert.equal(presentation.status, 'Claiming your stipend…');
});

test('the claim becomes available again after the cooldown snapshot arrives', () => {
  const presentation = stipendClaimPresentation(true, false, false);
  assert.equal(presentation.disabled, false);
  assert.equal(presentation.readyStyle, true);
  assert.equal(presentation.buttonLabel, 'Claim');
  assert.equal(presentation.status, 'Ready to collect');
});
