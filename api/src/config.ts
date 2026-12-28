export const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5';

const REQUIRED = [
  'WEB_URL', 'DATABASE_URL', 'SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'ANTHROPIC_API_KEY', 'GMAIL_USER', 'GMAIL_APP_PASSWORD',
] as const;

export function env(name: (typeof REQUIRED)[number]): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

/** Fail at startup with every missing name, not on the first request that needs one. */
export function checkEnv() {
  const missing = REQUIRED.filter((name) => !process.env[name]);
  if (missing.length) throw new Error(`Missing environment variables: ${missing.join(', ')}. See api/.env.example.`);
}
