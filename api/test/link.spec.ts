import { type Harness, INTAKE, start } from './harness.js';
import { getDocumentProxy } from 'unpdf';
import { MailError } from '../src/delivery/mailer.js';
import { newPassword, samePassword } from '../src/proposals/password.js';

let t: Harness;
beforeAll(async () => void (t = await start()));
beforeEach(() => t.reset());
afterAll(() => t.stop());

const open = (token: string, password?: string, path = '') => {
  const get = t.http().get(`/public/${token}${path}`);
  return password === undefined ? get : get.set('Authorization', `Bearer ${password}`);
};
interface Link { share_token: string; share_password: string; approved_at: string }
/** From a page that shows what Koya approved last. */
const agree = (p: Link, password = p.share_password, name = 'Amara Obi') =>
  t.http().post(`/public/${p.share_token}/approve`).set('Authorization', `Bearer ${password}`).send({ name, edition: p.approved_at });
const ask = (p: Link, request = 'Start in March.', name = 'Amara Obi') =>
  t.http().post(`/public/${p.share_token}/request-change`).set('Authorization', `Bearer ${p.share_password}`).send({ name, request, edition: p.approved_at });
const reject = (p: Link, reason?: string, name = 'Amara Obi') =>
  t.http().post(`/public/${p.share_token}/reject`).set('Authorization', `Bearer ${p.share_password}`).send({ name, reason, edition: p.approved_at });
const sent = async (by = t.sam) => {
  const p = await t.proposal(by, 'pending');
  return (await t.ava.post(`/proposals/${p.id}/approve`, { version: p.version }).expect(201)).body;
};
/** As a proposal from before links had passwords. */
const old = async () => {
  const p = await sent();
  await t.pg.query('update proposals set share_password = null where id = $1', [p.id]);
  return p;
};

