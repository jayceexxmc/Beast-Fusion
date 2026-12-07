const PROBE_TIMEOUT_MS = 3_000;
const CACHE_TTL_MS = 10_000;

export type HealthProbeStatus = "ok" | "failing" | "timeout" | "not_configured";
export type HealthProbe = { status: HealthProbeStatus; response_ms: number | null };
export type SupabaseHealth = {
  status: "ok" | "degraded" | "unavailable";
  checked_at: string;
  auth: HealthProbe;
  rest: HealthProbe;
  database: HealthProbe;
};

type Probe = (signal: AbortSignal) => Promise<boolean>;
type ProbeConfig = { url: string; key: string };
type Fetcher = typeof fetch;

function isTimeout(error: unknown) {
  return error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
}

async function checkProbe(probe: Probe): Promise<HealthProbe> {
  const started = performance.now();
  try {
    const healthy = await probe(AbortSignal.timeout(PROBE_TIMEOUT_MS));
    return {
      status: healthy ? "ok" : "failing",
      response_ms: Math.max(0, Math.round(performance.now() - started)),
    };
  } catch (error) {
    return {
      status: isTimeout(error) ? "timeout" : "failing",
      response_ms: Math.max(0, Math.round(performance.now() - started)),
    };
  }
}

function configuredProbe(): HealthProbe {
  return { status: "not_configured", response_ms: null };
}

async function readOnlyProbe(
  fetcher: Fetcher,
  endpoint: string,
  key: string,
  signal: AbortSignal,
  expected: "status" | "row" | "database",
): Promise<boolean> {
  const response = await fetcher(endpoint, {
    method: expected === "row" || expected === "status" ? "GET" : "POST",
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      ...(expected === "database" ? { "Content-Type": "application/json" } : {}),
    },
    ...(expected === "database" ? { body: "{}" } : {}),
    signal,
  });
  if (!response.ok) {
    void response.body?.cancel().catch(() => {});
    return false;
  }
  if (expected === "status") {
    void response.body?.cancel().catch(() => {});
    return true;
  }
  const body: unknown = await response.json();
  if (expected === "database") return body === true;
  return Array.isArray(body) && body.length > 0 && typeof body[0]?.id === "string";
}

export async function runSupabaseHealthChecks(
  config: ProbeConfig | null,
  fetcher: Fetcher = fetch,
): Promise<SupabaseHealth> {
  const checkedAt = new Date().toISOString();
  let auth: HealthProbe;
  let rest: HealthProbe;
  let database: HealthProbe;

  if (!config?.url || !config.key) {
    auth = configuredProbe();
    rest = configuredProbe();
    database = configuredProbe();
  } else {
    const baseUrl = config.url.replace(/\/$/, "");
    [auth, rest, database] = await Promise.all([
      checkProbe((signal) =>
        readOnlyProbe(fetcher, `${baseUrl}/auth/v1/health`, config.key, signal, "status"),
      ),
      checkProbe((signal) =>
        readOnlyProbe(
          fetcher,
          `${baseUrl}/rest/v1/bf_animal_catalog?select=id&limit=1`,
          config.key,
          signal,
          "row",
        ),
      ),
      checkProbe((signal) =>
        readOnlyProbe(fetcher, `${baseUrl}/rest/v1/rpc/bf_backend_health`, config.key, signal, "database"),
      ),
    ]);
  }

  const probes = [auth, rest, database];
  const healthyCount = probes.filter((probe) => probe.status === "ok").length;
  const status: SupabaseHealth["status"] = healthyCount === probes.length
    ? "ok"
    : healthyCount > 0 ? "degraded" : "unavailable";

  return { status, checked_at: checkedAt, auth, rest, database };
}

let cached: { result: SupabaseHealth; expiresAt: number } | null = null;
let inFlight: Promise<SupabaseHealth> | null = null;

export function getSupabaseHealth(): Promise<SupabaseHealth> {
  if (cached && cached.expiresAt > Date.now()) return Promise.resolve(cached.result);
  if (inFlight) return inFlight;

  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  inFlight = runSupabaseHealthChecks(url && key ? { url, key } : null)
    .then((result) => {
      cached = { result, expiresAt: Date.now() + CACHE_TTL_MS };
      return result;
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}
