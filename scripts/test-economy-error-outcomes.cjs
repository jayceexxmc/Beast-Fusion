const assert = require('node:assert/strict');
const path = require('node:path');
const { uncertainEconomyOutcome } = require(path.resolve(process.argv[2]));
const cases = [
  [{ code: '57014', status: 503, message: 'Statement canceled' }, false],
  [{ code: 'UNAVAILABLE', status: 503, message: 'Resume the same opening' }, true],
  [{ code: '08006', message: 'Connection failure after commit' }, true],
  [{ code: 'FETCH_ERROR', message: 'Response interrupted' }, true],
  [{ code: 'P0001', status: 400, message: 'Not enough packs' }, false],
  [{ code: 'RATE_LIMIT', status: 429, message: 'Wait a moment' }, false],
  [{ code: 'PBC03', status: 503, message: 'Temporarily unavailable' }, true],
  [new TypeError('Failed to fetch'), true],
  [new Error('Response incomplete'), true],
];
for (const [error, expected] of cases) assert.equal(uncertainEconomyOutcome(error), expected);
console.log(`PASS: ${cases.length} cancellation, unavailable and unknown-response retry outcomes.`);
