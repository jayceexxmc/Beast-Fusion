import { createHmac, randomUUID } from 'node:crypto';
import { memoryCatalog } from './catalog-memory';
import { catalogRpc, CatalogRpcError } from './catalog-memory-rpc';
import { initializeCatalogOracle } from './catalog-oracle';
import { withCatalogTransaction } from './catalog-sql';

const statements = {
  bf_open_crate_inventory_item: { fields: ['p_request', 'p_crate', 'p_include_state'],
    sql: 'select public.bf_open_crate_inventory_item($1::uuid,$2::text,$3::boolean) value',
    defaults: [null, null, false] },
  bf_ranked_action: { fields: ['p_action', 'p_payload'],
    sql: 'select public.bf_ranked_action($1::text,$2::jsonb) value', defaults: [null, {}] },
  bf_level_rewards_collect: { fields: ['p_summary'],
    sql: 'select public.bf_level_rewards_collect($1::boolean) value', defaults: [false] },
  bf_minigame_win_card_claim: { fields: ['p_game', 'p_source_id'],
    sql: 'select public.bf_minigame_win_card_claim($1::text,$2::uuid) value', defaults: [null, null] },
  bf_care_claim_levels: { fields: ['p_action', 'p_payload'],
    sql: 'select public.bf_care_claim_levels($1::text,$2::jsonb) value', defaults: [null, {}] },
  bf_care_action: { fields: ['p_action', 'p_payload'],
    sql: 'select public.bf_care_action($1::text,$2::jsonb) value', defaults: [null, {}] },
  bf_buy_fakimal_pack: { fields: ['p_request', 'p_currency', 'p_numerator'],
    sql: 'select public.bf_buy_fakimal_pack($1::uuid,$2::text,$3::integer) value', defaults: [null, null, 7] },
  bf_trophy_buy: { fields: ['p_request_id', 'p_machine_id'],
    sql: 'select public.bf_trophy_buy($1::uuid,$2::uuid) value', defaults: [null, null] },
  bf_trophy_buy_retired: { fields: ['p_request_id', 'p_machine_id', 'p_currency'],
    sql: 'select public.bf_trophy_buy_retired($1::uuid,$2::uuid,$3::text) value', defaults: [null, null, null] },
  bf_trophy_free_roll: { fields: ['p_request_id', 'p_machine_id'],
    sql: 'select public.bf_trophy_free_roll($1::uuid,$2::uuid) value', defaults: [null, null] },
} as const;
type RewardRpc = keyof typeof statements;
export const cachedRewardActions = new Set<RewardRpc>([
  'bf_ranked_action', 'bf_level_rewards_collect', 'bf_minigame_win_card_claim', 'bf_care_claim_levels', 'bf_care_action',
  'bf_buy_fakimal_pack', 'bf_trophy_buy', 'bf_trophy_buy_retired', 'bf_trophy_free_roll',
]);

/** Only fixed, typed canonical entry points are callable. Background names are
 * intentionally absent from the public route's allowlist. */
export async function runCachedReward(
  user: string | null, name: RewardRpc, args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const statement = statements[name];
  if (!statement || Object.keys(args).some(k => !(statement.fields as readonly string[]).includes(k))) {
    throw new CatalogRpcError('P0001', 'Invalid reward request.');
  }
  const payload = args.p_payload as Record<string, unknown> | undefined;
  // The SQL-ranked Mythic+ opener still selects from its live crate candidate
  // query. Its cached oracle plan has no per-pack draw list, so keep this action
  // on that established path instead of returning a false empty-pool error.
  // This live eligibility query can exceed the normal 8-second catalog budget.
  if (name === 'bf_ranked_action' && args.p_action === 'open_mythic_plus') {
    return withCatalogTransaction(async db => {
      await db.query("select set_config('request.jwt.claim.sub',$1,true)", [user ?? '']);
      const result = await db.query(statement.sql, statement.fields.map((field, i) => {
        const value = args[field] === undefined ? statement.defaults[i] : args[field];
        return value !== null && typeof value === 'object' ? JSON.stringify(value) : value;
      }));
      return result.rows[0].value as Record<string, unknown>;
    }, { statementTimeoutMs: 20_000 });
  }
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new CatalogRpcError('UNAVAILABLE', 'The reward service is not configured.');
  const request = args.p_request ?? args.p_request_id ?? payload?.request_id ?? randomUUID();
  const seed = createHmac('sha256', secret).update(`reward:${user}:${name}:${request}`).digest('hex');
  for (let attempt = 0; attempt < 4; attempt++) {
    const prepared = await catalogRpc<{ revision: number; recipient: import('./catalog-pack-picker').RewardRecipient }>(
      'bf_catalog_memory_prepare', { p_user: user });
    const catalog = await memoryCatalog.get(prepared.revision);
    const fakimalAccess = name === 'bf_buy_fakimal_pack'
      ? await catalogRpc<{ claimed_ids: string[] }>('bf_catalog_memory_fakimal_access', { p_user: user })
      : undefined;
    try {
      return await withCatalogTransaction(async db => {
        await db.query("select set_config('request.jwt.claim.sub',$1,true)", [user ?? '']);
        const oracle = await initializeCatalogOracle(db, catalog, seed, prepared.recipient, {
          fakimalClaimedIds: fakimalAccess?.claimed_ids,
          includeFakimals: name === 'bf_buy_fakimal_pack',
          includeTrophies: name.startsWith('bf_trophy_'),
        });
        const result = await oracle.query(statement.sql, statement.fields.map((field, i) => {
          const value = args[field] === undefined ? statement.defaults[i] : args[field];
          return value !== null && typeof value === 'object' ? JSON.stringify(value) : value;
        }));
        return result.rows[0].value as Record<string, unknown>;
      });
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (!['PBC02', 'PBC03', 'PBC12'].includes(code ?? '')) throw error;
      memoryCatalog.invalidate();
    }
  }
  throw new CatalogRpcError('UNAVAILABLE', 'Rewards changed while opening. Resume the same request safely.');
}
