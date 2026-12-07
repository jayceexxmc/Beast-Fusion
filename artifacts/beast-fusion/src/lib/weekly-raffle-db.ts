import { requireDb } from '@/lib/beast-db';

export type WeeklyRaffleDraw = {
  week_start: string;
  drawn_at: string;
  total_tickets: number;
  winner_username: string | null;
  has_winner: boolean;
  awards?: WeeklyRaffleAward[];
};

export type WeeklyRafflePrize = {
  key: string;
  name: string;
  description: string;
  available: boolean;
};

export type WeeklyRaffleAward = {
  prize_key: string;
  prize_name: string;
  winner_username: string | null;
  reward: {
    kind?: string;
    name?: string;
    amount?: number;
    rarity?: string;
    finish?: string;
    form?: string;
    crate_key?: string;
    quantity?: number;
    animated?: boolean;
  };
};

export type WeeklyRaffleState = {
  server_time: string;
  week_start: string;
  week_end: string;
  week_end_at?: string;
  my_tickets: number;
  total_tickets: number;
  public_total_updated_at: string;
  coin_purchase_enabled: boolean;
  coin_ticket_price: number;
  coin_ticket_max_batch: number;
  daily_claimed: boolean;
  prizes: WeeklyRafflePrize[];
  last_draw: WeeklyRaffleDraw | null;
};

export type WeeklyRafflePurchase = WeeklyRaffleState & {
  tickets_added: number;
  coins_spent: number;
  wallet_balance: number;
  purchase_week: string;
  already_applied: boolean;
};

async function raffleRpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await requireDb().rpc(name, args);
  if (error) throw new Error(error.message || 'The weekly raffle is temporarily unavailable.');
  return data as T;
}

export function loadWeeklyRaffle(): Promise<WeeklyRaffleState> {
  return raffleRpc<WeeklyRaffleState>('bf_weekly_raffle_state');
}

export function claimWeeklyRaffleTicket(requestId: string): Promise<WeeklyRaffleState & { claim_added: boolean }> {
  return raffleRpc<WeeklyRaffleState & { claim_added: boolean }>(
    'bf_weekly_raffle_claim_daily',
    { p_request: requestId },
  );
}

export function buyWeeklyRaffleTickets(requestId: string, quantity: number): Promise<WeeklyRafflePurchase> {
  return raffleRpc<WeeklyRafflePurchase>(
    'bf_weekly_raffle_buy_tickets',
    { p_request: requestId, p_quantity: quantity },
  );
}
