import {
  ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, UnprocessableEntityException, UnsupportedMediaTypeException,
} from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';
import type { User } from '../auth/permissions.js';
import { MODEL } from '../config.js';
import { Db, type Queryable } from '../db.js';
import { clientEmail } from '../delivery/email.js';
import { Files } from '../delivery/files.js';
import { MailError, Mailer } from '../delivery/mailer.js';
import { renderPdf } from '../delivery/pdf.js';
import { messageOf, StepError } from '../errors.js';
import { type Material, Writer } from '../ai/writer.js';
import {
  type Content, enforceGaps, type Gap, hasMarker, INTAKE_FIELDS, type Intake, SECTION_KEYS, type SectionKey, SECTIONS, sourcesOf, unmatchedFigures,
} from './sections.js';

export type Status = 'draft' | 'pending_approval' | 'changes_requested' | 'approved' | 'sending' | 'sent';

type Proposal = Record<Exclude<keyof Intake, 'date_of_call'>, string> & {
  id: string;
  owner_id: string;
  date_of_call: string | null;
  status: Status;
  version: number;
  content: Content | null;
  gaps: Gap[];
  approved_by: string | null;
  submitted_at: Date | null;
  share_token: string;
  pdf_path: string | null;
  last_error: { step: string; message: string; maybe_sent: boolean } | null;
  updated_at: Date;
};
interface MaterialRow {
  id: string;
  name: string;
  kind: 'text' | 'pdf';
  text: string | null;
  storage_path: string | null;
  size_bytes: number;
}
interface Event {
  action: string;
  step?: string;
  outcome?: 'ok' | 'failed' | 'refused';
  detail?: string;
}

const EDITABLE: Status[] = ['draft', 'changes_requested'];
const APPROVED: Status[] = ['approved', 'sending', 'sent'];
const LABEL: Record<Status, string> = {
  draft: 'a draft',
  pending_approval: 'waiting for approval',
  changes_requested: 'back with the salesperson for changes',
  approved: 'already approved',
  sending: 'being sent',
  sent: 'already sent',
};
const MB = 1024 * 1024;
const MAX_FILES = 5;
const MAX_TOTAL = 15 * MB;
export const MAX_TEXT = 200_000;
// Longer than a request can run (300 s), so by then nothing can still be sending.
const DELIVERY_LIMIT_MS = 5 * 60_000;

// $1 is the user's id and $2 their role
const VISIBLE = `($2 = 'admin' or p.owner_id = $1 or ($2 = 'approver' and p.submitted_at is not null))`;

@Injectable()
export class ProposalsService {
  private readonly logger = new Logger('Proposals');

  constructor(
    private readonly db: Db,
    private readonly writer: Writer,
    private readonly files: Files,
    private readonly mailer: Mailer,
  ) {}

  // ---- reading

  async list(user: User) {
    // shortcut: newest 200 only, add paging when the register outgrows that
    const { rows } = await this.db.query(
      `select p.id, p.client_name, p.company_name, p.salesperson_name, p.status, p.updated_at, p.sent_at,
              p.last_error is not null as has_error
       from proposals p where ${VISIBLE} order by p.updated_at desc limit 200`,
      [user.id, user.role],
    );
    return rows;
  }

  async detail(user: User, id: string) {
    const { rows } = await this.db.query<Proposal & { owner_email: string }>(
      `select p.*, o.full_name as owner_name, o.email as owner_email, a.full_name as approved_by_name
       from proposals p join profiles o on o.user_id = p.owner_id left join profiles a on a.user_id = p.approved_by
       where p.id = $3 and ${VISIBLE}`,
      [user.id, user.role, id],
    );
    const p = rows[0];
    if (!p) throw new NotFoundException('Proposal not found.');
    const materials = await this.materialRows(this.db, id);
    const events = await this.db.query(
      `select e.id, e.action, e.step, e.outcome, e.detail, e.created_at, u.full_name as actor_name
       from proposal_events e left join profiles u on u.user_id = e.actor_id where e.proposal_id = $1 order by e.id desc`,
      [id],
    );
    return {
      ...p,
      materials: materials.map(({ id, name, kind, size_bytes }) => ({ id, name, kind, size_bytes })),
      events: events.rows,
      email: clientEmail(p),
      checks: {
        blockers: blockers(p),
        // A question is answered once its marker is gone from the text
        open_gaps: p.gaps.filter((g) => p.content && hasMarker(p.content[g.section])),
        unmatched_figures: p.content ? unmatchedFigures(p.content, sourcesOf(p, materials)) : [],
        unsourced_timeline: !!p.content && !p.proposed_timeline.trim() && !hasMarker(p.content.timeline),
        unchecked_files: materials.filter((m) => m.kind === 'pdf').map((m) => m.name),
      },
    };
  }

