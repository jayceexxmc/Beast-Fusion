import { supabase } from './beast-db';

// Temporary user-requested pause. Set back to true to resume checks.
const PROFANITY_FILTER_ENABLED = false;

export type ModerationKind =
  | 'username'
  | 'pet_nickname'
  | 'fusion_name'
  | 'trophy_evolution_name'
  | 'trophy_evolution_prompt'
  | 'custom_card_name'
  | 'custom_card_description';

export type ModerationItem = { kind: ModerationKind; text: string };

export async function moderatePlayerTexts(items: ModerationItem[]): Promise<void> {
  if (!PROFANITY_FILTER_ENABLED) return;
  if (!items.length) return;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (supabase) {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw new Error('Could not verify your session. Please sign in again.');
    if (data.session?.access_token) {
      headers.Authorization = `Bearer ${data.session.access_token}`;
    }
  }
  const response = await fetch(`${import.meta.env.BASE_URL}api/beast/content-moderation`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ items }),
  });
  const payload = await response.json().catch(() => null) as {
    error?: unknown;
    results?: Array<{ allowed?: unknown }>;
  } | null;

  if (!response.ok) {
    const message = typeof payload?.error === 'string'
      ? payload.error
      : 'Text moderation is temporarily unavailable. Please try again shortly.';
    throw new Error(message);
  }
  if (!Array.isArray(payload?.results) || payload.results.length !== items.length
    || payload.results.some((result) => typeof result?.allowed !== 'boolean')) {
    throw new Error('Text moderation returned an invalid result. Please try again.');
  }
  if (payload.results.some((result) => result.allowed === false)) {
    throw new Error('Please remove profanity from this text and try again.');
  }
}

export function moderatePlayerText(kind: ModerationKind, text: string): Promise<void> {
  return moderatePlayerTexts([{ kind, text }]);
}
