import assert from 'node:assert/strict';
import test from 'node:test';
import { decathlonExpiryRefreshKey, decathlonRacerProgress } from './care-decathlon-progress';

const event = {
  id: 'decathlon-event',
  status: 'running' as const,
  starts_at: '2026-01-01T00:00:00.000Z',
  ends_at: '2026-01-01T01:00:00.000Z',
};

function racer(place: number | null, progress_pct = 0) {
  return { place, progress_pct };
}

test('racers start at the line and finish when the countdown ends', () => {
  const start = Date.parse(event.starts_at);
  const finish = Date.parse(event.ends_at);
  assert.equal(decathlonRacerProgress(event, racer(1), 0, 10, start), 0);
  assert.equal(decathlonRacerProgress(event, racer(1), 0, 10, finish), 100);
  assert.equal(decathlonRacerProgress(event, racer(10), 9, 10, finish), 100);
});

test('expired running events request a refresh once the server clock reaches the finish', () => {
  const finish = Date.parse(event.ends_at);
  assert.equal(decathlonExpiryRefreshKey(event, finish - 1), null);
  assert.equal(decathlonExpiryRefreshKey(event, finish), 'decathlon-event:2026-01-01T01:00:00.000Z');
  assert.equal(
    decathlonExpiryRefreshKey({ ...event, status: 'finished' }, finish),
    null,
  );
  assert.equal(
    decathlonExpiryRefreshKey({ ...event, ends_at: 'invalid-date' }, finish),
    null,
  );
});

test('live racer positions advance with time and stay ordered by placement', () => {
  const halfway = Date.parse('2026-01-01T00:30:00.000Z');
  const leader = decathlonRacerProgress(event, racer(1), 0, 10, halfway);
  const last = decathlonRacerProgress(event, racer(10), 9, 10, halfway);
  assert.equal(leader, 54);
  assert.equal(last, 46);
  assert.ok(leader > last);
});

test('the field average stays aligned with elapsed race time', () => {
  const now = Date.parse('2026-01-01T00:15:00.000Z');
  const positions = Array.from({ length: 10 }, (_, index) =>
    decathlonRacerProgress(event, racer(index + 1), index, 10, now));
  const average = positions.reduce((sum, progress) => sum + progress, 0) / positions.length;
  assert.ok(Math.abs(average - 25) < 0.0001);
});

test('finished events keep their server-awarded placement progress', () => {
  assert.equal(decathlonRacerProgress({ ...event, status: 'finished' }, racer(2, 99), 1, 10, Date.now()), 99);
});