  async previewPdf(user: User, id: string) {
    const p = await this.find(this.db, user, id);
    if (!p.content) throw new ConflictException('Generate the proposal first.');
    return renderPdf({ ...p, content: p.content, draft: !APPROVED.includes(p.status) });
  }

  // ---- drafting

  async create(user: User, input: Partial<Intake>) {
    const row = {
      ...input,
      salesperson_name: input.salesperson_name || user.full_name,
      owner_id: user.id,
      share_token: randomBytes(32).toString('base64url'),
    };
    const columns = Object.keys(row);
    const id = await this.db.tx(async (q) => {
      const { rows } = await q.query<{ id: string }>(
        `insert into proposals (${columns.join(', ')}) values (${columns.map((_, i) => `$${i + 1}`).join(', ')}) returning id`,
        Object.values(row),
      );
      await this.log(q, user, rows[0].id, { action: 'create' });
      return rows[0].id;
    });
    return this.detail(user, id);
  }

  async editIntake(user: User, id: string, version: number, input: Partial<Intake>) {
    await this.change(user, id, { from: EDITABLE, version, event: { action: 'edit', detail: 'Intake details' } }, () => input);
    return this.detail(user, id);
  }

  async saveSection(user: User, id: string, version: number, section: SectionKey, text: string) {
    await this.change(user, id, { from: EDITABLE, version, event: { action: 'edit', detail: SECTIONS[section] } }, (p) => {
      if (!p.content) throw new ConflictException('Generate the proposal first.');
      return { content: { ...p.content, [section]: text } };
    });
    return this.detail(user, id);
  }

  async addMaterial(user: User, id: string, input: { name: string; text?: string; file?: Buffer }) {
    const isPdf = !!input.file && /\.pdf$/i.test(input.name);
    const text = isPdf ? undefined : (input.text ?? readText(input.name, input.file!));
    if (isPdf && input.file!.subarray(0, 5).toString('latin1') !== '%PDF-') {
      throw new UnsupportedMediaTypeException(`${input.name} is not a valid PDF.`);
    }
    if (text !== undefined && !text.trim()) throw new UnprocessableEntityException(`${input.name} is empty.`);
    if (text && text.length > MAX_TEXT) throw new UnprocessableEntityException(`${input.name} is too long. Keep text under 200,000 characters.`);
    const size = input.file?.length ?? Buffer.byteLength(text!);
    const path = isPdf ? `${id}/materials/${randomUUID()}.pdf` : null;

    await this.find(this.db, user, id); // before storing anything
    if (path) await this.store(path, input.file!);
    try {
      await this.change(user, id, { from: EDITABLE, event: { action: 'attach', detail: input.name }, keepVersion: true }, async (_, q) => {
        const existing = await this.materialRows(q, id);
        if (existing.length >= MAX_FILES) throw new UnprocessableEntityException(`A proposal can have ${MAX_FILES} attachments.`);
        if (existing.reduce((sum, m) => sum + m.size_bytes, size) > MAX_TOTAL) {
          throw new UnprocessableEntityException('Attachments can total 15 MB.');
        }
        await q.query(
          'insert into materials (proposal_id, name, kind, text, storage_path, size_bytes) values ($1, $2, $3, $4, $5, $6)',
          [id, input.name, isPdf ? 'pdf' : 'text', text ?? null, path, size],
        );
        return {};
      });
    } catch (error) {
      if (path) await this.discard(path);
      throw error;
    }
    return this.detail(user, id);
  }

