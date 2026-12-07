import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { HumanMatchBonusNote, HumanRewardMultiplierDisclosure } from './human-match-reward';

test('shared notice describes fixed finish amounts and forfeit exclusions', () => {
  const html = renderToStaticMarkup(<HumanMatchBonusNote />);
  assert.match(html, /\+250 coins on a win/);
  assert.match(html, /\+100 on a loss or draw/);
  assert.match(html, /Forfeits earn no finish bonus/);
  assert.doesNotMatch(html, /positive coins and Account XP are 2/);
});

test('new receipts separate fixed coins from XP and weekend multipliers', () => {
  const html = renderToStaticMarkup(<HumanRewardMultiplierDisclosure receipt={{
    human_match_multiplier: 2, weekend_multiplier: 2, human_match_coin_bonus: 250,
  }} />);
  assert.match(html, /Includes \+250 coins/);
  assert.match(html, /Account XP: 4/);
  assert.match(html, /finish bonus is fixed/);
  assert.doesNotMatch(html, /Positive coin and Account XP rewards/);
});

test('losing finishers display only the 100-coin bonus', () => {
  const html = renderToStaticMarkup(<HumanRewardMultiplierDisclosure receipt={{
    human_match_multiplier: 2, weekend_multiplier: 1, human_match_coin_bonus: 100,
  }} />);
  assert.match(html, /\+100 coins/);
  assert.doesNotMatch(html, /\+250/);
});

test('historical receipts retain the previous multiplier explanation', () => {
  const html = renderToStaticMarkup(<HumanRewardMultiplierDisclosure receipt={{
    human_match_multiplier: 2, weekend_multiplier: 2,
  }} />);
  assert.match(html, /Positive coin and Account XP rewards/);
  assert.match(html, /4× combined/);
});

test('unboosted solo receipts do not show a multiplayer disclosure', () => {
  assert.equal(renderToStaticMarkup(<HumanRewardMultiplierDisclosure receipt={{
    human_match_multiplier: 1, weekend_multiplier: 1, human_match_coin_bonus: 0,
  }} />), '');
});
