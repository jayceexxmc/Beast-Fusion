import { requireDb } from './beast-db';

export type BibleBook = {
  id: string;
  name: string;
  testament: 'Old' | 'New';
  chapter_count: number;
};
export type BibleTranslationId = 'NIV' | 'WEB';
export type BibleTranslationName = 'New International Version (NIV)' | 'World English Bible (WEB)';
export type BibleTranslationOption = {
  id: BibleTranslationId;
  name: BibleTranslationName;
  source_url: string;
  copyright_notice: string;
};
export type BibleVerse = { verse: number; text: string };
export type BibleReference = { book_id: string; chapter: number; verse: number };
export type BibleAudioPosition = {
  book_id: string;
  chapter: number;
  verse: number | null;
  updated_at: string | null;
};
export type BiblePrayerNotificationState = { has_new: boolean };
export type BibleVerseFavorite = {
  book_id: string; book_name: string; chapter: number; verse: number;
  text: string; translation: BibleTranslationName; created_at: string;
};
export type BibleVerseReactionState = { day: string; count: number; mine: boolean };
export type BiblePrayerRequest = {
  id: string;
  text: string;
  author_name: string;
  anonymous: boolean;
  created_at: string;
  prayer_count: number;
  prayed: boolean;
  mine: boolean;
};
export type GeneratedBibleDevotional = {
  request_id: string;
  id: string;
  reading_token: string;
  completed_at: string | null;
  is_admin: boolean;
  can_generate: boolean;
  eastern_date: string;
  pack_active?: boolean;
  pack_credits?: number;
  pack_expires_at?: string | null;
  pack_next_credit_at?: string | null;
  title: string;
  verse: {
    reference: string; text: string; translation: 'New International Version (NIV)';
    source_url: string; copyright_notice: string;
  };
  history: {
    figure: string; event: string; fact: string; source_name: string; source_url: string;
    faith_context: string | null; faith_source_name: string | null; faith_source_url: string | null;
  };
  parallel_title: string;
  historical_connection: string;
  reflection: string;
  gospel_resolution_title: string;
  gospel_resolution: string;
  self_examination: string;
  surrender: string;
  prayer: string;
};
export type AIDevotionalStatus = {
  is_admin: boolean;
  generating: boolean;
  can_generate: boolean;
  eastern_date: string;
  pack_active?: boolean;
  pack_credits?: number;
  pack_expires_at?: string | null;
  pack_next_credit_at?: string | null;
};
export type BibleChapter = {
  book: BibleBook;
  chapter: number;
  verses: BibleVerse[];
  translation: BibleTranslationName;
  translation_id: BibleTranslationId;
  source_url: string;
  copyright_notice: string;
};
export type BibleReadingState = {
  daily_streak?: BibleStreakState;
  seconds: number;
  claims_until_crate: number;
  sealed_crates: number;
  active_elsewhere: boolean;
  book_id: string;
  chapter: number;
  server_time: string;
};
export type BibleStreakState = {
  date: string; timezone: 'UTC' | 'America/New_York'; seconds: number; required_seconds: number;
  day: number; completed_days: number; coins: number; variant_tokens: number;
  claimed_today: boolean; eligible: boolean; last_claim_date: string | null;
};
export type BibleStreakReceipt = { day: number; claim_date: string; coins: number; variant_tokens: number; request_id: string };
export type BibleHubVisitStreak = {
  date: string; timezone: 'America/New_York'; current_streak: number; best_streak: number; visited_today: true;
};
export type BibleLeaderboardState = {
  personal: {
    current_streak: number;
    best_streak: number;
    reading_seconds: number;
    show_on_leaderboards: boolean;
  };
  leaderboards: {
    best_streak: {
      entries: { rank: number; username: string; days: number }[];
      updated_at: string;
    };
    reading_time: {
      entries: { rank: number; username: string; seconds: number }[];
      updated_at: string;
    };
  };
};
export type BibleClaimReceipt = {
  seconds: number;
  account_xp: number;
  coins: number;
  level_before: number;
  level_after: number;
  claims_until_crate: number;
  sealed_crates: number;
  crate_awarded: boolean;
};
export type BlessedCrateCard = {
  id: string;
  owner_id: string | null;
  name: string;
  element: string;
  secondary_element: string | null;
  tertiary_element: string | null;
  power: number;
  rarity: string;
  category?: string | null;
  image_path?: string | null;
  shared_image_path?: string | null;
  discovery_private_image_path?: string | null;
  discovery_art_status?: string | null;
  art_seed?: number | null;
  crop_x?: number | null;
  crop_y?: number | null;
  crop_zoom?: number | null;
};
export type BlessedCrateOutcome =
  | { request_id: string; outcome: 'all_rewards'; card: BlessedCrateCard; coins: 3000 | 10000; variant_tokens: 10; bonus_cosmetic?: { kind: string; key: string; name: string }; sealed_crates: number }
  | { request_id: string; outcome: 'triple_fusion'; card: BlessedCrateCard; sealed_crates: number }
  | { request_id: string; outcome: 'coins'; coins: 3000; sealed_crates: number }
  | { request_id: string; outcome: 'variant_token'; variant_tokens?: number; sealed_crates: number }
  | { request_id: string; outcome: 'unavailable'; message: string; sealed_crates: number };

