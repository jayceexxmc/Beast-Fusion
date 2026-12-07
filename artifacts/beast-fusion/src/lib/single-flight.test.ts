import assert from 'node:assert/strict';
import test from 'node:test';
import { singleFlightByKey } from './single-flight';

test('concurrent calls for the same key share one operation', async () => {
  const flights = new Map<string, Promise<number>>();
  let calls = 0;
  let finish!: (value: number) => void;
  const work = () => {
    calls += 1;
    return new Promise<number>((resolve) => { finish = resolve; });
  };

  const first = singleFlightByKey(flights, 'player', work);
  const second = singleFlightByKey(flights, 'player', work);
  assert.equal(first, second);
  await Promise.resolve();
  assert.equal(calls, 1);

  finish(1);
  assert.equal(await first, 1);
  await Promise.resolve();
  assert.equal(flights.has('player'), false);
});

test('different keys can run independently and failures can be retried', async () => {
  const flights = new Map<string, Promise<number>>();
  let calls = 0;
  const work = async () => {
    calls += 1;
    if (calls === 1) throw new Error('temporary failure');
    return calls;
  };

  const first = singleFlightByKey(flights, 'first', work);
  const other = singleFlightByKey(flights, 'second', async () => 20);
  await assert.rejects(first, /temporary failure/);
  assert.equal(await other, 20);
  assert.equal(await singleFlightByKey(flights, 'first', work), 2);
});
