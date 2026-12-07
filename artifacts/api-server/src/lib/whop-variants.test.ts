import assert from 'node:assert/strict';
import { test } from 'node:test';
import type Whop from '@whop/sdk';
import { retrieveStoreVariant, validStoreVariant, type StoreVariant } from './whop-variants';

const expected = { id: 'plan_existing123', company: 'biz_store', product: 'prod_store', price_cents: 500 };
const variant: StoreVariant = {
  id: expected.id, account: { id: expected.company }, product: { id: expected.product },
  plan_type: 'one_time', currency: 'usd', initial_price: 5, visibility: 'hidden',
};

test('looks up existing plan IDs through the successor variant resource only', async () => {
  const paths: string[] = [];
  const client = { get: async (path: string, options: { headers: object }) => {
    paths.push(path);
    assert.deepEqual(options.headers, { 'Api-Version-Date': '2026-10-15-1' });
    return variant;
  } } as unknown as Pick<Whop, 'get'>;
  assert.deepEqual(await retrieveStoreVariant(client, expected.id), variant);
  assert.deepEqual(paths, ['/variants/plan_existing123']);
  assert.throws(() => retrieveStoreVariant(client, 'plan_x/../../payments'), /Invalid Whop variant ID/);
  assert.equal(paths.length, 1);
});

test('accepts current active variant visibility modes and dollar-denominated prices', () => {
  for (const visibility of ['hidden', 'visible', 'quick_link']) {
    assert.equal(validStoreVariant({ ...variant, visibility }, expected), true);
  }
  assert.equal(validStoreVariant({ ...variant, account: undefined, company: { id: expected.company } }, expected), true);
  assert.equal(validStoreVariant({ ...variant, initial_price: .8 }, { ...expected, price_cents: 80 }), true);
});

test('rejects mismatched, malformed, archived and recurring offers before checkout', () => {
  for (const invalid of [
    null, undefined, {}, [],
    { ...variant, id: 'plan_someoneelse' },
    { ...variant, account: { id: 'biz_someoneelse' } },
    { ...variant, account: null },
    { ...variant, company: { id: 'biz_someoneelse' } },
    { ...variant, company: { id: 'biz_someoneelse' }, account: { id: expected.company } },
    { ...variant, product: { id: 'prod_someoneelse' } },
    { ...variant, product: null },
    { ...variant, plan_type: 'renewal' },
    { ...variant, currency: 'eur' },
    { ...variant, initial_price: 4.99 },
    { ...variant, initial_price: '5' },
    { ...variant, initial_price: NaN },
    { ...variant, initial_price: Infinity },
    { ...variant, visibility: 'archived' },
    { ...variant, visibility: undefined },
  ]) assert.equal(validStoreVariant(invalid, expected), false);
});

test('propagates provider failures for existing retry/error handling without a legacy fallback', async () => {
  for (const status of [404, 429, 503]) {
    const error = Object.assign(new Error('Provider failed'), { status });
    let calls = 0;
    const client = { get: async () => { calls++; throw error; } } as unknown as Pick<Whop, 'get'>;
    await assert.rejects(retrieveStoreVariant(client, expected.id), value => value === error);
    assert.equal(calls, 1);
  }
});
