import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import router from "./beast-bible";
import { logger } from "../lib/logger";

test("Verse of the Day previews do not replace the Bible reader's saved position", async () => {
  const userId = "11111111-1111-4111-8111-111111111111";
  const readerSession = "22222222-2222-4222-8222-222222222222";
  const previousUrl = process.env.VITE_SUPABASE_URL;
  const previousKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const realFetch = globalThis.fetch;
  let savedPosition = { book_id: "GEN", chapter: 1 };
  const rpcCalls: { name: string; payload: Record<string, unknown> }[] = [];
  process.env.VITE_SUPABASE_URL = "https://bible-position-fixture.invalid";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "fixture-service-role";
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.hostname, "bible-position-fixture.invalid", "Tests must never contact a live service");
    const json = (value: unknown) => Response.json(value);
    if (url.pathname === "/auth/v1/user") {
      assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer fixture-player-token");
      return json({ id: userId });
    }
    const rpcName = url.pathname.match(/^\/rest\/v1\/rpc\/(.+)$/)?.[1];
    if (!rpcName) throw new Error(`Unexpected fixture request: ${url.href}`);
    const payload = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    rpcCalls.push({ name: rpcName, payload });
    if (rpcName === "bf_bible_loaded") {
      savedPosition = {
        book_id: String(payload.p_book),
        chapter: Number(payload.p_chapter),
      };
      return new Response(null, { status: 204 });
    }
    if (rpcName === "bf_bible_state") {
      return json({
        seconds: 0,
        claims_until_crate: 6,
        sealed_crates: 0,
        active_elsewhere: false,
        ...savedPosition,
        server_time: "2026-12-01T12:00:00.000Z",
      });
    }
    throw new Error(`Unexpected fixture RPC: ${rpcName}`);
  };

  const app = express();
  app.use((req, _res, next) => { req.log = logger; next(); });
  app.use("/api", router);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const address = server.address();
  assert(address && typeof address !== "string");
  const endpoint = `http://127.0.0.1:${address.port}/api/beast/bible`;
  const request = async (action: string, query: Record<string, string> = {}) => {
    const params = new URLSearchParams(query);
    const response = await realFetch(`${endpoint}/${action}${params.size ? `?${params}` : ""}`, {
      headers: { Authorization: "Bearer fixture-player-token" },
    });
    assert.equal(response.status, 200, `${action} should succeed: ${await response.clone().text()}`);
    return response.json() as Promise<Record<string, unknown>>;
  };

  try {
    await request("chapter", {
      book: "GEN",
      chapter: "1",
      session_id: readerSession,
      translation: "NIV",
    });
    assert.deepEqual(savedPosition, { book_id: "GEN", chapter: 1 });

    const loadDailyChapter = async (day: string) => {
      const reference = await request("daily_verse", { day });
      const chapter = await request("chapter_preview", {
        book: String(reference.book_id),
        chapter: String(reference.chapter),
        translation: "NIV",
      });
      const verses = chapter.verses as { verse: number }[];
      assert(verses.some(verse => verse.verse === reference.verse), "The preview must contain the selected daily verse");
      assert.deepEqual(savedPosition, { book_id: "GEN", chapter: 1 });
      return reference;
    };

    const firstDay = await loadDailyChapter("2026-12-01");
    const nextDay = await loadDailyChapter("2026-12-02");
    assert.notDeepEqual(firstDay, nextDay, "Changing the date should select that day's verse");
    const refreshedDay = await loadDailyChapter("2026-12-02");
    assert.deepEqual(refreshedDay, nextDay, "Refreshing the same day keeps its selected verse stable");
    assert.equal(rpcCalls.filter(call => call.name === "bf_bible_loaded").length, 1,
      "Only the actual reader chapter should register as loaded");

    const resumed = await request("state", { session_id: readerSession });
    assert.equal(resumed.book_id, "GEN");
    assert.equal(resumed.chapter, 1);
    const stateCall = rpcCalls.find(call => call.name === "bf_bible_state");
    assert.equal(stateCall?.payload.p_session, readerSession);
  } finally {
    globalThis.fetch = realFetch;
    if (previousUrl === undefined) delete process.env.VITE_SUPABASE_URL;
    else process.env.VITE_SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = previousKey;
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
