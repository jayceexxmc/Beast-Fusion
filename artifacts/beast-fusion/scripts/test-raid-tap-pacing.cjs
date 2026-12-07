const assert = require('node:assert/strict');
const { RAID_TAP_BATCH_MAX, isRaidTapRateLimit, raidTapCooldownMs, raidTapRetryMs } = require('../src/lib/raid-tap-pacing.ts');
const message = 'Taps are syncing too quickly. Wait a few seconds and retry the same batch';
assert.equal(isRaidTapRateLimit(message),true);
assert.equal(isRaidTapRateLimit('Network connection lost'),false);
assert(raidTapRetryMs(message,100,0)>=12500);
assert.equal(raidTapRetryMs('Network connection lost',100,0),5000);
assert.equal(raidTapRetryMs('The 28,800-tap hourly limit is reached',100,3599000),2000);
// A large queue drains without outrunning a full server token bucket.
let pending=612,clock=0,tokens=100,tokenAt=0,accepted=0;
while(pending){
 const count=Math.min(RAID_TAP_BATCH_MAX,pending);
 tokens=Math.min(100,tokens+(clock-tokenAt)*8/1000);tokenAt=clock;
 assert(tokens>=count,`Batch ${count} outran its allowance at ${clock}ms`);
 tokens-=count;pending-=count;accepted+=count;clock+=raidTapCooldownMs(count);
}
assert.equal(accepted,612);
// Unknown empty allowance recovers after waiting for the whole retry batch.
assert(raidTapRetryMs(message,100,0)*8/1000>=100);
console.log('PASS: full-batch pacing, exact production rate-error classification, 612-tap queue drain, unknown allowance and hourly waits.');
