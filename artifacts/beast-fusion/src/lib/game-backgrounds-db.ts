import { requireDb, CATALOG_ART_BUCKET, cardImageUrl, SHARED_ART_PREFIX } from './beast-db';
import { validateArt, discardFreshUpload } from './admin-db';

export type HubBackgroundTarget = 'hub_care_den' | 'hub_market' | 'hub_minigames' | 'hub_bible' | 'hub_fusion_lab';
export type BackgroundTarget = 'arena_air' | 'arena_water' | 'arena_earth' | 'youknow' | 'blackjack' | HubBackgroundTarget;
export type GameBackground = { id: string; target: BackgroundTarget; name: string; image_path: string; created_at: string; updated_at: string; is_active: boolean };
export async function loadGameBackgrounds(): Promise<GameBackground[]> {
  const { data, error } = await requireDb().rpc('bf_backgrounds');
  if (error) throw new Error(error.message);
  return (data ?? []) as GameBackground[];
}
export async function saveGameBackground(payload: { id?: string; request_id: string; target: BackgroundTarget; name: string; image_path: string }) {
  const { data, error } = await requireDb().rpc('bf_admin_background', { p_action: 'save', p_payload: payload });
  if (error) throw new Error(error.message);
  window.dispatchEvent(new Event('bf:backgrounds-changed'));
  return data as { id: string; backgrounds: GameBackground[] };
}
export async function removeGameBackground(id: string) {
  const { data, error } = await requireDb().rpc('bf_admin_background', { p_action: 'remove', p_payload: { id } });
  if (error) throw new Error(error.message);
  window.dispatchEvent(new Event('bf:backgrounds-changed'));
  return data as { id: string; backgrounds: GameBackground[] };
}
export async function setHubBackgroundActive(id: string, active: boolean) {
  const { data, error } = await requireDb().rpc('bf_admin_background', { p_action: active ? 'activate' : 'deactivate', p_payload: { id } });
  if (error) throw new Error(error.message);
  window.dispatchEvent(new Event('bf:backgrounds-changed'));
  return data as { id: string; backgrounds: GameBackground[] };
}
export async function uploadGameBackground(file: File): Promise<string> {
  const err = validateArt(file); if (err) throw new Error(err);
  if (!file.size) throw new Error('The image file is empty.');
  const ext = file.type === 'image/jpeg' ? 'jpg' : file.type.split('/')[1];
  const path = `backgrounds/${crypto.randomUUID()}.${ext}`;
  const { error } = await requireDb().storage.from(CATALOG_ART_BUCKET).upload(path, file, { contentType: file.type, cacheControl: '86400', upsert: false });
  if (error) throw new Error(error.message);
  return path;
}
export const backgroundImageUrl = (path: string) => cardImageUrl(SHARED_ART_PREFIX + path);
export { discardFreshUpload };
