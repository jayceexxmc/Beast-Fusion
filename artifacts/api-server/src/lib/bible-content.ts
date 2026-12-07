import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { randomInt } from "node:crypto";

export const BIBLE_TRANSLATION = "World English Bible (WEB)";
export const BIBLE_SOURCE = "https://ebible.org/engwebp/copyright.htm";
export const BIBLE_NOTICE = 'The World English Bible is in the Public Domain. "World English Bible" is a Trademark of eBible.org. This is an unchanged copy of its 66-book text.';
export type BibleTranslationId = "NIV" | "WEB";
export const DEFAULT_BIBLE_TRANSLATION: BibleTranslationId = "NIV";
const TRANSLATIONS: Record<BibleTranslationId, {
  name: string;
  source_url: string;
  copyright_notice: string;
  data_file: string;
}> = {
  NIV: {
    name: "New International Version (NIV)",
    source_url: "https://www.biblica.com/bible/niv/",
    copyright_notice: "Scripture quotations taken from the Holy Bible, New International Version®, NIV®. Copyright © 1973, 1978, 1984, 2011 by Biblica, Inc.® Used by permission. All rights reserved worldwide.",
    data_file: "new-international-version-niv.vpl.gz",
  },
  WEB: {
    name: BIBLE_TRANSLATION,
    source_url: BIBLE_SOURCE,
    copyright_notice: BIBLE_NOTICE,
    data_file: "world-english-bible.vpl.gz",
  },
};
export const bibleTranslations = Object.entries(TRANSLATIONS).map(([id, value]) => ({
  id: id as BibleTranslationId,
  name: value.name,
  source_url: value.source_url,
  copyright_notice: value.copyright_notice,
}));
export function isBibleTranslationId(value: unknown): value is BibleTranslationId {
  return value === "NIV" || value === "WEB";
}
const BOOK_METADATA: [string, string, number][] = [
  ["GEN","Genesis",50],["EXO","Exodus",40],["LEV","Leviticus",27],["NUM","Numbers",36],["DEU","Deuteronomy",34],["JOS","Joshua",24],["JDG","Judges",21],["RUT","Ruth",4],["1SA","1 Samuel",31],["2SA","2 Samuel",24],["1KI","1 Kings",22],["2KI","2 Kings",25],["1CH","1 Chronicles",29],["2CH","2 Chronicles",36],["EZR","Ezra",10],["NEH","Nehemiah",13],["EST","Esther",10],["JOB","Job",42],["PSA","Psalms",150],["PRO","Proverbs",31],["ECC","Ecclesiastes",12],["SOL","Song of Solomon",8],["ISA","Isaiah",66],["JER","Jeremiah",52],["LAM","Lamentations",5],["EZE","Ezekiel",48],["DAN","Daniel",12],["HOS","Hosea",14],["JOE","Joel",3],["AMO","Amos",9],["OBA","Obadiah",1],["JON","Jonah",4],["MIC","Micah",7],["NAH","Nahum",3],["HAB","Habakkuk",3],["ZEP","Zephaniah",3],["HAG","Haggai",2],["ZEC","Zechariah",14],["MAL","Malachi",4],
  ["MAT","Matthew",28],["MAR","Mark",16],["LUK","Luke",24],["JOH","John",21],["ACT","Acts",28],["ROM","Romans",16],["1CO","1 Corinthians",16],["2CO","2 Corinthians",13],["GAL","Galatians",6],["EPH","Ephesians",6],["PHI","Philippians",4],["COL","Colossians",4],["1TH","1 Thessalonians",5],["2TH","2 Thessalonians",3],["1TI","1 Timothy",6],["2TI","2 Timothy",4],["TIT","Titus",3],["PHM","Philemon",1],["HEB","Hebrews",13],["JAM","James",5],["1PE","1 Peter",5],["2PE","2 Peter",3],["1JO","1 John",5],["2JO","2 John",1],["3JO","3 John",1],["JUD","Jude",1],["REV","Revelation",22],
];
export const bibleBookIndex = BOOK_METADATA.map(([id, name, chapter_count], index) => ({
  id, name, chapter_count, testament: index < 39 ? "Old" : "New",
}));
export type Verse = { verse: number; text: string };

