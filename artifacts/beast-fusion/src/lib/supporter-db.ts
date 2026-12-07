import { requireDb } from './beast-db';

export type SupporterDailyState = {
  active: boolean;
  expires_at: string | null;
  amount: number;
  claimed_today: boolean;
  available: boolean;
  next_at: string;
};

export type SupporterDailyReceipt = {
  amount: number;
  balance: number;
  claimed_at: string;
  expires_at: string;
  already_applied: boolean;
};

export async function getSupporterDailyState(): Promise<SupporterDailyState> {
  const { data, error } = await requireDb().rpc('bf_supporter_state');
  if (error) throw error;
  return data as SupporterDailyState;
}

export async function claimSupporterDaily(requestId: string): Promise<SupporterDailyReceipt> {
  const { data, error } = await requireDb().rpc('bf_supporter_claim', { p_request: requestId });
  if (error) throw error;
  return data as SupporterDailyReceipt;
}
