import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { VariantAwardPreview } from "@/components/variant-award-preview";
import { orderQuestsForClaim } from "@/lib/reward-list-order";
import "./home-quests.css";

export type Quest = {
  id: string;
  period: "daily" | "weekly" | "lifetime";
  title: string;
  description: string;
  progress: number;
  target: number;
  completed: boolean;
  claimed: boolean;
  canChange?: boolean;
  rewards: {
    coins: number;
    accountXp: number;
    mythicPlusCrates?: number;
    randomCrates?: number;
    fusionCells?: number;
  };
};

export type QuestClaimReceipt = {
  daily_completion_fusion_cell?: number;
  variant_reward?: {
    kind: "variant";
    variant: { id: string; label: string; parent_name?: string | null };
  } | {
    kind: "variant_token";
    quantity: number;
  };
};

export type HomeQuestsProps = {
  quests: Quest[];
  loading: boolean;
  error: string;
  busyQuestId: string | null;
  busyChangeQuestId: string | null;
  onClaim: (questId: string, period: Quest["period"]) => Promise<QuestClaimReceipt | null>;
  onChange: (questId: string) => Promise<void>;
  onRetry: () => void;
};

type Period = Quest["period"];
type QuestView = "current" | "lifetime";

const periods: { id: QuestView; label: string; hint: string }[] = [
  { id: "current", label: "Daily + weekly", hint: "Both boards" },
  { id: "lifetime", label: "Lifelong", hint: "Progress that stays" },
];

function formatReward(amount: number | undefined, label: string) {
  if (!amount) return null;
  return `${amount.toLocaleString()} ${label}`;
}

function QuestRewards({ quest }: { quest: Quest }) {
  const rewards = [
    formatReward(quest.rewards.coins, "coins"),
    formatReward(quest.rewards.accountXp, "account XP"),
    formatReward(quest.rewards.mythicPlusCrates, "Mythic+ crates"),
    formatReward(quest.rewards.randomCrates, "random crates"),
    formatReward(quest.rewards.fusionCells, "fusion cells"),
  ].filter((reward): reward is string => reward !== null);

  return (
    <div className="home-quest-rewards" aria-label={`Rewards: ${rewards.join(", ")}`}>
      <span className="home-quest-reward-label">Rewards</span>
      <div className="home-quest-reward-list">
        {rewards.map((reward) => (
          <span className="home-quest-reward" key={reward}>{reward}</span>
        ))}
      </div>
    </div>
  );
}