describe('the password on the client’s link', () => {
  it('is easy to read out, and hard to guess', () => {
    const many = Array.from({ length: 200 }, newPassword);
    for (const password of many) expect(password).toMatch(/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
    expect(new Set(many).size).toBe(200);
    expect(samePassword('k7mp 4rwx', 'K7MP-4RWX')).toBe(true);
    expect(samePassword('K7MP4RWX', 'K7MP-4RWX')).toBe(true);
    expect(samePassword('K7MP-4RW', 'K7MP-4RWX')).toBe(false);
    expect(samePassword('', 'K7MP-4RWX')).toBe(false);
  });
  it('opens the page and the PDF, and nothing opens without it', async () => {
    const p = await sent();
    for (const path of ['', '/pdf']) {
      expect((await open(p.share_token, undefined, path).expect(401)).body).toEqual({ message: 'This proposal needs a password.' });
      expect((await open(p.share_token, 'WRONG-ONE', path).expect(401)).body).toEqual({ message: 'That password is not right. Check it and try again.' });
      await open(p.share_token, p.share_password.toLowerCase().replace('-', ' '), path).expect(200);
    }
    const { body } = await open(p.share_token, p.share_password);
    expect(body).toMatchObject({ client_name: INTAKE.client_name, content: p.content, can_answer: true, accepted_at: null });
    expect(JSON.stringify(body)).not.toContain(p.share_password);
  });
  it('stops someone who keeps guessing, also once they get it right, and nobody else', async () => {
    const [p, other] = [await sent(), await sent()];
    for (let i = 0; i < 20; i++) await open(p.share_token, 'WRONG').expect(401);
    const { headers, body } = await open(p.share_token, p.share_password).expect(429);
    expect(Number(headers['retry-after'])).toBeGreaterThan(0);
    expect(body.message).toMatch(/Too many attempts/);
    await open(other.share_token, other.share_password).expect(200);
  });
  it('is there from submitting, for the staff who can open the proposal, and stays the same after reopening', async () => {
    const draft = await t.proposal(t.sam);
    expect(draft.share_password).toBeNull();
    const p = (await t.sam.post(`/proposals/${draft.id}/submit`, { version: draft.version }).expect(201)).body;
    expect(p.share_password).toMatch(/^.{4}-.{4}$/);
    expect((await t.ava.get(`/proposals/${p.id}`)).body.share_password).toBe(p.share_password);
    const back = (await t.ava.post(`/proposals/${p.id}/request-changes`, { version: p.version, comment: 'x' }).expect(201)).body;
    expect((await t.sam.post(`/proposals/${p.id}/submit`, { version: back.version }).expect(201)).body.share_password).toBe(p.share_password);
  });
  it('is in the client’s email, but not in the ones to staff or in the log', async () => {
    const p = await sent();
    const [email] = t.mailer.sent;
    expect(email.to).toBe(INTAKE.client_email);
    expect(email.text).toContain(`\n\nPassword: ${p.share_password}\n\nOn that page you can approve the proposal, ask for a change or reject it.`);
    expect(email.subject).not.toContain(p.share_password); // shown on a locked phone
    expect((await t.ava.get(`/proposals/${p.id}`)).body.email.text).toContain(p.share_password); // as the approver sees it beforehand
    expect(JSON.stringify([t.mailer.alerts, await t.events(p.id)])).not.toContain(p.share_password);
  });
  it('also locks the PDF in the email, and only that one', async () => {
    const p = await sent();
    const [file] = t.mailer.sent[0].attachments!;
    await expect(getDocumentProxy(new Uint8Array(file.content))).rejects.toThrow(/password/i);
    await expect(getDocumentProxy(new Uint8Array(file.content), { password: p.share_password })).resolves.toBeTruthy();
    await expect(getDocumentProxy(new Uint8Array(t.files.stored.get(p.pdf_path)!))).resolves.toBeTruthy();
    expect(t.mailer.sent[0].text).toMatch(/attached as a PDF\. It opens with the same password/);
    expect((await t.ava.get(`/proposals/${p.id}`)).body.email.attached).toBe(file.filename); // what the approver sees beforehand
  });
  it('is not asked for on a link from before', async () => {
    const p = await old();
    expect((await open(p.share_token).expect(200)).body).toMatchObject({ content: p.content, can_answer: false });
    await open(p.share_token, undefined, '/pdf').expect(200);
    // One that was approved but is still to be sent does not promise a password that does not exist
    await t.pg.query('update proposals set sent_at = null where id = $1', [p.id]);
    const { body } = await t.sam.get(`/proposals/${p.id}`);
    expect(body.email.text).not.toMatch(/password/);
  });
});

describe('the client approves on their page', () => {
  it('records who and when, and tells the salesperson', async () => {
    const p = await sent();
    t.mailer.alerts = [];
    const { body } = await agree(p, undefined, '  Amara Obi ').expect(201);
    expect(body).toMatchObject({ accepted_by: 'Amara Obi', accepted_at: expect.any(String), can_answer: false });
    const now = (await t.sam.get(`/proposals/${p.id}`)).body;
    expect(now).toMatchObject({ status: 'sent', accepted_by: 'Amara Obi', version: p.version });
    expect(now.events.slice(0, 2)).toMatchObject([{ action: 'alert_owner', detail: 'To sam@koya.example', actor_name: null }, { action: 'accept', detail: 'Amara Obi', actor_name: null }]);
    expect(t.mailer.alerts).toMatchObject([{ to: 'sam@koya.example', replyTo: INTAKE.client_email, subject: 'Approved by the client: Lumen Health' }]);
    expect(t.mailer.alerts[0].text).toContain(`https://proposals.example/proposals/${p.id}`);
    const row = (await t.sam.get('/proposals')).body.find((r: { id: string }) => r.id === p.id);
    expect(row.accepted_at).toBe(now.accepted_at);
  });
  it('needs the password and a name', async () => {
    const p = await sent();
    await t.http().post(`/public/${p.share_token}/approve`).send({ name: 'Eve', edition: p.approved_at }).expect(401);
    await agree(p, 'WRONG').expect(401);
    await agree(p, undefined, '  ').expect(400);
    await agree(p, undefined, 'Two\nlines').expect(400);
    expect((await t.sam.get(`/proposals/${p.id}`)).body.accepted_at).toBeNull();
  });
  it('is recorded once, however often it is pressed', async () => {
    const p = await sent();
    t.mailer.alerts = [];
    t.db.raceNext(2);
    await Promise.all([agree(p, undefined, 'First').expect(201), agree(p, undefined, 'Second').expect(201)]);
    const { body } = await agree(p, undefined, 'Third').expect(201);
    expect(['First', 'Second']).toContain(body.accepted_by);
    expect((await t.events(p.id)).filter((e) => e.action === 'accept')).toHaveLength(1);
    expect(t.mailer.alerts).toHaveLength(1);
  });
  it('does not get in the way of a delivery that is still running', async () => {
    const p = await t.proposal(t.sam, 'pending');
    const send = t.mailer.send.bind(t.mailer);
    t.mailer.send = async (email) => {
      if (email.to === INTAKE.client_email) {
        const { edition } = (await open(p.share_token, p.share_password).expect(200)).body;
        await agree({ ...p, approved_at: edition }).expect(201);
      }
      return send(email);
    };
    const { body } = await t.ava.post(`/proposals/${p.id}/approve`, { version: p.version }).expect(201);
    t.mailer.send = send;
    expect(body).toMatchObject({ status: 'sent', accepted_by: 'Amara Obi', last_error: null });
    expect(t.mailer.sent).toHaveLength(1);
  });
  it('is refused on a link without a password, an archived proposal and a closed link', async () => {
    const before = await old();
    await agree(before, 'ANY').expect(409);
    const p = await sent();
    await t.sam.post(`/proposals/${p.id}/archive`).expect(201);
    expect((await open(p.share_token, p.share_password).expect(200)).body.can_answer).toBe(false);
    expect((await agree(p).expect(409)).body.message).toBe('This proposal cannot be answered here. Reply to the email you got it with instead.');
    await t.sam.post(`/proposals/${p.id}/close-link`).expect(201);
    await agree(p).expect(404);
  });
  it('keeps the approved text as it is', async () => {
    const p = await t.proposal(t.sam, 'pending');
    t.mailer.error = new MailError('rejected', false);
    const { body } = await t.ava.post(`/proposals/${p.id}/approve`, { version: p.version }).expect(201); // not sent, so it could be reopened
    await agree(body).expect(201);
    expect((await t.sam.post(`/proposals/${p.id}/reopen`).expect(409)).body.message).toMatch(/client has approved/);
    // The email to Sam failed as well. The approval counts anyway
    expect((await t.events(p.id)).at(-1)).toMatchObject({ action: 'alert_owner', outcome: 'failed', detail: 'rejected' });
  });
  it('tells the admins when the salesperson has left', async () => {
    const p = await sent(t.sue);
    await t.ada.patch(`/users/${t.sue.id}`, { role: 'removed' }).expect(200);
    t.mailer.alerts = [];
    await agree(p).expect(201);
    await t.ada.patch(`/users/${t.sue.id}`, { role: 'salesperson' }).expect(200);
    expect(t.mailer.alerts.map((e) => e.to)).toEqual(['ada@koya.example']);
  });
});

const see = async (p: Link) => (await open(p.share_token, p.share_password).expect(200)).body;
const approveAgain = async (id: string) => {
  const { version } = (await t.sam.get(`/proposals/${id}`)).body;
  const p = (await t.sam.post(`/proposals/${id}/submit`, { version }).expect(201)).body;
  return (await t.ava.post(`/proposals/${id}/approve`, { version: p.version }).expect(201)).body;
};

describe('the client asks for a change', () => {
  it('records who and what, tells the salesperson, and takes away the approval', async () => {
    const p = await sent();
    t.mailer.alerts = [];
    const { body } = await ask(p, '  Start in March,\nnot May. ').expect(201);
    expect(body).toMatchObject({ client_asked_at: expect.any(String), client_request: 'Start in March,\nnot May.', can_answer: false, content: p.content });
    const now = (await t.sam.get(`/proposals/${p.id}`)).body;
    expect(now).toMatchObject({ status: 'sent', client_asked_by: 'Amara Obi', client_request: 'Start in March,\nnot May.', version: p.version });
    expect(now.events.slice(0, 2)).toMatchObject([{ action: 'alert_owner' }, { action: 'ask_change', detail: 'Amara Obi: Start in March,\nnot May.', actor_name: null }]);
    expect(t.mailer.alerts).toMatchObject([{ to: 'sam@koya.example', replyTo: INTAKE.client_email, subject: 'The client wants a change: Lumen Health' }]);
    expect(t.mailer.alerts[0].text).toContain('Start in March,\nnot May.');
    expect((await t.sam.get('/proposals')).body.find((r: { id: string }) => r.id === p.id).client_asked_at).toBe(now.client_asked_at);

    expect((await agree(p).expect(409)).body.message).toBe('You asked for a change, so this version can no longer be approved. We will email you the updated one.');
    expect((await t.sam.get(`/proposals/${p.id}`)).body.accepted_at).toBeNull();
  });
  it('goes all the way round: revised, approved by Koya again, sent, and approved by the client', async () => {
    const p = await sent();
    await ask(p).expect(201);
    const draft = (await t.sam.post(`/proposals/${p.id}/reopen`).expect(201)).body;
    expect(draft).toMatchObject({ status: 'draft', approved_by: null, client_request: 'Start in March.' });

    // Until Koya approves the new text, the client sees none of it, and nothing of the old one to approve
    const edited = (await t.sam.put(`/proposals/${p.id}/sections`, { version: draft.version, content: { timeline: 'From March.' } }).expect(200)).body;
    const waiting = (await t.sam.post(`/proposals/${p.id}/submit`, { version: edited.version }).expect(201)).body;
    for (const look of [1, 2]) {
      const page = await see(p);
      expect(page).toMatchObject({ content: null, can_answer: false, client_request: 'Start in March.' });
      expect(JSON.stringify(page)).not.toContain('From March.');
      expect((await open(p.share_token, p.share_password, '/pdf').expect(409)).body.message).toBe('An updated version is on its way. We will email you when it is ready.');
      await agree(p).expect(409);
      if (look === 1) await t.ava.post(`/proposals/${p.id}/request-changes`, { version: waiting.version, comment: 'x' }).expect(201);
    }
    expect(t.mailer.sent).toHaveLength(1);

    const again = await approveAgain(p.id);
    expect(again).toMatchObject({ status: 'sent', client_asked_at: null, client_request: null, share_token: p.share_token, share_password: p.share_password });
    expect(t.mailer.sent[1]).toMatchObject({ to: INTAKE.client_email, subject: 'Updated proposal for Lumen Health' });
    expect(t.mailer.sent[1].text).toContain(`Password: ${p.share_password} (the same as before)`);
    expect(await see(p)).toMatchObject({ content: { timeline: 'From March.' }, can_answer: true, client_asked_at: null });

    // A tab that still shows the first version cannot answer for the second
    for (const answer of [agree(p), ask(p)]) expect((await answer.expect(409)).body.message).toBe('This proposal was updated after you opened it. Reload the page to read the latest version.');
    await ask(again, 'One more thing.').expect(201);
    await t.sam.post(`/proposals/${p.id}/reopen`).expect(201);
    await agree(await approveAgain(p.id)).expect(201);
    const log = (await t.events(p.id)).filter((e) => ['ask_change', 'accept'].includes(e.action)).map((e) => e.detail);
    expect(log).toEqual(['Amara Obi: Start in March.', 'Amara Obi: One more thing.', 'Amara Obi']);
  });
  it('takes one answer for each version', async () => {
    const p = await sent();
    t.db.raceNext(2);
    const both = await Promise.all([agree(p), ask(p)]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    const now = (await t.sam.get(`/proposals/${p.id}`)).body;
    expect(!!now.accepted_at).toBe(!now.client_asked_at);

    const other = await sent();
    await ask(other, 'First').expect(201);
    await ask(other, 'First').expect(201); // the answer got lost, so it is sent again
    expect((await ask(other, 'Second').expect(409)).body.message).toMatch(/already asked for a change/);
    expect((await t.events(other.id)).filter((e) => e.action === 'ask_change')).toHaveLength(1);
    const agreed = await sent();
    await agree(agreed).expect(201);
    expect((await ask(agreed).expect(409)).body.message).toMatch(/already approved/);
  });
  it('needs the password, a name and a request, and an open link that can be answered', async () => {
    const p = await sent();
    await t.http().post(`/public/${p.share_token}/request-change`).send({ name: 'Eve', request: 'x', edition: p.approved_at }).expect(401);
    await ask(p, '  ').expect(400);
    await ask(p, 'x', ' ').expect(400);
    await ask(p, 'x'.repeat(5_001)).expect(400);
    await ask({ ...(await old()), share_password: 'ANY' }).expect(409);
    await t.sam.post(`/proposals/${p.id}/archive`).expect(201);
    await ask(p).expect(409);
  });
  it('is the only way to reopen what was sent', async () => {
    const p = await sent();
    await t.sam.post(`/proposals/${p.id}/reopen`).expect(409);
    await ask(p).expect(201);
    await t.sue.post(`/proposals/${p.id}/reopen`).expect(404);
    await t.ava.post(`/proposals/${p.id}/reopen`).expect(403);
    await t.sam.post(`/proposals/${p.id}/close-link`).expect(201);
    expect((await t.sam.post(`/proposals/${p.id}/reopen`).expect(409)).body.message).toMatch(/link is closed/);
    await t.sam.post(`/proposals/${p.id}/open-link`).expect(201);
    await t.sam.post(`/proposals/${p.id}/reopen`).expect(201);
  });
  it('keeps the address it was sent to, because that person has the link', async () => {
    const p = await sent();
    await ask(p).expect(201);
    const { version } = (await t.sam.post(`/proposals/${p.id}/reopen`).expect(201)).body;
    expect((await t.sam.patch(`/proposals/${p.id}`, { version, client_email: 'other@lumen.example' }).expect(409)).body.message).toMatch(/already sent to amara@lumen.example/);
    await t.sam.patch(`/proposals/${p.id}`, { version, client_email: INTAKE.client_email, proposed_timeline: 'March' }).expect(200);
  });
  it('is also possible on a link that was sent by hand, which then is not emailed as it was', async () => {
    const p = await t.proposal(t.sam, 'pending');
    t.mailer.error = new MailError('rejected', false);
    const stopped = (await t.ava.post(`/proposals/${p.id}/approve`, { version: p.version }).expect(201)).body;
    t.mailer.error = null;
    await ask(stopped).expect(201);
    expect((await t.sam.post(`/proposals/${p.id}/send`).expect(409)).body.message).toMatch(/client asked for a change/);
    await t.sam.post(`/proposals/${p.id}/reopen`).expect(201);
    expect(t.mailer.sent).toHaveLength(0);
  });
  it('shows nothing when it is archived while it is being revised', async () => {
    const p = await sent();
    await ask(p).expect(201);
    await t.sam.post(`/proposals/${p.id}/reopen`).expect(201);
    await t.sam.post(`/proposals/${p.id}/archive`).expect(201);
    await open(p.share_token, p.share_password).expect(404);
  });
});

describe('the client rejects', () => {
  it('records who and why, tells the salesperson, and is their only answer to that version', async () => {
    const p = await sent();
    t.mailer.alerts = [];
    expect((await reject(p, ' Too expensive.\nMaybe next year. ').expect(201)).body).toMatchObject({
      client_rejected: true, client_asked_at: expect.any(String), client_request: 'Too expensive.\nMaybe next year.', can_answer: false, accepted_at: null, content: p.content,
    });
    const now = (await t.sam.get(`/proposals/${p.id}`)).body;
    expect(now).toMatchObject({ status: 'sent', client_rejected: true, client_asked_by: 'Amara Obi', version: p.version });
    expect(now.events.slice(0, 2)).toMatchObject([{ action: 'alert_owner' }, { action: 'reject', detail: 'Amara Obi: Too expensive.\nMaybe next year.', actor_name: null }]);
    expect(t.mailer.alerts).toMatchObject([{ to: 'sam@koya.example', replyTo: INTAKE.client_email, subject: 'Rejected by the client: Lumen Health' }]);
    expect(t.mailer.alerts[0].text).toContain('Maybe next year.');
    expect((await t.sam.get('/proposals')).body.find((r: { id: string }) => r.id === p.id).client_rejected).toBe(true);

    await reject(p, 'again').expect(201); // pressed twice
    expect((await t.events(p.id)).filter((e) => e.action === 'reject')).toHaveLength(1);
    for (const other of [agree(p), ask(p)]) expect((await other.expect(409)).body.message).toMatch(/^You already rejected this version\. If you changed your mind, reply/);
    await t.sam.post(`/proposals/${p.id}/send`).expect(409);
  });
  it('does not need a reason, but does need a name, the password and the version they read', async () => {
    const p = await sent();
    await t.http().post(`/public/${p.share_token}/reject`).send({ name: 'Eve', edition: p.approved_at }).expect(401);
    await reject(p, '', ' ').expect(400);
    await reject({ ...p, approved_at: '2026-01-01' }).expect(409);
    expect((await reject(p).expect(201)).body).toMatchObject({ client_rejected: true, client_request: '' });
    expect((await t.events(p.id)).find((e) => e.action === 'reject')!.detail).toBe('Amara Obi');
  });
  it('cannot be done after approving or asking for a change', async () => {
    const [yes, change] = [await sent(), await sent()];
    await agree(yes).expect(201);
    expect((await reject(yes).expect(409)).body.message).toMatch(/already approved/);
    await ask(change).expect(201);
    expect((await reject(change).expect(409)).body.message).toMatch(/can no longer be rejected/);
  });
  it('can be followed by a new offer on the same link', async () => {
    const p = await sent();
    await reject(p, 'Too expensive.').expect(201);
    const draft = (await t.sam.post(`/proposals/${p.id}/reopen`).expect(201)).body;
    expect(draft).toMatchObject({ status: 'draft', client_rejected: true });
    expect(draft.email.text).toContain('after your feedback');
    await t.sam.put(`/proposals/${p.id}/sections`, { version: draft.version, content: { pricing: 'It costs $9,000.' } }).expect(200);
    expect(await see(p)).toMatchObject({ content: null, can_answer: false, client_rejected: true });
    const again = await approveAgain(p.id);
    expect(again).toMatchObject({ status: 'sent', client_rejected: false, client_asked_at: null, client_request: null, share_password: p.share_password });
    expect(t.mailer.sent.at(-1)).toMatchObject({ subject: 'Updated proposal for Lumen Health', text: draft.email.text }); // what the approver was shown
    await agree(again).expect(201);
  });
});
