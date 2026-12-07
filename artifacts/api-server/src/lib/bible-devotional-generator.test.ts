import assert from 'node:assert/strict';
import test from 'node:test';
import { bibleBookIndex, getBibleChapter, randomBibleReference } from './bible-content';
import { generateBibleDevotional, HISTORICAL_ANCHORS } from './bible-devotional-generator';

const generated = {
  title: 'Courage for the next step',
  parallel_title: 'Courage under pressure',
  historical_connection: 'The account shows the human cost of injustice and invites a careful comparison with the biblical call to love our neighbors.',
  reflection: 'A thoughtful reflection rooted in the selected NIV verse and the supplied historical account.',
  gospel_resolution_title: 'Grace beyond striving',
  gospel_resolution: 'The Christian hope rests in Jesus, whose cross reveals grace and whose resurrection gives hope beyond human effort.',
  self_examination: 'Where are you relying on control instead of trusting God’s character in this situation?',
  surrender: 'What specific fear or burden can you bring honestly to Christ today?',
  prayer: 'God, give us wisdom and courage to serve our neighbors well. Amen.',
};
const styleExamples = [{
  title: 'A published devotional example',
  body: 'Scripture Reading\\n\\nA developed real-life parallel and a multi-paragraph biblical reflection with careful analysis and discussion.',
}];

test('generates structured in-depth devotional prose while preserving the exact server-selected NIV verse and sourced history', async () => {
  let requestUrl = '';
  let requestInit: RequestInit | undefined;
  const result = await generateBibleDevotional({
    accountId: 'a'.repeat(32),
    apiToken: 'test-token',
    styleExamples,
    pick: max => max - 1,
    fetchImpl: async (input, init) => {
      requestUrl = String(input);
      requestInit = init;
      return new Response(JSON.stringify({ success: true, result: { response: generated } }), { status: 200 });
    },
  });

  const selected = randomBibleReference('verse', max => max - 1, 'NIV');
  const chapter = getBibleChapter(selected.book_id, selected.chapter, 'NIV');
  const selectedVerse = chapter?.verses.find(row => row.verse === selected.verse);
  const selectedBook = bibleBookIndex.find(row => row.id === selected.book_id);
  assert.equal(result.verse.reference, `${selectedBook?.name} ${selected.chapter}:${selected.verse}`);
  assert.equal(result.verse.text, selectedVerse?.text);
  assert.equal(result.verse.translation, 'New International Version (NIV)');
  assert.equal(result.verse.source_url, 'https://www.biblica.com/bible/niv/');
  assert.match(result.verse.copyright_notice, /Biblica, Inc/);
  assert.deepEqual(result.history, HISTORICAL_ANCHORS.at(-1));
  assert.equal(result.title, generated.title);
  assert.equal(result.parallel_title, generated.parallel_title);
  assert.equal(result.gospel_resolution_title, generated.gospel_resolution_title);
  assert.equal(result.self_examination, generated.self_examination);
  assert.match(requestUrl, /@cf\/meta\/llama-3\.3-70b-instruct-fp8-fast$/);
  assert.equal(new Headers(requestInit?.headers).get('authorization'), 'Bearer test-token');
  const requestBody = JSON.parse(String(requestInit?.body));
  assert.equal(requestBody.response_format.type, 'json_schema');
  assert.deepEqual(requestBody.response_format.json_schema.required, [
    'title', 'parallel_title', 'historical_connection', 'reflection',
    'gospel_resolution_title', 'gospel_resolution', 'self_examination', 'surrender', 'prayer',
  ]);
  assert.equal(requestBody.response_format.json_schema.properties.reflection.minLength, 1400);
  assert.equal(requestBody.response_format.json_schema.properties.historical_connection.minLength, 600);
  assert.match(requestBody.messages[1].content, new RegExp(result.verse.reference));
  assert.match(requestBody.messages[1].content, /New International Version \(NIV\)/);
  const generationPrompt = JSON.parse(requestBody.messages[1].content);
  assert.deepEqual(generationPrompt.published_devotional_style_examples, styleExamples);
  assert.equal(generationPrompt.published_style_average_article_characters, undefined);
  assert.match(requestBody.messages[0].content, /600–750 words/);
  assert.match(requestBody.messages[0].content, /spiritually stirring, hope-filled, invigorating/i);
  assert.match(requestBody.messages[0].content, /historical_connection/);
  assert.match(requestBody.messages[0].content, /without assuming the figure’s religion/i);
  assert.match(requestBody.messages[0].content, /Jesus Christ, His sacrifice on the cross/);
  assert.match(requestBody.messages[0].content, /Self-Examination and Surrender/);
  assert.match(requestBody.messages[0].content, /Do not use Markdown/);
  assert.match(requestBody.messages[0].content, /The Real-Life Parallel/);
  assert.match(requestBody.messages[0].content, /Lord God/);
  assert.equal(
    result.history.faith_context ? result.history.faith_source_url?.startsWith('https://') : result.history.faith_source_url,
    result.history.faith_context ? true : null,
  );
  assert.ok(HISTORICAL_ANCHORS.some(anchor => anchor.figure === 'Frederick Douglass'));
  assert.ok(HISTORICAL_ANCHORS.some(anchor => anchor.figure === 'Nelson Mandela'));
  assert.ok(HISTORICAL_ANCHORS.some(anchor => anchor.figure === 'The scholars and manuscript guardians of Timbuktu'));
  assert.ok(HISTORICAL_ANCHORS.length >= 30);
  assert.equal(new Set(HISTORICAL_ANCHORS.map(anchor => anchor.figure)).size, HISTORICAL_ANCHORS.length);
  assert.ok(HISTORICAL_ANCHORS.every(anchor => anchor.source_url.startsWith('https://')));
  assert.equal(requestBody.max_tokens, 3072);
});

