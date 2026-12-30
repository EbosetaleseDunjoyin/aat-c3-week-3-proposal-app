import { createClient } from '@supabase/supabase-js';
import { env } from './config.js';

/** Full access, with the secret key. Never sign a user in on a client that is shared: it would start acting as them. */
export const supabase = () =>
  createClient(env('SUPABASE_URL'), env('SUPABASE_SECRET_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
    db: { timeout: 10_000 },
  });
