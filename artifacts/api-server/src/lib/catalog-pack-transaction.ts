import type { CatalogSqlClient } from './catalog-sql';
import type { MemoryCatalog } from './catalog-memory';
import { chooseMemoryPackCard, type PackDrawIntent, type RewardRecipient } from './catalog-pack-picker';
import { CatalogRpcError } from './catalog-memory-rpc';

export type PreparedCatalogRecipient = { revision: number; signature: string; recipient: RewardRecipient };
type PackTransaction = {
  user: string; request: string; key: string; catalog: MemoryCatalog;
  prepared: PreparedCatalogRecipient; offer: Record<string, unknown>; seed: string;
};

/** Called inside one pinned SQL transaction. No intermediate cards, XP, stock
 * changes or callbacks become visible unless the final receipt commits. */
export async function executeMemoryPackTransaction(db: CatalogSqlClient, input: PackTransaction) {
  const { user, request, key, catalog, prepared, offer, seed } = input;
  await db.query("select pg_advisory_xact_lock(hashtextextended('economy:'||$1,0))", [user]);
  await db.query("select set_config('request.jwt.claim.sub',$1,true)", [user]);
  await db.query('savepoint catalog_preflight');
  let intent: PackDrawIntent;
  try {
    const existing = await db.query(`select public.bf_catalog_memory_open(
      $1,$2,$3,$4,$5,$6::jsonb,'[]'::jsonb,$7) value`,
    [user, request, key, catalog.revision, prepared.signature, JSON.stringify(offer), seed]);
    // Previously saved/prepared openings and request replays finish without new draws.
    return existing.rows[0].value as Record<string, unknown>;
  } catch (error) {
    await db.query('rollback to savepoint catalog_preflight');
    const failure = error as { code?: string; detail?: string };
    if (failure.code !== 'PBC01') throw error;
    intent = JSON.parse(failure.detail ?? '') as PackDrawIntent;
  }
  await db.query(`select public.bf_catalog_memory_begin_mint($1,$2,$3,$4::jsonb,$5,$6::jsonb)`,
    [user, request, key, JSON.stringify(offer), seed, JSON.stringify(intent)]);
  const count = Number(offer.card_count);
  for (let index = 1; index <= count; index++) {
    if (intent.key !== key || !Array.isArray(intent.recipient?.owned)) {
      throw new CatalogRpcError('UNAVAILABLE', 'Invalid catalog draw context.');
    }
    const choice = chooseMemoryPackCard(catalog, intent);
    const minted = await db.query('select public.bf_catalog_memory_mint($1,$2::jsonb) value',
      [index, JSON.stringify(choice)]);
    intent = minted.rows[0].value.next_intent as PackDrawIntent;
  }
  const committed = await db.query('select public.bf_catalog_memory_commit($1) value', [catalog.revision]);
  return committed.rows[0].value as Record<string, unknown>;
}
