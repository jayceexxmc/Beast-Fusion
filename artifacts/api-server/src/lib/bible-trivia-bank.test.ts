import assert from "node:assert/strict";
import test from "node:test";
import { WHO_SAID_SET_DATA } from "../data/bible-trivia-who-said.js";
import {
  BIBLE_TRIVIA_BANK,
  BIBLE_TRIVIA_SET_IDS,
  bibleTriviaSet,
  buildBibleTriviaQuestion,
} from "./bible-trivia-bank.js";

test("Bible Trivia includes six 120-question True or False sets", () => {
  const trueFalseIds = BIBLE_TRIVIA_SET_IDS.filter((id) => id.startsWith("tf-"));
  assert.equal(BIBLE_TRIVIA_BANK.sets.length, 20);
  assert.equal(trueFalseIds.length, 6);

  for (const id of trueFalseIds) {
    const set = bibleTriviaSet(id);
    assert.ok(set);
    assert.equal(set.questions.length, 120);
    assert.equal(new Set(set.questions.map((question) => question.id)).size, 120);
    assert.equal(set.questions.filter((question) => question.answer === "True").length, 60);
    assert.equal(set.questions.filter((question) => question.answer === "False").length, 60);
    assert.match(set.description, /proposed answers/i);
    for (const question of set.questions) {
      assert.deepEqual(question.choices, ["True", "False"]);
      const promptParts = question.prompt.split("\nAnswered by\n");
      assert.equal(promptParts.length, 2);
      assert.match(promptParts[0]!, /^“.+\?”$/s);
      assert.match(promptParts[1]!, /^“.+”$/s);
      assert.ok(question.reference);
      const stored = buildBibleTriviaQuestion(question);
      assert.equal(stored.options.length, 2);
      assert.deepEqual(stored.options.map((option) => option.text), ["True", "False"]);
      assert.equal(stored.options.find((option) => option.id === stored.correct_id)?.text, question.answer);
    }
  }
});

test("Normal Trivia includes five easier 120-question sets", () => {
  const normalIds = BIBLE_TRIVIA_SET_IDS.filter((id) => id.startsWith("normal-"));
  assert.deepEqual(normalIds, [
    "normal-genesis", "normal-exodus", "normal-jesus", "normal-israel", "normal-church",
  ]);

  for (const id of normalIds) {
    const set = bibleTriviaSet(id);
    assert.ok(set);
    assert.equal(set.questions.length, 120);
    assert.equal(new Set(set.questions.map((question) => question.id)).size, 120);
    for (const question of set.questions) {
      assert.equal(question.choices.length, 4);
      assert.equal(new Set(question.choices.map((choice) => choice.toLocaleLowerCase())).size, 4);
      assert.ok(question.choices.includes(question.answer));
      assert.ok(question.reference);
    }
  }

  assert.equal(
    bibleTriviaSet("normal-genesis")?.questions[0]?.prompt,
    "Who built the ark?",
  );
  assert.equal(bibleTriviaSet("normal-genesis")?.questions[0]?.answer, "Noah");
  assert.equal(bibleTriviaSet("normal-jesus")?.questions[0]?.prompt, "Who is Jesus’ mother?");
  assert.equal(bibleTriviaSet("normal-jesus")?.questions[0]?.answer, "Mary");
  assert.equal(bibleTriviaSet("normal-jesus")?.questions[1]?.answer, "Carpenter");
});

test("every Bible Trivia prompt ends its question with a validated book name", () => {
  for (const set of BIBLE_TRIVIA_BANK.sets) {
    for (const question of set.questions) {
      assert.ok(question.book, `${question.id} has a validated book`);
      const stored = buildBibleTriviaQuestion(question);
      const promptQuestion = stored.prompt.split("\nAnswered by\n")[0]!;
      assert.ok(
        promptQuestion.endsWith(`(Book of ${question.book})`),
        `${question.id} prompt should end with its Bible book`,
      );
    }
  }
});

test("Who Said This? includes three 120-question multiple-choice sets", () => {
  const whoSaidIds = BIBLE_TRIVIA_SET_IDS.filter((id) => id.startsWith("who-"));
  assert.deepEqual(whoSaidIds, ["who-ot", "who-jesus", "who-church"]);

  for (const id of whoSaidIds) {
    const set = bibleTriviaSet(id);
    const source = WHO_SAID_SET_DATA.find((entry) => entry.id === id);
    assert.ok(set);
    assert.ok(source);
    assert.equal(set.questions.length, 120);
    assert.equal(new Set(set.questions.map((question) => question.id)).size, 120);
    assert.equal(new Set(set.questions.map((question) => question.reference)).size, 120);
    for (const [index, question] of set.questions.entries()) {
      assert.equal(question.prompt, source.questions[index]?.[2]);
      assert.doesNotMatch(question.prompt, /Who said this\? NIV-based paraphrase, not a direct quotation:/);
      assert.equal(question.choices.length, 4);
      assert.equal(new Set(question.choices).size, 4);
      assert.ok(question.choices.includes(question.answer));
      assert.ok(question.reference);
      const stored = buildBibleTriviaQuestion(question);
      assert.equal(stored.options.length, 4);
      assert.equal(stored.options.find((option) => option.id === stored.correct_id)?.text, question.answer);
    }
  }
});