export class BibleError extends Error {
  constructor(message: string, public readonly status = 0) { super(message); }
}

export async function bibleRequest<T>(action: string, options: { method?: 'GET' | 'POST'; query?: string; body?: unknown } = {}): Promise<T> {
  const { data } = await requireDb().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new BibleError('Sign in again to open the reading hub.', 401);
  const method = options.method ?? 'GET';
  let response: Response;
  try {
    response = await fetch(`/api/beast/bible/${action}${options.query ? `?${options.query}` : ''}`, {
      method,
      credentials: 'include',
      headers: { Authorization: `Bearer ${token}`, ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}) },
      body: method === 'POST' ? JSON.stringify(options.body ?? {}) : undefined,
    });
  } catch {
    throw new BibleError('Could not reach the reading service. Check your connection.');
  }
  const payload = await response.json().catch(() => null) as (T & { error?: string }) | null;
  if (!response.ok) throw new BibleError(payload?.error || `Reading request failed (${response.status}).`, response.status);
  if (payload == null) throw new BibleError('The reading service returned an empty response.', response.status);
  return payload;
}

export const bibleBooks = () => bibleRequest<{
  translation: BibleTranslationName;
  source_url: string;
  copyright_notice: string;
  translations: BibleTranslationOption[];
  default_translation: BibleTranslationId;
  books: BibleBook[];
  idle_seconds: number;
}>('books');
export const bibleAudioPosition = (bookId: string, chapter: number) =>
  bibleRequest<BibleAudioPosition>('audio-position', {
    query: `book_id=${encodeURIComponent(bookId)}&chapter=${chapter}`,
  });
export const saveBibleAudioPosition = (bookId: string, chapter: number, verse: number | null) =>
  bibleRequest<BibleAudioPosition>('audio-position', {
    method: 'POST',
    body: { book_id: bookId, chapter, verse },
  });
export const randomBibleReference = (kind: 'chapter' | 'verse', sessionId = bibleSessionId()) =>
  bibleRequest<{ book_id: string; chapter: number; verse: number | null }>(`random_${kind}`, { query: `session_id=${sessionId}` });
export function bibleSessionId() {
  const key = 'beast-fusion-bible-session';
  let id: string | null = null;
  try { id = sessionStorage.getItem(key); } catch { /* Private browsing may disable storage. */ }
  if (!id || !/^[a-f0-9-]{36}$/i.test(id)) {
    id = crypto.randomUUID();
    try { sessionStorage.setItem(key, id); } catch { /* The caller retains its session ID. */ }
  }
  return id;
}
export const bibleChapter = (book: string, chapter: number, sessionId = bibleSessionId(), translation: BibleTranslationId = 'NIV') => bibleRequest<BibleChapter>('chapter', {
  query: `book=${encodeURIComponent(book)}&chapter=${encodeURIComponent(String(chapter))}&session_id=${sessionId}&translation=${translation}`,
});
export const bibleChapterPreview = (book: string, chapter: number, translation: BibleTranslationId = 'NIV') =>
  bibleRequest<BibleChapter>('chapter_preview', {
    query: `book=${encodeURIComponent(book)}&chapter=${encodeURIComponent(String(chapter))}&translation=${translation}`,
  });
