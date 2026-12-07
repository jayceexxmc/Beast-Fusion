import { requireDb } from './beast-db';
export type ArenaMusic = { name: string; path: string } | null;
export type ArenaMusicTrack = { id: string; name: string; path: string; active: boolean; created_at: string };
export type MusicTarget = 'arena' | 'home' | 'raid';
export type RaidMusicScope = { kind: 'room' | 'weekly'; id: string };
export type BossRaidMusic = (NonNullable<ArenaMusic> & { custom: boolean }) | null;
export async function loadBossRaidMusic(scope: RaidMusicScope): Promise<BossRaidMusic> {
  const { data, error } = await requireDb().rpc('bf_raid_boss_music_get', { p_kind: scope.kind, p_id: scope.id });
  if (error) throw new Error(error.code === 'PGRST202' || error.code === '42883'
    ? 'Apply the per-boss raid music database update (215) before configuring boss soundtracks.' : error.message);
  return data as BossRaidMusic;
}
export async function activateBossRaidMusic(scope: RaidMusicScope, path: string | null, name: string | null) {
  const { error } = await requireDb().rpc('bf_admin_raid_boss_music', { p_kind: scope.kind, p_id: scope.id, p_path: path, p_name: name });
  if (error) throw new Error(`Could not confirm boss soundtrack activation. Refresh to check before retrying: ${error.message}`);
  window.dispatchEvent(new Event('bf:raid-music-changed'));
}
async function loadMusic(target: MusicTarget): Promise<ArenaMusic> {
  const { data, error } = await requireDb().rpc(`bf_${target}_music_get`);
  if (error) throw new Error(error.message);
  return data as ArenaMusic;
}
export const loadArenaMusic = () => loadMusic('arena');
export const loadHomeMusic = () => loadMusic('home');
export const loadRaidMusic = () => loadMusic('raid');
export async function loadArenaMusicLibrary(): Promise<ArenaMusicTrack[]> {
  const { data, error } = await requireDb().rpc('bf_arena_music_admin_list');
  if (error) throw new Error(error.code === 'PGRST202' || error.code === '42883'
    ? 'Apply the Battle Arena playlist database update (223) before managing tracks.' : error.message);
  return (data ?? []) as ArenaMusicTrack[];
}
export async function arenaMusicUrl(path: string) {
  const { data, error } = await requireDb().storage.from('arena-music').createSignedUrl(path, 7200);
  if (error) throw new Error(error.message);
  return data.signedUrl;
}
async function saveMusic(file: File | null, target: MusicTarget) {
  const path = file ? await uploadMusicFile(file) : null;
  const { error } = await requireDb().rpc(`bf_admin_${target}_music`, { p_path: path, p_name: file?.name.slice(0, 80) || null });
  if (error) throw new Error(`Could not confirm soundtrack activation. Refresh to check before retrying: ${error.message}`);
  window.dispatchEvent(new Event(`bf:${target}-music-changed`));
}
export async function uploadMusicFile(file: File): Promise<string> {
    if (!/\.mp3$/i.test(file.name) || !['audio/mpeg', 'audio/mp3', ''].includes(file.type)) throw new Error('Choose an MP3 audio file.');
    if (!file.size || file.size > 20 * 1024 * 1024) throw new Error('MP3 files must be between 1 byte and 20 MB.');
    const header = new Uint8Array(await file.slice(0, 3).arrayBuffer());
    if (!(header[0] === 0x49 && header[1] === 0x44 && header[2] === 0x33) && !(header[0] === 0xff && (header[1] & 0xe0) === 0xe0)) throw new Error('This file does not contain MP3 audio.');
    const { data: session } = await requireDb().auth.getSession();
    if (!session.session) throw new Error('Sign in again.');
    const path = `${session.session.user.id}/${crypto.randomUUID()}.mp3`;
    const { error } = await requireDb().storage.from('arena-music').upload(path, file, { contentType: 'audio/mpeg', cacheControl: '86400', upsert: false });
    if (error) throw new Error(error.message);
    return path;
}
export async function registerArenaMusic(path: string, name: string) {
  const { error } = await requireDb().rpc('bf_admin_arena_music_add', {
    p_path: path, p_name: name.slice(0, 80),
  });
  if (error) throw new Error(`Could not confirm the track was added. Refresh the library before retrying: ${error.message}`);
}
export async function addArenaMusic(file: File) {
  const path = await uploadMusicFile(file);
  await registerArenaMusic(path, file.name);
  return path;
}
export async function selectArenaMusic(id: string | null) {
  const { error } = id
    ? await requireDb().rpc('bf_admin_arena_music_select', { p_track: id })
    : await requireDb().rpc('bf_admin_arena_music', { p_path: null, p_name: null });
  if (error) throw new Error(`Could not confirm the active track. Refresh to check before retrying: ${error.message}`);
  window.dispatchEvent(new Event('bf:arena-music-changed'));
}
export async function removeArenaMusic(id: string) {
  const { error } = await requireDb().rpc('bf_admin_arena_music_remove', { p_track: id });
  if (error) throw new Error(`Could not confirm the track was removed. Refresh the library before retrying: ${error.message}`);
  window.dispatchEvent(new Event('bf:arena-music-changed'));
}
export const saveArenaMusic = (file: File | null) => file ? addArenaMusic(file) : selectArenaMusic(null);
export const saveHomeMusic = (file: File | null) => saveMusic(file, 'home');
export const saveRaidMusic = (file: File | null) => saveMusic(file, 'raid');
