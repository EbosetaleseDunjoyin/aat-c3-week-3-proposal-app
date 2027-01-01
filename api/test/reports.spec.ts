import { type Harness, INTAKE, start } from './harness.js';
import { StepError } from '../src/errors.js';
import { MailError, NotSetUp } from '../src/delivery/mailer.js';

let t: Harness;
beforeAll(async () => void (t = await start()));
beforeEach(() => t.reset());
afterAll(() => t.stop());

type Actor = Harness['sam'];
const answer = (p: { share_token: string; share_password: string; approved_at: string }, what: string, body: object = {}) =>
  t.http().post(`/public/${p.share_token}/${what}`).set('Authorization', `Bearer ${p.share_password}`).send({ name: 'Amara Obi', edition: p.approved_at, ...body }).expect(201);
/** Each with its own company, so it can be found among what other tests made. */
let n = 0;
const made = (by: Actor, to: 'draft' | 'pending' = 'pending') => t.proposal(by, to, { ...INTAKE, company_name: `Company ${++n}` });
const approve = async (p: { id: string; version: number }, by = t.ava) => (await by.post(`/proposals/${p.id}/approve`, { version: p.version }).expect(201)).body;

describe('notifications', () => {
  const about = async (who: Actor, p: { id: string }) => (await who.get('/notices').expect(200)).body.items.filter((x: { proposal_id: string }) => x.proposal_id === p.id);

  it('tell approvers what waits for them, for as long as it waits', async () => {
    const p = await made(t.sam);
    for (const who of [t.ava, t.ada]) expect(await about(who, p)).toMatchObject([{ kind: 'submit', company_name: p.company_name, actor_name: 'Sam', fresh: true }]);
    expect(await about(t.sue, p)).toEqual([]);
    await t.ava.post(`/proposals/${p.id}/request-changes`, { version: p.version, comment: 'Say when it starts.' }).expect(201);
    expect(await about(t.ada, p)).toEqual([]);
    expect(await about(t.sam, p)).toMatchObject([{ kind: 'request_changes', actor_name: 'Ava', detail: 'Say when it starts.' }]);
    const { version } = (await t.sam.get(`/proposals/${p.id}`)).body;
    await t.sam.post(`/proposals/${p.id}/submit`, { version }).expect(201);
    expect(await about(t.ada, p)).toHaveLength(1); // submitted twice, waiting once
  });
  it('tell the salesperson what came of it, but not what they did themselves', async () => {
    const p = await approve(await made(t.sam));
    await answer(p, 'request-change', { request: 'Start in March.' });
    expect(await about(t.sam, p)).toMatchObject([{ kind: 'ask_change', actor_name: null, detail: 'Amara Obi: Start in March.' }, { kind: 'sent', actor_name: 'Ava' }]);
    expect(await about(t.ava, p)).toEqual([]);
    const own = await approve(await made(t.ada), t.ada);
    expect(await about(t.ada, own)).toEqual([]);
    await answer(own, 'reject');
    expect(await about(t.ada, own)).toMatchObject([{ kind: 'reject' }]);
  });
  it('say when sending failed', async () => {
    t.mailer.error = new MailError('535 no', false);
    const p = await approve(await made(t.sam));
    expect(await about(t.sam, p)).toMatchObject([{ kind: 'send failed', detail: '535 no' }]);
  });
  it('go to the admins when the salesperson has left', async () => {
    const id = await t.identity.create();
    await t.pg.query("insert into profiles (user_id, full_name, email, role) values ($1, 'Lee', 'lee@koya.example', 'salesperson')", [id]);
    const p = await approve(await made(t.as(id)));
    expect(await about(t.ada, p)).toEqual([]);
    await t.ada.patch(`/users/${id}`, { role: 'removed' }).expect(200);
    await answer(p, 'approve');
    expect((await about(t.ada, p))[0]).toMatchObject({ kind: 'accept' });
  });
  it('are new until they are seen, and one that comes in meanwhile stays new', async () => {
    const first = await approve(await made(t.sam));
    const { items } = (await t.sam.get('/notices')).body;
    const second = await approve(await made(t.sam));
    await t.sam.post('/notices/seen', { until: items[0].created_at }).expect(201);
    expect(await about(t.sam, first)).toMatchObject([{ fresh: false }]);
    expect(await about(t.sam, second)).toMatchObject([{ fresh: true }]);
    await t.sam.post('/notices/seen', { until: '2026-01-01T00:00:00Z' }).expect(201); // an older tab does not undo it
    expect(await about(t.sam, first)).toMatchObject([{ fresh: false }]);
    await t.sam.post('/notices/seen', { until: 'x' }).expect(400);
    await t.http().get('/notices').expect(401);
  });
});