export const bibleDailyReference = (day: string) =>
  bibleRequest<BibleReference>('daily_verse', { query: `day=${encodeURIComponent(day)}` });
export const bibleState = (sessionId = bibleSessionId()) => bibleRequest<BibleReadingState>('state', { query: `session_id=${sessionId}` });
export const bibleLeaderboardState = () => bibleRequest<BibleLeaderboardState>('leaderboards');
export const bibleLeaderboardOptIn = (enabled: boolean) =>
  bibleRequest<{ show_on_leaderboards: boolean }>('leaderboard_opt_in', { method: 'POST', body: { enabled } });
export const bibleHeartbeat = (input: { session_id: string; has_text: boolean; visible: boolean; active: boolean }) =>
  bibleRequest<BibleReadingState>('heartbeat', { method: 'POST', body: input });
export const bibleClaim = (input: { session_id: string; request_id: string }) =>
  bibleRequest<BibleClaimReceipt>('claim', { method: 'POST', body: input });
export const bibleStreakClaim = (request_id: string) =>
  bibleRequest<BibleStreakReceipt>('streak_claim', { method: 'POST', body: { request_id } });
export const bibleHubVisit = () =>
  bibleRequest<BibleHubVisitStreak>('hub_visit', { method: 'POST' });
export const bibleFavoriteVerse = (input: { book_id: string; chapter: number; verse: number; translation: BibleTranslationId; enabled: boolean }) =>
  bibleRequest<{ favorite_verses: BibleVerseFavorite[] }>('favorite_verse', { method: 'POST', body: input });
export async function bibleVerseReactionState(day: string): Promise<BibleVerseReactionState> {
  const { data, error } = await requireDb().rpc('bf_bible_verse_reaction_state', { p_day: day });
  if (error) throw new BibleError(error.message);
  return data as BibleVerseReactionState;
}
export async function bibleVerseReact(day: string, active: boolean): Promise<BibleVerseReactionState> {
  const { data, error } = await requireDb().rpc('bf_bible_verse_react', { p_day: day, p_active: active });
  if (error) throw new BibleError(error.message);
  return data as BibleVerseReactionState;
}
export const biblePrayerInbox = () =>
  bibleRequest<{ requests: BiblePrayerRequest[] }>('prayer_inbox').then(result => result.requests);
export const biblePrayerNotificationState = () =>
  bibleRequest<BiblePrayerNotificationState>('prayer_notification_state');
export const biblePrayerMarkSeen = () =>
  bibleRequest<{ last_seen_at: string }>('prayer_mark_seen', { method: 'POST', body: {} });
export async function biblePrayerSubmit(input: { text: string; anonymous: boolean }): Promise<void> {
  await bibleRequest<{ ok: boolean }>('prayer_submit', { method: 'POST', body: input });
}
export async function biblePrayerReact(input: { id: string; prayed: boolean }): Promise<void> {
  await bibleRequest<{ prayer_count: number; prayed: boolean }>('prayer_react', {
    method: 'POST', body: { request_id: input.id, prayed: input.prayed },
  });
}
export async function biblePrayerDelete(id: string): Promise<void> {
  await bibleRequest<{ ok: boolean }>('prayer_delete', { method: 'POST', body: { request_id: id } });
}
export const aiDevotionalStatus = () =>
  bibleRequest<AIDevotionalStatus>('ai_devotional_status');
export const createAiDevotional = (request_id: string, session_id: string) =>
  bibleRequest<GeneratedBibleDevotional>('create_devotional', { method: 'POST', body: { request_id, session_id } });
export const submitAiDevotional = (request_id: string, devotional_id: string) =>
  bibleRequest<{ submission_id: string; status: 'pending' | 'approved' | 'rejected'; already_submitted: boolean }>(
    'ai_devotional_submit', { method: 'POST', body: { request_id, devotional_id } },
  );
export const openBlessedCrate = (request_id: string) =>
  bibleRequest<BlessedCrateOutcome>('open_crate', { method: 'POST', body: { request_id } });
