import assert from 'node:assert/strict';
import test from 'node:test';
import { loadPublishedDevotionalStyleExamples } from './published-devotional-examples';

test('loads only published devotional bodies as bounded style examples', async () => {
  let requestUrl = '';
  let requestInit: RequestInit | undefined;
  const result = await loadPublishedDevotionalStyleExamples({
    supabaseUrl: 'https://example.supabase.co',
    serviceRoleKey: 'service-role-test',
    fetchImpl: async (input, init) => {
      requestUrl = String(input);
      requestInit = init;
      return new Response(JSON.stringify([
        { title: 'Example one', body: 'A'.repeat(7_000), published: true },
        { title: 'Example two', body: 'A thoughtful published devotional.', published: true },
        { title: 'Example three', body: 'Another published devotional.', published: true },
        { title: 'Ignored fourth', body: 'This exceeds the requested sample count.', published: true },
      ]), { status: 200 });
    },
  });

  const url = new URL(requestUrl);
  assert.equal(url.pathname, '/rest/v1/bf_devotionals');
  assert.equal(url.searchParams.get('select'), 'title,body,published');
  assert.equal(url.searchParams.get('published'), 'eq.true');
  assert.equal(url.searchParams.get('limit'), '3');
  assert.equal(new Headers(requestInit?.headers).get('authorization'), 'Bearer service-role-test');
  assert.equal(result.length, 3);
  assert.equal(result[0]?.body.length, 6_000);
});

test('fails clearly when the library cannot provide a published example', async () => {
  await assert.rejects(
    loadPublishedDevotionalStyleExamples({
      supabaseUrl: 'https://example.supabase.co',
      serviceRoleKey: 'service-role-test',
      fetchImpl: async () => new Response('[]', { status: 200 }),
    }),
    /No published devotionals are available/,
  );
});
