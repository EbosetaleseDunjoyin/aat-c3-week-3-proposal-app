import { randomUUID } from 'node:crypto';
import { CONTENT, type Harness, INTAKE, start } from './harness.js';
import { StepError } from '../src/errors.js';

let t: Harness;
beforeAll(async () => void (t = await start()));
beforeEach(() => t.reset());
afterAll(() => t.stop());

const upload = (id: string, name: string, bytes: Buffer) =>
  t.http().post(`/proposals/${id}/materials`).set('Authorization', `Bearer good:${t.sam.id}`).attach('file', bytes, name);

describe('generation (1)', () => {
  it('turns a complete intake into all seven sections', async () => {
    const p = await t.proposal(t.sam);
    expect(p.content).toEqual(CONTENT);
    expect(p.checks).toMatchObject({ blockers: [], open_gaps: [], unmatched_figures: [] });
    expect(p.salesperson_name).toBe('Sam');
    expect(t.writer.calls[0]).toMatchObject({ intake: { client_name: 'Amara Obi', estimated_pricing: '$12,000' } });
  });
  it('needs a client, a company and something to write about', async () => {
    await t.sam.post('/proposals', { client_name: ' ', company_name: 'X' }).expect(400);
    const p = await t.proposal(t.sam, 'intake', { client_name: 'A', company_name: 'B' });
    const { body } = await t.sam.post(`/proposals/${p.id}/generate`, { version: p.version }).expect(422);
    expect(body.message).toMatch(/needs, scope or .*material/i);
    expect(t.writer.calls).toHaveLength(0);
  });
});

describe('missing information (2, 18)', () => {
  const { estimated_pricing: _p, proposed_timeline: _t, ...partial } = INTAKE;
  it('replaces invented pricing and timeline with a visible marker, asks, and blocks submit', async () => {
    const p = await t.proposal(t.sam, 'draft', partial); // the fake writer invents $12,000 and 8 weeks
    expect(p.content.pricing).toMatch(/\[To be confirmed: .+\]/);
    expect(p.content.pricing).not.toMatch(/12,000/);
    expect(p.content.timeline).toMatch(/\[To be confirmed: .+\]/);
    expect(p.checks.open_gaps.map((g: { section: string }) => g.section).sort()).toEqual(['pricing', 'timeline']);
    const { body } = await t.sam.post(`/proposals/${p.id}/submit`, { version: p.version }).expect(422);
    expect(body.message).toMatch(/Pricing/);
  });
  it('closes a gap once its marker is gone', async () => {
    let p = await t.proposal(t.sam, 'draft', partial);
    p = (await t.sam.put(`/proposals/${p.id}/sections/pricing`, { version: p.version, text: 'To be agreed: fixed fee.' })).body;
    expect(p.checks.open_gaps.map((g: { section: string }) => g.section)).toEqual(['timeline']);
  });
  it('keeps the writer’s answer when an attachment could have supplied it', async () => {
    const p = await t.proposal(t.sam, 'intake', partial);
    await t.sam.post(`/proposals/${p.id}/materials`, { name: 'Call notes', text: 'Budget agreed at $12,000 over 8 weeks.' }).expect(201);
    const { body } = await t.sam.post(`/proposals/${p.id}/generate`, { version: p.version }).expect(201);
    expect(body.content.pricing).toBe(CONTENT.pricing);
    expect(body.checks.unmatched_figures).toEqual([]);
  });
  it('blocks submit without a client email', async () => {
    const p = await t.proposal(t.sam, 'draft', { ...INTAKE, client_email: '' });
    const { body } = await t.sam.post(`/proposals/${p.id}/submit`, { version: p.version }).expect(422);
    expect(body.message).toMatch(/client email/i);
  });
  it('warns about a price nobody gave', async () => {
    t.writer.draft.content = { ...CONTENT, pricing: 'The estimated cost is $15,500.' };
    const p = await t.proposal(t.sam);
    expect(p.checks.unmatched_figures).toEqual([{ section: 'pricing', figure: '$15,500' }]);
  });
});

describe('what the salesperson is asked to check', () => {
  it('does not accept a price because the call date has the same number', async () => {
    t.writer.draft.content = { ...CONTENT, pricing: 'The cost is $20 per person.' };
    const p = await t.proposal(t.sam); // the call was on 2026-12-20
    expect(p.checks.unmatched_figures).toEqual([{ section: 'pricing', figure: '$20' }]);
  });
  it('flags a timeline that is not in the call details, until one is entered', async () => {
    let p = await t.proposal(t.sam, 'intake', { ...INTAKE, proposed_timeline: '' });
    await t.sam.post(`/proposals/${p.id}/materials`, { name: 'Logo brief', text: 'The logo is green.' }).expect(201);
    p = (await t.sam.post(`/proposals/${p.id}/generate`, { version: p.version }).expect(201)).body;
    expect(p.checks.unsourced_timeline).toBe(true);
    p = (await t.sam.patch(`/proposals/${p.id}`, { version: p.version, proposed_timeline: '8 weeks' }).expect(200)).body;
    expect(p.checks.unsourced_timeline).toBe(false);
  });
});

