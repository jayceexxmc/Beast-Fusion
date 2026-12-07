import assert from "node:assert/strict";
import { test } from "node:test";
import { runSupabaseHealthChecks } from "./supabase-health";

const config = { url: "https://supabase.example/", key: "secret-must-not-be-returned" };

test("health probes use separate Auth, one-row REST, and read-only database RPC checks", async () => {
  const requests: { url: string; method: string; body?: string }[] = [];
  const health = await runSupabaseHealthChecks(config, async (input, init) => {
    const url = String(input);
    requests.push({
      url,
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? init.body : undefined,
    });
    if (url.endsWith("/auth/v1/health")) return new Response(null, { status: 200 });
    if (url.includes("/rest/v1/bf_animal_catalog?")) {
      return Response.json([{ id: "private-to-this-check" }]);
    }
    if (url.endsWith("/rest/v1/rpc/bf_backend_health")) return Response.json(true);
    return new Response(null, { status: 404 });
  });

  assert.equal(health.status, "ok");
  assert.equal(health.auth.status, "ok");
  assert.equal(health.rest.status, "ok");
  assert.equal(health.database.status, "ok");
  assert.equal(requests.length, 3);
  assert.ok(requests.some((request) => request.url.includes("select=id&limit=1")));
  assert.ok(requests.some((request) => request.url.endsWith("/rpc/bf_backend_health") && request.body === "{}"));
  assert.ok(!JSON.stringify(health).includes(config.key));
  assert.ok(!JSON.stringify(health).includes("private-to-this-check"));
});

test("health probes identify an individual timeout and REST failure without exposing upstream errors", async () => {
  const health = await runSupabaseHealthChecks(config, async (input) => {
    const url = String(input);
    if (url.endsWith("/auth/v1/health")) throw new DOMException("sensitive upstream detail", "TimeoutError");
    if (url.includes("/rest/v1/bf_animal_catalog?")) return new Response("sensitive row details", { status: 503 });
    return Response.json(true);
  });

  assert.equal(health.status, "degraded");
  assert.equal(health.auth.status, "timeout");
  assert.equal(health.rest.status, "failing");
  assert.equal(health.database.status, "ok");
  assert.ok(!JSON.stringify(health).includes("sensitive"));
});

test("missing server configuration is reported without making requests", async () => {
  let calls = 0;
  const health = await runSupabaseHealthChecks(null, async () => {
    calls++;
    return new Response(null);
  });

  assert.equal(calls, 0);
  assert.equal(health.status, "unavailable");
  assert.equal(health.auth.status, "not_configured");
  assert.equal(health.rest.status, "not_configured");
  assert.equal(health.database.status, "not_configured");
});
