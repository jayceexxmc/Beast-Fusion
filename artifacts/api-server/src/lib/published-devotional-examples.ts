export type PublishedDevotionalStyleExample = {
  title: string;
  body: string;
};

type ExampleLoaderOptions = {
  supabaseUrl: string;
  serviceRoleKey: string;
  fetchImpl?: typeof fetch;
};

const MAX_EXAMPLES = 3;
const MAX_BODY_CHARS = 6_000;

export async function loadPublishedDevotionalStyleExamples({
  supabaseUrl,
  serviceRoleKey,
  fetchImpl = fetch,
}: ExampleLoaderOptions): Promise<PublishedDevotionalStyleExample[]> {
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('Published devotional examples are not available right now.');
  }

  let url: URL;
  try {
    url = new URL('/rest/v1/bf_devotionals', supabaseUrl);
  } catch {
    throw new Error('Published devotional examples are not available right now.');
  }
  url.searchParams.set('select', 'title,body,published');
  url.searchParams.set('published', 'eq.true');
  url.searchParams.set('order', 'updated_at.desc');
  url.searchParams.set('limit', String(MAX_EXAMPLES));

  let response: Response;
  try {
    response = await fetchImpl(url, {
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    throw new Error('Published devotional examples could not be loaded.');
  }
  if (!response.ok) throw new Error('Published devotional examples could not be loaded.');

  let rows: unknown;
  try {
    rows = await response.json();
  } catch {
    throw new Error('Published devotional examples returned an unreadable response.');
  }
  if (!Array.isArray(rows)) throw new Error('Published devotional examples returned an invalid response.');

  const examples = rows.slice(0, MAX_EXAMPLES).map(row => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      throw new Error('Published devotional examples returned an invalid entry.');
    }
    const record = row as Record<string, unknown>;
    if (record.published !== true || typeof record.title !== 'string' || !record.title.trim() ||
      typeof record.body !== 'string' || !record.body.trim()) {
      throw new Error('Published devotional examples returned an invalid entry.');
    }
    return {
      title: record.title.trim().slice(0, 160),
      body: record.body.trim().slice(0, MAX_BODY_CHARS),
    };
  });
  if (!examples.length) throw new Error('No published devotionals are available as examples yet.');
  return examples;
}
