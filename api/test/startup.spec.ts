import { checkEnv } from '../src/config.js';
import { PgDb } from '../src/db.js';

it('survives the database closing an idle connection', async () => {
  process.env.DATABASE_URL ??= 'postgres://nobody@localhost:1/none'; // never connected to
  const db = new PgDb();
  // This is what the pool does then. With nobody listening, Node ends the process.
  expect(() => db['pool'].emit('error', new Error('Connection terminated unexpectedly'), {} as never)).not.toThrow();
  await db.onModuleDestroy();
});

describe('settings', () => {
  const settings = {
    WEB_URL: 'https://proposals.example', DATABASE_URL: 'x', SUPABASE_URL: 'x', SUPABASE_SECRET_KEY: 'x',
    ANTHROPIC_API_KEY: 'x', GMAIL_USER: 'x', GMAIL_APP_PASSWORD: 'x',
  };
  beforeEach(() => Object.entries(settings).forEach(([k, v]) => vi.stubEnv(k, v)));
  afterEach(() => vi.unstubAllEnvs());

  it('names every missing setting', () => {
    vi.stubEnv('GMAIL_USER', '');
    vi.stubEnv('WEB_URL', '');
    expect(checkEnv).toThrow(/WEB_URL, GMAIL_USER/);
  });
  it('refuses to send clients localhost links from Vercel, and allows them on a laptop', () => {
    expect(checkEnv).not.toThrow();
    vi.stubEnv('WEB_URL', 'http://localhost:3000');
    expect(checkEnv).not.toThrow();
    vi.stubEnv('VERCEL', '1');
    expect(checkEnv).toThrow(/WEB_URL.*localhost/);
  });
});

it.runIf(process.env.TEST_DATABASE_URL)('survives losing the connection in the middle of a change', async () => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  const db = new PgDb();
  await expect(db.tx((q) => q.query('select pg_terminate_backend(pg_backend_pid())'))).rejects.toThrow();
  expect((await db.query('select 1 as ok')).rows).toEqual([{ ok: 1 }]);
  await db.onModuleDestroy();
});
