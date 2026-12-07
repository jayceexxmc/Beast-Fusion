import type { ProfileCareShowcaseResponse } from '@workspace/api-client-react';

export async function loadProfileCareShowcase(profileId: string): Promise<ProfileCareShowcaseResponse> {
  const query = new URLSearchParams({ profile_id: profileId });
  const response = await fetch(`/api/beast/profile-care-showcase?${query}`, {
    headers: { Accept: 'application/json' },
  });
  const body = await response.json().catch(() => ({})) as { error?: string } & Partial<ProfileCareShowcaseResponse>;
  if (!response.ok) throw new Error(body.error || 'The Care Den profile showcase is temporarily unavailable.');
  return body as ProfileCareShowcaseResponse;
}
