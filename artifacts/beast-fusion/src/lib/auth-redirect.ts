/** Supabase must allow this exact URL under Authentication → URL Configuration. */
export function authEmailRedirectUrl(
  origin = window.location.origin,
  basePath = import.meta.env.BASE_URL,
): string {
  const prefix = basePath.endsWith('/') ? basePath : `${basePath}/`;
  return new URL(`${prefix}login`, origin).href;
}
