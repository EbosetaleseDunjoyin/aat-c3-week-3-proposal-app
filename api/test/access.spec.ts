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
  it('does not let a stranger lock someone out, and still stops guesses from many addresses', async () => {
    const express = t.app.getHttpAdapter().getInstance();
    express.set('trust proxy', 1); // as on Vercel, where the address can be believed
    try {
      for (let i = 0; i < 11; i++) await login('sam@koya.example', 'guess', '10.0.0.1').expect(i < 10 ? 401 : 429);
      await login('sam@koya.example', 'preview', '10.0.0.2').expect(200);
      const guesses = await Promise.all(Array.from({ length: 120 }, (_, i) => login('sam@koya.example', 'guess', `10.0.1.${i}`)));
      expect(guesses.filter((r) => r.status === 401)).toHaveLength(89); // 100, less the 11 above that got as far as the password
    } finally {
      express.set('trust proxy', false);
    }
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
    await t.sue.put(`/proposals/${p.id}/sections`, { version: p.version, content: { pricing: 'x' } }).expect(404);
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
    await t.ava.put(`/proposals/${p.id}/sections`, { version: seen.version, content: { pricing: 'x' } }).expect(403);
  });
  it('lets an admin see and edit everything', async () => {
    const p = await t.proposal(t.sam);
    await t.ada.put(`/proposals/${p.id}/sections`, { version: p.version, content: { timeline: '9 weeks' } }).expect(200);
  });
  it('does not let an approver create proposals', () => t.ava.post('/proposals', { client_name: 'A', company_name: 'B' }).expect(403));
  it('returns 400, not a crash, for an id that is not a UUID', () => t.sam.get('/proposals/abc').expect(400));
});

describe('passwords', () => {
  beforeEach(() => t.pg.exec('delete from rate_limits'));
  const signIn = (email: string, password: string) => t.http().post('/auth/login').send({ email, password });
  const add = async (name: string) =>
    (await t.ada.post('/users', { full_name: name, email: `${name}@koya.example`, role: 'salesperson', password: 'first-password' }).expect(201)).body;

  it('lets someone change their own, and keeps them signed in', async () => {
    const { id } = await add('kemi');
    const { body } = await t.as(id).post('/me/password', { current: 'first-password', password: 'only-kemi-knows' }).expect(201);
    expect(body).toEqual({ access_token: expect.any(String), refresh_token: expect.any(String), expires_in: expect.any(Number) });
    await signIn('kemi@koya.example', 'first-password').expect(401);
    await signIn('kemi@koya.example', 'only-kemi-knows').expect(200);
  });
  it('needs the current one, a long enough new one, and few guesses', async () => {
    const { id } = await add('tola');
    const change = (current: string, password: string) => t.as(id).post('/me/password', { current, password });
    expect((await change('wrong', 'long-enough-1').expect(400)).body.message).toMatch(/current password is not right/);
    expect((await change('first-password', 'short').expect(400)).body.message).toMatch(/at least 10/);
    await change('first-password', 'first-password').expect(400);
    for (let i = 0; i < 9; i++) await change('wrong', 'long-enough-1').expect(400);
    await change('first-password', 'long-enough-1').expect(429);
    await signIn('tola@koya.example', 'first-password').expect(200);
    await t.http().post('/me/password').send({ current: 'first-password', password: 'long-enough-1' }).expect(401);
  });
  it('says so when it was changed but signing in again failed', async () => {
    const { id } = await add('ife');
    const again = vi.spyOn(t.identity, 'signIn');
    again.mockImplementationOnce(async () => ({ access_token: 'a', refresh_token: 'b', expires_in: 1 })).mockRejectedValueOnce(new Error('down'));
    expect((await t.as(id).post('/me/password', { current: 'first-password', password: 'long-enough-1' }).expect(503)).body.message).toMatch(/password is changed/);
    again.mockRestore();
    await signIn('ife@koya.example', 'long-enough-1').expect(200);
  });
  it('lets an admin set a new one for someone who forgot theirs, and nobody else', async () => {
    const { id } = await add('bisi');
    for (const who of [t.sam, t.ava]) await who.post(`/users/${id}/password`, { password: 'long-enough-1' }).expect(403);
    await t.ada.post(`/users/${id}/password`, { password: 'short' }).expect(400);
    await t.ada.post(`/users/${randomUUID()}/password`, { password: 'long-enough-1' }).expect(404);
    expect((await t.ada.post(`/users/${t.ada.id}/password`, { password: 'long-enough-1' }).expect(400)).body.message).toMatch(/your own/); // that needs the current one
    await t.ada.post(`/users/${id}/password`, { password: 'long-enough-1' }).expect(201);
    await signIn('bisi@koya.example', 'long-enough-1').expect(200);
  });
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
