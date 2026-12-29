import { randomUUID } from 'node:crypto';
import { type Harness, start } from './harness.js';

let t: Harness;
beforeAll(async () => void (t = await start()));
beforeEach(() => t.reset());
afterAll(() => t.stop());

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
});

describe('proposal visibility (11)', () => {
  it("hides another salesperson's proposal", async () => {
    const p = await t.proposal(t.sam);
    await t.sue.get(`/proposals/${p.id}`).expect(404);
    await t.sue.put(`/proposals/${p.id}/sections/pricing`, { version: p.version, text: 'x' }).expect(404);
    expect((await t.sue.get('/proposals')).body.map((x: { id: string }) => x.id)).not.toContain(p.id);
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
    await t.as(body.id).post('/proposals', { client_name: 'A', company_name: 'B' }).expect(201);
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
    t.db.failOn = /insert into profiles/;
    await t.ada.post('/users', { ...person, email: 'other@koya.example' }).expect(500);
    expect(t.identity.removed).toHaveLength(1);
  });
  it('stops an admin locking themselves out', () => t.ada.patch(`/users/${t.ada.id}`, { role: 'approver' }).expect(400));
});
