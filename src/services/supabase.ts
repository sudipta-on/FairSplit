/**
 * The browser's Supabase client. Only the URL and the publishable key reach the browser; both are
 * public by design. Every permission is enforced in the database (RLS and checked RPCs).
 * Import this module lazily so the landing page doesn't download supabase-js until someone signs in.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { authStorage } from './staffSession';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

export const supabaseConfigured = Boolean(url && key);

export const supabase: SupabaseClient | null =
  url && key
    ? createClient(url, key, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false,
          storage: authStorage,
        },
      })
    : null;

export function requireSupabase(): SupabaseClient {
  if (!supabase)
    throw new Error('Supabase is not configured: set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.');
  return supabase;
}