describe('problems', () => {
  const all = async () => (await t.ada.get('/problems').expect(200)).body;
  const byRef = async (reference: string) => (await all()).find((x: { reference: string }) => x.reference === reference);

  it('keep what failed, for whom and on which proposal, under the reference they saw', async () => {
    const p = await made(t.sam, 'draft');
    t.writer.error = new StepError('generation', 'Claude is busy right now.');
    const { body } = await t.sam.post(`/proposals/${p.id}/generate`, { version: p.version }).expect(502);
    expect(await byRef(body.reference)).toMatchObject({
      step: 'generation', message: 'Claude is busy right now.', route: 'POST /proposals/:id/generate', user_name: 'Sam', proposal_id: p.id, company_name: p.company_name, note: null, solved_at: null,
    });
    const { items } = (await t.ada.get('/notices')).body;
    expect(items[0]).toMatchObject({ kind: 'problem', detail: 'Claude is busy right now.', company_name: p.company_name });
  });
  it('do not hold the secret part of a client’s link', async () => {
    const p = await approve(await made(t.sam));
    t.files.stored.clear();
    const { body } = await t.http().get(`/public/${p.share_token}/pdf`).set('Authorization', `Bearer ${p.share_password}`).expect(502);
    const problem = await byRef(body.reference);
    expect(problem).toMatchObject({ step: 'storage', route: 'GET /public/:token/pdf', user_name: null });
    expect(JSON.stringify(problem)).not.toMatch(new RegExp(`${p.share_token}|${p.share_password}`));
  });
  it('include a delivery that stopped, but not that Gmail is not set up', async () => {
    t.mailer.error = new MailError('535 no', false);
    const p = await approve(await made(t.sam));
    expect((await all()).filter((x: { proposal_id: string }) => x.proposal_id === p.id)).toMatchObject([
      { step: 'email', message: '535 no', user_name: 'Ava' }, // the one to the client
      { step: 'alert', message: '535 no', user_name: 'Sam' }, // the one that tells approvers
    ]);
    t.mailer.error = new NotSetUp();
    const q = await approve(await made(t.sam));
    expect(q.last_error.message).toMatch(/not set up/);
    expect((await all()).filter((x: { proposal_id: string }) => x.proposal_id === q.id)).toEqual([]);
  });
  it('leave out what a person can put right themselves', async () => {
    const before = (await all()).length;
    await t.sam.post('/proposals', {}).expect(400);
    await t.sam.get('/problems').expect(403);
    await t.sam.get('/proposals/00000000-0000-4000-8000-000000000000').expect(404);
    expect((await all()).length).toBe(before);
  });
  it('never get in the way of the answer, also when the database is down', async () => {
    t.db.failOn = /list_proposals|log_problem/;
    const { body } = await t.sam.get('/proposals').expect(500);
    expect(body.message).toMatch(/^Something went wrong on the server\. Reference: /);
  });
  it('can be explained by the person who had one, and reported without one', async () => {
    const p = await made(t.sam, 'draft');
    t.writer.error = new StepError('generation', 'Claude is busy right now.');
    const { reference } = (await t.sam.post(`/proposals/${p.id}/generate`, { version: p.version })).body;
    await t.sam.post('/problems', { note: ' It was the third time. ', reference }).expect(201);
    expect(await byRef(reference)).toMatchObject({ note: 'It was the third time.', user_name: 'Sam', message: 'Claude is busy right now.' });
    await t.sam.post('/problems', { note: 'And again.', reference }).expect(201);
    expect((await byRef(reference)).note).toBe('It was the third time.\nAnd again.');

    await t.sue.post('/problems', { note: 'Not mine.', reference }).expect(201); // kept, but apart
    expect((await byRef(reference)).note).not.toContain('Not mine.');
    expect((await all())[0]).toMatchObject({ note: 'Not mine.', user_name: 'Sue', proposal_id: null });

    await t.sam.post('/problems', { note: 'The PDF looks odd.', page: `/proposals/${p.id}` }).expect(201);
    expect((await all())[0]).toMatchObject({ note: 'The PDF looks odd.', proposal_id: p.id, route: `/proposals/${p.id}` });
    expect((await t.ada.get('/notices')).body.items[0]).toMatchObject({ kind: 'report', detail: 'The PDF looks odd.', actor_name: 'Sam' });
    await t.sue.post('/problems', { note: 'Whose is this?', page: `/proposals/${p.id}` }).expect(201);
    expect((await all())[0]).toMatchObject({ user_name: 'Sue', proposal_id: null }); // not hers to see
    await t.sam.post('/problems', { note: ' ' }).expect(400);
  });
  it('are marked as solved by an admin, and can be opened again', async () => {
    await t.sam.post('/problems', { note: 'Slow today.' }).expect(201);
    const [{ id }] = await all();
    await t.ava.post(`/problems/${id}/solved`, { solved: true }).expect(403);
    await t.ada.post(`/problems/${id}/solved`, { solved: true }).expect(201);
    expect((await all())[0]).toMatchObject({ id, solved_at: expect.any(String), solved_by: 'Ada' });
    expect((await t.ada.get('/notices')).body.items.filter((x: { id: string }) => x.id === `p${id}`)).toEqual([]);
    await t.ada.post(`/problems/${id}/solved`, { solved: false }).expect(201);
    expect((await all())[0]).toMatchObject({ id, solved_at: null, solved_by: null });
    await t.ada.post('/problems/00000000-0000-4000-8000-000000000000/solved', { solved: true }).expect(404);
  });
});

