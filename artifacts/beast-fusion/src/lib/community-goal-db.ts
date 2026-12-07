import { cardImageUrl, requireDb } from './beast-db';

export type CommunityGoalMetric =
  | 'cards_collected'
  | 'coins_gained'
  | 'coins_spent'
  | 'minigames_played'
  | 'battles_played'
  | 'fusions_created'
  | 'crates_opened';
export type CommunityGoalRewardKind = 'card' | 'variant' | 'trophy';

export type CommunityGoalCardPreview = {
  kind?: 'card' | 'variant';
  id: string;
  name: string;
  element: string;
  secondary_element?: string | null;
  tertiary_element?: string | null;
  rarity: string;
  power: number;
  category?: string | null;
  species?: string | null;
  scientific_name?: string | null;
  art_seed?: number | null;
  image_path?: string | null;
  shared_image_path?: string | null;
  variant_id?: string | null;
  standalone_variant_id?: string | null;
  variant_label?: string | null;
  crop_x?: number | null;
  crop_y?: number | null;
};

export type CommunityGoalTrophyPreview = {
  kind: 'trophy';
  id: string;
  name: string;
  category: 'Trophy';
  image_path: string;
  image_url?: string | null;
};

export type CommunityGoalRewardPreview = CommunityGoalCardPreview | CommunityGoalTrophyPreview;

export type CommunityGoal = {
  goal_id: string;
  week_start: string;
  week_end: string;
  title: string;
  description: string;
  metric: CommunityGoalMetric;
  target: number;
  progress: number;
  completed: boolean;
  reward_kind: CommunityGoalRewardKind;
  reward_name: string;
  reward_preview: CommunityGoalRewardPreview | null;
  recipient_count: number;
  reward_received: boolean;
  reward_claimed: boolean;
};

export type CommunityGoalSettings = {
  id: string;
  active: boolean;
  start_date: string;
  title: string;
  description: string;
  metric: CommunityGoalMetric;
  target: number;
  reward_kind: CommunityGoalRewardKind;
  reward_key: string;
  reward_name: string;
  updated_at: string;
};

export type CommunityGoalAdminWeek = {
  goal_id: string;
  week_start: string;
  active: boolean;
  title: string;
  description: string;
  metric: CommunityGoalMetric;
  target: number;
  progress: number;
  reward_kind: CommunityGoalRewardKind;
  reward_key: string;
  reward_name: string;
  completed_at: string | null;
  recipient_count: number;
};

export type CommunityGoalAdminState = {
  settings: CommunityGoalSettings[];
  current_week: CommunityGoalAdminWeek[];
  saved_setting_id?: string;
};
export type CommunityGoalSettingsInput = Omit<CommunityGoalSettings, 'updated_at' | 'id'> & { id: string | null };
export type CommunityGoalRewardOption = {
  id: string;
  name?: string;
  rarity?: string;
  power?: number;
  parent_name?: string;
  label?: string;
};
export type CommunityGoalRewardOptionPage = {
  entries: CommunityGoalRewardOption[];
  total: number;
};

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await requireDb().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export async function loadCommunityGoals(): Promise<CommunityGoal[]> {
  const goals = await rpc<CommunityGoal[]>('bf_community_weekly_goal_state');
  return Promise.all((goals ?? []).map(async goal => {
    if (goal.reward_preview?.kind !== 'trophy' || !goal.reward_preview.image_path) return goal;
    try {
      const imageUrl = await cardImageUrl(`shared:${goal.reward_preview.image_path}`);
      return { ...goal, reward_preview: { ...goal.reward_preview, image_url: imageUrl } };
    } catch {
      return goal;
    }
  }));
}
export const loadAdminCommunityGoal = () => rpc<CommunityGoalAdminState>('bf_admin_community_weekly_goal_state');
export const loadAdminCommunityGoalRewardOptions = (
  kind: 'card' | 'variant',
  search: string,
  page: number,
) => rpc<CommunityGoalRewardOptionPage>('bf_admin_community_goal_reward_options', {
  p_kind: kind,
  p_search: search,
  p_page: Math.max(0, page - 1),
});
export const saveAdminCommunityGoal = (settings: CommunityGoalSettingsInput) =>
  rpc<CommunityGoalAdminState>('bf_admin_community_weekly_goal_save', { p_payload: settings });
export const deleteAdminCommunityGoal = (goalId: string) =>
  rpc<CommunityGoalAdminState>('bf_admin_community_weekly_goal_delete', { p_goal_id: goalId });
