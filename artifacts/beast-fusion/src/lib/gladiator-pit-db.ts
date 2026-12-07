import { requireDb } from './beast-db';

export type GladiatorFighter = {
  identity: string;
  name: string;
  image_path: string;
  element: string | null;
  rarity: string;
  power: number;
  profit_multiplier_milli: number;
  win_chance_bps: number;
};
export type GladiatorBet = {
  id: string;
  fight_id: string;
  fighter_identity: string;
  wager: number;
  coin_shields_used?: number;
  profit_multiplier_milli: number;
  profit_at_risk: number;
  status: 'open' | 'won' | 'lost' | 'cancelled';
  profit: number;
  account_xp: number;
  reward_claimed_at: string | null;
  loss_accepted_at: string | null;
  created_at: string;
  settled_at: string | null;
};
export type GladiatorFight = {
  id: string;
  hour_start: string;
  hour_end: string;
  status: 'open' | 'settled';
  winner_identity: string | null;
  settled_at: string | null;
  fighters: GladiatorFighter[];
};
export type GladiatorHistory = GladiatorBet & {
  hour_start: string;
  fighter_a: Omit<GladiatorFighter, 'profit_multiplier_milli' | 'win_chance_bps'>;
  fighter_b: Omit<GladiatorFighter, 'profit_multiplier_milli' | 'win_chance_bps'>;
  winner_identity: string | null;
};
export type GladiatorState = {
  balance: number;
  fight: GladiatorFight | null;
  bet: GladiatorBet | null;
  history: GladiatorHistory[];
  server_time: string;
};

async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await requireDb().rpc(name, args ?? {});
  if (error) throw new Error(error.message);
  return data as T;
}

export const gladiatorState = () => rpc<GladiatorState>('bf_gladiator_state');
export const gladiatorAction = (
  action: 'bet' | 'cancel' | 'claim',
  payload: Record<string, unknown>,
  requestId: string = crypto.randomUUID(),
) => rpc<{ fight_id: string; bet_id: string; wager: number; profit_at_risk: number; loss_total: number; refund_total?: number; status: string }>(
  'bf_gladiator_action',
  { p_action: action, p_payload: { ...payload, request_id: requestId } },
);
