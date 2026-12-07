export function economyErrorMessage(error: unknown): string {
  if ((error as { code?: string })?.code === '57014') {
    return 'The database canceled this request before it finished. Please try again.';
  }
  return error instanceof Error ? error.message : (error as { message?: string })?.message || String(error);
}
/** A PostgreSQL statement cancellation aborts the opening transaction, not just its response. */
export function uncertainEconomyOutcome(error: unknown): boolean {
  const code = (error as { code?: string })?.code;
  if (code === '57014') return false;
  // A response can be lost after COMMIT. Retain the same request ID even when
  // the trusted catalog API supplies a specific unavailable/connection code.
  const status = (error as { status?: number })?.status;
  if ((status != null && status >= 500) || code?.startsWith('08') ||
      code === 'UNAVAILABLE' || code === 'FETCH_ERROR') return true;
  return error instanceof TypeError || !code || /fetch|network|timeout|load failed|aborted/i.test(economyErrorMessage(error));
}
