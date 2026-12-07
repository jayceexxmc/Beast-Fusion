import { randomUUID } from "node:crypto";
import { Router } from "express";
import {
  AnswerBibleTriviaBody,
  CompleteOfflineBibleTriviaBody,
  GetBibleTriviaStateResponse,
  PrepareOfflineBibleTriviaBody,
  StartBibleTriviaBody,
} from "@workspace/api-zod";
import { GameError, miniRpc, miniUser } from "../lib/minigames-service";
import { bibleTriviaSet, buildBibleTriviaQuestion, type BibleTriviaStoredQuestion } from "../lib/bible-trivia-bank";

const router = Router();
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const rates = new Map<string, { count: number; reset: number }>();

type InternalSet = { id: string; answered_question_ids?: string[]; answered?: number };
type InternalState = {
  status?: string;
  selected_set?: string | null;
  sets?: InternalSet[];
  question?: { question_id?: string } | null;
};

async function readInternalState(user: string): Promise<InternalState> {
  return miniRpc<InternalState>("bf_bible_trivia_state", { p_user: user });
}

function parseState(value: unknown) {
  return GetBibleTriviaStateResponse.parse(value);
}

function unansweredQuestion(setId: string, answeredIds: string[] = []) {
  const set = bibleTriviaSet(setId);
  if (!set) throw new GameError("Choose an available Bible Trivia set.");
  const answered = new Set(answeredIds);
  const remaining = set.questions.filter((question) => !answered.has(question.id));
  const candidates = remaining.length ? remaining : set.questions;
  return buildBibleTriviaQuestion(candidates[Math.floor(Math.random() * candidates.length)]);
}

function internalIds(state: InternalState, setId: string) {
  return state.sets?.find((set) => set.id === setId)?.answered_question_ids ?? [];
}

function shuffled<T>(items: T[]) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
}

router.all("/beast/bible-trivia/:action", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  try {
    const user = await miniUser(req.get("authorization") || "");
    const action = String(req.params.action);
    const now = Date.now();
    const rate = rates.get(user);
    if (!rate || rate.reset <= now) rates.set(user, { count: 1, reset: now + 60_000 });
    else if (++rate.count > 120) throw new GameError("Too many Bible Trivia requests. Wait a moment.", 429);
    if (rates.size > 1000) for (const [key, entry] of rates) if (entry.reset < now) rates.delete(key);

    if (action === "state" && req.method === "GET") {
      res.json(parseState(await readInternalState(user)));
      return;
    }
    if (req.method !== "POST") throw new GameError("Use POST for Bible Trivia actions", 405);

    if (action === "start") {
      const parsed = StartBibleTriviaBody.safeParse(req.body);
      if (!parsed.success) throw new GameError("Choose a valid Bible Trivia question set");
      const state = await readInternalState(user);
      if (state.status !== "ready" && state.status !== "ended") {
        res.json(parseState(state));
        return;
      }
      const question = unansweredQuestion(parsed.data.set_id, internalIds(state, parsed.data.set_id));
      const result = await miniRpc<unknown>("bf_bible_trivia_start", {
        p_user: user, p_set_id: parsed.data.set_id, p_question: question,
      });
      res.json(parseState(result));
      return;
    }

    if (action === "offline_prepare") {
      const parsed = PrepareOfflineBibleTriviaBody.safeParse(req.body);
      if (!parsed.success) throw new GameError("Choose a valid Bible Trivia question set");
      const state = await readInternalState(user);
      if (state.status !== "ready" && state.status !== "ended") {
        throw new GameError("Finish or sync your current Bible Trivia run before preparing another.", 409);
      }
      const set = bibleTriviaSet(parsed.data.set_id);
       if (!set) throw new GameError("Choose an available Bible Trivia set.");
      const answered = new Set(internalIds(state, parsed.data.set_id));
      const remaining = set.questions.filter((question) => !answered.has(question.id));
      const questions = shuffled(remaining.length ? remaining : set.questions)
        .map((question) => ({ ...buildBibleTriviaQuestion(question), id: randomUUID() }));
      const result = await miniRpc<{
        offline_session_id: string;
        run_id: string;
        expires_at: string;
        state: unknown;
      }>("bf_bible_trivia_offline_prepare", {
        p_user: user, p_set_id: parsed.data.set_id, p_questions: questions,
      });
      res.json({
        offline_session_id: result.offline_session_id,
        run_id: result.run_id,
        expires_at: result.expires_at,
        questions: questions.map((question) => ({ ...question, deadline_at: null })),
        state: parseState(result.state),
      });
      return;
    }

    if (action === "offline_complete") {
      const parsed = CompleteOfflineBibleTriviaBody.safeParse(req.body);
      if (!parsed.success) throw new GameError("Send a valid prepared Bible Trivia result");
      const result = await miniRpc<unknown>("bf_bible_trivia_offline_complete", {
        p_user: user,
        p_session: parsed.data.session_id,
        p_request: parsed.data.request_id,
        p_answers: parsed.data.answers,
      });
      res.json(parseState(result));
      return;
    }

    let rpc: string;
    let payload: Record<string, unknown> = { p_user: user };
    switch (action) {
      case "next": {
        const state = await readInternalState(user);
        let question: BibleTriviaStoredQuestion | null = null;
        if (state.status === "revealing" && state.selected_set) {
          question = unansweredQuestion(state.selected_set, internalIds(state, state.selected_set));
        }
        rpc = "bf_bible_trivia_advance";
        payload = { p_user: user, p_question: question };
        break;
      }
      case "pause": rpc = "bf_bible_trivia_pause"; break;
      case "resume": rpc = "bf_bible_trivia_resume"; break;
      case "leave": rpc = "bf_bible_trivia_leave"; break;
      case "answer": {
        const parsed = AnswerBibleTriviaBody.safeParse(req.body);
        if (!parsed.success) throw new GameError("Send the current question and one of its displayed choices");
        if (!UUID.test(parsed.data.question_id) || (parsed.data.choice_id !== null && !UUID.test(parsed.data.choice_id))) {
          throw new GameError("Invalid Bible Trivia question or choice");
        }
        rpc = "bf_bible_trivia_answer";
        payload = { p_user: user, p_question: parsed.data.question_id, p_choice: parsed.data.choice_id };
        break;
      }
      default: throw new GameError("Unknown Bible Trivia action", 404);
    }
    res.json(parseState(await miniRpc<unknown>(rpc, payload)));
  } catch (error) {
    if (!(error instanceof GameError)) req.log.warn(
      { message: error instanceof Error ? error.message : "Unknown error" },
      "Bible Trivia request failed",
    );
    res.status(error instanceof GameError ? error.status : 503).json({
      error: error instanceof GameError ? error.message : "Bible Trivia is temporarily unavailable. Retry to restore your run.",
    });
  }
});

export default router;