function QuestCard({
  quest,
  busy,
  actionBusy,
  changing,
  onClaim,
  onChange,
}: {
  quest: Quest;
  busy: boolean;
  actionBusy: boolean;
  changing: boolean;
  onClaim: (questId: string, period: Period) => void;
  onChange: (questId: string) => void;
}) {
  const progress = Math.max(0, quest.progress);
  const target = Math.max(0, quest.target);
  const percent = target > 0 ? Math.min(100, Math.round((progress / target) * 100)) : quest.completed ? 100 : 0;
  const canClaim = quest.completed && !quest.claimed && !actionBusy;
  const status = changing ? "Changing…" : busy ? "Claiming…" : quest.claimed ? "Reward claimed" : quest.completed ? "Complete" : "In progress";
  const progressText = target > 0
    ? `${Math.min(progress, target).toLocaleString()} of ${target.toLocaleString()}`
    : quest.completed ? "Complete" : "Not started";

  return (
    <article className={`home-quest-card${quest.completed ? " is-complete" : ""}`} data-testid={`card-home-quest-${quest.id}`}>
      <div className="home-quest-card-top">
        <div className="home-quest-copy">
          <h3 data-testid={`text-home-quest-title-${quest.id}`}>{quest.title}</h3>
          <p>{quest.description}</p>
        </div>
        <span className={`home-quest-status${quest.claimed ? " is-claimed" : quest.completed ? " is-complete" : ""}`} role="status">
          {busy ? "Claiming…" : status}
        </span>
      </div>

      <div className="home-quest-progress">
        <div className="home-quest-progress-meta">
          <span>Progress</span>
          <span>{progressText}</span>
        </div>
        <progress
          className="home-quest-progress-track"
          value={percent}
          max={100}
          aria-label={`${quest.title} progress`}
          aria-valuetext={`${progressText} (${percent}%)`}
          data-testid={`progress-home-quest-${quest.id}`}
        />
      </div>

      <div className="home-quest-card-bottom">
        <QuestRewards quest={quest} />
        <div className="home-quest-actions">
          <button
            type="button"
            className={`home-quest-claim${quest.claimed ? " is-claimed" : ""}`}
            disabled={!canClaim}
            onClick={() => onClaim(quest.id, quest.period)}
            aria-label={quest.claimed ? `Reward claimed for ${quest.title}` : `Claim reward for ${quest.title}`}
            data-testid={`button-claim-quest-${quest.id}`}
          >
            {busy ? "Claiming…" : quest.claimed ? "Claimed" : quest.completed ? "Claim reward" : "In progress"}
          </button>
          {quest.period === "daily" && quest.canChange && (
            <button
              type="button"
              className="home-quest-reroll"
              disabled={actionBusy}
              onClick={() => onChange(quest.id)}
              aria-label={`Change daily quest: ${quest.title}`}
              data-testid={`button-change-daily-quest-${quest.id}`}
            >
              {changing ? "Changing…" : "Change quest"}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

function QuestSkeleton() {
  return (
    <div className="home-quest-skeleton-list" aria-label="Loading quests" aria-busy="true">
      {[0, 1, 2].map((item) => (
        <div className="home-quest-skeleton" key={item}>
          <span />
          <span />
          <span />
        </div>
      ))}
    </div>
  );
}

export default function HomeQuests({
  quests,
  loading,
  error,
  busyQuestId,
  busyChangeQuestId,
  onClaim,
  onChange,
  onRetry,
}: HomeQuestsProps) {
  const [activePeriod, setActivePeriod] = useState<QuestView>("current");
  const [variantAward, setVariantAward] = useState<QuestClaimReceipt["variant_reward"] | null>(null);
  const [condensed, setCondensed] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem("bf:field-assignments:condensed") === "true";
    } catch {
      return false;
    }
  });
  const selectedPeriod = periods.find((period) => period.id === activePeriod) ?? periods[0];
  const visibleQuests = orderQuestsForClaim(
    quests.filter((quest) =>
      activePeriod === "current" ? quest.period !== "lifetime" : quest.period === "lifetime",
    ),
  );
  const completeCount = visibleQuests.filter((quest) => quest.completed).length;
  const toggleCondensed = () => {
    const next = !condensed;
    setCondensed(next);
    try {
      window.localStorage.setItem("bf:field-assignments:condensed", String(next));
    } catch {
      // Keep the in-memory choice when browser storage is unavailable.
    }
  };
  const claimQuest = async (questId: string, period: Period) => {
    setVariantAward(null);
    const receipt = await onClaim(questId, period);
    if (receipt?.variant_reward?.kind === "variant") setVariantAward(receipt.variant_reward);
  };

  return (
    <section className="home-quests" aria-labelledby="home-quests-title" data-testid="section-home-quests">
      <header className="home-quests-header">
        <div>
          <span className="home-quests-eyebrow">Field assignments</span>
          <h2 id="home-quests-title">Quest board</h2>
          <p>Take on a task and collect its reward when you finish.</p>
        </div>
        <div className="home-quests-header-actions">
          {!loading && !error && visibleQuests.length > 0 && (
            <span className="home-quests-summary" aria-live="polite">
              {completeCount} of {visibleQuests.length} complete
            </span>
          )}
          <button
            type="button"
            className="home-quests-toggle"
            aria-expanded={!condensed}
            aria-controls="home-quests-content"
            onClick={toggleCondensed}
            data-testid="button-toggle-home-quests"
          >
            {condensed ? <ChevronDown aria-hidden="true" /> : <ChevronUp aria-hidden="true" />}
            {condensed ? "Expand" : "Condense"}
          </button>
        </div>
      </header>

      <div className="home-quests-content" id="home-quests-content" hidden={condensed}>
        <div className="home-quests-tabs" role="tablist" aria-label="Quest periods">
          {periods.map((period) => {
            const periodQuests = period.id === "current"
              ? quests.filter((quest) => quest.period !== "lifetime")
              : quests.filter((quest) => quest.period === "lifetime");
            const count = periodQuests.length;
            const claimableCount = periodQuests.filter((quest) => quest.completed && !quest.claimed).length;
            const selected = activePeriod === period.id;
            return (
              <button
                type="button"
                role="tab"
                id={`home-quests-tab-${period.id}`}
                aria-selected={selected}
                aria-controls="home-quests-panel"
                tabIndex={selected ? 0 : -1}
                className={`home-quests-tab${selected ? " is-active" : ""}`}
                onClick={() => setActivePeriod(period.id)}
                key={period.id}
                data-testid={`tab-home-quests-${period.id}`}
              >
                <span className="home-quests-tab-label">{period.label}</span>
                <span className="home-quests-tab-detail">{period.hint}</span>
                <span
                  className={`home-quests-tab-count${claimableCount > 0 ? " has-claimable" : ""}`}
                  aria-label={`${count} quests${claimableCount > 0 ? `, ${claimableCount} ready to claim` : ""}`}
                >
                  {claimableCount > 0 && <span className="home-quests-ready-dot" aria-hidden="true" />}
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div
          className="home-quests-panel"
          id="home-quests-panel"
          role="tabpanel"
          aria-labelledby={`home-quests-tab-${activePeriod}`}
          tabIndex={0}
        >
        {loading ? (
          <QuestSkeleton />
        ) : error ? (
          <div className="home-quests-message is-error" role="alert">
            <div>
              <h3>Quests could not load</h3>
              <p>{error}</p>
            </div>
            <button type="button" className="home-quests-retry" onClick={onRetry} data-testid="button-retry-home-quests">
              Try again
            </button>
          </div>
        ) : visibleQuests.length === 0 ? (
            <div className="home-quests-message is-empty" data-testid={`empty-home-quests-${activePeriod}`}>
              <span className="home-quests-empty-mark" aria-hidden="true">—</span>
              <div>
                <h3>No {selectedPeriod.label.toLowerCase()} quests right now</h3>
                <p>Check back later for new assignments.</p>
              </div>
            </div>
        ) : activePeriod === "current" ? (
          <div className="home-quest-groups">
            {(["daily", "weekly"] as const).map((period) => {
              const group = visibleQuests.filter((quest) => quest.period === period);
              const label = period === "daily" ? "Daily quests" : "Weekly quest";
              const hint = period === "daily"
                ? "Complete each for 1,000 coins and 500 XP. Claim all 3 for an extra Fusion Cell."
                : "Finish one challenge for the full weekly reward.";
              return (
                <section className="home-quest-group" key={period} aria-labelledby={`home-quest-group-${period}`}>
                  <header className="home-quest-group-header">
                    <div>
                      <h3 id={`home-quest-group-${period}`}>{label}</h3>
                      <p>{hint}</p>
                    </div>
                    <span>{group.filter((quest) => quest.completed).length}/{group.length}</span>
                  </header>
                  {group.length > 0 ? (
                    <div className="home-quest-list">
                      {group.map((quest) => (
                <QuestCard
                          quest={quest}
                          busy={busyQuestId === quest.id}
                          actionBusy={busyQuestId !== null || busyChangeQuestId !== null}
                          changing={busyChangeQuestId === quest.id}
                  onClaim={(questId, period) => void claimQuest(questId, period)}
                          onChange={(questId) => void onChange(questId)}
                          key={quest.id}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="home-quests-message is-empty">
                      <div>
                        <h3>No {period} quests right now</h3>
                        <p>Check back later for new assignments.</p>
                      </div>
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        ) : (
          <>
            <p className="home-quest-variant-note" data-testid="text-lifelong-variant-bonus">
              Every milestone gives 500 coins, 500 account XP, and a random crate. Every third also gives a Fusion Cell; every fifth gives a random unowned variant or a Variant Token.
            </p>
            <div className="home-quest-list">
              {visibleQuests.map((quest) => (
                <QuestCard
                  quest={quest}
                  busy={busyQuestId === quest.id}
                  actionBusy={busyQuestId !== null || busyChangeQuestId !== null}
                  changing={busyChangeQuestId === quest.id}
                  onClaim={(questId, period) => void claimQuest(questId, period)}
                  onChange={(questId) => void onChange(questId)}
                  key={quest.id}
                />
              ))}
            </div>
          </>
        )}
        </div>
        {variantAward?.kind === "variant" && (
          <section className="home-quest-variant-result" aria-labelledby="home-quest-variant-result-title" data-testid="panel-lifelong-variant-reward">
            <div className="home-quest-variant-result-copy">
              <div>
                <span className="home-quests-eyebrow">Fifth milestone bonus</span>
                <h3 id="home-quest-variant-result-title">Variant added to your collection</h3>
                <p>{variantAward.variant.parent_name ? `${variantAward.variant.parent_name} · ` : ""}{variantAward.variant.label}</p>
              </div>
              <button type="button" className="home-quest-variant-dismiss" onClick={() => setVariantAward(null)}>
                Close
              </button>
            </div>
            <VariantAwardPreview
              variantId={variantAward.variant.id}
              label={variantAward.variant.label}
              testId="home-quest-variant-card"
            />
          </section>
        )}
      </div>
    </section>
  );
}
