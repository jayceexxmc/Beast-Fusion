/** This transport is intentionally private to the catalog service. */
export class CatalogRpcError extends Error {
  constructor(public code: string, message: string, public detail?: string) {
    super(message);
  }
}

export async function catalogRpc<T>(name: string, args: object, authorization?: string): Promise<T> {
  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new CatalogRpcError('UNAVAILABLE', 'The catalog service is not configured.');
  const response = await fetch(`${url.replace(/\/$/, '')}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: key, Authorization: authorization ?? `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({})) as { code?: string; message?: string; details?: string };
    throw new CatalogRpcError(error.code ?? 'UNAVAILABLE', error.message ?? 'Catalog action failed.', error.details);
  }
  return response.json() as Promise<T>;
}