describe('supporting material (3, 23)', () => {
  it('passes text and PDFs to the writer and records what was used', async () => {
    t.writer.draft.materials_used = [{ name: 'notes.txt', how: 'Quoted the 40-person rollout in scope.' }];
    const p = await t.proposal(t.sam, 'intake');
    await upload(p.id, 'notes.txt', Buffer.from('Rollout covers 40 people in Lagos.')).expect(201);
    await upload(p.id, 'deck.pdf', Buffer.from('%PDF-1.7 fake')).expect(201);
    const { body } = await t.sam.post(`/proposals/${p.id}/generate`, { version: p.version }).expect(201);
    const { materials } = t.writer.calls[0];
    expect(materials[0]).toEqual({ name: 'notes.txt', text: 'Rollout covers 40 people in Lagos.' });
    expect(materials[1].pdf?.toString()).toBe('%PDF-1.7 fake');
    expect(body.materials_used).toEqual(t.writer.draft.materials_used);
    expect(body.checks.unchecked_files).toEqual(['deck.pdf']);
  });
  it('refuses unsupported, mislabelled and oversized files and leaves the proposal alone', async () => {
    const p = await t.proposal(t.sam, 'intake');
    expect((await upload(p.id, 'plan.docx', Buffer.from('PK')).expect(415)).body.message).toMatch(/PDF, TXT or MD/);
    await upload(p.id, 'fake.pdf', Buffer.from('MZ not a pdf')).expect(415);
    await upload(p.id, 'binary.txt', Buffer.from([0xff, 0xfe, 0x00])).expect(415);
    expect((await upload(p.id, 'big.pdf', Buffer.alloc(4 * 1024 * 1024 + 1, 'x')).expect(413)).body.message).toMatch(/4 MB/);
    const { body } = await t.sam.get(`/proposals/${p.id}`);
    expect(body.materials).toEqual([]);
    expect(body.version).toBe(p.version);
  });
  it('allows five attachments and lets one be removed', async () => {
    const p = await t.proposal(t.sam, 'intake');
    for (let i = 0; i < 5; i++) await t.sam.post(`/proposals/${p.id}/materials`, { name: `n${i}`, text: 'x' }).expect(201);
    await t.sam.post(`/proposals/${p.id}/materials`, { name: 'n6', text: 'x' }).expect(422);
    const { materials } = (await t.sam.get(`/proposals/${p.id}`)).body;
    const { body } = await t.sam.delete(`/proposals/${p.id}/materials/${materials[0].id}`).expect(200);
    expect(body.materials).toHaveLength(4);
  });
  it('keeps to five when several are added at the same moment, and loses none that fit', async () => {
    const p = await t.proposal(t.sam, 'intake');
    for (let i = 0; i < 3; i++) await t.sam.post(`/proposals/${p.id}/materials`, { name: `n${i}`, text: 'x' }).expect(201);
    t.db.raceNext(3);
    const results = await Promise.all([1, 2, 3].map((i) => t.sam.post(`/proposals/${p.id}/materials`, { name: `r${i}`, text: 'x' })));
    expect(results.map((r) => r.status).sort()).toEqual([201, 201, 422]);
    expect((await t.sam.get(`/proposals/${p.id}`)).body.materials).toHaveLength(5);
  });
});

describe('the same request sent twice', () => {
  const twice = async (path: string, body: object, key: string = randomUUID()) => {
    const once = () => t.http().post(path).set('Authorization', `Bearer good:${t.sam.id}`).set('Idempotency-Key', key).send(body);
    return [await once(), await once()];
  };
  it('creates one proposal, and logs it once', async () => {
    const [first, second] = await twice('/proposals', INTAKE);
    expect([first.status, second.status]).toEqual([201, 201]);
    expect(second.body.id).toBe(first.body.id);
    expect(await t.events(first.body.id)).toHaveLength(1);
  });
  it('adds one attachment, and keeps its file', async () => {
    const p = await t.proposal(t.sam, 'intake');
    const [, text] = await twice(`/proposals/${p.id}/materials`, { name: 'notes', text: 'x' });
    expect(text.body.materials).toHaveLength(1);
    const key = randomUUID();
    const pdf = () => upload(p.id, 'deck.pdf', Buffer.from('%PDF-1.7 fake')).set('Idempotency-Key', key);
    t.db.raceNext(2);
    expect((await Promise.all([pdf(), pdf()])).map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await pdf().expect(201)).body.materials).toHaveLength(2);
    await t.sam.post(`/proposals/${p.id}/generate`, { version: p.version }).expect(201);
    expect(t.writer.calls[0].materials[1].pdf?.toString()).toBe('%PDF-1.7 fake');
    expect([...t.files.stored.keys()].filter((path) => path.startsWith(p.id))).toHaveLength(1);
  });
  it('never opens someone else’s proposal, and refuses a key that is not a UUID', async () => {
    const theirs = await t.proposal(t.sue, 'intake');
    expect((await twice('/proposals', INTAKE, theirs.id)).map((r) => r.status)).toEqual([404, 404]);
    expect((await twice('/proposals', INTAKE, 'abc'))[0].status).toBe(400);
  });
});

