import { createClient } from '@supabase/supabase-js';

export const ONE_TIME_TRANSFER_AUTH_OPTIONS = {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
} as const;

export function getOneTimeTransferConfig() {
  return {
    url: import.meta.env.VITE_SUPABASE_URL as string | undefined,
    anonKey: import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined,
  };
}

export function createOneTimeTransferClient(url: string, anonKey: string) {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new Error('The account-transfer service is not configured correctly.');
  }
  if (parsedUrl.protocol !== 'https:' || parsedUrl.username || parsedUrl.password || !anonKey.trim()) {
    throw new Error('The account-transfer service is not configured correctly.');
  }

  return createClient(parsedUrl.origin, anonKey, ONE_TIME_TRANSFER_AUTH_OPTIONS);
}
