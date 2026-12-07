import { requireDb } from '@/lib/beast-db';
import type { TrophyWarsRealm } from '@/lib/trophy-wars-maps';

export type TrophyWarsRealmMusic = {
  realm: TrophyWarsRealm;
  name: string;
  path: string;
  updated_at: string;
};

export async function loadTrophyWarsRealmMusic(realm: TrophyWarsRealm) {
  const { data, error } = await requireDb().rpc('bf_trophy_wars_music_get', { p_realm: realm });
  if (error) throw new Error(error.message);
  return data as Pick<TrophyWarsRealmMusic, 'realm' | 'name' | 'path'> | null;
}

export async function loadTrophyWarsRealmMusicAdmin() {
  const { data, error } = await requireDb().rpc('bf_admin_trophy_wars_music_list');
  if (error) throw new Error(error.message);
  return (data ?? []) as TrophyWarsRealmMusic[];
}

export async function setTrophyWarsRealmMusic(realm: TrophyWarsRealm, path: string | null, name: string | null) {
  const { error } = await requireDb().rpc('bf_admin_trophy_wars_music_set', {
    p_realm: realm,
    p_path: path,
    p_name: name,
  });
  if (error) throw new Error(error.message);
  window.dispatchEvent(new Event('bf:trophy-wars-music-changed'));
}
