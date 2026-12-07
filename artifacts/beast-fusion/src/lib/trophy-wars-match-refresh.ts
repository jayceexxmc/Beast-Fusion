export function shouldApplyTrophyWarsMatchRefresh(
  requestRevision: number,
  currentRevision: number,
  actionInProgress: boolean,
): boolean {
  return requestRevision === currentRevision && !actionInProgress;
}
