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