describe('reports', () => {
  /** Only what happens from now on, because the tests above made proposals too. */
  const since = async () => `from=${encodeURIComponent((await t.pg.query<{ now: Date }>('select clock_timestamp() as now')).rows[0].now.toISOString())}`;
  const report = async (what: string, query: string) => (await t.ada.get(`/reports/${what}?${query}`).expect(200)).body;

  it('count proposals by where they stand now, and by salesperson', async () => {
    await new Promise((r) => setTimeout(r, 5));
    const from = await since();
    const sent = [];
    for (const by of [t.sam, t.sam, t.sam, t.sue]) sent.push(await approve(await made(by)));
    await made(t.sam, 'draft');
    await answer(sent[0], 'approve');
    await answer(sent[1], 'reject', { reason: 'Too expensive.' });
    await answer(sent[3], 'request-change', { request: 'x' });
    const r = await report('proposals', from);
    expect(r).toMatchObject({ created: 5, approved: 4, accepted: 1, changes: 1, rejected: 1, waiting: 1 });
    expect(r.days_to_answer).toBeGreaterThanOrEqual(0);
    expect(r.people).toMatchObject([
      { name: 'Sam', created: 4, approved: 3, accepted: 1, changes: 0, rejected: 1, waiting: 1 },
      { name: 'Sue', created: 1, approved: 1, accepted: 0, changes: 1, rejected: 0, waiting: 0 },
    ]);
    expect(r.rejections).toMatchObject([{ proposal_id: sent[1].id, company_name: sent[1].company_name, detail: 'Amara Obi: Too expensive.' }]);

    // Revised after a no, it waits for an answer again, and is still one proposal. The no stays on record
    await t.sam.post(`/proposals/${sent[1].id}/reopen`).expect(201);
    const { version } = (await t.sam.get(`/proposals/${sent[1].id}`)).body;
    await approve((await t.sam.post(`/proposals/${sent[1].id}/submit`, { version }).expect(201)).body);
    expect(await report('proposals', from)).toMatchObject({ approved: 4, rejected: 0, waiting: 2, rejections: [{ detail: 'Amara Obi: Too expensive.' }] });
    expect(await report('proposals', 'from=2020-01-01T00:00:00Z&to=2020-02-01T00:00:00Z')).toEqual({
      created: 0, approved: 0, accepted: 0, changes: 0, rejected: 0, waiting: 0, days_to_answer: null, people: [], rejections: [],
    });
  });
  it('count what Claude was used for, by whom and at what cost', async () => {
    await new Promise((r) => setTimeout(r, 5));
    const from = await since();
    const p = await made(t.sam, 'draft');
    await t.sam.post(`/proposals/${p.id}/sections/pricing/regenerate`, {}).expect(201);
    t.writer.use = { ...t.writer.use, model: 'claude-next', cost_usd: null };
    await made(t.sue, 'draft');
    t.writer.use = { ...t.writer.use, model: 'claude-haiku-5-5', cost_usd: 0.0042 };
    const r = await report('claude', from);
    expect(r).toMatchObject({ uses: 3, unpriced: 1, input_tokens: 6_000, output_tokens: 24_000 });
    expect(r.cost).toBeCloseTo(0.0084, 9);
    expect(r.people).toMatchObject([{ name: 'Sam', uses: 2, cost: 0.0084 }, { name: 'Sue', uses: 1, cost: 0 }]);
    expect(r.kinds).toMatchObject([{ name: 'generate', uses: 2, cost: 0.0042 }, { name: 'regenerate', uses: 1, cost: 0.0042 }]);
  });
  it('do not stop the writing when a use cannot be counted', async () => {
    t.db.failOn = /log_use/;
    expect((await made(t.sam, 'draft')).content).toBeTruthy();
  });
  it('are for admins', async () => {
    for (const who of [t.sam, t.ava]) for (const what of ['proposals', 'claude']) await who.get(`/reports/${what}`).expect(403);
    await t.ada.get('/reports/proposals?from=yesterday').expect(400);
  });
});
