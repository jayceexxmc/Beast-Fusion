export function isRevealDeadlineExpired(
  deadlineAt: string | null | undefined,
  now = Date.now(),
) {
  if (!deadlineAt) return false;
  const deadline = Date.parse(deadlineAt);
  return Number.isFinite(deadline) && deadline <= now;
}
