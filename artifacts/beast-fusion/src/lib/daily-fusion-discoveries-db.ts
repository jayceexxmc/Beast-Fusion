import { requireDb, type ElementType, type Rarity } from './beast-db';

export type DailyFusionDiscovery = {
  id: string;
  name: string;
  element: ElementType;
  secondary_element: ElementType | null;
  power: number;
  rarity: Rarity;
  founder_username: string;
  discovered_at: string;
  shared_image_path: string | null;
  species?: string | null;
  art_seed?: number | null;
  heart_count: number;
  hearted_by_me: boolean;
};

export async function loadDailyFusionDiscoveries() {
  const { data, error } = await requireDb().rpc('bf_daily_fusion_discoveries');
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? data as DailyFusionDiscovery[] : [];
}

export async function setDailyFusionHeart(discoveryId: string, active: boolean) {
  const { data, error } = await requireDb().rpc('bf_daily_fusion_react', {
    p_discovery_id: discoveryId,
    p_active: active,
  });
  if (error) throw new Error(error.message);
  return data as Pick<DailyFusionDiscovery, 'heart_count' | 'hearted_by_me'>;
}

export function subscribeDailyFusionDiscoveries(onChange: () => void, onConnected: (connected: boolean) => void) {
  const db = requireDb();
  const channel = db.channel(`daily-fusions:${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'bf_daily_fusion_feed' }, onChange)
    .subscribe((status) => onConnected(status === 'SUBSCRIBED'));
  return () => { void db.removeChannel(channel); };
}
