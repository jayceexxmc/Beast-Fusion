/**
 * Fetch all rows from a PostgREST query whose maximum response size is bounded.
 * `readPage` receives inclusive row offsets, as accepted by Supabase `.range()`.
 */
export async function fetchAllPostgrestPages<T>(
  readPage: (from: number, to: number) => Promise<T[]>,
  pageSize = 500,
): Promise<T[]> {
  if (!Number.isInteger(pageSize) || pageSize < 1) {
    throw new RangeError('Page size must be a positive integer.');
  }
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const page = await readPage(from, from + pageSize - 1);
    if (page.length > pageSize) {
      throw new Error('The database returned more rows than the requested page.');
    }
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}
