export type ComplexMatchRouteIntent = {
  matchId: string;
  expectsRoguelite: boolean;
};

export function complexMatchRouteIntent(search: string): ComplexMatchRouteIntent {
  const params = new URLSearchParams(search);
  return {
    matchId: params.get('match') ?? '',
    expectsRoguelite: params.get('mode') === 'roguelite',
  };
}

export function isRequestedRogueliteMatch(
  requestedMatchId: string,
  response: { match?: { id?: string } | null; roguelite?: unknown },
): boolean {
  return Boolean(
    requestedMatchId
    && response.match?.id === requestedMatchId
    && response.roguelite
    && typeof response.roguelite === 'object',
  );
}

export function usesOfflineComplexBotSession(
  match: { guest_is_bot?: boolean | null } | null | undefined,
  roguelite: unknown,
): boolean {
  return Boolean(match?.guest_is_bot && !roguelite);
}
