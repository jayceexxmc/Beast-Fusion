import { requireDb } from "./beast-db";

export type BibleTriviaStatus = "ready" | "playing" | "paused" | "revealing" | "ended";
export type BibleTriviaEndReason =
  | "three_strikes" | "set_complete" | "browser_left" | "week_closed" | "offline_complete" | null;
export type BibleTriviaSet = {
  id: string;
  title: string;
  description: string;
  total: 120;
  answered: number;
  completed: boolean;
};
export type BibleTriviaOption = { id: string; text: string };
export type BibleTriviaQuestion = {
  id: string;
  question_id: string;
  prompt: string;
  options: BibleTriviaOption[];
  deadline_at: string | null;
};
export type BibleTriviaOfflineQuestion = BibleTriviaQuestion & {
  correct_id: string;
  correct_answer: string;
  reference: string;
  explanation: string;
};
export type BibleTriviaOfflinePack = {
  offline_session_id: string;
  run_id: string;
  expires_at: string;
  questions: BibleTriviaOfflineQuestion[];
  state: BibleTriviaState;
};
export type BibleTriviaOfflineSummary = {
  version: 1;
  answered_count: number;
  wrong_answers: { turn: number; question_id: string; choice_id: string | null }[];
};
export type BibleTriviaCosmeticReward = {
  id: string;
  key: string;
  kind: "border" | "sticker" | "name_color";
  name: string;
  symbol: string;
};
export type BibleTriviaFeedback = {
  selected_id: string | null;
  correct_id: string;
  is_correct: boolean;
  correct_answer: string;
  reference: string;
  explanation: string;
  heart_restored: boolean;
  receipt: {
    account_xp: number;
    coins: number;
    milestone_bonus_xp?: number;
    milestone_bonus_coins?: number;
    timeout?: boolean;
    completion_reward?: BibleTriviaCosmeticReward | null;
  };
};
export type BibleTriviaState = {
  run: {
    id: string;
    set_id: string;
    week_start: string;
    started_at: string;
    status: Exclude<BibleTriviaStatus, "ready">;
    score: number;
    wrong_answers: number;
    correct_streak: number;
    end_reason: BibleTriviaEndReason;
    offline_session_id?: string | null;
  } | null;
  status: BibleTriviaStatus;
  score: number;
  wrong_answers: number;
  correct_streak: number;
  best_score: number;
  end_reason: BibleTriviaEndReason;
  selected_set: string | null;
  question: BibleTriviaQuestion | null;
  feedback: BibleTriviaFeedback | null;
  sets: BibleTriviaSet[];
  server_time: string;
};

export class BibleTriviaError extends Error {
  constructor(message: string, public status = 0) { super(message); }
}

async function request<T = BibleTriviaState>(action: string, body?: unknown, keepalive = false): Promise<T> {
  const { data, error } = await requireDb().auth.getSession();
  if (error || !data.session) throw new BibleTriviaError("Sign in to play Bible Trivia.", 401);
  let response: Response;
  try {
    response = await fetch(`${import.meta.env.BASE_URL}api/beast/bible-trivia/${action}`, {
      method: action === "state" ? "GET" : "POST",
      headers: {
        Authorization: `Bearer ${data.session.access_token}`,
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      ...(keepalive ? { keepalive: true } : {}),
    });
  } catch {
    throw new BibleTriviaError("Could not reach Bible Trivia. Check your connection and try again.");
  }
  const value = await response.json().catch(() => null) as { error?: string } | null;
  if (!response.ok) throw new BibleTriviaError(value?.error || "Bible Trivia request failed.", response.status);
  if (!value) throw new BibleTriviaError("Bible Trivia could not be loaded. Please try again.");
  return value as T;
}

export const bibleTriviaState = () => request("state");
export const bibleTriviaStart = (setId: string) => request("start", { set_id: setId });
export const bibleTriviaOfflinePrepare = (setId: string) => request<BibleTriviaOfflinePack>("offline_prepare", { set_id: setId });
export const bibleTriviaOfflineComplete = (
  sessionId: string,
  requestId: string,
  answers: BibleTriviaOfflineSummary,
) => request<BibleTriviaState>("offline_complete", { session_id: sessionId, request_id: requestId, answers });
export const bibleTriviaAnswer = (questionId: string, choiceId: string | null) =>
  request("answer", { question_id: questionId, choice_id: choiceId });
export const bibleTriviaNext = () => request("next", {});
export const bibleTriviaPause = () => request("pause", {});
export const bibleTriviaResume = () => request("resume", {});
export const bibleTriviaLeave = () => request("leave", {});
export async function bibleTriviaLeaveBeacon() {
  try { await request("leave", {}, true); } catch { /* Navigation cleanup is best-effort. */ }
}