describe('two people with the same client', () => {
  const acme = { ...INTAKE, client_email: 'jo@acme.example', company_name: 'Acme' };
  it('tells each who else has a proposal, and opens only what they may see', async () => {
    const sues = await t.proposal(t.sue, 'draft', { ...acme, client_email: 'Jo@Acme.example', company_name: 'Acme Ltd' });
    const sams = await t.proposal(t.sam, 'pending', acme);
    expect(sams.same_client).toEqual([{ id: null, owner_name: 'Sue', company_name: 'Acme Ltd', status: 'draft', updated_at: expect.any(String) }]);
    expect((await t.ava.get(`/proposals/${sams.id}`)).body.same_client).toMatchObject([{ id: null, owner_name: 'Sue' }]);
    expect((await t.ada.get(`/proposals/${sams.id}`)).body.same_client).toMatchObject([{ id: sues.id }]);
  });
  it('goes by the company when there is no email yet, and never mixes up clients without one', async () => {
    await t.proposal(t.sue, 'intake', { client_name: 'A', company_name: 'Zenith' });
    const same = await t.proposal(t.sam, 'intake', { client_name: 'B', company_name: 'ZENITH' });
    expect(same.same_client).toHaveLength(1);
    const other = await t.proposal(t.sam, 'intake', { client_name: 'A', company_name: 'Another' });
    expect(other.same_client).toEqual([]);
  });
});

describe('one section at a time (4)', () => {
  it('suggests without saving, then changes only that section when accepted', async () => {
    const p = await t.proposal(t.sam);
    const { body } = await t.sam.post(`/proposals/${p.id}/sections/pricing/regenerate`, { instruction: 'Split it' }).expect(201);
    expect(body.text).toBe(t.writer.section);
    expect((await t.sam.get(`/proposals/${p.id}`)).body.content).toEqual(CONTENT);

    const saved = (await t.sam.put(`/proposals/${p.id}/sections/pricing`, { version: p.version, text: body.text }).expect(200)).body;
    expect(saved.content).toEqual({ ...CONTENT, pricing: t.writer.section });
  });
  it('refuses an unknown section', async () => {
    const p = await t.proposal(t.sam);
    await t.sam.put(`/proposals/${p.id}/sections/hack`, { version: p.version, text: 'x' }).expect(400);
  });
});

describe('the bill for Claude', () => {
  it('stops one person asking without end, and leaves others alone', async () => {
    const p = await t.proposal(t.sam);
    await t.pg.query('update rate_limits set used = 60 where key = $1', [`claude:${t.sam.id}`]);
    t.writer.calls = [];
    await t.sam.post(`/proposals/${p.id}/generate`, { version: p.version }).expect(429);
    await t.sam.post(`/proposals/${p.id}/sections/pricing/regenerate`, {}).expect(429);
    expect(t.writer.calls).toHaveLength(0);
    await t.ada.post(`/proposals/${p.id}/sections/pricing/regenerate`, {}).expect(201);
    await t.pg.exec('delete from rate_limits');
  });
});

describe('Claude failures (22)', () => {
  it('keeps the intake and earlier draft, logs the reason, and works on retry', async () => {
    const p = await t.proposal(t.sam);
    t.writer.error = new StepError('generation', 'Claude took too long to answer.');
    const { body } = await t.sam.post(`/proposals/${p.id}/generate`, { version: p.version }).expect(502);
    expect(body).toMatchObject({ step: 'generation', message: 'Claude took too long to answer.' });
    const after = (await t.sam.get(`/proposals/${p.id}`)).body;
    expect(after.content).toEqual(CONTENT);
    expect((await t.events(p.id)).at(-1)).toMatchObject({ step: 'generation', outcome: 'failed', detail: 'Claude took too long to answer.' });
    t.writer.error = null;
    await t.sam.post(`/proposals/${p.id}/generate`, { version: after.version }).expect(201);
  });
});
