import { requireDb } from './beast-db';
import { catalogActionFallbackMessage } from './catalog-action-errors';

type CatalogError = { message: string; code: string; status?: number };
type CatalogActionBody = { data?: unknown; error?: string; code?: string };

async function sendCatalogAction(token: string, rpc: string, args: Record<string, unknown>) {
  const response = await fetch('/api/beast/catalog/action', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ rpc, args }),
    signal: AbortSignal.timeout(30_000),
  });
  const body = await response.json().catch(() => ({})) as CatalogActionBody;
  return { response, body };
}

/** Preserve the RPC envelope so the existing exactly-once opening/retry flow
 * keeps using its original per-pack request IDs. Choices never come from clients. */
export async function catalogMemoryRpc(
  rpc: string, args: Record<string, unknown>,
): Promise<{ data: unknown; error: CatalogError | null }> {
  try {
    const db = requireDb();
    const session = await db.auth.getSession();
    if (session.error) throw session.error;
    const token = session.data.session?.access_token;
    if (!token) return { data: null, error: { code: 'AUTH_REQUIRED', message: 'Sign in before continuing.' } };
    let { response, body } = await sendCatalogAction(token, rpc, args);
    if (!response.ok && response.status === 401 && body.code === 'AUTH_REQUIRED') {
      // A restored tab can retain an expired access token even while its
      // refresh token is still valid. Renew only this session and retry once;
      // this never signs out another device or changes admin session policy.
      const { data: refreshed } = await db.auth.refreshSession();
      const refreshedToken = refreshed.session?.access_token;
      if (refreshedToken) {
        ({ response, body } = await sendCatalogAction(refreshedToken, rpc, args));
      }
    }
    if (!response.ok) return { data: null, error: {
      code: body.code ?? (response.status >= 500 ? 'FETCH_ERROR' : 'ACTION_REJECTED'),
      status: response.status,
      message: body.error ?? catalogActionFallbackMessage(rpc),
    } };
    if (!body.data || typeof body.data !== 'object' || Array.isArray(body.data)) {
      throw new Error('The server response was incomplete.');
    }
    return { data: body.data, error: null };
  } catch {
    return { data: null, error: {
      code: 'FETCH_ERROR', message: catalogActionFallbackMessage(rpc),
    } };
  }
}

export async function reloadServerMemoryCatalog() {
  const { data, error } = await requireDb().auth.getSession();
  if (error) throw error;
  if (!data.session) throw new Error('Sign in before reloading the catalog.');
  const response = await fetch('/api/beast/catalog/reload', {
    method: 'POST', headers: { Authorization: `Bearer ${data.session.access_token}` },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error('The server catalog could not be refreshed. Try again.');
}
