import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let transferClient: SupabaseClient | null = null;

export function getTransferClient(): SupabaseClient {
  if (transferClient) return transferClient;
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error('Account transfer is not configured in this app build.');
  }
  transferClient = createClient(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  return transferClient;
}
