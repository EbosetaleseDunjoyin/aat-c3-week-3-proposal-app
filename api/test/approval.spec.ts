import PDFDocument from 'pdfkit';
import { extractText, getDocumentProxy } from 'unpdf';
import { type Harness, INTAKE, start } from './harness.js';
import { MailError } from '../src/delivery/mailer.js';

let t: Harness;
beforeAll(async () => void (t = await start()));
beforeEach(() => t.reset());
afterAll(() => t.stop());

/** Opens a client's link the way the client does. */
const visit = (p: { share_token: string; share_password: string }, path = '') =>
  t.http().get(`/public/${p.share_token}${path}`).set('Authorization', `Bearer ${p.share_password}`);
const status = async (id: string) => (await t.ada.get(`/proposals/${id}`)).body.status;

describe('nothing is sent before approval (5, 8, 10)', () => {
  it('refuses to send a draft or a pending proposal, and logs the attempt', async () => {
    const draft = await t.proposal(t.sam);
    const pending = await t.proposal(t.sam, 'pending');
    for (const p of [draft, pending]) {
      const { body } = await t.sam.post(`/proposals/${p.id}/send`).expect(409);
      expect(body.message).toMatch(/not been approved/);
      expect((await t.events(p.id)).at(-1)).toMatchObject({ action: 'send', outcome: 'refused' });
    }
    expect(t.mailer.sent).toHaveLength(0);
  });
  it('refuses approval by a salesperson, and of a draft', async () => {
    const p = await t.proposal(t.sam, 'pending');
    await t.sam.post(`/proposals/${p.id}/approve`, { version: p.version }).expect(403);
    const draft = await t.proposal(t.ada);
    await t.ada.post(`/proposals/${draft.id}/approve`, { version: draft.version }).expect(409);
    expect(t.mailer.sent).toHaveLength(0);
  });
  it('refuses an approver who owns the proposal', async () => {
    const p = await t.proposal(t.sue, 'pending');
    await t.ada.patch(`/users/${t.sue.id}`, { role: 'approver' }).expect(200);
    const { body } = await t.sue.post(`/proposals/${p.id}/approve`, { version: p.version }).expect(403);
    expect(body.message).toMatch(/your own/);
    await t.ada.patch(`/users/${t.sue.id}`, { role: 'salesperson' });
    expect(t.mailer.sent).toHaveLength(0);
  });
  it('is also enforced by the database', async () => {
    const p = await t.proposal(t.sam);
    await expect(t.pg.query("update proposals set status = 'sent' where id = $1", [p.id])).rejects.toThrow(/approved_before_delivery/);
    await expect(t.pg.query('delete from proposal_events where proposal_id = $1', [p.id])).rejects.toThrow(/append-only/);
  });
  it('and nobody can reach the database with the publishable key', async () => {
    const { rows } = await t.pg.query<{ name: string }>(
      `select p.proname as name from pg_proc p, unnest(array['anon', 'authenticated']) who
       where p.pronamespace = 'public'::regnamespace and p.prorettype <> 'trigger'::regtype and has_function_privilege(who, p.oid, 'execute')
       union all
       select c.relname from pg_class c, unnest(array['anon', 'authenticated']) who
       where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and has_table_privilege(who, c.oid, 'select, insert, update, delete')`,
    );
    expect(rows).toEqual([]);
  });
});

describe('the downloaded PDF', () => {
  it('says it is a draft until it is approved', async () => {
    const text = async (id: string) => {
      const { body } = await t.ada.get(`/proposals/${id}/pdf`).responseType('blob').expect(200);
      return (await extractText(await getDocumentProxy(new Uint8Array(body)), { mergePages: true })).text;
    };
    const p = await t.proposal(t.sam, 'pending');
    expect(await text(p.id)).toContain('Draft, not approved');
    await t.ava.post(`/proposals/${p.id}/approve`, { version: p.version }).expect(201);
    expect(await text(p.id)).not.toContain('Draft');
  });
});

