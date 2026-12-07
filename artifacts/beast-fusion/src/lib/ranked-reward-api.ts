import { requireDb } from './beast-db';
import { catalogMemoryRpc } from './catalog-memory-api';
import { uncertainEconomyOutcome } from './economy-errors';

const pending = new Map<string, Record<string, unknown>>();
/** A lost HTTP response must resume the ORIGINAL ranked reward request, even
 * if refreshed stock has changed the quantity control in the meantime. */
export async function rankedRewardRpc(action: string, payload: Record<string, unknown>) {
  const { data: session } = await requireDb().auth.getSession();
  const user = session.session?.user.id;
  if (!user) throw new Error('Sign in before opening your reward.');
  const key = `bf:ranked-reward:${user}:${action}`;
  let saved = pending.get(key);
  if (!saved) {
    try {
      const text = sessionStorage.getItem(key);
      if (text) {
        const value = JSON.parse(text) as Record<string, unknown>;
        if (typeof value.request_id === 'string') saved = value;
      }
    } catch { /* The in-memory request still protects retries without storage. */ }
  }
  saved ??= { ...payload, request_id: crypto.randomUUID() };
  pending.set(key, saved);
  try { sessionStorage.setItem(key, JSON.stringify(saved)); } catch { /* Storage unavailable. */ }
  const result = await catalogMemoryRpc('bf_ranked_action', { p_action: action, p_payload: saved });
  if ((!result.error || !uncertainEconomyOutcome(result.error)) && pending.get(key) === saved) {
    pending.delete(key);
    try { sessionStorage.removeItem(key); } catch { /* Storage unavailable. */ }
  }
  return result;
}
