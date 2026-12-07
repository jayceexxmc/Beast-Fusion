import { requireDb } from './beast-db';

export type CardArtReportCard = {
  id: string;
  name: string;
  category?: string | null;
  rarity?: string | null;
  element?: string | null;
  power?: number | null;
  identity?: string | null;
  source_catalog_id?: string | null;
  fakimal_catalog_id?: string | null;
  variant_id?: string | null;
  standalone_variant_id?: string | null;
  shared_image_path?: string | null;
  image_path?: string | null;
  art_seed?: number | null;
};

export type CardArtReport = {
  id: string;
  card_key: string;
  card_name: string;
  card_category: string | null;
  card_rarity: string | null;
  card_element: string | null;
  card_power: number | null;
  art_path: string | null;
  reason: string;
  status: 'pending' | 'resolved' | 'dismissed';
  reporter_id: string | null;
  reporter_name: string;
  created_at: string;
  muted: boolean;
};

export type CardArtReportMute = {
  user_id: string;
  username: string;
  reason: string;
  created_at: string;
};

export type CardArtReportQueue = {
  reports: CardArtReport[];
  muted_users: CardArtReportMute[];
};

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await requireDb().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

function artIdentity(card: CardArtReportCard): string {
  if (card.identity) return card.identity;
  if (card.variant_id) return `variant:${card.variant_id}`;
  if (card.standalone_variant_id) return `variant:${card.standalone_variant_id}`;
  if (card.source_catalog_id) return `${card.category || 'Card'}:${card.source_catalog_id}`;
  if (card.fakimal_catalog_id) return `Fakimal:${card.fakimal_catalog_id}`;
  return `${card.category || 'Card'}:${card.shared_image_path || card.image_path || card.id}`;
}

export async function submitCardArtReport(
  card: CardArtReportCard,
  reason: string,
  requestId: string,
) {
  const result = await rpc<{ id: string; already_applied: boolean }>('bf_card_art_report_create', {
    p_request_id: requestId,
    p_card: {
      card_key: artIdentity(card),
      id: card.id,
      name: card.name,
      category: card.category ?? null,
      rarity: card.rarity ?? null,
      element: card.element ?? null,
      power: card.power ?? null,
      identity: card.identity ?? null,
      shared_image_path: card.shared_image_path ?? null,
      image_path: card.image_path ?? null,
      art_seed: card.art_seed ?? null,
    },
    p_reason: reason.trim(),
  });
  if (!result || typeof result.id !== 'string' || typeof result.already_applied !== 'boolean') {
    throw new Error('Could not confirm your report. Retry to check the same request safely.');
  }
  return result;
}

export const loadCardArtReports = (reportId?: string | null) =>
  rpc<CardArtReportQueue>('bf_card_art_reports_admin', {
    p_report_id: reportId || null,
  });

export const updateCardArtReport = (reportId: string, status: 'resolved' | 'dismissed') =>
  rpc<{ id: string; status: 'resolved' | 'dismissed'; already_applied: boolean }>(
    'bf_card_art_report_review',
    { p_report_id: reportId, p_status: status },
  );

export const setCardArtReportMute = (userId: string, muted: boolean, reason = '') =>
  rpc<{ muted: boolean }>('bf_card_art_report_mute', {
    p_user_id: userId,
    p_muted: muted,
    p_reason: reason.trim(),
  });
