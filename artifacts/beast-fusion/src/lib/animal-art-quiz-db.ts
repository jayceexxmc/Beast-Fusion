import { requireDb } from './beast-db';

export type AnimalQuizStatus = 'ready' | 'playing' | 'paused' | 'revealing' | 'ended';
export type AnimalQuizEndReason = 'three_strikes' | 'pause_flag' | 'browser_left' | 'week_closed' | 'offline_complete' | null;
export type AnimalQuizChoice = { id: string; name: string };
export type AnimalQuizQuestion = {
  id: string;
  options: AnimalQuizChoice[];
  art_path: string | null;
  art_seed: number;
  element: 'Air' | 'Water' | 'Earth';
  species: string;
  deadline_at: string | null;
};
export type AnimalQuizOfflineQuestion = AnimalQuizQuestion & {
  correct_id: string;
  correct_name: string;
};
export type AnimalQuizOfflinePack = {
  offline_session_id: string;
  run_id: string;
  expires_at: string;
  questions: AnimalQuizOfflineQuestion[];
  state: AnimalQuizState;
};
export type AnimalQuizOfflineExtension =
  | { status: 'insufficient_pool' }
  | { status?: 'ready'; expires_at: string; questions: AnimalQuizOfflineQuestion[] };
export type AnimalQuizOfflineAnswer = { question_id: string; choice_id: string | null };
export type AnimalQuizOfflineSummary = {
  version: 2;
  answered_count: number;
  wrong_answers: { turn: number; question_id: string; choice_id: string | null }[];
};
export type AnimalQuizOfflineResult = AnimalQuizOfflineAnswer[] | AnimalQuizOfflineSummary;
export type AnimalQuizFeedback = {
  selected_id: string | null;
  correct_id: string;
  is_correct: boolean;
  heart_restored?: boolean;
  correct_name: string;
  timed_out: boolean;
  receipt: {
    account_xp: number;
    coins: number;
    level_before: number | null;
    level_after: number | null;
    timeout: boolean;
    milestone_bonus_xp?: number;
    milestone_bonus_coins?: number;
  };
};
export type AnimalQuizState = {
  run: {
    id: string;
    week_start: string;
    started_at: string;
    status: Exclude<AnimalQuizStatus, 'ready'>;
    score: number;
    wrong_answers: number;
    pause_total: number;
    end_reason: AnimalQuizEndReason;
    manipulation_flag: boolean;
  } | null;
  status: AnimalQuizStatus;
  score: number;
  wrong_answers: number;
  best_score: number;
  end_reason: AnimalQuizEndReason;
  question: AnimalQuizQuestion | null;
  feedback: AnimalQuizFeedback | null;
  server_time: string;
};

export class AnimalQuizError extends Error {
  constructor(message: string, public status = 0) { super(message); }
}

async function request<T = AnimalQuizState>(action: string, body?: unknown, keepalive = false): Promise<T> {
  const { data, error } = await requireDb().auth.getSession();
  if (error || !data.session) throw new AnimalQuizError('Sign in to play the Animal Art Quiz.', 401);
  let response: Response;
  try {
    response = await fetch(`${import.meta.env.BASE_URL}api/beast/animal-quiz/${action}`, {
      method: action === 'state' ? 'GET' : 'POST',
      headers: {
        Authorization: `Bearer ${data.session.access_token}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      ...(keepalive ? { keepalive: true } : {}),
    });
  } catch {
    throw new AnimalQuizError('Could not reach the quiz. Check your connection and try again.');
  }
  const value = await response.json().catch(() => null) as { error?: string } | null;
  if (!response.ok) throw new AnimalQuizError(value?.error || 'Animal Art Quiz request failed.', response.status);
  if (!value) throw new AnimalQuizError('The quiz could not be loaded. Please try again.');
  return value as T;
}

export const animalQuizState = () => request('state');
export const animalQuizStart = () => request('start', {});
export const animalQuizOfflinePrepare = () => request<AnimalQuizOfflinePack>('offline_prepare', {});
export const animalQuizOfflineExtend = (sessionId: string, questionCount: number) =>
  request<AnimalQuizOfflineExtension>('offline_extend', { session_id: sessionId, question_count: questionCount });
export const animalQuizOfflineComplete = (sessionId: string, requestId: string, answers: AnimalQuizOfflineResult) =>
  request<AnimalQuizState>('offline_complete', { session_id: sessionId, request_id: requestId, answers });
export const animalQuizAnswer = (questionId: string, choiceId: string | null) =>
  request('answer', { question_id: questionId, choice_id: choiceId });
export const animalQuizNext = () => request('next', {});
export const animalQuizPause = () => request('pause', {});
export const animalQuizResume = () => request('resume', {});
export const animalQuizLeave = () => request('leave', {});
export async function animalQuizLeaveBeacon() {
  try { await request('leave', {}, true); } catch { /* Page exit is best-effort; the server still enforces every answer deadline. */ }
}