test('does not repeat a historical anchor within the recent selection window', async () => {
  const selected: string[] = [];
  for (let index = 0; index < 16; index += 1) {
    const result = await generateBibleDevotional({
      accountId: 'e'.repeat(32),
      apiToken: 'test-token',
      styleExamples,
      pick: () => 0,
      fetchImpl: async () => new Response(JSON.stringify({ success: true, result: { response: generated } }), { status: 200 }),
    });
    selected.push(result.history.figure);
  }
  assert.equal(new Set(selected).size, selected.length);
});

test('accepts JSON-formatted devotional responses wrapped in a code fence', async () => {
  const result = await generateBibleDevotional({
    accountId: 'c'.repeat(32),
    apiToken: 'test-token',
    styleExamples: [{ title: 'Example', body: 'x'.repeat(2_000) }],
    pick: max => max - 1,
    fetchImpl: async (_input, init) => {
      const request = JSON.parse(String(init?.body));
      const example = JSON.parse(request.messages[1].content).published_devotional_style_examples[0];
      assert.equal(example.body.length, 1_200);
      const truncatedJson = JSON.stringify(generated).slice(0, -2);
      return new Response(JSON.stringify({
        success: true,
        result: { response: `\`\`\`json\n${truncatedJson}\n\`\`\`` },
      }), { status: 200 });
    },
  });
  assert.equal(result.title, generated.title);
});

test('normalizes generated prayer endings to Amen without duplicating an existing Amen', async () => {
  for (const [modelPrayer, expectedPrayer] of [
    ['Lord God, give us courage to serve our neighbors.', 'Lord God, give us courage to serve our neighbors Amen.'],
    ['Lord God, give us courage to serve our neighbors. Amen', 'Lord God, give us courage to serve our neighbors. Amen.'],
  ]) {
    const result = await generateBibleDevotional({
      accountId: 'd'.repeat(32),
      apiToken: 'test-token',
      styleExamples,
      pick: max => max - 1,
      fetchImpl: async () => new Response(JSON.stringify({
        success: true,
        result: { response: { ...generated, prayer: modelPrayer } },
      }), { status: 200 }),
    });
    assert.equal(result.prayer, expectedPrayer);
  }
});

test('fails explicitly when AI configuration or structured content is missing', async () => {
  await assert.rejects(
    generateBibleDevotional({ accountId: '', apiToken: '', styleExamples, fetchImpl: async () => { throw new Error('must not fetch'); } }),
    /not configured/,
  );
  await assert.rejects(
    generateBibleDevotional({
      accountId: 'b'.repeat(32),
      apiToken: 'test-token',
      styleExamples,
      fetchImpl: async () => new Response(JSON.stringify({ success: true, result: { response: { title: '' } } }), { status: 200 }),
    }),
    /invalid title/,
  );
});

test('requires published examples rather than silently reverting to short-form generation', async () => {
  await assert.rejects(
    generateBibleDevotional({
      accountId: 'a'.repeat(32),
      apiToken: 'test-token',
      styleExamples: [],
      fetchImpl: async () => { throw new Error('must not fetch'); },
    }),
    /examples are required/,
  );
});
