import { Pool, type PoolClient } from 'pg';
import { CatalogRpcError } from './catalog-memory-rpc';
import { logger } from './logger';

// Public Supabase Root 2021 CA, not a credential. Verify the pooler's TLS chain.
const SUPABASE_CA = `-----BEGIN CERTIFICATE-----
MIIDxDCCAqygAwIBAgIUbLxMod62P2ktCiAkxnKJwtE9VPYwDQYJKoZIhvcNAQEL
BQAwazELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5l
dyBDYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJh
c2UgUm9vdCAyMDIxIENBMB4XDTIxMDQyODEwNTY1M1oXDTMxMDQyNjEwNTY1M1ow
azELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5ldyBD
YXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJhc2Ug
Um9vdCAyMDIxIENBMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAqQXW
QyHOB+qR2GJobCq/CBmQ40G0oDmCC3mzVnn8sv4XNeWtE5XcEL0uVih7Jo4Dkx1Q
DmGHBH1zDfgs2qXiLb6xpw/CKQPypZW1JssOTMIfQppNQ87K75Ya0p25Y3ePS2t2
GtvHxNjUV6kjOZjEn2yWEcBdpOVCUYBVFBNMB4YBHkNRDa/+S4uywAoaTWnCJLUi
cvTlHmMw6xSQQn1UfRQHk50DMCEJ7Cy1RxrZJrkXXRP3LqQL2ijJ6F4yMfh+Gyb4
O4XajoVj/+R4GwywKYrrS8PrSNtwxr5StlQO8zIQUSMiq26wM8mgELFlS/32Uclt
NaQ1xBRizkzpZct9DwIDAQABo2AwXjALBgNVHQ8EBAMCAQYwHQYDVR0OBBYEFKjX
uXY32CztkhImng4yJNUtaUYsMB8GA1UdIwQYMBaAFKjXuXY32CztkhImng4yJNUt
aUYsMA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADggEBAB8spzNn+4VU
tVxbdMaX+39Z50sc7uATmus16jmmHjhIHz+l/9GlJ5KqAMOx26mPZgfzG7oneL2b
VW+WgYUkTT3XEPFWnTp2RJwQao8/tYPXWEJDc0WVQHrpmnWOFKU/d3MqBgBm5y+6
jB81TU/RG2rVerPDWP+1MMcNNy0491CTL5XQZ7JfDJJ9CCmXSdtTl4uUQnSuv/Qx
Cea13BX2ZgJc7Au30vihLhub52De4P/4gonKsNHYdbWjg7OWKwNv/zitGDVDB9Y2
CMTyZKG3XEu5Ghl1LEnI3QmEKsqaCLv12BnVjbkSeZsMnevJPs1Ye6TjjJwdik5P
o/bKiIz+Fq8=
-----END CERTIFICATE-----`;

let pool: Pool | undefined;
function runtimePool() {
  if (pool) return pool;
  try {
    const saved = process.env.SUPABASE_DATABASE_URL;
    if (!saved) throw new Error();
    const url = new URL(saved);
    if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error();
    for (const key of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey']) url.searchParams.delete(key);
    pool = new Pool({
      connectionString: url.toString(), max: 2, idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000, allowExitOnIdle: true,
      ssl: { rejectUnauthorized: true, ca: SUPABASE_CA },
    });
    pool.on('error', () => logger.warn('An idle catalog SQL connection closed; it will reconnect.'));
    return pool;
  } catch {
    throw new CatalogRpcError('UNAVAILABLE', 'The catalog transaction service is not configured.');
  }
}

export type CatalogSqlClient = Pick<PoolClient, 'query'>;

export type CatalogTransactionOptions = {
  statementTimeoutMs?: number;
};

export async function withCatalogTransaction<T>(
  run: (client: CatalogSqlClient) => Promise<T>,
  options: CatalogTransactionOptions = {},
): Promise<T> {
  const statementTimeoutMs = options.statementTimeoutMs ?? 8_000;
  if (!Number.isSafeInteger(statementTimeoutMs) || statementTimeoutMs < 1_000 || statementTimeoutMs > 60_000) {
    throw new RangeError('Catalog transaction statement timeout must be between 1000 and 60000 ms.');
  }
  const idleTimeoutMs = Math.max(15_000, statementTimeoutMs + 10_000);
  let client: PoolClient;
  try { client = await runtimePool().connect(); }
  catch { throw new CatalogRpcError('UNAVAILABLE', 'The catalog transaction service is temporarily unavailable.'); }
  let discard = false;
  const onConnectionError = () => { discard = true; };
  client.on('error', onConnectionError);
  try {
    await client.query(
      `begin;set local statement_timeout='${statementTimeoutMs}ms';` +
      `set local idle_in_transaction_session_timeout='${idleTimeoutMs}ms'`,
    );
    const value = await run(client);
    await client.query('commit');
    return value;
  } catch (error) {
    try { await client.query('rollback'); } catch { discard = true; }
    if (error instanceof CatalogRpcError) throw error;
    const failure = error as { code?: string; message?: string; where?: string };
    const sqlContext = failure.code === '42702'
      ? [failure.message, failure.where].filter(Boolean).join('\n').slice(0, 1_200)
      : undefined;
    throw new CatalogRpcError(failure.code && /^[0-9A-Z]{5}$/.test(failure.code) ? failure.code : 'UNAVAILABLE',
      failure.code === 'P0001' ? failure.message ?? 'The action was rejected.' :
        'The database transaction could not complete.',
      sqlContext);
  } finally {
    client.release(discard);
    client.off('error', onConnectionError);
  }
}

export async function stopCatalogSql() { await pool?.end(); pool = undefined; }
