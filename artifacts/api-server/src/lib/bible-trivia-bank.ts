import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { WHO_SAID_SET_DATA } from "../data/bible-trivia-who-said.js";

export type BibleTriviaBankQuestion = {
  id: string;
  prompt: string;
  choices: string[];
  answer: string;
  reference: string;
  book: string;
  explanation: string;
};

export type BibleTriviaBankSet = {
  id: string;
  title: string;
  description: string;
  questions: BibleTriviaBankQuestion[];
};

type BibleTriviaBankSourceQuestion = Omit<BibleTriviaBankQuestion, "book">;
type BibleTriviaBankSource = {
  version: number;
  translation: string;
  sets: (Omit<BibleTriviaBankSet, "questions"> & { questions: BibleTriviaBankSourceQuestion[] })[];
};
type BibleTriviaBank = Omit<BibleTriviaBankSource, "sets"> & { sets: BibleTriviaBankSet[] };

const bankFile = [
  path.resolve(process.cwd(), "src/data/bible-trivia-bank.json"),
  path.resolve(process.cwd(), "dist/data/bible-trivia-bank.json"),
  path.resolve(process.cwd(), "artifacts/api-server/src/data/bible-trivia-bank.json"),
].find(existsSync);

if (!bankFile) throw new Error("Bible Trivia question bank was not included in the API server build.");

const parsed = JSON.parse(readFileSync(bankFile, "utf8")) as BibleTriviaBankSource;
const expectedSetIds = ["genesis", "exodus", "kingdom", "wisdom", "gospels", "church"];

const bibleBookNames: Record<string, string> = {
  GEN: "Genesis", EXO: "Exodus", LEV: "Leviticus", NUM: "Numbers", DEU: "Deuteronomy",
  JOS: "Joshua", JDG: "Judges", RUT: "Ruth", "1SA": "1 Samuel", "2SA": "2 Samuel",
  "1KI": "1 Kings", "2KI": "2 Kings", "1CH": "1 Chronicles", "2CH": "2 Chronicles",
  EZR: "Ezra", NEH: "Nehemiah", EST: "Esther", JOB: "Job", PSA: "Psalms", PRO: "Proverbs",
  ECC: "Ecclesiastes", SNG: "Song of Solomon", ISA: "Isaiah", JER: "Jeremiah",
  LAM: "Lamentations", EZE: "Ezekiel", DAN: "Daniel", HOS: "Hosea", JOE: "Joel",
  AMO: "Amos", OBA: "Obadiah", JON: "Jonah", MIC: "Micah", NAM: "Nahum",
  HAB: "Habakkuk", ZEP: "Zephaniah", HAG: "Haggai", ZEC: "Zechariah", MAL: "Malachi",
  MAT: "Matthew", MAR: "Mark", LUK: "Luke", JOH: "John", ACT: "Acts", ROM: "Romans",
  "1CO": "1 Corinthians", "2CO": "2 Corinthians", GAL: "Galatians", EPH: "Ephesians",
  PHI: "Philippians", COL: "Colossians", "1TH": "1 Thessalonians", "2TH": "2 Thessalonians",
  "1TI": "1 Timothy", "2TI": "2 Timothy", TIT: "Titus", PHM: "Philemon", HEB: "Hebrews",
  JAM: "James", "1PE": "1 Peter", "2PE": "2 Peter", "1JO": "1 John", "2JO": "2 John",
  "3JO": "3 John", JUD: "Jude", REV: "Revelation",
};
const bibleBookAliases: Record<string, string> = {
  EZK: "EZE", JOL: "JOE", MRK: "MAR", JHN: "JOH", PHP: "PHI",
  "1JN": "1JO", "2JN": "2JO", "3JN": "3JO",
};

function bookFromReference(reference: string) {
  const code = reference.trim().split(/\s+/)[0]?.toUpperCase() ?? "";
  const book = bibleBookNames[bibleBookAliases[code] ?? code];
  if (!book) throw new Error(`Bible Trivia reference ${reference} has an unknown book code.`);
  return book;
}

