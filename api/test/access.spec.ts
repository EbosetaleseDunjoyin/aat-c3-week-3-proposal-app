import { randomUUID } from 'node:crypto';
import { type Harness, start } from './harness.js';

let t: Harness;
beforeAll(async () => void (t = await start()));
beforeEach(() => t.reset());
afterAll(() => t.stop());

it('says it is running at the base address, without signing in', async () => {
  const { body } = await t.http().get('/').expect(200);
  expect(body).toEqual({ status: true, message: 'ok' });
});

describe('sign-in (12)', () => {
  it('refuses no token, a bad token, and a user without a role', async () => {
    await t.http().get('/me').expect(401);
    await t.http().get('/me').set('Authorization', 'Bearer nope').expect(401);
    await t.as(randomUUID()).get('/me').expect(403);
  });
  it('tells the app who you are and what you may do', async () => {
    const { body } = await t.ada.get('/me').expect(200);
    expect(body).toMatchObject({ full_name: 'Ada', role: 'admin' });
    expect(body.permissions).toContain('user.manage');
  });
  it('looks up the profile while the token is checked, and only believes the check', async () => {
    const claims = (id: string) => `x.${Buffer.from(JSON.stringify({ sub: id })).toString('base64url')}.y`;
    const me = (token: string) => t.http().get('/me').set('Authorization', `Bearer ${token}`);
    const lookups = vi.spyOn(t.db, 'call');
    const verify = vi.spyOn(t.identity, 'verify');
    verify.mockImplementationOnce(async () => {
      await vi.waitFor(() => expect(lookups).toHaveBeenCalled()); // never happens if the lookup waits for this
      return t.ada.id;
    });
    expect((await me(claims(t.ada.id)).expect(200)).body.full_name).toBe('Ada');
    expect(lookups).toHaveBeenCalledTimes(1);

    verify.mockResolvedValueOnce(t.sam.id);
    expect((await me(claims(t.ada.id)).expect(200)).body.full_name).toBe('Sam');
    await me(claims(t.ada.id)).expect(401);
    await me(claims('not an id')).expect(401);
    vi.restoreAllMocks();
  });
  it('lets the browser remember that it may call, so it does not ask before every request', async () => {
    const { headers } = await t.http().options('/proposals').set('Origin', 'https://proposals.example').set('Access-Control-Request-Method', 'GET');
    expect(headers['access-control-max-age']).toBe('7200');
  });
  it('signs in with an email and password, and the token opens your own profile', async () => {
    const { body } = await t.http().post('/auth/login').send({ email: 'sam@koya.example', password: 'preview' }).expect(200);
    const me = await t.http().get('/me').set('Authorization', `Bearer ${body.access_token}`).expect(200);
    expect(me.body).toMatchObject({ full_name: 'Sam', role: 'salesperson' });
    expect(body.expires_in).toBeGreaterThan(0);
  });
  it('explains a wrong password, and refuses an empty one', async () => {
    const { body } = await t.http().post('/auth/login').send({ email: 'sam@koya.example', password: 'wrong' }).expect(401);
    expect(body.message).toMatch(/do not match/);
    await t.http().post('/auth/login').send({ email: 'sam@koya.example', password: '' }).expect(400);
    await t.http().post('/auth/login').expect(400);
  });
  it('swaps a refresh token for a new session, and refuses one it does not know', async () => {
    const { body } = await t.http().post('/auth/login').send({ email: 'ava@koya.example', password: 'preview' });
    const next = await t.http().post('/auth/refresh').send({ refresh_token: body.refresh_token }).expect(200);
    await t.http().get('/me').set('Authorization', `Bearer ${next.body.access_token}`).expect(200);
    await t.http().post('/auth/refresh').send({ refresh_token: 'nope' }).expect(401);
  });
  it('ends the session on sign-out, even for someone without a role', async () => {
    const token = `good:${randomUUID()}`;
    await t.http().post('/auth/logout').set('Authorization', `Bearer ${token}`).expect(204);
    expect(t.identity.signedOut).toEqual([token]);
  });
});

describe('limits on sign-in', () => {
  const login = (email: string, password: string, from = '') =>
    t.http().post('/auth/login').set('X-Forwarded-For', from).send({ email, password });
  beforeEach(() => t.pg.exec('delete from rate_limits'));
  afterAll(() => t.pg.exec('delete from rate_limits'));

  it('stops guessing at one account, says when to come back, and leaves other people alone', async () => {
    for (let i = 0; i < 10; i++) await login('sam@koya.example', `guess-${i}`).expect(401);
    const { body, headers } = await login('Sam@koya.example', 'preview').expect(429); // even the right password, or other capitals
    expect(body.message).toMatch(/Try again in 15 minutes/);
    expect(Number(headers['retry-after'])).toBeGreaterThan(800);
    await login('ava@koya.example', 'preview').expect(200);
    await t.pg.exec("update rate_limits set resets_at = now() - interval '1 second'");
    await login('sam@koya.example', 'preview').expect(200);
  });
  it('stops one address trying many accounts, whatever address it claims to have', async () => {
    const results = await Promise.all(Array.from({ length: 35 }, (_, i) => login(`person${i}@koya.example`, 'guess', `10.0.0.${i}`)));
    expect(results.filter((r) => r.status === 401)).toHaveLength(30);
    expect(results.filter((r) => r.status === 429)).toHaveLength(5);
  });
  it('limits session renewals', async () => {
    const results = await Promise.all(Array.from({ length: 65 }, () => t.http().post('/auth/refresh').send({ refresh_token: 'nope' })));
    expect(results.filter((r) => r.status === 429)).toHaveLength(5);
  });
});

