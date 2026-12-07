import { requireDb } from "./beast-db";
import type { Quest, QuestClaimReceipt } from "@/components/home-quests";

export async function loadPlayerQuests(): Promise<Quest[]> {
  const db = requireDb();
  const [stateResult, changeResult] = await Promise.all([
    db.rpc("bf_quest_state"),
    db.rpc("bf_quest_daily_change_available"),
  ]);
  if (stateResult.error) throw stateResult.error;
  if (changeResult.error) throw changeResult.error;
  if (!Array.isArray(stateResult.data)) throw new Error("Quest progress could not be loaded.");
  const canChangeDaily = changeResult.data === true;
  return (stateResult.data as Quest[]).map((quest) => ({
    ...quest,
    canChange: quest.period === "daily" && canChangeDaily && !quest.completed && !quest.claimed,
  }));
}

export async function claimPlayerQuest(questId: string, period: Quest["period"]): Promise<QuestClaimReceipt> {
  const { data, error } = await requireDb().rpc("bf_quest_claim", {
    p_quest_id: questId,
    p_period: period,
  });
  if (error) throw error;
  return (data ?? {}) as QuestClaimReceipt;
}

export async function changePlayerDailyQuest(questId: string): Promise<boolean> {
  const { data, error } = await requireDb().rpc("bf_quest_reroll_daily", {
    p_quest_id: questId,
  });
  if (error) throw error;
  return (data as { changed?: boolean } | null)?.changed === true;
}

export async function recordBibleHubVisit(): Promise<void> {
  const { error } = await requireDb().rpc("bf_quest_visit_bible");
  if (error) throw error;
}