if (
  parsed.version !== 1 ||
  parsed.translation !== "World English Bible (WEB)" ||
  parsed.sets.length !== expectedSetIds.length ||
  expectedSetIds.some((id) => !parsed.sets.some((set) => set.id === id))
) {
  throw new Error("Bible Trivia question bank metadata is invalid.");
}

const sourceSets: BibleTriviaBankSet[] = parsed.sets.map((set) => ({
  ...set,
  questions: set.questions.map((question) => ({
    ...question,
    book: bookFromReference(question.reference),
  })),
}));

const normalSetConfigs = [
  { id: "normal-genesis", sourceId: "genesis", title: "Genesis Stories", description: "Simple questions about familiar stories from Genesis." },
  { id: "normal-exodus", sourceId: "exodus", title: "Moses & Egypt", description: "Simple questions about Moses and the escape from Egypt." },
  { id: "normal-jesus", sourceId: "gospels", title: "Jesus & His Family", description: "Simple questions about Jesus and the people closest to him." },
  { id: "normal-israel", sourceId: "kingdom", title: "Israel’s People", description: "Simple questions about familiar people in Israel’s history." },
  { id: "normal-church", sourceId: "church", title: "The Early Church", description: "Simple questions about Jesus’ followers and the early church." },
] as const;

const easyDistractors = [
  "A mountain", "A shepherd", "A fishing boat", "A city gate", "A river", "A family",
  "A prophet", "A king", "A garden", "Bread", "A Roman soldier", "A temple", "A donkey",
  "A vineyard", "A crown", "A storm", "A desert", "A well", "A scroll", "A lamb",
  "Jerusalem", "Egypt", "Bethlehem", "Nazareth", "Galilee", "The Jordan River",
  "A carpenter", "A fisherman", "A tax collector", "A priest", "A feast", "A prison",
  "A boat", "A camel", "A dove", "A lion", "A tent", "A sword", "A wedding",
];

function easyChoices(answer: string, index: number) {
  const normalizedAnswer = answer.trim().toLocaleLowerCase();
  const available = easyDistractors.filter((choice) => choice.trim().toLocaleLowerCase() !== normalizedAnswer);
  const start = (index * 7) % available.length;
  const distractors = Array.from({ length: available.length }, (_, offset) => available[(start + offset) % available.length])
    .filter((choice, choiceIndex, values) => values.findIndex((item) => item.toLocaleLowerCase() === choice.toLocaleLowerCase()) === choiceIndex)
    .slice(0, 3);
  return [answer, ...distractors];
}

function normalQuestion(id: string, prompt: string, answer: string, reference: string, explanation: string): BibleTriviaBankQuestion {
  return {
    id,
    prompt,
    choices: easyChoices(answer, Number(id.slice(-3)) || 0),
    answer,
    reference,
    book: bookFromReference(reference),
    explanation,
  };
}

const normalIntroQuestions: Record<string, BibleTriviaBankQuestion[]> = {
  "normal-genesis": [
    normalQuestion("normal-genesis-001", "Who built the ark?", "Noah", "GEN 6:14", "God told Noah to build the ark."),
    normalQuestion("normal-genesis-002", "Who was the first man?", "Adam", "GEN 2:7", "Genesis describes God forming Adam from the dust."),
  ],
  "normal-exodus": [
    normalQuestion("normal-exodus-001", "Who led the Israelites out of Egypt?", "Moses", "EXO 3:10", "God sent Moses to bring the Israelites out of Egypt."),
    normalQuestion("normal-exodus-002", "What sea did the Israelites cross?", "The Red Sea", "EXO 14:21-22", "God made a way for the Israelites through the sea."),
  ],
  "normal-jesus": [
    normalQuestion("normal-jesus-001", "Who is Jesus’ mother?", "Mary", "LUK 1:30-31", "The angel told Mary she would give birth to Jesus."),
    normalQuestion("normal-jesus-002", "What trade did Joseph, Jesus’ earthly father, practice?", "Carpenter", "MAT 13:55", "The people of Nazareth called Jesus the carpenter’s son."),
  ],
  "normal-israel": [
    normalQuestion("normal-israel-001", "Who defeated Goliath?", "David", "1SA 17:50", "David defeated Goliath with a sling and a stone."),
    normalQuestion("normal-israel-002", "Who was Israel’s first king?", "Saul", "1SA 10:1", "Samuel anointed Saul as Israel’s first king."),
  ],
  "normal-church": [
    normalQuestion("normal-church-001", "Where were Jesus’ disciples when the Holy Spirit came at Pentecost?", "Jerusalem", "ACT 2:1-4", "The disciples were together in Jerusalem at Pentecost."),
  ],
};

