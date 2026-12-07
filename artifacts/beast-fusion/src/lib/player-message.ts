const TECHNICAL_MESSAGE = /\b(?:api|rpc|supabase|postgrest|sql|schema|database|backend|endpoint|payload|request[_\s-]?id|uuid|json|http|postgres(?:ql)?|migration|server|cache|stack trace|constraint|relation|column|function|permission denied|jwt|foreign key|row[- ]level security|transaction)\b|PGRST\d+|SQLSTATE|invalid input syntax|does not exist|failed to fetch|network request failed/i;
const CONNECTION_MESSAGE = /failed to fetch|network (?:error|request failed)|connection (?:refused|lost|timed out)|fetch failed|load failed/i;

export function playerErrorMessage(value: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const raw = value instanceof Error
    ? value.message
    : typeof value === 'string'
      ? value
      : value && typeof value === 'object' && 'message' in value
        ? String((value as { message?: unknown }).message ?? '')
        : '';
  const message = raw.trim();
  if (!message || message.length > 240 || /[\r\n]/.test(message) || TECHNICAL_MESSAGE.test(message)) {
    return CONNECTION_MESSAGE.test(message) ? 'Connection problem. Check your connection and try again.' : fallback;
  }
  return message;
}
