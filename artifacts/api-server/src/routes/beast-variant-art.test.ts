import assert from "node:assert/strict";
import { test } from "node:test";
import express from "express";
import sharp from "sharp";
import { logger } from "../lib/logger";
import router from "./beast-variant-art";

test("variant generation sends the published animal image and name to Cloudflare", async () => {
  const previousEnv = {
    supabaseUrl: process.env.VITE_SUPABASE_URL,
    supabaseKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
    cloudflareAccount: process.env.CLOUDFLARE_ACCOUNT_ID,
    cloudflareToken: process.env.CLOUDFLARE_API_TOKEN,
  };
  process.env.VITE_SUPABASE_URL = "https://variant-art-fixture.invalid";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "fixture-service-role";
  process.env.CLOUDFLARE_ACCOUNT_ID = "fixture-account";
  process.env.CLOUDFLARE_API_TOKEN = "fixture-token";

  const animalId = "11111111-2222-4333-8444-555555555555";
  const identity = `animal:${animalId}`;
  const referenceImage = await sharp({
    create: { width: 16, height: 10, channels: 3, background: "#748f69" },
  }).png().toBuffer();
  const generatedImage = await sharp({
    create: { width: 8, height: 8, channels: 3, background: "#af8273" },
  }).png().toBuffer();
  const realFetch = globalThis.fetch;
  let isAdmin = true;
  let includeImage = true;
  let cloudflareCalls = 0;
  let referenceStorageCalls = 0;
  let sentPrompt = "";
  let cloudflareFailure: { status: number; payload: unknown; headers?: Record<string, string> } | null = null;

  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.hostname === "127.0.0.1") return realFetch(input, init);
    const json = (value: unknown, status = 200) => Response.json(value, { status });

    if (url.hostname === "variant-art-fixture.invalid") {
      if (url.pathname === "/auth/v1/user") return json({ id: "fixture-admin" });
      if (url.pathname === "/rest/v1/rpc/bf_is_admin") return json(isAdmin);
      if (url.pathname === "/rest/v1/bf_animal_catalog") {
        assert.equal(url.searchParams.get("id"), `eq.${animalId}`);
        assert.equal(url.searchParams.get("select"), "name");
        return json([{ name: "Red Fox" }]);
      }
      if (url.pathname === "/rest/v1/bf_shared_defaults") {
        assert.equal(url.searchParams.get("identity"), `eq.${identity}`);
        assert.equal(url.searchParams.get("select"), "name,image_path");
        return json(includeImage ? [{ name: "Copper Fox", image_path: "catalog/copper-fox.webp" }] : []);
      }
      if (url.pathname === "/storage/v1/object/catalog-art/catalog/copper-fox.webp") {
        referenceStorageCalls += 1;
        return new Response(referenceImage, { status: 200, headers: { "Content-Type": "image/png" } });
      }
    }

    if (url.hostname === "api.cloudflare.com") {
      cloudflareCalls += 1;
      assert.match(url.pathname, /\/ai\/run\/@cf\/black-forest-labs\/flux-2-klein-4b$/);
      assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer fixture-token");
      assert.equal(new Headers(init?.headers).get("Content-Type"), null, "Fetch should set the multipart boundary");
      const form = init?.body as FormData;
      assert.ok(form instanceof FormData);
      sentPrompt = String(form.get("prompt") ?? "");
      const reference = form.get("input_image_0");
      assert.ok(reference instanceof Blob);
      assert.equal(reference.type, "image/jpeg");
      assert.ok(reference.size > 0);
      assert.match(sentPrompt, /Copper Fox/);
      assert.match(sentPrompt, /watercolor/i);
      assert.match(sentPrompt, /input image 0/i);
      if (cloudflareFailure) {
        return Response.json(cloudflareFailure.payload, {
          status: cloudflareFailure.status,
          headers: cloudflareFailure.headers,
        });
      }
      return json({ result: { image: generatedImage.toString("base64") } });
    }

    throw new Error(`Unexpected fixture request: ${url.href}`);
  };

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.log = logger; next(); });
  app.use("/api", router);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  assert(address && typeof address !== "string");
  const endpoint = `http://127.0.0.1:${address.port}/api/beast/admin/variant-art/generate`;
  const request = (authorization = "Bearer fixture-token") => realFetch(endpoint, {
    method: "POST",
    headers: { Authorization: authorization, "Content-Type": "application/json" },
    body: JSON.stringify({ parent_identity: identity, prompt: "watercolor style" }),
  });

  try {
    assert.equal((await request("")).status, 401);
    assert.equal(cloudflareCalls, 0);

    isAdmin = false;
    assert.equal((await request()).status, 403);
    assert.equal(referenceStorageCalls, 0);
    assert.equal(cloudflareCalls, 0);

    isAdmin = true;
    includeImage = false;
    const missingReference = await request();
    assert.equal(missingReference.status, 400);
    assert.match((await missingReference.json() as { error: string }).error, /published shared artwork/i);
    assert.equal(cloudflareCalls, 0);

    includeImage = true;
    const response = await request();
    assert.equal(response.status, 200);
    const payload = await response.json() as { content_type: string; image_base64: string };
    assert.equal(payload.content_type, "image/webp");
    assert.ok(payload.image_base64.length > 0);
    assert.equal(referenceStorageCalls, 1);
    assert.equal(cloudflareCalls, 1);
    assert.match(sentPrompt, /Copper Fox/);

    cloudflareFailure = {
      status: 429,
      payload: { success: false, errors: [{ code: 12345, message: "Monthly usage limit exceeded" }] },
      headers: { "Retry-After": "3600" },
    };
    const limited = await request();
    assert.equal(limited.status, 503);
    const limitedPayload = await limited.json() as { error: string };
    assert.match(limitedPayload.error, /AI usage limit has been reached/i);
    assert.match(limitedPayload.error, /Monthly usage limit exceeded/);
    assert.match(limitedPayload.error, /Cloudflare code 12345/);
    assert.match(limitedPayload.error, /available again at .*UTC/);

    cloudflareFailure = {
      status: 429,
      payload: {
        success: false,
        errors: [{
          code: 4006,
          message: "AiError: you have used up your daily free allocation of 10,000 neurons, please upgrade to Cloudflare's Workers Paid plan if you would like to continue usage.",
        }],
      },
    };
    const dailyAllowance = await request();
    const dailyAllowancePayload = await dailyAllowance.json() as { error: string };
    assert.match(dailyAllowancePayload.error, /daily free AI allocation has been used up/i);
    assert.match(dailyAllowancePayload.error, /10,000 neurons/);
    assert.match(dailyAllowancePayload.error, /exact reset time or timezone/i);
    assert.match(dailyAllowancePayload.error, /Workers Paid plan/);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    globalThis.fetch = realFetch;
    if (previousEnv.supabaseUrl === undefined) delete process.env.VITE_SUPABASE_URL;
    else process.env.VITE_SUPABASE_URL = previousEnv.supabaseUrl;
    if (previousEnv.supabaseKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = previousEnv.supabaseKey;
    if (previousEnv.cloudflareAccount === undefined) delete process.env.CLOUDFLARE_ACCOUNT_ID;
    else process.env.CLOUDFLARE_ACCOUNT_ID = previousEnv.cloudflareAccount;
    if (previousEnv.cloudflareToken === undefined) delete process.env.CLOUDFLARE_API_TOKEN;
    else process.env.CLOUDFLARE_API_TOKEN = previousEnv.cloudflareToken;
  }
});