const normalSets: BibleTriviaBankSet[] = normalSetConfigs.map((config) => {
  const sourceSet = sourceSets.find((set) => set.id === config.sourceId);
  if (!sourceSet) throw new Error(`Normal Bible Trivia set ${config.id} has no source set.`);
  const introQuestions = normalIntroQuestions[config.id] ?? [];
  const sourceQuestions = sourceSet.questions.slice(introQuestions.length);
  const questions = [
    ...introQuestions,
    ...sourceQuestions.map((sourceQuestion, index) => ({
    ...sourceQuestion,
    id: `${config.id}-${String(index + introQuestions.length + 1).padStart(3, "0")}`,
    choices: easyChoices(sourceQuestion.answer, index),
    })),
  ];
  if (questions.length !== 120) throw new Error(`Normal Bible Trivia set ${config.id} must have exactly 120 questions.`);
  return { ...config, questions };
});

for (const set of sourceSets) {
  if (set.questions.length !== 120) throw new Error(`Bible Trivia set ${set.id} must have exactly 120 questions.`);
  const seen = new Set<string>();
  for (const question of set.questions) {
    const normalizedChoices = question.choices.map((choice) => choice.trim().toLocaleLowerCase());
    if (
      !question.id.startsWith(`${set.id}-`) ||
      !question.prompt.trim() ||
      !question.reference.trim() ||
      !question.explanation.trim() ||
      normalizedChoices.length !== 4 ||
      new Set(normalizedChoices).size !== 4 ||
      !normalizedChoices.includes(question.answer.trim().toLocaleLowerCase()) ||
      seen.has(question.id)
    ) {
      throw new Error(`Bible Trivia question ${question.id} is invalid.`);
    }
    seen.add(question.id);
  }
}

const trueFalseSets: BibleTriviaBankSet[] = sourceSets.map((sourceSet) => ({
  id: `tf-${sourceSet.id}`,
  title: `${sourceSet.title} · True or False`,
  description: `Review 120 Scripture questions paired with proposed answers. Choose True when the response answers correctly, or False when it does not.`,
  questions: sourceSet.questions.map((sourceQuestion, index) => {
    const isTrue = index % 2 === 0;
    const falseAnswer = sourceQuestion.choices.find(
      (choice) => choice.trim().toLocaleLowerCase() !== sourceQuestion.answer.trim().toLocaleLowerCase(),
    );
    if (!falseAnswer) throw new Error(`Bible Trivia question ${sourceQuestion.id} has no false-answer choice.`);
    const proposedAnswer = isTrue ? sourceQuestion.answer : falseAnswer;
    return {
      id: `tf-${sourceSet.id}-${String(index + 1).padStart(3, "0")}`,
      prompt: `“${sourceQuestion.prompt}”\nAnswered by\n“${proposedAnswer}”`,
      choices: ["True", "False"],
      answer: isTrue ? "True" : "False",
      reference: sourceQuestion.reference,
      book: sourceQuestion.book,
      explanation: sourceQuestion.explanation,
    };
  }),
}));

const whoSaidReferenceBookCodes: Record<string, string> = {
  EZK: "EZE",
  JOL: "JOE",
  MRK: "MAR",
  JHN: "JOH",
  PHP: "PHI",
  "1JN": "1JO",
  "2JN": "2JO",
  "3JN": "3JO",
};
const normalizeWhoSaidReference = (reference: string): string => {
  const parts = reference.trim().split(/\s+/);
  const book = parts.shift() ?? "";
  return `${whoSaidReferenceBookCodes[book] ?? book} ${parts.join(" ")}`.trim();
};

