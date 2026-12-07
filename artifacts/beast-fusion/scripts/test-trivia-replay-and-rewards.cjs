const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../../..');
const pgPackage = fs.readdirSync(path.join(root, 'node_modules/.pnpm')).find((entry) => entry.startsWith('pg@'));
if (!pgPackage) throw new Error('PostgreSQL client package is unavailable.');
const { Client } = require(path.join(root, 'node_modules/.pnpm', pgPackage, 'node_modules/pg'));

async function main() {
  if (!process.env.SUPABASE_DATABASE_URL) throw new Error('SUPABASE_DATABASE_URL is required.');
  const db = new Client({
    connectionString: process.env.SUPABASE_DATABASE_URL,
    ssl: { ca: fs.readFileSync('/tmp/supabase-ca.crt', 'utf8'), rejectUnauthorized: true },
  });
  try {
    await db.connect();
    const sql = fs.readFileSync(
      path.resolve(__dirname, '../supabase/tests/bible_trivia_replay_and_reward_scaling.sql'),
      'utf8',
    );
    await db.query(sql);
    console.log('PASS Bible Trivia replay, cosmetic reward idempotency, and increasing online/offline quiz payouts.');
  } finally {
    await db.end();
  }
}

main().catch((error) => {
  console.error(error.stack || error);
  process.exitCode = 1;
});
