import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { bibleBookIndex, dailyBibleReference, DAILY_VERSE_REFERENCE_KEYS, parseBibleVpl, randomBibleReference, getBibleChapter } from "./bible-content";

const source = gunzipSync(readFileSync(resolve(process.cwd(), "artifacts/api-server/src/data/world-english-bible.vpl.gz"))).toString("utf8");
const nivSource = gunzipSync(readFileSync(resolve(process.cwd(), "artifacts/api-server/src/data/new-international-version-niv.vpl.gz"))).toString("utf8");
const content = parseBibleVpl(source);
const nivContent = parseBibleVpl(nivSource, "NIV");
assert.equal(createHash("sha256").update(source).digest("hex"), "bd5f4ac05c5742338b3b17086d5731cb2ca005f3ba5025f71494643eb7799833");
assert.equal(bibleBookIndex.length, 66);
assert.equal(content.size, 1189);
assert.equal([...content.values()].reduce((sum, verses) => sum + verses.length, 0), 31103);
assert.equal(content.get("GEN:1")![0]!.text, "In the beginning, God created the heavens and the earth.");
assert.equal(content.get("REV:22")!.at(-1)!.verse, 21);
assert.equal(nivContent.size, 1189);
assert.equal([...nivContent.values()].reduce((sum, verses) => sum + verses.length, 0), 31103);
assert.equal(createHash("sha256").update(nivSource).digest("hex"), "b102f26aaad8f72da8ac98f0ddaf1cfadc95b20056565a76ace78809de097881");
assert.equal(nivContent.get("GEN:1")![0]!.text, "In the beginning God created the heavens and the earth.");
assert.match(nivContent.get("RUT:2")!.find(row => row.verse === 8)!.text, /Don’t go and glean.*don’t go away/);
assert(![...nivContent.values()].flat().some(verse => verse.text.includes("`")));
assert.equal(getBibleChapter("GEN", 1, "NIV")?.translation_id, "NIV");
assert.equal(getBibleChapter("GEN", 1)?.translation_id, "WEB");
for (const line of source.split(/\r?\n/).filter(Boolean)) {
  const [,book,chapter,verse,text] = /^([A-Z0-9]{3}) (\d+):(\d+) (.*)$/.exec(line)!;
  assert.equal(content.get(`${book}:${chapter}`)!.find(row => row.verse === Number(verse))!.text, text);
}
assert.throws(() => parseBibleVpl(source + "\nGEN 1:1 duplicate"), /duplicate/);
assert.throws(() => parseBibleVpl(source.replace(/^GEN 1:.*\r?\n/gm, "")), /Missing WEB chapter/);
console.log("PASS official WEB: 66 books, 1,189 chapters, 31,103 unique verse references, unchanged text for every verse, malformed/incomplete rejection.");
console.log("Uncompressed official source SHA-256:", createHash("sha256").update(source).digest("hex"));
console.log("PASS licensed NIV: 66 books, 1,189 chapters, 31,103 numbered verses, source checksum and version-specific chapter loading.");
for (const [kind, count] of [["chapter",1189],["verse",31103]] as const) {
  const seen = new Set<string>();
  for (let index = 0; index < count; index++) {
    const ref = randomBibleReference(kind, size => { assert.equal(size, count); return index; });
    const chapter = getBibleChapter(ref.book_id, ref.chapter)!;
    assert(chapter);
    if (kind === "verse") assert(chapter.verses.some(row => row.verse === ref.verse));
    else assert.equal(ref.verse, null);
    seen.add(`${ref.book_id}:${ref.chapter}:${ref.verse}`);
  }
  assert.equal(seen.size, count);
}
const seenNivVerses = new Set<string>();
for (let index = 0; index < 31103; index++) {
  const ref = randomBibleReference("verse", size => { assert.equal(size, 31103); return index; }, "NIV");
  const key = `${ref.book_id}:${ref.chapter}:${ref.verse}`;
  assert(getBibleChapter(ref.book_id, ref.chapter, "NIV")?.verses.some(row => row.verse === ref.verse));
  seenNivVerses.add(key);
}
assert.equal(seenNivVerses.size, 31103);
console.log("PASS NIV random devotional references: all 31,103 licensed NIV verses are reachable and correctly indexed.");
assert.deepEqual(randomBibleReference("verse", () => 0), { book_id:"GEN", chapter:1, verse:1 });
assert.deepEqual(randomBibleReference("verse", size => size-1), { book_id:"REV", chapter:22, verse:21 });
console.log("PASS random references: every chapter and verse reachable exactly once, valid bounds and full-Bible weighting.");
const previousDailyVerses = new Set([
  "JOH:3:16", "PSA:46:1", "ISA:41:10", "MAT:11:28", "PHI:4:13", "ROM:8:28",
  "JOS:1:9", "PRO:3:5", "ROM:12:12", "1PE:5:7", "1CO:16:14", "PSA:23:1",
]);
const dailyVerseCandidates = DAILY_VERSE_REFERENCE_KEYS.filter(key => !previousDailyVerses.has(key));
const dailyVerseCandidateSet = new Set<string>(dailyVerseCandidates);
assert.equal(dailyVerseCandidateSet.size, dailyVerseCandidates.length);
for (const key of DAILY_VERSE_REFERENCE_KEYS) {
  const [book, chapter, verse] = key.split(":");
  assert(content.get(`${book}:${chapter}`)?.some(row => row.verse === Number(verse)), `Curated daily verse is missing from WEB: ${key}`);
  assert(nivContent.get(`${book}:${chapter}`)?.some(row => row.verse === Number(verse)), `Curated daily verse is missing from NIV: ${key}`);
}
const dailyVerseCount = dailyVerseCandidates.length;
const firstDailyDate = Date.UTC(2026, 10, 2);
const dailyVerseReferences = new Set<string>();
for (let index = 0; index < dailyVerseCount; index++) {
  const day = new Date(firstDailyDate + index * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const reference = dailyBibleReference(day);
  const key = `${reference.book_id}:${reference.chapter}:${reference.verse}`;
  assert.equal(key, `${dailyBibleReference(day).book_id}:${dailyBibleReference(day).chapter}:${dailyBibleReference(day).verse}`);
  assert(!previousDailyVerses.has(key), `Previously used daily verse returned again: ${key}`);
  assert(dailyVerseCandidateSet.has(key), `Daily verse should come from the curated inspirational selection: ${key}`);
  assert(!dailyVerseReferences.has(key), `Daily verse repeated before the complete curated pool was used: ${key}`);
  assert(getBibleChapter(reference.book_id, reference.chapter)?.verses.some(verse => verse.verse === reference.verse));
  dailyVerseReferences.add(key);
}
assert.equal(dailyVerseReferences.size, dailyVerseCount);
assert.throws(() => dailyBibleReference("2026-02-30"), /valid Eastern calendar date/);
console.log(`PASS daily verse rotation: ${dailyVerseCount} curated references are unique, stable, valid in NIV and WEB, and exclude the old repeating selection pool.`);