const whoSaidSets: BibleTriviaBankSet[] = WHO_SAID_SET_DATA.map((sourceSet) => {
  if (sourceSet.questions.length !== 120 || new Set(sourceSet.speakers).size !== sourceSet.speakers.length) {
    throw new Error(`Who Said This? set ${sourceSet.id} has invalid source data.`);
  }
  const seenReferences = new Set<string>();
  const questions = sourceSet.questions.map(([reference, speaker, clue], index) => {
    const normalizedReference = normalizeWhoSaidReference(reference);
    const distractorPool = sourceSet.speakers.filter((candidate) => candidate !== speaker);
    if (
      !sourceSet.speakers.includes(speaker) ||
      distractorPool.length < 3 ||
      seenReferences.has(reference) ||
      !clue.trim()
    ) {
      throw new Error(`Who Said This? question ${sourceSet.id}-${index + 1} is invalid.`);
    }
    seenReferences.add(reference);
    const firstDistractor = (index * 7) % distractorPool.length;
    const choices = [
      speaker,
      distractorPool[firstDistractor],
      distractorPool[(firstDistractor + 1) % distractorPool.length],
      distractorPool[(firstDistractor + 2) % distractorPool.length],
    ];
    return {
      id: `${sourceSet.id}-${String(index + 1).padStart(3, "0")}`,
      prompt: clue,
      choices,
      answer: speaker,
      reference: normalizedReference,
      book: bookFromReference(normalizedReference),
      explanation: `This paraphrase summarizes ${normalizedReference}. The speaker in the passage is ${speaker}.`,
    };
  });
  return {
    id: sourceSet.id,
    title: sourceSet.title,
    description: sourceSet.description,
    questions,
  };
});

export const BIBLE_TRIVIA_BANK: BibleTriviaBank = {
  ...parsed,
  sets: [...normalSets, ...sourceSets, ...trueFalseSets, ...whoSaidSets],
};
export const BIBLE_TRIVIA_SET_IDS = BIBLE_TRIVIA_BANK.sets.map((set) => set.id);

export type BibleTriviaApiOption = { id: string; text: string };
export type BibleTriviaStoredQuestion = {
  question_id: string;
  prompt: string;
  options: BibleTriviaApiOption[];
  correct_id: string;
  correct_answer: string;
  reference: string;
  explanation: string;
};

export function bibleTriviaSet(setId: string): BibleTriviaBankSet | undefined {
  return BIBLE_TRIVIA_BANK.sets.find((set) => set.id === setId);
}

export function buildBibleTriviaQuestion(question: BibleTriviaBankQuestion): BibleTriviaStoredQuestion {
  const correctId = randomUUID();
  const options = question.choices.map((text) => ({
    id: text.trim().toLocaleLowerCase() === question.answer.trim().toLocaleLowerCase() ? correctId : randomUUID(),
    text,
  }));
  const isTrueFalse = options.length === 2
    && options[0]?.text.trim().toLocaleLowerCase() === "true"
    && options[1]?.text.trim().toLocaleLowerCase() === "false";
  if (!isTrueFalse) {
    for (let index = options.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(Math.random() * (index + 1));
      [options[index], options[swap]] = [options[swap], options[index]];
    }
  }
  const divider = "\nAnswered by\n";
  const dividerIndex = question.prompt.indexOf(divider);
  const promptSuffix = `(Book of ${question.book})`;
  const prompt = dividerIndex >= 0
    ? `${question.prompt.slice(0, dividerIndex).trimEnd()} ${promptSuffix}${question.prompt.slice(dividerIndex)}`
    : `${question.prompt.trimEnd()} ${promptSuffix}`;
  return {
    question_id: question.id,
    prompt,
    options,
    correct_id: correctId,
    correct_answer: question.answer,
    reference: question.reference,
    explanation: question.explanation,
  };
}