describe('proposal visibility (11)', () => {
  it("hides another salesperson's proposal", async () => {
    const p = await t.proposal(t.sam);
    await t.sue.get(`/proposals/${p.id}`).expect(404);
    await t.sue.put(`/proposals/${p.id}/sections/pricing`, { version: p.version, text: 'x' }).expect(404);
    expect((await t.sue.get('/proposals')).body.map((x: { id: string }) => x.id)).not.toContain(p.id);
  });
  it('says who created each proposal and when, and the date of the call, whoever is named as the salesperson', async () => {
    const p = await t.proposal(t.sue, 'intake', { client_name: 'A', company_name: 'B', salesperson_name: 'Someone else', date_of_call: '2026-12-18' });
    const row = (await t.ada.get('/proposals')).body.find((x: { id: string }) => x.id === p.id);
    expect(row).toMatchObject({ owner_id: t.sue.id, owner_name: 'Sue', salesperson_name: 'Someone else', date_of_call: '2026-12-18' });
    expect(Date.now() - Date.parse(row.created_at)).toBeLessThan(60_000);
  });
  it('shows approvers a proposal only once it is submitted, and never lets them edit it', async () => {
    const p = await t.proposal(t.sam);
    await t.ava.get(`/proposals/${p.id}`).expect(404);
    await t.sam.post(`/proposals/${p.id}/submit`, { version: p.version }).expect(201);
    const seen = (await t.ava.get(`/proposals/${p.id}`).expect(200)).body;
    await t.ava.put(`/proposals/${p.id}/sections/pricing`, { version: seen.version, text: 'x' }).expect(403);
  });
  it('lets an admin see and edit everything', async () => {
    const p = await t.proposal(t.sam);
    await t.ada.put(`/proposals/${p.id}/sections/timeline`, { version: p.version, text: '9 weeks' }).expect(200);
  });
  it('does not let an approver create proposals', () => t.ava.post('/proposals', { client_name: 'A', company_name: 'B' }).expect(403));
  it('returns 400, not a crash, for an id that is not a UUID', () => t.sam.get('/proposals/abc').expect(400));
});

describe('users and roles', () => {
  const person = { full_name: 'New Person', email: 'New@Koya.example', role: 'approver', password: 'long-enough-1' };
  it('only admins manage users', async () => {
    await t.sam.get('/users').expect(403);
    await t.ava.post('/users', person).expect(403);
    await t.sam.patch(`/users/${t.sam.id}`, { role: 'admin' }).expect(403);
  });
  it('creates a user and changes their role', async () => {
    const { body } = await t.ada.post('/users', person).expect(201);
    expect(body).toMatchObject({ email: 'new@koya.example', role: 'approver' });
    await t.ada.patch(`/users/${body.id}`, { role: 'salesperson' }).expect(200);
    await t.as(body.id).post('/proposals', { client_name: 'A', company_name: 'New Co', client_email: 'a@new.example', date_of_call: '2026-12-20' }).expect(201);
  });
  it('shuts out someone who has been removed, at once, and can let them back in', async () => {
    const p = await t.proposal(t.sue);
    await t.ada.patch(`/users/${t.sue.id}`, { role: 'removed' }).expect(200);
    for (const path of ['/me', '/proposals', `/proposals/${p.id}`]) {
      expect((await t.sue.get(path).expect(403)).body.message).toMatch(/removed/);
    }
    await t.ada.get(`/proposals/${p.id}`).expect(200); // their work stays
    await t.ada.patch(`/users/${t.sue.id}`, { role: 'salesperson' }).expect(200);
    await t.sue.get('/me').expect(200);
    await t.ada.post('/users', { ...person, email: 'x@koya.example', role: 'removed' }).expect(400);
  });
  it('removes the login again when the profile cannot be saved', async () => {
    t.db.failOn = /create_profile/;
    await t.ada.post('/users', { ...person, email: 'other@koya.example' }).expect(500);
    expect(t.identity.removed).toHaveLength(1);
  });
  it('stops an admin locking themselves out', () => t.ada.patch(`/users/${t.ada.id}`, { role: 'approver' }).expect(400));
});
