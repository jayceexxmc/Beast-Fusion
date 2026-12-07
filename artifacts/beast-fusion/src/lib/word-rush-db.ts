import type { WordRushBoardAdvance, WordRushReward, WordRushRound } from "@workspace/api-client-react";
import type { WordRushEntry, WordRushGridSize } from "@workspace/game-engines/word-rush";
import { requireDb } from "./beast-db";

async function postWordRush<T>(action: "start" | "advance" | "refresh" | "finish", body: Record<string, unknown>): Promise<T> {
  const { data, error } = await requireDb().auth.getSession();
  const token = data.session?.access_token;
  if (error || !token) throw new Error("Sign in again to play Word Rush.");

  let response: Response;
  try {
    response = await fetch(`/api/beast/word-rush/${action}`, {
      method: "POST",
      credentials: "include",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Could not reach the Word Rush service. Your round is saved on this device; retry when you are connected.");
  }

  const payload = await response.json().catch(() => null) as { error?: string } | null;
  if (!response.ok) throw new Error(payload?.error || `Word Rush request failed (${response.status}).`);
  if (!payload) throw new Error("The Word Rush service returned an empty response.");
  return payload as T;
}

export const startWordRushRound = (grid_size: WordRushGridSize) =>
  postWordRush<WordRushRound>("start", { request_id: crypto.randomUUID(), grid_size });

export const advanceWordRushBoard = (round_id: string, request_id: string, words: WordRushEntry[]) =>
  postWordRush<WordRushBoardAdvance>("advance", { round_id, request_id, words });

export const refreshWordRushBoard = (round_id: string, request_id: string, words: WordRushEntry[]) =>
  postWordRush<WordRushBoardAdvance>("refresh", { round_id, request_id, words });

export const finishWordRushRound = (round_id: string, request_id: string, words: WordRushEntry[]) =>
  postWordRush<WordRushReward>("finish", { round_id, request_id, words });