  async removeMaterial(user: User, id: string, materialId: string) {
    let removed: MaterialRow | undefined;
    const event: Event = { action: 'detach' };
    await this.change(user, id, { from: EDITABLE, event, keepVersion: true }, async (_, q) => {
      const { rows } = await q.query<MaterialRow>('delete from materials where id = $1 and proposal_id = $2 returning *', [materialId, id]);
      removed = rows[0];
      if (!removed) throw new NotFoundException('Attachment not found.');
      event.detail = removed.name;
      return {};
    });
    if (removed?.storage_path) await this.discard(removed.storage_path);
    return this.detail(user, id);
  }

  async generate(user: User, id: string, version: number) {
    const { p, materials } = await this.writable(user, id);
    if (p.version !== version) throw stale();
    if (!p.client_needs_summary.trim() && !p.project_scope.trim() && !materials.length) {
      throw new UnprocessableEntityException('Add the client’s needs, scope or some supporting material first.');
    }
    const draft = await this.logged(user, id, 'generate', () => this.writer.generate({ intake: intakeOf(p), materials }));
    const { content, gaps } = enforceGaps(draft.content, draft.gaps, intakeOf(p), materials);
    await this.change(user, id, { from: EDITABLE, version, event: { action: 'generate', detail: `Written by ${MODEL}` } }, () => ({
      content, gaps, materials_used: draft.materials_used, ai_model: MODEL,
    }));
    return this.detail(user, id);
  }

  async regenerate(user: User, id: string, section: SectionKey, instruction: string) {
    const { p, materials } = await this.writable(user, id);
    const content = p.content;
    if (!content) throw new ConflictException('Generate the proposal first.');
    const text = await this.logged(user, id, 'regenerate', () =>
      this.writer.regenerate({ intake: intakeOf(p), materials, content, section, instruction }),
    );
    await this.log(this.db, user, id, { action: 'regenerate', detail: `Suggested a new version of ${SECTIONS[section]}` });
    return { text };
  }

  // ---- approval

  async submit(user: User, id: string, version: number) {
    await this.change(user, id, { from: EDITABLE, version, event: { action: 'submit' } }, (p) => {
      const problems = blockers(p);
      if (problems.length) throw new UnprocessableEntityException(problems.join(' '));
      return { status: 'pending_approval', submitted_at: new Date(), review_comment: null };
    });
    return this.detail(user, id);
  }

  async requestChanges(user: User, id: string, version: number, comment: string) {
    await this.change(user, id, { from: ['pending_approval'], version, event: { action: 'request_changes', detail: comment } }, (p) => {
      refuseOwn(user, p);
      return { status: 'changes_requested', review_comment: comment };
    });
    return this.detail(user, id);
  }

  /** The approval is committed before delivery starts, so no email can exist without one. */
  async approve(user: User, id: string, version: number) {
    const event: Event = { action: 'approve' };
    await this.change(user, id, { from: ['pending_approval'], version, event }, (p) => {
      refuseOwn(user, p);
      if (p.owner_id === user.id) event.detail = 'Self-approved by an admin';
      return { status: 'approved', approved_by: user.id, approved_at: new Date() };
    });
    return this.deliver(user, id);
  }

  async reopen(user: User, id: string) {
    await this.change(user, id, { from: ['approved'], event: { action: 'reopen', detail: 'Approval cleared' } }, () => ({
      status: 'draft', approved_by: null, approved_at: null, last_error: null,
    }));
    return this.detail(user, id);
  }

  // ---- delivery

  async send(user: User, id: string) {
    const p = await this.find(this.db, user, id);
    if (p.status !== 'approved') {
      const why = p.status === 'sent' || p.status === 'sending' ? `It is ${LABEL[p.status]}.` : 'It has not been approved.';
      await this.log(this.db, user, id, { action: 'send', outcome: 'refused', detail: why });
      throw new ConflictException(`This proposal cannot be sent. ${why}`);
    }
    return this.deliver(user, id);
  }

