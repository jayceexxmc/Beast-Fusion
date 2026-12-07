/** Stable Fisher–Yates display shuffle, including questions in old offline packs.
 * Never changes IDs, input arrays, answer validation or saved reward receipts.
 * Question IDs are random; the deterministic seed prevents movement on rerender
 * or resume. This is presentation ordering, not an anti-tampering mechanism.
 */
export function quizDisplayOptions<T>(questionId: string, options: readonly T[]): T[] {
  let seed = 2166136261;
  for (let i = 0; i < questionId.length; i++) seed = Math.imul(seed ^ questionId.charCodeAt(i), 16777619);
  const result = [...options];
  for (let i = result.length - 1; i > 0; i--) {
    seed += 0x6d2b79f5;
    let value = Math.imul(seed ^ (seed >>> 15), seed | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    const j = Math.floor((((value ^ (value >>> 14)) >>> 0) / 4294967296) * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
