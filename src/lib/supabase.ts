import { createClient } from '@supabase/supabase-js';

export const SUPABASE_PROJECT_ID = 'estxhftrmrzqhssmuooo';

function resolveSupabaseUrl(rawValue: string | undefined): string {
  const trimmed = (rawValue || '').trim();
  const fallback = `https://${SUPABASE_PROJECT_ID}.supabase.co`;
  if (!trimmed) return fallback;

  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = candidate.includes('.')
      ? `https://${candidate}`
      : `https://${candidate}.supabase.co`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return candidate.replace(/\/+$/, '');
    }
  } catch {
    // Fall back to default project URL if malformed
  }
  return fallback;
}

export const SUPABASE_URL = resolveSupabaseUrl(import.meta.env.VITE_SUPABASE_URL);

export const SUPABASE_PUBLISHABLE_KEY =
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim() ||
  'sb_publishable_X-aEL2xixJxcQ6dl8H5R-w_Q46RqBZF';

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
  },
});
