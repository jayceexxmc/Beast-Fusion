import test from 'node:test';
import assert from 'node:assert/strict';
import { fillOwnListingSellerIds } from './trading-market-avatars';

type TestListing = {
  id: string;
  seller_id: string | null;
  is_mine: boolean;
};

const listing = (overrides: Partial<TestListing> = {}): TestListing => ({
  id: 'listing-1',
  seller_id: null,
  is_mine: true,
  ...overrides,
});

test('fills the viewer ID for their own listing when an action response omits it', () => {
  const [own, other] = fillOwnListingSellerIds([
    listing(),
    listing({ id: 'listing-2', seller_id: 'seller-2', is_mine: false }),
  ], 'viewer-1');

  assert.equal(own.seller_id, 'viewer-1');
  assert.equal(other.seller_id, 'seller-2');
});

test('does not assign the viewer ID to another player’s listing', () => {
  const [other] = fillOwnListingSellerIds([listing({ seller_id: null, is_mine: false })], 'viewer-1');
  assert.equal(other.seller_id, null);
});

