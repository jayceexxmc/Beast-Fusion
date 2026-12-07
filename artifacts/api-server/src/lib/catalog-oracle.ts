import type { CatalogSqlClient } from './catalog-sql';
import type { MemoryCatalog } from './catalog-memory';
import type { RewardRecipient } from './catalog-pack-picker';
import { buildCatalogOraclePlan } from './catalog-special-picker';

/** All trusted reward choices are computed from the server's memory snapshot
 * before canonical SQL settlement begins. SQL performs indexed validation and
 * commits the normal receipt/economy transaction once, without rollback loops. */
export async function initializeCatalogOracle(
  db: CatalogSqlClient, catalog: MemoryCatalog, seed: string, recipient: RewardRecipient,
  context: { fakimalClaimedIds?: readonly string[]; includeFakimals?: boolean; includeTrophies?: boolean } = {},
): Promise<CatalogSqlClient> {
  const plan = buildCatalogOraclePlan(catalog, recipient, seed, context);
  await db.query('select public.bf_catalog_oracle_begin($1,$2,$3::jsonb)', [
    catalog.revision, seed, JSON.stringify(plan),
  ]);
  return db;
}
