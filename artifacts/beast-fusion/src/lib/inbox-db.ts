import { requireDb } from './beast-db';
import type { CardRecord } from './beast-db';
import type { CrateOpening } from './economy-db';
import type { VariantCardLookup } from './daily-spinner-db';

export type InboxGiftKind = 'coins' | 'fusion_cells' | 'food' | 'medals' | 'gems' | 'pet_pills' | 'coin_shields' | 'variant_tokens' | 'custom_voucher' | 'card' | 'variant' | 'cosmetic' | 'avatar_cosmetic' | 'crate' | 'trophy' | 'shop_item' | 'blessed_crate' | 'raid_variant' | 'youknow_mythic' | 'minigame_weekly_mythic' | 'minigame_weekly_unowned_card' | 'minigame_league_card' | 'minigame_league_variant';
/** Server-only kinds admins can never attach. */
export type AdminInboxGiftKind = Exclude<InboxGiftKind, 'pet_pills' | 'coin_shields' | 'variant_tokens' | 'custom_voucher' | 'avatar_cosmetic' | 'blessed_crate' | 'raid_variant' | 'youknow_mythic' | 'minigame_weekly_mythic' | 'minigame_weekly_unowned_card' | 'minigame_league_card' | 'minigame_league_variant'>;
export type InboxGift = {
  kind: InboxGiftKind; quantity: number; key?: string; name: string; cosmetic_type?: string;
  finish?: 'standard' | 'golden' | 'monochrome';
  form?: 'standard' | 'invaluable' | 'monochrome';
};
export type InboxGiftInput = Omit<InboxGift, 'name' | 'kind'> & { kind: AdminInboxGiftKind };
export type InboxShopGiftResult = {
  sku: string;
  name: string;
  quantity: number;
  result: Record<string, unknown>;
};
export type InboxMythicCard = Pick<CardRecord, 'id' | 'name'> & Partial<CardRecord> & {
  source_catalog_id?: string | null;
  copies?: number;
};
export type InboxLeagueReward = {
  kind: 'card' | 'variant' | 'variant_token';
  rarity?: string;
  card?: Pick<CardRecord, 'id' | 'name' | 'element' | 'power'> & Partial<CardRecord> & { shared_name?: string | null };
  variant?: VariantCardLookup;
  quantity?: number;
};
export type InboxGladiatorFighter = {
  identity: string;
  name: string;
  image_path?: string | null;
  element?: string | null;
  rarity?: string | null;
  power?: number | null;
};
export type InboxGladiatorResult = {
  fighter_a: InboxGladiatorFighter;
  fighter_b: InboxGladiatorFighter;
  winner_identity: string;
};
export type InboxBfaGradeResult = {
  card_id: string;
  grade_copy_id: string;
  grade: number;
  is_regrade: boolean;
  card: Partial<CardRecord> | null;
};
export type InboxClaim = { gifts: InboxGift[]; openings: CrateOpening[]; stored_crates?: { crate_key: string; name: string; quantity: number }[]; already_applied?: boolean; trade_delivery?: boolean; mythic_cards?: InboxMythicCard[]; weekly_unowned_card?: InboxMythicCard; league_reward?: InboxLeagueReward; shop_items?: InboxShopGiftResult[] };
export type InboxMessage = {
  id: string; title: string; body: string; sender_name: string; sent_at: string;
  audience: 'player' | 'all'; read_at: string | null; claimed_at: string | null;
  gifts: InboxGift[]; rewards: InboxClaim | null;
  gladiator_result?: InboxGladiatorResult | null;
  bfa_grade_result?: InboxBfaGradeResult | null;
  /** Optional local in-app link supplied server-side, e.g. /admin?review=id or /collection. */
  action_path?: string | null;
  /** Only set for private messages sent through the friend-message endpoint. */
  friend_sender_id?: string | null;
};
export type InboxPage = { messages: InboxMessage[]; total: number; unread: number; unclaimed: number; page: number };
export type InboxFilter = 'all' | 'bfa_grade_results';
export type InboxSend = { request_id: string; audience: 'player' | 'all'; target_id?: string; title: string; body: string; gifts: InboxGiftInput[] };
async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await requireDb().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}
export const loadInbox = (page = 0, filter: InboxFilter = 'all') =>
  rpc<InboxPage>('bf_inbox_list', { p_page: page, p_filter: filter });
export const readInboxMessage = (id: string) => rpc<{ ok: boolean }>('bf_inbox_read', { p_message: id });
export const markAllInboxRead = () => rpc<{ marked: number }>('bf_inbox_mark_all_read');
export const claimInboxGifts = (id: string) => rpc<InboxClaim>('bf_inbox_claim', { p_message: id });
export const deleteInboxMessage = (id: string) => rpc<{ ok: boolean }>('bf_inbox_delete', { p_message: id });
export const deleteMinigameInboxMessages = () => rpc<{ deleted: number }>('bf_inbox_delete_minigame_messages');
export const deleteMinigameWeeklyResults = () => rpc<{ deleted: number }>('bf_inbox_delete_minigame_weekly_results');
export const sendInboxMessage = (payload: InboxSend) =>
  rpc<{ id: string; recipients: number; already_applied: boolean }>('bf_inbox_send', { p_payload: payload });
export const inboxSentMessages = (page = 0) =>
  rpc<{ messages: (InboxMessage & { recipients: number; read_count: number; claimed_count: number })[]; total: number }>('bf_inbox_sent', { p_page: page });

export type FriendInboxSend = { request_id: string; target_id: string; title: string; body: string };
export async function sendFriendInboxMessage(payload: FriendInboxSend) {
  const result = await rpc<{ id: string; already_applied: boolean }>('bf_friend_inbox_send', { p_payload: payload });
  if (!result || typeof result.id !== 'string' || typeof result.already_applied !== 'boolean')
    throw new Error('Could not confirm your message was sent. Retry to check the same message safely.');
  return result;
}