  private async deliver(user: User, id: string) {
    const owner = await this.db.query<{ email: string }>(
      'select o.email from proposals p join profiles o on o.user_id = p.owner_id where p.id = $1', [id],
    );
    // Moving approved → sending under a row lock is what makes a double click send one email.
    const pdfPath = `${id}/proposal-${randomUUID()}.pdf`;
    const p = await this.change(user, id, { from: ['approved'], event: { action: 'send', step: 'started' } }, () => ({
      status: 'sending', pdf_path: pdfPath, last_error: null,
    }));
    const done = (step: string, detail = '') => this.log(this.db, user, id, { action: 'send', step, detail });

    let step = 'pdf';
    try {
      const pdf = await renderPdf({ ...p, content: p.content!, draft: false });
      await done('pdf', `${Math.ceil(pdf.length / 1024)} KB`);
      step = 'storage';
      await this.files.put(pdfPath, pdf, 'application/pdf');
      await done('storage');
      step = 'email';
      await this.mailer.send({ ...clientEmail(p), replyTo: owner.rows[0].email });
    } catch (error) {
      if (error instanceof StepError) step = error.step;
      const maybeSent = error instanceof MailError && error.maybeSent;
      await this.deliveryFailed(user, id, step, messageOf(error), maybeSent, maybeSent ? 'sending' : 'approved');
      return this.detail(user, id);
    }

    // From here on the client has the email. Nothing below may lead to a second one.
    try {
      await this.change(user, id, {
        from: ['sending'], event: [{ action: 'send', step: 'email', detail: `To ${p.client_email}` }, { action: 'sent' }],
      }, () => ({ status: 'sent', sent_at: new Date() }));
    } catch (error) {
      const message = `The email to ${p.client_email} was sent, but the proposal could not be marked as sent.`;
      await this.deliveryFailed(user, id, 'record', `${message} ${messageOf(error)}`, true, 'sending').catch((e) =>
        this.logger.error(`Proposal ${id}: could not save the delivery failure either: ${messageOf(e)}`),
      );
      throw new StepError('record', `${message} Do not send it again.`, 500, { cause: error });
    }
    return this.detail(user, id);
  }

  private async deliveryFailed(user: User, id: string, step: string, message: string, maybe_sent: boolean, status: Status) {
    this.logger.error(`Proposal ${id}: delivery failed at ${step}: ${message}`);
    await this.change(user, id, { from: ['sending'], event: { action: 'send', step, outcome: 'failed', detail: message } }, () => ({
      status, last_error: { step, message, maybe_sent },
    }));
  }

  /** For a delivery that stopped halfway: a person checks Gmail and says what happened. */
  async resolveDelivery(user: User, id: string, outcome: 'sent' | 'not_sent') {
    const detail = outcome === 'sent' ? 'Confirmed as sent' : 'Confirmed as not sent';
    await this.change(user, id, { from: ['sending'], event: { action: 'resolve_delivery', detail } }, (p) => {
      if (!p.last_error && Date.now() - p.updated_at.getTime() < DELIVERY_LIMIT_MS) {
        throw new ConflictException('This proposal is still being sent. Check again in five minutes.');
      }
      return outcome === 'sent' ? { status: 'sent', sent_at: new Date(), last_error: null } : { status: 'approved', last_error: null };
    });
    return this.detail(user, id);
  }

  // ---- the client's private link

  private async byToken(token: string) {
    const { rows } = await this.db.query<Proposal>(`select * from proposals where share_token = $1 and status in ('sending', 'sent')`, [token]);
    if (!rows[0]?.content) throw new NotFoundException('This proposal link is not available.');
    return rows[0];
  }

  async publicView(token: string) {
    const { client_name, company_name, salesperson_name, date_of_call, content } = await this.byToken(token);
    return { client_name, company_name, salesperson_name, date_of_call, content };
  }

  async publicPdf(token: string) {
    const p = await this.byToken(token);
    return { company_name: p.company_name, pdf: await this.fetch(p.pdf_path!) };
  }

  // ---- helpers

  private async find(q: Queryable, user: User, id: string, lock = false) {
    const { rows } = await q.query<Proposal>(
      `select p.* from proposals p where p.id = $3 and ${VISIBLE}${lock ? ' for update' : ''}`,
      [user.id, user.role, id],
    );
    if (!rows[0]) throw new NotFoundException('Proposal not found.');
    return rows[0];
  }

