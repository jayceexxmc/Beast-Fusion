import { Router } from "express";
import { GameError, miniRpc, miniUser } from "../lib/minigames-service";
import { DEFAULT_BIBLE_TRANSLATION, bibleBookIndex, bibleTranslations, dailyBibleReference, getBibleChapter, isBibleTranslationId, randomBibleReference } from "../lib/bible-content";
import { generateBibleDevotional, type GeneratedBibleDevotional } from "../lib/bible-devotional-generator";
import { loadPublishedDevotionalStyleExamples } from "../lib/published-devotional-examples";
import { moderatePlayerText } from "../lib/ai-profanity-moderation";

const router = Router();
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const requests = new Map<string, { count: number; reset: number }>();
const prayerSubmissions = new Map<string, { count: number; reset: number }>();
type IssuedGeneratedBibleDevotional = GeneratedBibleDevotional & {
  request_id: string;
  id: string;
  reading_token: string;
  completed_at: string | null;
  is_admin: boolean;
  can_generate: boolean;
  eastern_date: string;
};
const devotionalResults = new Map<string, { result: IssuedGeneratedBibleDevotional; expiresAt: number }>();
const devotionalInFlight = new Map<string, Promise<GeneratedBibleDevotional>>();
const configuredIdle = Number(process.env.BEAST_BIBLE_IDLE_SECONDS ?? 90);
const idleSeconds = Number.isFinite(configuredIdle) ? Math.min(300, Math.max(30, Math.floor(configuredIdle))) : 90;
function session(value: unknown) {
  if (typeof value !== "string" || !UUID.test(value)) throw new GameError("Invalid reading session");
  return value;
}
function limitPrayerSubmission(uid: string, now = Date.now()) {
  if (prayerSubmissions.size > 1000) {
    for (const [key, value] of prayerSubmissions) if (value.reset <= now) prayerSubmissions.delete(key);
  }
  const previous = prayerSubmissions.get(uid);
  const current = previous && previous.reset > now ? previous : { count: 0, reset: now + 60_000 };
  if (current.count >= 5) throw new GameError("Please wait a minute before sharing another prayer request.", 429);
  current.count += 1;
  prayerSubmissions.set(uid, current);
}
function generatedDevotionalBody(generated: GeneratedBibleDevotional) {
  return [
    `${generated.title}`,
    `Scripture Reading\n${generated.verse.reference} · ${generated.verse.translation}\n${generated.verse.text}\n${generated.verse.copyright_notice}\n${generated.verse.source_url}`,
    `The Real-Life Parallel: ${generated.parallel_title}\n${generated.history.figure} · ${generated.history.event}\n${generated.history.fact}\nSource: ${generated.history.source_name} — ${generated.history.source_url}`,
    ...(generated.history.faith_context
      ? [`Documented Christian context: ${generated.history.faith_context}\nSource: ${generated.history.faith_source_name} — ${generated.history.faith_source_url}`]
      : []),
    generated.historical_connection,
    `Devotional Reflection\n${generated.reflection}`,
    `${generated.gospel_resolution_title}\n${generated.gospel_resolution}`,
    `Questions for Reflection & Prayer\nSelf-Examination:\n${generated.self_examination}\n\nSurrender:\n${generated.surrender}`,
    `Closing Prayer:\n${generated.prayer}`,
  ].join('\n\n');
}
function requestedBibleChapter(bookValue: unknown, chapterValue: unknown, translationValue: unknown) {
  const translation = translationValue ?? DEFAULT_BIBLE_TRANSLATION;
  if (!isBibleTranslationId(translation)) throw new GameError("Choose a valid Bible translation");
  const chapter = getBibleChapter(String(bookValue ?? ""), Number(chapterValue), translation);
  if (!chapter) throw new GameError("Choose a valid Bible book and chapter");
  return chapter;
}
router.all("/beast/bible/:action", async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const uid = await miniUser(req.get("authorization") || "");
    const now = Date.now();
    const rate = requests.get(uid);
    if (!rate || rate.reset < now) requests.set(uid, { count: 1, reset: now + 60_000 });
    else if (++rate.count > 90) throw new GameError("Too many reading requests. Wait a moment.", 429);
    if (requests.size > 1000) for (const [key, value] of requests) if (value.reset < now) requests.delete(key);
    const action = String(req.params.action);
    if (req.method === "GET") {
      if (action === "books") {
        const defaultTranslation = bibleTranslations.find(item => item.id === DEFAULT_BIBLE_TRANSLATION)!;
        res.json({
          books: bibleBookIndex, translations: bibleTranslations, default_translation: DEFAULT_BIBLE_TRANSLATION,
          translation: defaultTranslation.name, source_url: defaultTranslation.source_url,
          copyright_notice: defaultTranslation.copyright_notice, idle_seconds: idleSeconds,
        }); return;
      }
      if (action === "audio-position") {
        const bookId = String(req.query.book_id ?? "");
        const chapterNumber = Number(req.query.chapter);
        const book = bibleBookIndex.find(candidate => candidate.id === bookId);
        if (!book || !Number.isInteger(chapterNumber) || chapterNumber < 1 || chapterNumber > book.chapter_count) {
          throw new GameError("Choose a valid Bible book and chapter");
        }
        res.json(await miniRpc("bf_bible_audio_position", {
          p_user: uid, p_book: bookId, p_chapter: chapterNumber,
        })); return;
      }
      if (action === "leaderboards") {
        res.json(await miniRpc("bf_bible_leaderboards_state", { p_user: uid })); return;
      }
      if (action === "devotional_progress") {
        const page = Number(req.query.page ?? 0);
        if (!Number.isInteger(page) || page < 0 || page > 100000) throw new GameError("Invalid devotional history page");
        res.json(await miniRpc("bf_devotional_progress_state", { p_user: uid, p_page: page })); return;
      }
      if (action === "devotional_profile") {
        res.json(await miniRpc("bf_devotional_profile_state", { p_user: uid, p_target: session(req.query.profile_id) })); return;
      }
      if (action === "ai_devotional_status") {
        res.json(await miniRpc("bf_ai_devotional_status", { p_user: uid })); return;
      }
      if (action === "admin_ai_devotional_submissions") {
        res.json(await miniRpc("bf_admin_ai_devotional_submission_state", { p_user: uid })); return;
      }
      if (action === "prayer_inbox") {
        res.json(await miniRpc("bf_bible_prayer_list", { p_user: uid })); return;
      }
      if (action === "prayer_notification_state") {
        res.json(await miniRpc("bf_bible_prayer_notification_state", { p_user: uid })); return;
      }
      if (action === "devotional_list") {
        const page = Number(req.query.page ?? 0);
        const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
        const author = typeof req.query.author === "string" ? req.query.author.trim() || null : null;
        const requestedSort = String(req.query.sort ?? "recent");
        const allowedSorts = new Set(["recent", "oldest", "alphabetical", "unread", "author"]);
        if (!Number.isInteger(page) || page < 0 || page > 100_000) {
          throw new GameError("Invalid devotional page");
        }
        if (search.length > 160 || (author?.length ?? 0) > 120) {
          throw new GameError("Devotional search is too long");
        }
        if (!allowedSorts.has(requestedSort)) {
          throw new GameError("Choose a valid devotional sort order");
        }
        res.json(await miniRpc("bf_devotional_list", {
          p_search: search, p_page: page, p_admin: false, p_author: author, p_sort: requestedSort,
        }, req.get("authorization") || undefined)); return;
      }
      if (action === "daily_verse") {
        res.json(dailyBibleReference(String(req.query.day ?? ""))); return;
      }
      if (action === "chapter_preview") {
        const chapter = requestedBibleChapter(req.query.book, req.query.chapter, req.query.translation);
        res.json(chapter); return;
      }
      const id = session(req.query.session_id);
      if (action === "random_devotional") {
        res.json(await miniRpc("bf_bible_devotional_random", { p_user: uid, p_session: id })); return;
      }
      if (action === "devotional") {
        res.json(await miniRpc("bf_bible_devotional_load", { p_user: uid, p_session: id, p_id: session(req.query.id) })); return;
      }
      if (action === "random_chapter" || action === "random_verse") {
        // Navigation only: the normal chapter endpoint loads text and saves position.
        res.json(randomBibleReference(action === "random_verse" ? "verse" : "chapter")); return;
      }
      if (action === "chapter") {
        const chapter = requestedBibleChapter(req.query.book, req.query.chapter, req.query.translation);
        // Only a successfully available, verified passage can mark a session as loaded.
        await miniRpc("bf_bible_loaded", { p_user: uid, p_session: id, p_book: chapter.book.id, p_chapter: chapter.chapter });
        res.json(chapter); return;
      }
      if (action === "state") {
        res.json(await miniRpc("bf_bible_state", { p_user: uid, p_session: id })); return;
      }
      throw new GameError("Unknown reading request", 404);
    }
    if (req.method !== "POST") throw new GameError("Use POST for reading actions", 405);
    const body = req.body as Record<string, unknown>;
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new GameError("Invalid reading request");
    if (action === "audio-position") {
      const bookId = typeof body.book_id === "string" ? body.book_id : "";
      const chapterNumber = Number(body.chapter);
      const verseNumber = body.verse === null ? null : Number(body.verse);
      const book = bibleBookIndex.find(candidate => candidate.id === bookId);
      if (!book || !Number.isInteger(chapterNumber) || chapterNumber < 1 || chapterNumber > book.chapter_count) {
        throw new GameError("Choose a valid Bible book and chapter");
      }
      if (verseNumber !== null) {
        const chapter = getBibleChapter(bookId, chapterNumber);
        if (!Number.isInteger(verseNumber) || !chapter?.verses.some(verse => verse.verse === verseNumber)) {
          throw new GameError("Choose a verse in this chapter");
        }
      }
      res.json(await miniRpc("bf_bible_audio_position_save", {
        p_user: uid, p_book: bookId, p_chapter: chapterNumber, p_verse: verseNumber,
      })); return;
    }
    if (action === "hub_visit") {
      res.json(await miniRpc("bf_bible_hub_visit", { p_user: uid })); return;
    }
    if (action === "prayer_mark_seen") {
      res.json({ last_seen_at: await miniRpc("bf_bible_prayer_mark_seen", { p_user: uid }) }); return;
    }
    if (action === "devotional_complete") {
      res.json(await miniRpc("bf_bible_devotional_complete", {
        p_user: uid, p_session: session(body.session_id), p_id: session(body.devotional_id), p_token: session(body.reading_token),
      })); return;
    }
    if (action === "ai_devotional_complete") {
      res.json(await miniRpc("bf_ai_devotional_complete", {
        p_user: uid, p_session: session(body.session_id), p_id: session(body.devotional_id), p_token: session(body.reading_token),
      })); return;
    }
    if (action === "ai_devotional_submit") {
      if (typeof body.request_id !== "string" || !UUID.test(body.request_id) ||
        typeof body.devotional_id !== "string" || !UUID.test(body.devotional_id)) {
        throw new GameError("Choose a valid generated devotional to submit.");
      }
      const cacheKey = `${uid}:${body.request_id}`;
      const cached = devotionalResults.get(cacheKey);
      if (!cached || cached.expiresAt <= now) {
        devotionalResults.delete(cacheKey);
        throw new GameError("This temporary devotional is no longer available to submit. Create another one first.", 410);
      }
      if (cached.result.id !== body.devotional_id) {
        throw new GameError("That devotional does not match your generated result.");
      }
      res.json(await miniRpc("bf_ai_devotional_submit", {
        p_user: uid, p_devotional: cached.result.id,
        p_title: cached.result.title, p_body: generatedDevotionalBody(cached.result),
      })); return;
    }
    if (action === "admin_ai_devotional_submission_review") {
      if (typeof body.submission_id !== "string" || !UUID.test(body.submission_id) ||
        typeof body.approve !== "boolean") {
        throw new GameError("Choose a valid devotional submission and review decision.");
      }
      res.json(await miniRpc("bf_admin_ai_devotional_submission_review", {
        p_user: uid, p_submission: body.submission_id, p_approve: body.approve,
      })); return;
    }
    if (action === "create_devotional") {
      const requestId = session(body.request_id);
      const readingSession = session(body.session_id);
      const cacheKey = `${uid}:${requestId}`;
      const now = Date.now();
      for (const [key, value] of devotionalResults) if (value.expiresAt <= now) devotionalResults.delete(key);
      const cached = devotionalResults.get(cacheKey);
      if (cached) { res.json(cached.result); return; }

      const reservation = await miniRpc<{ devotional_id: string; status: "reserved" | "issued" }>(
        "bf_ai_devotional_reserve", { p_user: uid, p_request: requestId },
      );
      if (reservation.status === "issued") {
        throw new GameError("This devotional request was already used. Your daily limit remains in effect.");
      }
      let generation = devotionalInFlight.get(cacheKey);
      if (!generation) {
        generation = (async () => {
          const styleExamples = await loadPublishedDevotionalStyleExamples({
            supabaseUrl: process.env.VITE_SUPABASE_URL ?? "",
            serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
          });
          return generateBibleDevotional({
            accountId: process.env.CLOUDFLARE_ACCOUNT_ID ?? "",
            apiToken: process.env.CLOUDFLARE_API_TOKEN ?? "",
            styleExamples,
          });
        })();
        devotionalInFlight.set(cacheKey, generation);
      }
      try {
        const generated = await generation;
        const issued = await miniRpc<{
          devotional_id: string; reading_token: string; completed_at: string | null;
          is_admin: boolean; can_generate: boolean; eastern_date: string;
        }>("bf_ai_devotional_issue", {
          p_user: uid, p_session: readingSession, p_request: requestId, p_title: generated.title,
        });
        if (issued.devotional_id !== reservation.devotional_id) {
          throw new Error("Generated devotional registration returned a mismatched identity.");
        }
        const result: IssuedGeneratedBibleDevotional = {
          ...generated, request_id: requestId, id: issued.devotional_id,
          reading_token: issued.reading_token, completed_at: issued.completed_at,
          is_admin: issued.is_admin, can_generate: issued.can_generate, eastern_date: issued.eastern_date,
        };
        devotionalResults.set(cacheKey, { result, expiresAt: Date.now() + 30 * 60_000 });
        res.json(result);
      } catch (error) {
        try {
          await miniRpc("bf_ai_devotional_release", { p_user: uid, p_request: requestId });
        } catch (releaseError) {
          req.log.warn({
            message: releaseError instanceof Error ? releaseError.message : "Unknown reservation cleanup error",
          }, "Could not release failed AI devotional reservation");
        }
        throw error;
      } finally {
        if (devotionalInFlight.get(cacheKey) === generation) devotionalInFlight.delete(cacheKey);
      }
      return;
    }
    if (action === "devotional_sharing") {
      if (typeof body.enabled !== "boolean") throw new GameError("Choose whether to share your devotional count");
      res.json(await miniRpc("bf_devotional_sharing", { p_user: uid, p_enabled: body.enabled })); return;
    }
    if (action === "leaderboard_opt_in") {
      if (typeof body.enabled !== "boolean") throw new GameError("Choose whether your Bible Hub records may appear on leaderboards");
      res.json(await miniRpc("bf_bible_leaderboard_opt_in", { p_user: uid, p_enabled: body.enabled })); return;
    }
    if (action === "prayer_submit") {
      const text = typeof body.text === "string" ? body.text.trim() : "";
      if (text.length < 3 || text.length > 240) {
        throw new GameError("Prayer requests must be between 3 and 240 characters.");
      }
      if (typeof body.anonymous !== "boolean") {
        throw new GameError("Choose whether to post your request anonymously.");
      }
      limitPrayerSubmission(uid, now);
      let moderation: boolean[];
      try {
        moderation = await moderatePlayerText([{ kind: "prayer_request", text }]);
      } catch (error) {
        req.log.warn(
          { errorType: error instanceof Error ? error.name : "UnknownError" },
          "Prayer request moderation is unavailable",
        );
        throw new GameError("Text moderation is temporarily unavailable. Please try again shortly.", 503);
      }
      if (moderation[0] !== true) {
        throw new GameError("Please revise your request so it follows the community text rules.");
      }
      res.json(await miniRpc("bf_bible_prayer_create", {
        p_user: uid, p_text: text, p_anonymous: body.anonymous,
      })); return;
    }
    if (action === "prayer_react") {
      if (typeof body.request_id !== "string" || !UUID.test(body.request_id) ||
        typeof body.prayed !== "boolean") {
        throw new GameError("Choose a valid prayer request and prayer action.");
      }
      res.json(await miniRpc("bf_bible_prayer_react", {
        p_user: uid, p_request: body.request_id, p_active: body.prayed,
      })); return;
    }
    if (action === "prayer_delete") {
      if (typeof body.request_id !== "string" || !UUID.test(body.request_id)) {
        throw new GameError("Choose a valid prayer request to remove.");
      }
      await miniRpc("bf_bible_prayer_delete", { p_user: uid, p_request: body.request_id });
      res.json({ ok: true }); return;
    }
    if (action === "favorite_verse") {
      if (typeof body.book_id !== "string" || !Number.isInteger(body.chapter) ||
        !Number.isInteger(body.verse) || typeof body.enabled !== "boolean") {
        throw new GameError("Choose a valid Bible verse to save or remove");
      }
      const translation = body.translation ?? DEFAULT_BIBLE_TRANSLATION;
      if (!isBibleTranslationId(translation)) throw new GameError("Choose a valid Bible translation");
      const chapter = getBibleChapter(body.book_id, Number(body.chapter), translation);
      const verse = chapter?.verses.find(item => item.verse === Number(body.verse));
      if (!chapter || !verse) throw new GameError("That Bible verse could not be found");
      const result = await miniRpc("bf_bible_favorite_verse", {
        p_user: uid, p_book_id: chapter.book.id, p_book_name: chapter.book.name,
        p_chapter: chapter.chapter, p_verse: verse.verse, p_text: verse.text,
        p_translation: chapter.translation, p_enabled: body.enabled,
      });
      res.json(result); return;
    }
    if (action === "heartbeat") {
      if ([body.active, body.visible, body.has_text].some(value => typeof value !== "boolean")) throw new GameError("Invalid reading activity");
      res.json(await miniRpc("bf_bible_heartbeat", {
        p_user: uid, p_session: session(body.session_id),
        p_active: body.active, p_visible: body.visible, p_has_text: body.has_text,
      })); return;
    }
    const request = session(body.request_id);
    if (action === "streak_claim") {
      res.json(await miniRpc("bf_bible_streak_claim", { p_user: uid, p_request: request })); return;
    }
    if (action === "claim") {
      res.json(await miniRpc("bf_bible_claim", { p_user: uid, p_request: request })); return;
    }
    if (action === "open_crate") {
      res.json(await miniRpc("bf_bible_open_crate", { p_user: uid, p_request: request })); return;
    }
    throw new GameError("Unknown reading action", 404);
  } catch (error) {
    if (!(error instanceof GameError)) req.log.warn({ message: error instanceof Error ? error.message : "Unknown error" }, "Bible request failed");
    res.status(error instanceof GameError ? error.status : 503).json({
      error: error instanceof GameError ? error.message : "The reading hub is temporarily unavailable. Your saved rewards are unchanged.",
    });
  }
});
export default router;
