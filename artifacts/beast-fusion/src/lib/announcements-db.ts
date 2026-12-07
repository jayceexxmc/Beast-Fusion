import { requireDb, CATALOG_ART_BUCKET } from './beast-db';
import { uploadSharedArt, discardFreshUpload } from './admin-db';

export type AnnouncementEmoji = { emoji: string; label: string; category: string };
export type AnnouncementReaction = { emoji: string; count: number; mine: boolean };
export type Announcement = {
  id: string; title: string; body: string; image_path: string | null; author_name: string;
  created_at: string; updated_at: string; version: number; update_number: number | null; reactions: AnnouncementReaction[];
};
export type AnnouncementsPage = { posts: Announcement[]; total: number; page: number; page_size: number; is_admin: boolean; emojis: AnnouncementEmoji[] };
export type LatestSiteUpdate = { update_number: number; title: string };
export type HomeReleaseUpdate = { update_number: number; title: string; body: string; created_at: string };
export type AnnouncementInput = { id: string; version: number; title: string; body: string; image_path: string | null; is_release_update: boolean };
async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await requireDb().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}
export const loadAnnouncements = (page = 0) => rpc<AnnouncementsPage>('bf_announcement_list', { p_page: page });
export const loadLatestSiteUpdate = () => rpc<LatestSiteUpdate | null>('bf_announcement_latest_update', {});
export const claimHomeReleaseUpdate = () => rpc<HomeReleaseUpdate | null>('bf_announcement_claim_home_update', {});
/** New posts use a stable client-generated UUID and version 0, also safe for retries. */
export async function saveAnnouncement(post: AnnouncementInput) {
  const saved = await rpc<Announcement>('bf_announcement_save', { p_payload: post });
  if (typeof saved.update_number === 'number' && typeof window !== 'undefined') {
    window.dispatchEvent(new Event('bf-release-update-published'));
  }
  return saved;
}
export const deleteAnnouncement = (id: string, version: number) =>
  rpc<{ ok: boolean }>('bf_announcement_delete', { p_id: id, p_version: version });
/** Desired membership, not a replay-sensitive toggle; one reaction per user/emoji. */
export const setAnnouncementReaction = (id: string, emoji: string, active: boolean) =>
  rpc<Announcement>('bf_announcement_react', { p_id: id, p_emoji: emoji, p_active: active });
export async function announcementImageUrl(path: string | null) {
  if (!path) return null;
  const { data, error } = await requireDb().storage.from(CATALOG_ART_BUCKET).createSignedUrl(path, 3600);
  if (error) throw new Error(error.message);
  if (!data?.signedUrl) throw new Error('Announcement image unavailable. Retry loading the page.');
  return data.signedUrl;
}
/** PNG/JPEG/WebP, maximum 8 MB, with real browser decode before persistent upload. */
export async function uploadAnnouncementImage(file: File) {
  const { validateArt } = await import('./admin-db');
  const error = validateArt(file); if (error) throw new Error(error);
  try { const bitmap = await createImageBitmap(file); bitmap.close(); }
  catch { throw new Error('This image could not be opened. Choose a valid PNG, JPEG, or WebP.'); }
  return uploadSharedArt(file);
}
export const discardFreshAnnouncementImage = discardFreshUpload;
export function subscribeAnnouncements(onChange: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const channel = requireDb().channel(`announcements-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'bf_announcements' }, () => {
      clearTimeout(timer); timer = setTimeout(onChange, 300);
    }).subscribe();
  return () => { clearTimeout(timer); void requireDb().removeChannel(channel); };
}
