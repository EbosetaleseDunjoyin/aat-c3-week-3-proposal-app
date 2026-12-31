import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { SupabaseIdentity } from '../src/auth/identity.js';
import { SupabaseDb } from '../src/db.js';
import { messageOf } from '../src/errors.js';

/** Just enough of Supabase over HTTP to check what we send it and how we read its answers. */
let server: Server;
let seen: { url: string; headers: IncomingHttpHeaders; body: any }[] = [];
let answer: (url: string, body: any) => [status: number, body?: unknown] = () => [200, null];

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c)).on('end', () => {
      const body = raw ? JSON.parse(raw) : undefined;
      seen.push({ url: req.url!, headers: req.headers, body });
      const [status, reply] = answer(req.url!, body);
      // Slow enough for two requests to overlap
      setTimeout(() => res.writeHead(status, { 'content-type': 'application/json' }).end(reply === undefined ? '' : JSON.stringify(reply)), 20);
    });
  });
  await new Promise<void>((r) => server.listen(0, r));
  vi.stubEnv('SUPABASE_URL', `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  vi.stubEnv('SUPABASE_SECRET_KEY', 'sb_secret_test');
});
beforeEach(() => void (seen = []));
afterAll(() => {
  vi.unstubAllEnvs();
  server.close();
});

const session = (who: string) => ({
  access_token: `access-${who}`, refresh_token: `next-${who}`, token_type: 'bearer', expires_in: 3600,
  user: { id: who, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-12-30T00:00:00Z' },
});

describe('sign-in through Supabase', () => {
  it('returns only what the browser needs', async () => {
    answer = () => [200, session('sam')];
    expect(await new SupabaseIdentity().signIn('sam@koya.example', 'pw')).toEqual({ access_token: 'access-sam', refresh_token: 'next-sam', expires_in: 3600 });
  });
  it('gives two people who refresh at the same moment their own sessions', async () => {
    answer = (_, body) => [200, session(body.refresh_token)];
    const identity = new SupabaseIdentity();
    const [sam, ava] = await Promise.all([identity.refresh('sam'), identity.refresh('ava')]);
    expect([sam?.access_token, ava?.access_token]).toEqual(['access-sam', 'access-ava']);
  });
  it('tells a wrong password from too many attempts, a bad key and an outage', async () => {
    const identity = new SupabaseIdentity();
    const reply = (status: number) => (answer = () => [status, { code: status, error_code: 'x', msg: 'no' }]);
    reply(400);
    expect(await identity.signIn('sam@koya.example', 'pw')).toBeNull();
    expect(await identity.refresh('old')).toBeNull();
    reply(429);
    await expect(identity.signIn('sam@koya.example', 'pw')).rejects.toMatchObject({ status: 429 });
    await expect(identity.refresh('old')).rejects.toMatchObject({ status: 429 });
    for (const status of [401, 500]) {
      reply(status);
      await expect(identity.signIn('sam@koya.example', 'pw')).rejects.toMatchObject({ step: 'sign-in', status: 503 });
    }
  });
  it('sets a password for one person, and passes on why one is refused', async () => {
    const id = '00000000-0000-4000-8000-000000000001';
    answer = () => [200, { ...session(id).user }];
    await new SupabaseIdentity().setPassword(id, 'long-enough-1');
    expect(seen[0]).toMatchObject({ url: `/auth/v1/admin/users/${id}`, headers: { apikey: 'sb_secret_test' }, body: { password: 'long-enough-1' } });
    answer = () => [422, { code: 422, error_code: 'weak_password', msg: 'Password is too easy to guess' }];
    await expect(new SupabaseIdentity().setPassword(id, 'password123')).rejects.toMatchObject({ status: 400, message: 'Password is too easy to guess' });
    answer = () => [500, { code: 500, msg: 'no' }];
    await expect(new SupabaseIdentity().setPassword(id, 'long-enough-1')).rejects.toMatchObject({ status: 503 });
  });
  it('signs out only the session that asked', async () => {
    answer = () => [204];
    await new SupabaseIdentity().signOut('access-sam');
    expect(seen[0]).toMatchObject({ url: '/auth/v1/logout?scope=local', headers: { authorization: 'Bearer access-sam' } });
  });
});

describe('the database through Supabase', () => {
  it('calls a function with the secret key and returns its result', async () => {
    answer = () => [200, { id: 'x' }];
    expect(await new SupabaseDb().call('get_profile', { p_id: 'x', p_left_out: undefined })).toEqual({ id: 'x' });
    expect(seen[0]).toMatchObject({ url: '/rest/v1/rpc/get_profile', headers: { apikey: 'sb_secret_test' }, body: { p_id: 'x' } });
  });
  it('passes on the error code, which is how a failed log line is recognised', async () => {
    answer = () => [400, { code: 'KLOG1', message: 'The activity log could not be written', details: null, hint: null }];
    await expect(new SupabaseDb().call('log_events')).rejects.toMatchObject({ code: 'KLOG1' });
  });
  it('fails with a real error that says what went wrong, so the server log is readable', async () => {
    answer = () => [404, { code: 'PGRST202', message: 'Could not find the function public.get_profile', details: null, hint: null }];
    const error = await new SupabaseDb().call('get_profile').catch((e) => e);
    expect(messageOf(error)).toMatch(/Could not find the function/);
  });
  it('fails, and does not hang or stop the API, when Supabase cannot be reached', async () => {
    vi.stubEnv('SUPABASE_URL', 'http://127.0.0.1:1');
    await expect(new SupabaseDb().call('get_profile')).rejects.toThrow(/fetch failed/);
  });
});