/** Parsing removes reference delimiters only; verse text is not rewritten. */
export function parseBibleVpl(source: string, translation: BibleTranslationId = "WEB") {
  const chapters = new Map<string, Verse[]>();
  const knownBooks = new Set(bibleBookIndex.map(book => book.id));
  let verseCount = 0;
  for (const line of source.split(/\r?\n/)) {
    if (line === "") continue;
    const match = /^([A-Z0-9]{3}) (\d+):(\d+) (.*)$/.exec(line);
    if (!match || !knownBooks.has(match[1]!)) throw new Error(`Invalid ${translation} source record`);
    const chapter = Number(match[2]), verse = Number(match[3]);
    const key = `${match[1]}:${chapter}`;
    const rows = chapters.get(key) ?? [];
    if (verse < 1 || rows.some(row => row.verse === verse)) throw new Error(`Invalid or duplicate ${translation} reference ${key}:${verse}`);
    const text = translation === "NIV"
      ? match[4]!.replace(/`/g, "’")
      : match[4]!;
    rows.push({ verse, text });
    chapters.set(key, rows);
    verseCount++;
  }
  for (const book of bibleBookIndex) {
    for (let chapter = 1; chapter <= book.chapter_count; chapter++) {
      if (!chapters.get(`${book.id}:${chapter}`)?.length) throw new Error(`Missing ${translation} chapter ${book.id}:${chapter}`);
    }
  }
  if (chapters.size !== 1189 || verseCount !== 31103) throw new Error(`${translation} source completeness check failed`);
  return chapters;
}

const cached: Partial<Record<BibleTranslationId, ReturnType<typeof parseBibleVpl>>> = {};
export function bibleContent(translation: BibleTranslationId = "WEB") {
  if (!cached[translation]) {
    const dataFile = TRANSLATIONS[translation].data_file;
    const candidates = [
      fileURLToPath(new URL(`../data/${dataFile}`, import.meta.url)),
      fileURLToPath(new URL(`./data/${dataFile}`, import.meta.url)),
      resolve(process.cwd(), "src/data", dataFile),
      resolve(process.cwd(), "artifacts/api-server/src/data", dataFile),
    ];
    const path = candidates.find(existsSync);
    if (!path) throw new Error(`${TRANSLATIONS[translation].name} text is not installed`);
    cached[translation] = parseBibleVpl(gunzipSync(readFileSync(path)).toString("utf8"), translation);
  }
  return cached[translation]!;
}

export function getBibleChapter(bookId: string, chapter: number, translation: BibleTranslationId = "WEB") {
  const book = bibleBookIndex.find(item => item.id === bookId);
  if (!book || !Number.isInteger(chapter) || chapter < 1 || chapter > book.chapter_count) return null;
  const details = TRANSLATIONS[translation];
  return { book, chapter, verses: bibleContent(translation).get(`${bookId}:${chapter}`)!,
    translation: details.name, translation_id: translation,
    source_url: details.source_url, copyright_notice: details.copyright_notice };
}

type BibleReference = { book_id: string; chapter: number; verse: number | null };
const randomReferences: Partial<Record<BibleTranslationId, { chapter: BibleReference[]; verse: BibleReference[] }>> = {};
function bibleReferencePools(translation: BibleTranslationId = "WEB") {
  if (!randomReferences[translation]) {
    const pools = { chapter: [] as BibleReference[], verse: [] as BibleReference[] };
    for (const book of bibleBookIndex) for (let chapter = 1; chapter <= book.chapter_count; chapter++) {
      pools.chapter.push({ book_id: book.id, chapter, verse: null });
      for (const row of bibleContent(translation).get(`${book.id}:${chapter}`)!) {
        pools.verse.push({ book_id: book.id, chapter, verse: row.verse });
      }
    }
    randomReferences[translation] = pools;
  }
  return randomReferences[translation]!;
}

/** Equal chance for every chapter, or every verse, across the selected translation. */
export function randomBibleReference(kind: "chapter" | "verse", pick = randomInt, translation: BibleTranslationId = "WEB"): BibleReference {
  const pools = bibleReferencePools(translation);
  const pool = pools[kind];
  return { ...pool[pick(pool.length)]! };
}

const DAILY_VERSE_START = Date.UTC(2026, 10, 2);
const DAILY_VERSE_MS = 24 * 60 * 60 * 1000;
const PREVIOUS_DAILY_VERSES = new Set([
  "JOH:3:16", "PSA:46:1", "ISA:41:10", "MAT:11:28", "PHI:4:13", "ROM:8:28",
  "JOS:1:9", "PRO:3:5", "ROM:12:12", "1PE:5:7", "1CO:16:14", "PSA:23:1",
]);
export const DAILY_VERSE_REFERENCE_KEYS = [
  "PSA:23:4", "PSA:23:6", "PSA:27:1", "PSA:27:4", "PSA:27:13", "PSA:27:14",
  "PSA:30:5", "PSA:30:11", "PSA:31:24", "PSA:32:8", "PSA:34:4", "PSA:34:8",
  "PSA:34:17", "PSA:34:18", "PSA:37:4", "PSA:37:5", "PSA:37:23", "PSA:37:24",
  "PSA:40:1", "PSA:40:2", "PSA:40:3", "PSA:46:5", "PSA:46:10", "PSA:51:10",
  "PSA:55:22", "PSA:56:3", "PSA:56:4", "PSA:62:1", "PSA:62:2", "PSA:62:5",
  "PSA:62:6", "PSA:62:8", "PSA:63:3", "PSA:73:26", "PSA:84:11", "PSA:86:5",
  "PSA:91:1", "PSA:91:2", "PSA:91:4", "PSA:91:11", "PSA:94:19", "PSA:103:2",
  "PSA:103:3", "PSA:103:8", "PSA:103:11", "PSA:103:12", "PSA:107:1", "PSA:107:9",
  "PSA:112:7", "PSA:116:1", "PSA:116:2", "PSA:118:5", "PSA:118:6", "PSA:118:24",
  "PSA:119:105", "PSA:121:1", "PSA:121:2", "PSA:121:7", "PSA:121:8", "PSA:126:5",
  "PSA:130:5", "PSA:139:13", "PSA:139:14", "PSA:143:8", "PSA:145:18", "PSA:145:19",
  "PSA:147:3", "PSA:147:11",
  "PRO:3:6", "PRO:3:24", "PRO:3:26", "PRO:4:23", "PRO:11:25", "PRO:16:3",
  "PRO:17:17", "PRO:18:10", "PRO:18:24", "PRO:19:21", "PRO:24:16", "PRO:27:17",
  "ISA:12:2", "ISA:26:3", "ISA:30:15", "ISA:40:29", "ISA:40:31", "ISA:41:13",
  "ISA:43:1", "ISA:43:2", "ISA:43:4", "ISA:43:19", "ISA:46:4", "ISA:49:15",
  "ISA:49:16", "ISA:54:10", "ISA:54:17", "ISA:58:11",
  "JER:17:7", "JER:17:8", "JER:29:11", "JER:31:3", "JER:32:17", "JER:32:27",
  "LAM:3:22", "LAM:3:23", "LAM:3:24", "MIC:6:8", "NAH:1:7", "ZEP:3:17",
  "HAB:3:18", "HAB:3:19",
  "MAT:5:6", "MAT:5:9", "MAT:5:14", "MAT:5:16", "MAT:6:26", "MAT:6:27",
  "MAT:6:33", "MAT:6:34", "MAT:7:7", "MAT:7:8", "MAT:11:29", "MAT:11:30",
  "MAT:22:37", "MAT:22:39", "MAT:28:20",
  "MAR:9:23", "MAR:10:27", "LUK:1:37", "LUK:6:31", "LUK:12:32", "LUK:12:34",
  "LUK:18:27", "JOH:1:5", "JOH:8:12", "JOH:10:10", "JOH:14:1", "JOH:14:2",
  "JOH:14:3", "JOH:14:6", "JOH:14:27", "JOH:15:5", "JOH:15:9", "JOH:15:12",
  "JOH:15:13", "JOH:15:16", "JOH:16:33", "ACT:20:35",
  "ROM:5:3", "ROM:5:4", "ROM:5:5", "ROM:5:8", "ROM:8:1", "ROM:8:2",
  "ROM:8:18", "ROM:8:31", "ROM:8:32", "ROM:8:37", "ROM:8:38", "ROM:8:39",
  "ROM:12:2", "ROM:15:13",
  "1CO:13:4", "1CO:13:7", "1CO:13:8", "1CO:16:13", "1CO:16:14",
  "2CO:1:3", "2CO:1:4", "2CO:4:16", "2CO:4:17", "2CO:4:18", "2CO:5:17",
  "2CO:9:8", "2CO:12:9", "2CO:12:10", "GAL:5:22", "GAL:5:23", "GAL:6:9",
  "EPH:2:8", "EPH:2:10", "EPH:3:16", "EPH:3:17", "EPH:3:18", "EPH:3:19",
  "EPH:4:2", "EPH:4:32", "EPH:6:10", "PHI:1:6", "PHI:2:3", "PHI:2:4",
  "PHI:4:4", "PHI:4:6", "PHI:4:7", "PHI:4:8", "PHI:4:11", "PHI:4:12",
  "PHI:4:13", "PHI:4:19", "COL:3:12", "COL:3:13", "COL:3:14", "COL:3:15",
  "COL:3:23", "1TH:5:16", "1TH:5:17", "1TH:5:18", "2TH:3:3", "2TI:1:7",
  "HEB:4:16", "HEB:6:19", "HEB:10:23", "HEB:10:24", "HEB:10:25", "HEB:11:1",
  "HEB:12:1", "HEB:12:2", "HEB:13:5", "HEB:13:6", "HEB:13:8",
  "JAM:1:2", "JAM:1:3", "JAM:1:4", "JAM:1:5", "JAM:1:12", "JAM:1:17",
  "JAM:4:8", "JAM:5:16", "1PE:1:3", "1PE:1:4", "1PE:1:5", "1PE:2:9",
  "1PE:2:10", "1PE:5:10", "2PE:1:3", "1JO:3:1", "1JO:4:7", "1JO:4:8",
  "1JO:4:9", "1JO:4:10", "1JO:4:11", "1JO:4:18", "JUD:1:24", "REV:21:4", "REV:21:5",
] as const;
let dailyVersePool: BibleReference[] | undefined;

function shuffledDailyVersePool() {
  if (!dailyVersePool) {
    const allVerses = new Map(bibleReferencePools().verse.map((reference) =>
      [`${reference.book_id}:${reference.chapter}:${reference.verse}`, reference] as const,
    ));
    if (new Set(DAILY_VERSE_REFERENCE_KEYS).size !== DAILY_VERSE_REFERENCE_KEYS.length) {
      throw new Error("The curated daily verse selection contains duplicate references");
    }
    const pool = DAILY_VERSE_REFERENCE_KEYS
      .filter((key) => !PREVIOUS_DAILY_VERSES.has(key))
      .map((key) => {
        const reference = allVerses.get(key);
        if (!reference) throw new Error(`The curated daily verse ${key} is missing from the Bible corpus`);
        return reference;
      });
    let state = 0x6d2b79f5;
    const nextRandom = () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let value = state;
      value = Math.imul(value ^ (value >>> 15), value | 1);
      value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
    for (let index = pool.length - 1; index > 0; index--) {
      const other = Math.floor(nextRandom() * (index + 1));
      [pool[index], pool[other]] = [pool[other]!, pool[index]!];
    }
    dailyVersePool = pool;
  }
  return dailyVersePool;
}

/** Assigns an encouraging, curated Bible reference per day without repeats until the pool is used. */
export function dailyBibleReference(day: string): BibleReference {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) throw new Error("Choose a valid Eastern calendar date");
  const year = Number(match[1]);
  const month = Number(match[2]);
  const dayOfMonth = Number(match[3]);
  if (year < 1000) throw new Error("Choose a valid Eastern calendar date");
  const timestamp = Date.UTC(year, month - 1, dayOfMonth);
  if (new Date(timestamp).toISOString().slice(0, 10) !== day) {
    throw new Error("Choose a valid Eastern calendar date");
  }
  const offset = Math.floor((timestamp - DAILY_VERSE_START) / DAILY_VERSE_MS);
  const pool = shuffledDailyVersePool();
  const index = ((offset % pool.length) + pool.length) % pool.length;
  return { ...pool[index]! };
}