  /** Every change to a proposal goes through here: lock, check status and version, save, and log, all or nothing. */
  private change(
    user: User,
    id: string,
    rule: { from: Status[]; version?: number; event: Event | Event[]; keepVersion?: boolean },
    update: (p: Proposal, q: Queryable) => object | Promise<object>,
  ) {
    return this.db.tx(async (q) => {
      const p = await this.find(q, user, id, true);
      if (!rule.from.includes(p.status)) throw new ConflictException(`This proposal is ${LABEL[p.status]}, so that is not possible now.`);
      if (rule.version !== undefined && rule.version !== p.version) throw stale();
      const set = Object.entries(await update(p, q)).filter(([, value]) => value !== undefined);
      const values = set.map(([, v]) => (v && typeof v === 'object' && !(v instanceof Date) ? JSON.stringify(v) : v));
      const { rows } = await q.query<Proposal>(
        `update proposals set ${[
          ...set.map(([column], i) => `${column} = $${i + 2}`),
          'updated_at = now()',
          rule.keepVersion ? '' : 'version = version + 1',
        ].filter(Boolean).join(', ')} where id = $1 returning *`,
        [id, ...values],
      );
      for (const event of [rule.event].flat()) await this.log(q, user, id, event);
      return rows[0];
    });
  }

  private async log(q: Queryable, user: User, id: string, e: Event) {
    try {
      await q.query('insert into proposal_events (proposal_id, actor_id, action, step, outcome, detail) values ($1, $2, $3, $4, $5, $6)', [
        id, user.id, e.action, e.step ?? null, e.outcome ?? 'ok', e.detail ?? '',
      ]);
    } catch (error) {
      throw new StepError('log', 'The activity log could not be written, so this step was stopped.', 500, { cause: error });
    }
  }

  private async logged<T>(user: User, id: string, action: string, work: () => Promise<T>) {
    try {
      return await work();
    } catch (error) {
      await this.log(this.db, user, id, { action, step: 'generation', outcome: 'failed', detail: messageOf(error) });
      throw error;
    }
  }

  private async materialRows(q: Queryable, id: string) {
    return (await q.query<MaterialRow>('select * from materials where proposal_id = $1 order by created_at, id', [id])).rows;
  }

  private async writable(user: User, id: string) {
    const p = await this.find(this.db, user, id);
    if (!EDITABLE.includes(p.status)) throw new ConflictException(`This proposal is ${LABEL[p.status]}, so it cannot be changed.`);
    const materials: Material[] = await Promise.all(
      (await this.materialRows(this.db, id)).map(async (m) =>
        m.kind === 'pdf' ? { name: m.name, pdf: await this.fetch(m.storage_path!) } : { name: m.name, text: m.text! },
      ),
    );
    return { p, materials };
  }

  private store = (path: string, bytes: Buffer) =>
    this.files.put(path, bytes, 'application/pdf').catch((cause) => {
      throw new StepError('storage', `The file could not be stored: ${messageOf(cause)}`, 502, { cause });
    });
  private fetch = (path: string) =>
    this.files.get(path).catch((cause) => {
      throw new StepError('storage', `A stored file could not be read: ${messageOf(cause)}`, 502, { cause });
    });
  private discard = (path: string) =>
    this.files.remove(path).catch((e) => this.logger.warn(`Unused file left in storage: ${path} (${messageOf(e)})`));
}

const stale = () => new ConflictException('Someone changed this proposal since you opened it. Reload to see the latest version.');
const intakeOf = (p: Proposal) => Object.fromEntries(INTAKE_FIELDS.map((f) => [f, p[f]])) as Intake;

/** Approvers cannot approve their own work. Admins can. */
function refuseOwn(user: User, p: Proposal) {
  if (p.owner_id === user.id && user.role !== 'admin') throw new ForbiddenException('You cannot review your own proposal.');
}

function blockers(p: Proposal) {
  if (!p.content) return ['Generate the proposal first.'];
  const found: string[] = [];
  if (!p.client_email) found.push('Add the client email.');
  for (const key of SECTION_KEYS) {
    if (!p.content[key].trim()) found.push(`${SECTIONS[key]} is empty.`);
    else if (hasMarker(p.content[key])) found.push(`${SECTIONS[key]} still has something to be confirmed.`);
  }
  return found;
}

function readText(name: string, bytes: Buffer) {
  if (!/\.(txt|md)$/i.test(name)) throw new UnsupportedMediaTypeException('Attach a PDF, TXT or MD file, or paste the text.');
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (text.includes('\0')) throw new Error('binary');
    return text;
  } catch {
    throw new UnsupportedMediaTypeException(`${name} is not a readable text file.`);
  }
}