describe('approve and send (6, 9)', () => {
  it('stores the PDF, emails the private link once, and logs every step', async () => {
    const p = await t.proposal(t.sam, 'pending');
    const { body } = await t.ava.post(`/proposals/${p.id}/approve`, { version: p.version }).expect(201);
    expect(body).toMatchObject({ status: 'sent', approved_by_name: 'Ava', last_error: null });
    expect(t.files.stored.get(body.pdf_path)?.subarray(0, 5).toString()).toBe('%PDF-');
    expect(t.mailer.sent).toHaveLength(1);
    const [email] = t.mailer.sent;
    expect(email).toMatchObject({ to: INTAKE.client_email, subject: 'Proposal for Lumen Health', replyTo: 'sam@koya.example' });
    expect(email.text).toContain(`https://proposals.example/p/${body.share_token}`);
    expect(email.text).toContain('Hi Amara Obi');
    expect(email.attachments).toMatchObject([{ filename: 'Lumen Health proposal.pdf', contentType: 'application/pdf' }]);
    expect((await t.events(p.id)).map((e) => e.step ?? e.action)).toEqual(['create', 'generate', 'submit', 'alert', 'approve', 'started', 'pdf', 'storage', 'email', 'sent']);
  });
  it('sends the client’s replies to whoever sends it when the owner has left', async () => {
    const p = await t.proposal(t.sue, 'pending');
    expect((await t.ava.get(`/proposals/${p.id}`)).body.email.replyTo).toBe('sue@koya.example');
    await t.ada.patch(`/users/${t.sue.id}`, { role: 'removed' }).expect(200);
    try {
      expect((await t.ava.get(`/proposals/${p.id}`)).body.email.replyTo).toBe('ava@koya.example'); // shown before it is approved
      await t.ava.post(`/proposals/${p.id}/approve`, { version: p.version }).expect(201);
      expect(t.mailer.sent[0].replyTo).toBe('ava@koya.example');
    } finally {
      await t.ada.patch(`/users/${t.sue.id}`, { role: 'salesperson' }).expect(200);
    }
  });
  it('lets an admin approve their own, marked as self-approved', async () => {
    const p = await t.proposal(t.ada, 'pending');
    await t.ada.post(`/proposals/${p.id}/approve`, { version: p.version }).expect(201);
    expect(t.mailer.sent).toHaveLength(1);
    expect((await t.events(p.id)).find((e) => e.action === 'approve')?.detail).toMatch(/self-approved/i);
  });
  it('sends one email when approve is clicked twice or by two people (15)', async () => {
    const p = await t.proposal(t.sam, 'pending');
    t.db.raceNext(3);
    const results = await Promise.all(
      [t.ava, t.ada, t.ava].map((who) => who.post(`/proposals/${p.id}/approve`, { version: p.version })),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(t.mailer.sent).toHaveLength(1);
  });
});

describe('telling approvers that a proposal is waiting', () => {
  it('emails everyone who can approve it, with a link to it, and never the client', async () => {
    const p = await t.proposal(t.sam, 'pending');
    expect(t.mailer.alerts).toHaveLength(1);
    const [email] = t.mailer.alerts;
    expect(email.to.split(', ').sort()).toEqual(['ada@koya.example', 'ava@koya.example']);
    expect(email).toMatchObject({ replyTo: 'sam@koya.example', subject: 'Waiting for your approval: Lumen Health' });
    expect(email.text).toContain(`https://proposals.example/proposals/${p.id}`);
    expect(email.text).not.toContain(p.share_token);
    expect(t.mailer.sent).toHaveLength(0);
    expect((await t.events(p.id)).at(-1)).toMatchObject({ action: 'alert', outcome: 'ok', detail: expect.stringContaining('ava@koya.example') });
  });
  it('leaves out who submitted it, who owns it and who has left', async () => {
    const p = await t.proposal(t.sue);
    await t.ada.patch(`/users/${t.sue.id}`, { role: 'approver' }).expect(200);
    try {
      await t.ada.post(`/proposals/${p.id}/submit`, { version: p.version }).expect(201);
      expect(t.mailer.alerts.map((e) => e.to)).toEqual(['ava@koya.example']);
    } finally {
      await t.ada.patch(`/users/${t.sue.id}`, { role: 'salesperson' }).expect(200);
    }
  });
  it('tells them again when it comes back with changes', async () => {
    const p = await t.proposal(t.sam, 'pending');
    const { version } = (await t.ava.post(`/proposals/${p.id}/request-changes`, { version: p.version, comment: 'Add phases' }).expect(201)).body;
    await t.sam.post(`/proposals/${p.id}/submit`, { version }).expect(201);
    expect(t.mailer.alerts).toHaveLength(2);
  });
  it('submits all the same when the email fails, and says so in the activity', async () => {
    const p = await t.proposal(t.sam);
    t.mailer.error = new MailError('Email is not set up yet.', false);
    const { body } = await t.sam.post(`/proposals/${p.id}/submit`, { version: p.version }).expect(201);
    expect(body.status).toBe('pending_approval');
    expect(body.events[0]).toMatchObject({ action: 'alert', outcome: 'failed', detail: 'Email is not set up yet.' });
    t.db.failOn = /alert/; // not even the log can undo it
    const other = await t.proposal(t.sam);
    await t.sam.post(`/proposals/${other.id}/submit`, { version: other.version }).expect(201);
  });
});

describe('changes (13, 14, 19)', () => {
  it('needs a comment to send a proposal back', async () => {
    const p = await t.proposal(t.sam, 'pending');
    await t.ava.post(`/proposals/${p.id}/request-changes`, { version: p.version, comment: '  ' }).expect(400);
    const { body } = await t.ava.post(`/proposals/${p.id}/request-changes`, { version: p.version, comment: 'Add phases' }).expect(201);
    expect(body).toMatchObject({ status: 'changes_requested', review_comment: 'Add phases' });
    await t.sam.put(`/proposals/${p.id}/sections`, { version: body.version, content: { timeline: 'Two phases' } }).expect(200);
  });
  it('locks the text while it waits for approval', async () => {
    const p = await t.proposal(t.sam, 'pending');
    await t.sam.put(`/proposals/${p.id}/sections`, { version: p.version, content: { pricing: 'x' } }).expect(409);
    await t.sam.patch(`/proposals/${p.id}`, { version: p.version, client_email: 'evil@example.com' }).expect(409);
    await t.sam.post(`/proposals/${p.id}/materials`, { name: 'n', text: 'x' }).expect(409);
    await t.sam.post(`/proposals/${p.id}/generate`, { version: p.version }).expect(409);
  });
  it('needs approval again after reopening', async () => {
    const p = await t.proposal(t.sam, 'pending');
    t.mailer.error = new MailError('rejected', false);
    await t.ava.post(`/proposals/${p.id}/approve`, { version: p.version }).expect(201);
    const { body } = await t.sam.post(`/proposals/${p.id}/reopen`).expect(201);
    expect(body).toMatchObject({ status: 'draft', approved_by: null, last_error: null });
    await t.sam.post(`/proposals/${p.id}/send`).expect(409);
  });
  it('cannot reopen what was sent', async () => {
    const p = await t.proposal(t.sam, 'pending');
    await t.ava.post(`/proposals/${p.id}/approve`, { version: p.version });
    await t.sam.post(`/proposals/${p.id}/reopen`).expect(409);
  });
  it('refuses a stale edit and a stale approval', async () => {
    const p = await t.proposal(t.sam);
    await t.ada.put(`/proposals/${p.id}/sections`, { version: p.version, content: { pricing: 'From Ada' } }).expect(200);
    await t.sam.put(`/proposals/${p.id}/sections`, { version: p.version, content: { pricing: 'From Sam' } }).expect(409);
    const now = (await t.sam.get(`/proposals/${p.id}`)).body;
    expect(now.content.pricing).toBe('From Ada');
    const submitted = (await t.sam.post(`/proposals/${p.id}/submit`, { version: now.version }).expect(201)).body;
    await t.ava.post(`/proposals/${p.id}/approve`, { version: submitted.version - 1 }).expect(409);
    expect(t.mailer.sent).toHaveLength(0);
  });
});

describe('failures name the step and stay safe (7, 16, 17)', () => {
  it('7a: PDF failure keeps the approval and sends nothing', async () => {
    const p = await t.proposal(t.sam, 'pending');
    vi.spyOn(PDFDocument.prototype, 'end').mockImplementationOnce(() => {
      throw new Error('font could not be read');
    });
    const { body } = await t.ava.post(`/proposals/${p.id}/approve`, { version: p.version }).expect(201);
    expect(body).toMatchObject({ status: 'approved', last_error: { step: 'pdf', message: 'font could not be read' } });
    expect(t.mailer.sent).toHaveLength(0);
  });
  it('7a: storage failure keeps the approval and sends nothing', async () => {
    const p = await t.proposal(t.sam, 'pending');
    t.files.failPut = true;
    const { body } = await t.ava.post(`/proposals/${p.id}/approve`, { version: p.version }).expect(201);
    expect(body).toMatchObject({ status: 'approved', last_error: { step: 'storage', maybe_sent: false } });
    expect(body.last_error.message).toMatch(/storage is down/);
    expect((await t.events(p.id)).at(-1)).toMatchObject({ step: 'storage', outcome: 'failed' });
    expect(t.mailer.sent).toHaveLength(0);
  });
  it('7b: when the approval cannot be saved, nothing is sent', async () => {
    const p = await t.proposal(t.sam, 'pending');
    t.db.failOn = /change_proposal/;
    await t.ava.post(`/proposals/${p.id}/approve`, { version: p.version }).expect(500);
    t.db.failOn = null;
    expect(await status(p.id)).toBe('pending_approval');
    expect(t.mailer.sent).toHaveLength(0);
  });
  it('7c, 16: email failure keeps the approval, and Send again delivers once', async () => {
    const p = await t.proposal(t.sam, 'pending');
    t.mailer.error = new MailError('Invalid login: 535 Username and Password not accepted', false);
    const { body } = await t.ava.post(`/proposals/${p.id}/approve`, { version: p.version }).expect(201);
    expect(body).toMatchObject({ status: 'approved', last_error: { step: 'email' } });
    expect(body.last_error.message).toMatch(/535/);
    t.mailer.error = null;
    expect((await t.sam.post(`/proposals/${p.id}/send`).expect(201)).body).toMatchObject({ status: 'sent', last_error: null });
    expect(t.mailer.sent).toHaveLength(1);
    await t.sam.post(`/proposals/${p.id}/send`).expect(409);
    expect(t.mailer.sent).toHaveLength(1);
  });
  it('15: Send again clicked by several people at once sends one email', async () => {
    const p = await t.proposal(t.sam, 'pending');
    t.mailer.error = new MailError('rejected', false);
    await t.ava.post(`/proposals/${p.id}/approve`, { version: p.version }).expect(201);
    t.mailer.error = null;
    t.db.raceNext(3);
    const results = await Promise.all([t.sam, t.ada, t.sam].map((who) => who.post(`/proposals/${p.id}/send`)));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(t.mailer.sent).toHaveLength(1);
  });
  it('7d: when the log cannot be written, the approval is undone and nothing is sent', async () => {
    const p = await t.proposal(t.sam, 'pending');
    // A real failure inside the database, so this also proves that the approval is rolled back
    await t.pg.exec('create trigger broken_log before insert on proposal_events for each row execute function refuse_event_change()');
    const { body } = await t.ava.post(`/proposals/${p.id}/approve`, { version: p.version }).expect(500);
    expect(body).toMatchObject({ step: 'log' });
    expect(body.reference).toBeTruthy();
    await t.pg.exec('drop trigger broken_log on proposal_events');
    expect(await status(p.id)).toBe('pending_approval');
    expect(t.mailer.sent).toHaveLength(0);
  });
  it('17: email sent but the record fails: warns, never resends, and can be settled by hand', async () => {
    const p = await t.proposal(t.sam, 'pending');
    t.db.failOn = /"sent"/;
    const { body } = await t.ava.post(`/proposals/${p.id}/approve`, { version: p.version }).expect(500);
    expect(body).toMatchObject({ step: 'record' });
    expect(body.message).toMatch(/was sent/);
    t.db.failOn = null;
    const stuck = (await t.sam.get(`/proposals/${p.id}`)).body;
    expect(stuck).toMatchObject({ status: 'sending', last_error: { step: 'record', maybe_sent: true } });
    await t.sam.post(`/proposals/${p.id}/send`).expect(409);
    expect(t.mailer.sent).toHaveLength(1);
    expect((await t.sam.post(`/proposals/${p.id}/resolve-delivery`, { outcome: 'sent' }).expect(201)).body.status).toBe('sent');
  });
  it('an email that may or may not have gone out is not retried automatically', async () => {
    const p = await t.proposal(t.sam, 'pending');
    t.mailer.error = new MailError('Connection lost', true);
    const { body } = await t.ava.post(`/proposals/${p.id}/approve`, { version: p.version }).expect(201);
    expect(body).toMatchObject({ status: 'sending', last_error: { step: 'email', maybe_sent: true } });
    t.mailer.error = null;
    const back = (await t.sam.post(`/proposals/${p.id}/resolve-delivery`, { outcome: 'not_sent' }).expect(201)).body;
    expect(back.status).toBe('approved');
  });
  it('does not let anyone settle a delivery that is still running', async () => {
    const p = await t.proposal(t.sam, 'pending');
    await t.pg.query("update proposals set status = 'sending', approved_by = $2, approved_at = now() where id = $1", [p.id, t.ava.id]);
    await t.sam.post(`/proposals/${p.id}/resolve-delivery`, { outcome: 'not_sent' }).expect(409);
    await t.pg.query("update proposals set updated_at = now() - interval '6 minutes' where id = $1", [p.id]);
    await t.sam.post(`/proposals/${p.id}/resolve-delivery`, { outcome: 'not_sent' }).expect(201);
  });
});

describe('private link (24)', () => {
  it('opens only after approval, and shows only what the client should see', async () => {
    const p = await t.proposal(t.sam, 'pending');
    await visit(p).expect(404);
    await visit(p, '/pdf').expect(404);
    await t.http().get('/public/guess').expect(404);
    await t.ava.post(`/proposals/${p.id}/approve`, { version: p.version }).expect(201);
    const { body } = await visit(p).expect(200);
    expect(Object.keys(body).sort()).toEqual(['accepted_at', 'accepted_by', 'can_answer', 'client_asked_at', 'client_name', 'client_rejected', 'client_request', 'company_name', 'content', 'date_of_call', 'edition', 'salesperson_name']);
    const pdf = await visit(p, '/pdf').expect(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(p.share_token.length).toBeGreaterThanOrEqual(43);
  });
  it('opens when approved but not sent, even if the PDF was never stored, and closes again when reopened', async () => {
    const p = await t.proposal(t.sam, 'pending');
    t.files.failPut = true;
    const { body } = await t.ava.post(`/proposals/${p.id}/approve`, { version: p.version }).expect(201);
    expect(body).toMatchObject({ status: 'approved', last_error: { step: 'storage' } });
    await visit(p).expect(200);
    const pdf = await visit(p, '/pdf').buffer(true).parse((res, done) => {
      const parts: Buffer[] = [];
      res.on('data', (part: Buffer) => parts.push(part)).on('end', () => done(null, Buffer.concat(parts)));
    }).expect(200);
    const { text } = await extractText(await getDocumentProxy(new Uint8Array(pdf.body)), { mergePages: true });
    expect(text).toContain(`Proposal for ${INTAKE.company_name}`);
    expect(text).not.toMatch(/draft/i);
    await t.sam.post(`/proposals/${p.id}/reopen`).expect(201);
    await visit(p).expect(404);
    await visit(p, '/pdf').expect(404);
  });
});

describe('closing the client’s link', () => {
  const sent = async () => {
    const p = await t.proposal(t.sam, 'pending');
    return (await t.ava.post(`/proposals/${p.id}/approve`, { version: p.version }).expect(201)).body;
  };
  const opens = async (p: Parameters<typeof visit>[0], status: number) => {
    await visit(p).expect(status);
    await visit(p, '/pdf').expect(status);
  };
  it('shuts out everyone who has it, and can be undone', async () => {
    const p = await sent();
    expect(p.link_closed_at).toBeNull();
    await opens(p, 200);
    const { body } = await t.sam.post(`/proposals/${p.id}/close-link`).expect(201);
    expect(body).toMatchObject({ status: 'sent', link_closed_at: expect.any(String) });
    await opens(p, 404);
    await t.sam.post(`/proposals/${p.id}/close-link`).expect(409);
    expect((await t.sam.post(`/proposals/${p.id}/open-link`).expect(201)).body.link_closed_at).toBeNull();
    await opens(p, 200);
    await t.sam.post(`/proposals/${p.id}/open-link`).expect(409);
    expect((await t.events(p.id)).slice(-2).map((e) => e.action)).toEqual(['close_link', 'open_link']);
  });
  it('works on an archived proposal, and archiving or restoring does not open it again', async () => {
    const p = await sent();
    await t.sam.post(`/proposals/${p.id}/archive`).expect(201);
    expect((await t.sam.post(`/proposals/${p.id}/close-link`).expect(201)).body.archived_at).not.toBeNull();
    await opens(p, 404);
    await t.sam.post(`/proposals/${p.id}/restore`).expect(201);
    await opens(p, 404);
  });
  it('is for the owner and admins, and only for what was sent', async () => {
    const p = await sent();
    await t.sue.post(`/proposals/${p.id}/close-link`).expect(404);
    await t.ava.post(`/proposals/${p.id}/close-link`).expect(403);
    await t.ada.post(`/proposals/${p.id}/close-link`).expect(201);
    const waiting = await t.proposal(t.sam, 'pending');
    await t.sam.post(`/proposals/${waiting.id}/close-link`).expect(409);
  });
});

describe('archiving', () => {
  const listed = async (who: Harness['sam'], id: string) => (await who.get('/proposals')).body.find((r: { id: string }) => r.id === id);
  it('marks the proposal, keeps its stage, and restoring brings it back as it was', async () => {
    const p = await t.proposal(t.sam, 'pending');
    expect(await listed(t.sam, p.id)).toMatchObject({ archived_at: null });
    const { body } = await t.sam.post(`/proposals/${p.id}/archive`).expect(201);
    expect(body).toMatchObject({ status: 'pending_approval', archived_at: expect.any(String), content: p.content });
    expect(await listed(t.ava, p.id)).toMatchObject({ status: 'pending_approval', archived_at: body.archived_at });
    const back = (await t.sam.post(`/proposals/${p.id}/restore`).expect(201)).body;
    expect(back).toMatchObject({ status: 'pending_approval', archived_at: null });
    expect((await t.events(p.id)).slice(-2).map((e) => e.action)).toEqual(['archive', 'restore']);
    await t.ava.post(`/proposals/${p.id}/approve`, { version: back.version }).expect(201);
  });
  it('stops every change until it is restored, and spends nothing on Claude', async () => {
    const p = await t.proposal(t.sam);
    const { version } = (await t.sam.post(`/proposals/${p.id}/archive`).expect(201)).body;
    t.writer.calls = [];
    const { body } = await t.sam.post(`/proposals/${p.id}/submit`, { version }).expect(409);
    expect(body.message).toBe('This proposal is archived. Restore it first.');
    await t.sam.put(`/proposals/${p.id}/sections`, { version, content: { pricing: 'x' } }).expect(409);
    await t.sam.post(`/proposals/${p.id}/generate`, { version }).expect(409);
    await t.sam.post(`/proposals/${p.id}/sections/pricing/regenerate`, {}).expect(409);
    await t.sam.post(`/proposals/${p.id}/archive`).expect(409);
    expect(t.writer.calls).toHaveLength(0);
  });
  it('stops an approval and a delivery', async () => {
    const pending = await t.proposal(t.sam, 'pending');
    const { version } = (await t.sam.post(`/proposals/${pending.id}/archive`).expect(201)).body;
    await t.ava.post(`/proposals/${pending.id}/approve`, { version }).expect(409);
    const approved = await t.proposal(t.sam, 'pending');
    t.mailer.error = new MailError('rejected', false);
    await t.ava.post(`/proposals/${approved.id}/approve`, { version: approved.version }).expect(201);
    t.mailer.error = null;
    await t.sam.post(`/proposals/${approved.id}/archive`).expect(201);
    await t.sam.post(`/proposals/${approved.id}/send`).expect(409);
    expect(t.mailer.sent).toHaveLength(0);
  });
  it('is refused while the email is going out, and restoring what is not archived is refused', async () => {
    const p = await t.proposal(t.sam, 'pending');
    await t.sam.post(`/proposals/${p.id}/restore`).expect(409);
    await t.pg.query("update proposals set status = 'sending', approved_by = $2, approved_at = now() where id = $1", [p.id, t.ava.id]);
    await t.sam.post(`/proposals/${p.id}/archive`).expect(409);
  });
  it('is for the owner and admins', async () => {
    const p = await t.proposal(t.sam, 'pending');
    await t.sue.post(`/proposals/${p.id}/archive`).expect(404);
    await t.ava.post(`/proposals/${p.id}/archive`).expect(403);
    await t.ada.post(`/proposals/${p.id}/archive`).expect(201);
    await t.ava.post(`/proposals/${p.id}/restore`).expect(403);
  });
  it('leaves the client’s link open', async () => {
    const p = await t.proposal(t.sam, 'pending');
    await t.ava.post(`/proposals/${p.id}/approve`, { version: p.version }).expect(201);
    await t.sam.post(`/proposals/${p.id}/archive`).expect(201);
    await visit(p).expect(200);
    await visit(p, '/pdf').expect(200);
  });
  it('still warns about the same client, and says that the other one is archived', async () => {
    const intake = { ...INTAKE, client_email: 'ola@baobab.example', company_name: 'Baobab' };
    const old = await t.proposal(t.sam, 'draft', intake);
    await t.sam.post(`/proposals/${old.id}/archive`).expect(201);
    const { body } = await t.sam.post('/proposals', intake).expect(409);
    expect(body).toEqual({ message: 'There is already a proposal for this client and call date: Baobab, by Sam. It is a draft, now archived.', existing: old.id });
    const next = await t.proposal(t.sam, 'intake', intake);
    expect(next.same_client).toMatchObject([{ id: old.id, status: 'draft', archived_at: expect.any(String) }]);
  });
});
