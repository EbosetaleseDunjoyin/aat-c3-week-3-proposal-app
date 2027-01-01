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
  it.each([['client_name', ' '], ['company_name', ''], ['client_email', ''], ['client_email', 'amara'], ['date_of_call', ''], ['date_of_call', null]])('needs a %s, and does not take %j', async (field, blank) => {
    const { [field as 'client_name']: _, ...without } = INTAKE;
    for (const body of [without, { ...INTAKE, [field]: blank }]) expect((await t.sam.post('/proposals', body).expect(400)).body.message).toContain(field);
    const p = await t.proposal(t.sam, 'intake');
    await t.sam.patch(`/proposals/${p.id}`, { version: p.version, [field]: blank }).expect(400);
  });
  it('needs something to write about', async () => {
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
    expect(p.checks.blockers).toEqual([
      { at: 'timeline', message: 'Timeline still has something to be confirmed.' }, { at: 'pricing', message: 'Pricing still has something to be confirmed.' },
    ]);
    const { body } = await t.sam.post(`/proposals/${p.id}/submit`, { version: p.version }).expect(422);
    expect(body.message).toMatch(/Pricing/);
  });
  it('closes a gap once its marker is gone', async () => {
    let p = await t.proposal(t.sam, 'draft', partial);
    p = (await t.sam.put(`/proposals/${p.id}/sections`, { version: p.version, content: { pricing: 'To be agreed: fixed fee.' } })).body;
    expect(p.checks.open_gaps.map((g: { section: string }) => g.section)).toEqual(['timeline']);
  });
  it('keeps the writer’s answer when an attachment could have supplied it', async () => {
    const p = await t.proposal(t.sam, 'intake', partial);
    await t.sam.post(`/proposals/${p.id}/materials`, { name: 'Call notes', text: 'Budget agreed at $12,000 over 8 weeks.' }).expect(201);
    const { body } = await t.sam.post(`/proposals/${p.id}/generate`, { version: p.version }).expect(201);
    expect(body.content.pricing).toBe(CONTENT.pricing);
    expect(body.checks.unmatched_figures).toEqual([]);
  });
  it('blocks submit for an older draft without a client email or a call date', async () => {
    const p = await t.proposal(t.sam);
    await t.pg.query("update proposals set client_email = '', date_of_call = null where id = $1", [p.id]); // from before both were required
    const { body } = await t.sam.post(`/proposals/${p.id}/submit`, { version: p.version }).expect(422);
    expect(body.message).toMatch(/client email.*date of the call/i);
    expect((await t.sam.get(`/proposals/${p.id}`)).body.checks.blockers.map((b: { at: string }) => b.at)).toEqual(['client_email', 'date_of_call']);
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
  it('gives back the file that was attached, to people who can open the proposal and nobody else', async () => {
    const p = await t.proposal(t.sam);
    await upload(p.id, 'call.pdf', Buffer.from('%PDF-1.7 fake')).expect(201);
    const { materials } = (await upload(p.id, 'notes.txt', Buffer.from('Café, 8 weeks')).expect(201)).body as { materials: { id: string; name: string }[] };
    const at = (name: string, id = p.id) => `/proposals/${id}/materials/${materials.find((m) => m.name === name)!.id}`;
    const pdf = await t.sam.get(at('call.pdf')).expect(200).expect('Content-Type', 'application/pdf');
    expect(pdf.body.toString()).toBe('%PDF-1.7 fake');
    expect((await t.sam.get(at('notes.txt')).expect(200).expect('Content-Type', 'text/plain; charset=utf-8')).text).toBe('Café, 8 weeks');

    await t.http().get(at('call.pdf')).expect(401);
    await t.sue.get(at('call.pdf')).expect(404);
    await t.sue.get(at('call.pdf', (await t.proposal(t.sue)).id)).expect(404); // not through a proposal of her own either
    await t.ava.get(at('call.pdf')).expect(404); // approvers see it from when it is submitted
    await t.sam.post(`/proposals/${p.id}/submit`, { version: p.version }).expect(201);
    await t.ava.get(at('call.pdf')).expect(200);
    await t.sam.get(`/proposals/${p.id}/materials/${randomUUID()}`).expect(404);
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

describe('filling in the call details from a file', () => {
  const read = (name: string, bytes: Buffer, by = t.sam) =>
    t.http().post('/proposals/read-file').set('Authorization', `Bearer good:${by.id}`).attach('file', bytes, name);

  it('gives back what the file says for a person to check, and saves nothing', async () => {
    const before = (await t.sam.get('/proposals')).body.length;
    const stored = t.files.stored.size;
    expect((await read('Résumé d’appel.pdf', Buffer.from('%PDF-1.7 fake')).expect(201)).body).toEqual(t.writer.found);
    await read('notes.txt', Buffer.from('8 weeks')).expect(201);
    expect(t.writer.reads).toEqual([{ name: 'Résumé d’appel.pdf', pdf: Buffer.from('%PDF-1.7 fake') }, { name: 'notes.txt', text: '8 weeks' }]);
    expect((await t.sam.get('/proposals')).body).toHaveLength(before);
    expect(t.files.stored.size).toBe(stored);
  });
  it('leaves a client detail blank when it could not be saved, and keeps the rest', async () => {
    const { found } = t.writer;
    try {
      t.writer.found = { ...found, client_name: 'Amara\nObi', client_email: 'amara at lumen', company_name: ' Lumen Health ', date_of_call: '20 December' };
      const { body } = await read('notes.txt', Buffer.from('x')).expect(201);
      expect(body).toEqual({ ...found, client_name: '', client_email: '', company_name: 'Lumen Health', date_of_call: '' });
      t.writer.found = { ...found, client_email: 'Amara@Lumen.example' };
      expect((await read('notes.txt', Buffer.from('x')).expect(201)).body.client_email).toBe('amara@lumen.example');
    } finally {
      t.writer.found = found;
    }
  });
  it('refuses files it cannot read, before paying for Claude', async () => {
    expect((await read('plan.docx', Buffer.from('PK')).expect(415)).body.message).toMatch(/PDF, TXT or MD/);
    await read('fake.pdf', Buffer.from('MZ not a pdf')).expect(415);
    await read('binary.txt', Buffer.from([0xff, 0xfe, 0x00])).expect(415);
    await read('empty.pdf', Buffer.alloc(0)).expect(400);
    await read('blank.txt', Buffer.from('  \n')).expect(422);
    await read('big.pdf', Buffer.alloc(4 * 1024 * 1024 + 1, 'x')).expect(413);
    expect((await t.sam.post('/proposals/read-file', {}).expect(400)).body.message).toMatch(/Choose a file/);
    expect(t.writer.reads).toEqual([]);
  });
  it('is only for people who write proposals, and says why it failed', async () => {
    await read('notes.txt', Buffer.from('x'), t.ava).expect(403);
    t.writer.error = new StepError('generation', 'Claude is busy right now. Try again in a minute.');
    expect((await read('notes.txt', Buffer.from('x')).expect(502)).body.message).toMatch(/busy/);
  });
});

describe('the same request sent twice', () => {
  const twice = async (path: string, body: object, key: string = randomUUID()) => {
    const once = () => t.http().post(path).set('Authorization', `Bearer good:${t.sam.id}`).set('Idempotency-Key', key).send(body);
    return [await once(), await once()];
  };
  it('creates one proposal, and logs it once', async () => {
    const [first, second] = await twice('/proposals', { ...INTAKE, client_email: 'once@once.example', company_name: 'Once' });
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
    expect((await twice('/proposals', { ...INTAKE, client_email: 'x@other.example', company_name: 'Other' }, theirs.id)).map((r) => r.status)).toEqual([404, 404]);
    expect((await twice('/proposals', INTAKE, 'abc'))[0].status).toBe(400);
  });
});

describe('the same proposal added twice by hand', () => {
  const zen = { ...INTAKE, client_email: 'zoe@zen.example', company_name: 'Zen Foods' };
  const count = async () => (await t.ada.get('/proposals')).body.length;
  it('is refused for the same client and call date, and says whose the first one is', async () => {
    const first = (await t.sue.post('/proposals', zen).expect(201)).body;
    const before = await count();
    const { body } = await t.sam.post('/proposals', zen).expect(409);
    expect(body).toEqual({ message: 'There is already a proposal for this client and call date: Zen Foods, by Sue. It is a draft.', existing: null }); // Sam may not open it
    for (const who of [t.sue, t.ada]) expect((await who.post('/proposals', zen).expect(409)).body.existing).toBe(first.id);
    // A client is an email address or a company name, however it is typed
    await t.sam.post('/proposals', { ...zen, client_email: ' ZOE@zen.example ', company_name: 'Zen Group' }).expect(409);
    await t.sam.post('/proposals', { ...zen, client_email: 'sales@zen.example', company_name: 'ZEN foods' }).expect(409);
    expect(await count()).toBe(before);
  });
  it('is not confused with another call, another client, or a second proposal that someone asks for', async () => {
    await t.sue.post('/proposals', { ...zen, date_of_call: '2026-12-21' }).expect(201);
    await t.sue.post('/proposals', { ...zen, client_email: 'a@another.example', company_name: 'Another Foods' }).expect(201);
    const { body } = await t.sam.post('/proposals', { ...zen, separate: true }).expect(201);
    expect(body.same_client).toHaveLength(2); // so its owner and the approver still see it
  });
});

describe('two people with the same client', () => {
  const acme = { ...INTAKE, client_email: 'jo@acme.example', company_name: 'Acme' };
  it('tells each who else has a proposal, and opens only what they may see', async () => {
    const sues = await t.proposal(t.sue, 'draft', { ...acme, client_email: 'Jo@Acme.example', company_name: 'Acme Ltd' });
    const sams = await t.proposal(t.sam, 'pending', acme);
    expect(sams.same_client).toEqual([{ id: null, owner_name: 'Sue', company_name: 'Acme Ltd', status: 'draft', archived_at: null, accepted_at: null, client_asked_at: null, client_rejected: false, updated_at: expect.any(String) }]);
    expect((await t.ava.get(`/proposals/${sams.id}`)).body.same_client).toMatchObject([{ id: null, owner_name: 'Sue' }]);
    expect((await t.ada.get(`/proposals/${sams.id}`)).body.same_client).toMatchObject([{ id: sues.id }]);
  });
  it('goes by the company too, and never mixes up older clients without an email', async () => {
    const zenith = await t.proposal(t.sue, 'intake', { client_name: 'A', company_name: 'Zenith', client_email: 'a@zenith.example' });
    const same = await t.proposal(t.sam, 'intake', { client_name: 'B', company_name: 'ZENITH', client_email: 'b@zenith.example' });
    expect(same.same_client).toHaveLength(1);
    const other = await t.proposal(t.sam, 'intake', { client_name: 'A', company_name: 'Unrelated', client_email: 'a@unrelated.example' });
    await t.pg.query("update proposals set client_email = '' where id = any($1)", [[zenith.id, other.id]]);
    expect((await t.sam.get(`/proposals/${other.id}`)).body.same_client).toEqual([]);
  });
});

describe('one section at a time (4)', () => {
  it('suggests without saving, then changes only that section when accepted', async () => {
    const p = await t.proposal(t.sam);
    const { body } = await t.sam.post(`/proposals/${p.id}/sections/pricing/regenerate`, { instruction: 'Split it' }).expect(201);
    expect(body.text).toBe(t.writer.section);
    expect((await t.sam.get(`/proposals/${p.id}`)).body.content).toEqual(CONTENT);

    const saved = (await t.sam.put(`/proposals/${p.id}/sections`, { version: p.version, content: { pricing: body.text } }).expect(200)).body;
    expect(saved.content).toEqual({ ...CONTENT, pricing: t.writer.section });
  });
});

describe('one edit for the whole proposal', () => {
  const save = (p: { id: string; version: number }, content: object) => t.sam.put(`/proposals/${p.id}/sections`, { version: p.version, content });
  it('saves every section that changed together, with one line in the log', async () => {
    const p = await t.proposal(t.sam);
    const { body } = await save(p, { pricing: ' $12,000 in two parts ', introduction: 'Hello.' }).expect(200);
    expect(body.content).toEqual({ ...CONTENT, introduction: 'Hello.', pricing: '$12,000 in two parts' });
    expect(body.version).toBe(p.version + 1);
    expect((await t.events(p.id)).slice(2)).toMatchObject([{ action: 'edit', detail: 'Introduction, Pricing' }]); // in reading order
    await save(p, { timeline: 'From before that save' }).expect(409);
  });
  it('saves nothing when one of them cannot be saved', async () => {
    const p = await t.proposal(t.sam);
    for (const content of [{ introduction: 'Hello.', pricing: ' ' }, { introduction: 'Hello.', hack: 'x' }, { introduction: 'Hello.', pricing: 'x'.repeat(20_001) }, {}]) await save(p, content).expect(400);
    expect((await t.sam.get(`/proposals/${p.id}`)).body).toMatchObject({ content: CONTENT, version: p.version });
  });
  it('saves the rest when Claude left a section empty', async () => {
    t.writer.draft = { content: { ...CONTENT, next_steps: '' }, gaps: [], materials_used: [] };
    const p = await t.proposal(t.sam);
    expect((await save(p, { introduction: 'Hello.' }).expect(200)).body.content).toMatchObject({ introduction: 'Hello.', next_steps: '' });
  });
  it('needs a proposal to be there', async () => {
    const p = await t.proposal(t.sam, 'intake');
    await save(p, { introduction: 'Hello.' }).expect(409);
  });
});

describe('the bill for Claude', () => {
  it('stops one person asking without end, and leaves others alone', async () => {
    const p = await t.proposal(t.sam);
    await t.pg.query('update rate_limits set used = 60 where key = $1', [`claude:${t.sam.id}`]);
    t.writer.calls = [];
    await t.sam.post(`/proposals/${p.id}/generate`, { version: p.version }).expect(429);
    await t.sam.post(`/proposals/${p.id}/sections/pricing/regenerate`, {}).expect(429);
    await t.http().post('/proposals/read-file').set('Authorization', `Bearer good:${t.sam.id}`).attach('file', Buffer.from('x'), 'n.txt').expect(429);
    expect(t.writer.calls).toHaveLength(0);
    expect(t.writer.reads).toHaveLength(0);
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
