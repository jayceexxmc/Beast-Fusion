import { requireDb } from './beast-db';
import { bibleRequest } from './bible-db';

export const DEVOTIONAL_MAX_LENGTH = 1_000_000;
export type DevotionalSummary = {
  id: string; title: string; author: string; excerpt: string; published: boolean; version: number;
  updated_at: string; created_at?: string; completed_at?: string | null;
};
export type Devotional = Omit<DevotionalSummary, 'excerpt'> & { body: string; created_at: string; reading_token?: string };
export type DevotionalPage = { entries: DevotionalSummary[]; authors: string[]; total: number; page: number; page_size: number };
export type DevotionalCompletion = {
  devotional_id: string; title: string; ordinal?: number; coins: number; account_xp: number;
  completed_at: string; level_before?: number; level_after?: number; already_completed: boolean;
  rewarded?: boolean; reward_reason?: 'admin_daily_limit';
};
export type DevotionalProgressState = { completed_count: number; next_reward: number; show_public: boolean; page: number;
  entries: (Pick<DevotionalCompletion, 'devotional_id' | 'title' | 'ordinal' | 'coins' | 'account_xp' | 'completed_at'> & { available: boolean })[] };
export const DEVOTIONAL_PROGRESS_EVENT = 'beast-devotional-progress-changed';

async function call<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await requireDb().rpc(name, args);
  if (error) throw new Error(error.code === 'PGRST202'
    ? 'Devotionals are temporarily unavailable. Please try again later.'
    : error.message);
  if (data == null) throw new Error('The devotional service returned an empty response.');
  return data as T;
}
export type DevotionalSort = 'recent' | 'oldest' | 'alphabetical' | 'unread' | 'author';
export const listDevotionals = (
  search = '',
  page = 0,
  admin = false,
  options: { author?: string | null; sort?: DevotionalSort } = {},
) => call<DevotionalPage>('bf_devotional_list', {
  p_search: search, p_page: page, p_admin: admin,
  p_author: options.author ?? null, p_sort: options.sort ?? 'recent',
});
export const getAdminDevotional = (id: string) => call<Devotional>('bf_devotional_get', { p_id: id });
export const saveDevotional = (doc: Pick<Devotional, 'id' | 'version' | 'title' | 'body' | 'published' | 'author'>) =>
  call<Devotional>('bf_devotional_save', {
    p_id: doc.id, p_version: doc.version, p_title: doc.title,
    p_body: doc.body, p_published: doc.published, p_author: doc.author,
  });
export const deleteDevotional = (id: string, version: number) =>
  call<{ deleted: boolean }>('bf_devotional_delete', { p_id: id, p_version: version });
export const readDevotional = (id: string, session: string) =>
  bibleRequest<Devotional>('devotional', { query: `id=${encodeURIComponent(id)}&session_id=${encodeURIComponent(session)}` });
export const randomDevotional = (session: string) =>
  bibleRequest<{ devotional: Devotional | null }>('random_devotional', { query: `session_id=${encodeURIComponent(session)}` });
export const completeDevotional = (doc: Devotional, session: string) =>
  bibleRequest<DevotionalCompletion>('devotional_complete', { method: 'POST', body: { session_id: session, devotional_id: doc.id, reading_token: doc.reading_token } });
export const completeAiDevotional = (id: string, readingToken: string, session: string) =>
  bibleRequest<DevotionalCompletion>('ai_devotional_complete', {
    method: 'POST', body: { session_id: session, devotional_id: id, reading_token: readingToken },
  });
export const devotionalProgress = (page = 0) => bibleRequest<DevotionalProgressState>('devotional_progress', { query: `page=${page}` });
export const devotionalProfile = (id: string) => bibleRequest<{ completed_count: number | null }>('devotional_profile', { query: `profile_id=${encodeURIComponent(id)}` });
export const devotionalSharing = (enabled: boolean) =>
  bibleRequest<{ show_public: boolean }>('devotional_sharing', { method: 'POST', body: { enabled } });

export type GeneratedDevotionalSubmission = {
  id: string;
  title: string;
  body: string;
  submitted_at: string;
  submitter_name: string;
};
export const listGeneratedDevotionalSubmissions = () =>
  bibleRequest<{ submissions: GeneratedDevotionalSubmission[] }>('admin_ai_devotional_submissions');
export const reviewGeneratedDevotionalSubmission = (id: string, approve: boolean) =>
  bibleRequest<{ status: 'approved' | 'rejected'; devotional_id: string | null; already_reviewed: boolean }>(
    'admin_ai_devotional_submission_review',
    { method: 'POST', body: { submission_id: id, approve } },
  );
