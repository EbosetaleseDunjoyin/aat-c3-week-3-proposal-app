export const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-6';
/** How much Claude thinks, which is most of the wait. Below xhigh, Haiku sometimes reads the "4" in "status pg 4 mgrs" as a number. Sonnet does not, even at low. */
export const EFFORT = MODEL.includes('haiku') ? 'xhigh' : 'low';

const REQUIRED = ['WEB_URL', 'SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'ANTHROPIC_API_KEY'] as const;

export function env(name: (typeof REQUIRED)[number]): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

/** Fail at startup with every missing name, not on the first request that needs one. */
export function checkEnv() {
  const missing = REQUIRED.filter((name) => !process.env[name]);
  if (missing.length) throw new Error(`Missing environment variables: ${missing.join(', ')}. See api/.env.example.`);
  if (process.env.VERCEL && /localhost|127\.0\.0\.1/.test(env('WEB_URL'))) {
    throw new Error('WEB_URL points to localhost, so the links emailed to clients would not open. Set it to the web app’s address.');
  }
}
