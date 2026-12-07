export async function enforceSingleSessionForNonAdmin(
  isAdmin: () => Promise<boolean>,
  signOutOtherSessions: () => Promise<void>,
): Promise<'admin-multiple-sessions' | 'player-single-session'> {
  if (await isAdmin()) return 'admin-multiple-sessions';
  await signOutOtherSessions();
  return 'player-single-session';
}
