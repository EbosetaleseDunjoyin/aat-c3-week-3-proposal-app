import {
  ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, UnprocessableEntityException, UnsupportedMediaTypeException,
} from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';
import { PERMISSIONS, type User } from '../auth/permissions.js';
import { MODEL } from '../config.js';
import { Db } from '../db.js';
import { approvalEmail, clientEmail } from '../delivery/email.js';
import { Files } from '../delivery/files.js';
import { MailError, Mailer } from '../delivery/mailer.js';
import { renderPdf } from '../delivery/pdf.js';
import { messageOf, StepError } from '../errors.js';
import { Limits } from '../limits.js';
import { type Material, Writer } from '../ai/writer.js';
import {
  type Content, enforceGaps, type Gap, hasMarker, INTAKE_FIELDS, type Intake, SECTION_KEYS, type SectionKey, SECTIONS, sourcesOf, unmatchedFigures,
} from './sections.js';

export type Status = 'draft' | 'pending_approval' | 'changes_requested' | 'approved' | 'sending' | 'sent';

type Proposal = Record<Exclude<keyof Intake, 'date_of_call'>, string> & {
  id: string;
  owner_id: string;
  owner_email: string;
  owner_role: User['role'];
  date_of_call: string | null;
  status: Status;
  version: number;
  content: Content | null;
  gaps: Gap[];
  approved_by: string | null;
  submitted_at: string | null;
  share_token: string;
  pdf_path: string | null;
  last_error: { step: string; message: string; maybe_sent: boolean } | null;
  archived_at: string | null;
  link_closed_at: string | null;
  updated_at: string;
  materials: MaterialRow[];
};
interface MaterialRow {
  id: string;
  name: string;
  kind: 'text' | 'pdf';
  text: string | null;
  storage_path: string | null;
  size_bytes: number;
}
interface Upload {
  name: string;
  text?: string;
  file?: Buffer;
}
interface Event {
  action: string;
  step?: string;
  outcome?: 'ok' | 'failed' | 'refused';
  detail?: string;
}

const EDITABLE: Status[] = ['draft', 'changes_requested'];
const APPROVED: Status[] = ['approved', 'sending', 'sent'];
const NOT_SENDING: Status[] = ['draft', 'pending_approval', 'changes_requested', 'approved', 'sent'];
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

@Injectable()
export class ProposalsService {
  private readonly logger = new Logger('Proposals');

  constructor(
    private readonly db: Db,
    private readonly writer: Writer,
    private readonly files: Files,
    private readonly mailer: Mailer,
    private readonly limits: Limits,
  ) {}

  // ---- reading

  list(user: User) {
    return this.db.call<object[]>('list_proposals', { p_user: user.id, p_role: user.role });
  }

  async detail(user: User, id: string) {
    const { materials, ...p } = await this.find(user, id);
    return {
      ...p,
      materials: materials.map(({ id, name, kind, size_bytes }) => ({ id, name, kind, size_bytes })),
      email: { ...clientEmail(p), replyTo: repliesTo(p, user) },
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
    const p = await this.find(user, id);
    if (!p.content) throw new ConflictException('Generate the proposal first.');
    return renderPdf({ ...p, content: p.content, draft: !APPROVED.includes(p.status) });
  }

  // ---- drafting

  async create(user: User, key: string, input: Partial<Intake> & { separate?: true }) {
    const id = await this.write<string>('create_proposal', {
      p_actor: user.id,
      p_set: {
        ...input,
        id: key,
        salesperson_name: input.salesperson_name || user.full_name,
        owner_id: user.id,
        share_token: randomBytes(32).toString('base64url'),
      },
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

  /** What a file says about the call, for the salesperson to check. Saves nothing: the web app attaches the file once there is a proposal. */
  async readFile(user: User, input: Upload) {
    const material = checked(input);
    await this.payFor(user);
    return this.writer.read(material);
  }

  async addMaterial(user: User, id: string, key: string, input: Upload) {
    const { pdf, text } = checked(input);
    const size = input.file?.length ?? Buffer.byteLength(text!);
    const path = pdf ? `${id}/materials/${randomUUID()}.pdf` : null;

    const added = (p: Proposal) => p.materials.some((m) => m.id === key);
    if (added(await this.find(user, id))) return this.detail(user, id); // the same request, sent again
    if (path) await this.store(path, pdf!);
    const attach: MaterialRow = { id: key, name: input.name, kind: pdf ? 'pdf' : 'text', text: text ?? null, storage_path: path, size_bytes: size };
    try {
      await this.change(user, id, { from: EDITABLE, event: { action: 'attach', detail: input.name }, attach }, (p) => {
        if (added(p)) throw new ConflictException('This attachment is already being added.');
        const { materials } = p;
        if (materials.length >= MAX_FILES) throw new UnprocessableEntityException(`A proposal can have ${MAX_FILES} attachments.`);
        if (materials.reduce((sum, m) => sum + m.size_bytes, size) > MAX_TOTAL) {
          throw new UnprocessableEntityException('Attachments can total 15 MB.');
        }
        return {};
      });
    } catch (error) {
      if (path) await this.discard(path);
      throw error;
    }
    return this.detail(user, id);
  }

  async material(user: User, id: string, materialId: string) {
    const m = (await this.find(user, id)).materials.find((m) => m.id === materialId);
    if (!m) throw new NotFoundException('Attachment not found.');
    return m.kind === 'pdf'
      ? { type: 'application/pdf', bytes: await this.fetch(m.storage_path!) }
      : { type: 'text/plain; charset=utf-8', bytes: Buffer.from(m.text!) };
  }

  async removeMaterial(user: User, id: string, materialId: string) {
    let removed: MaterialRow | undefined;
    const event: Event = { action: 'detach' };
    await this.change(user, id, { from: EDITABLE, event, detach: materialId }, ({ materials }) => {
      removed = materials.find((m) => m.id === materialId);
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
    await this.log(user, id, { action: 'regenerate', detail: `Suggested a new version of ${SECTIONS[section]}` });
    return { text };
  }

  // ---- approval

  async submit(user: User, id: string, version: number) {
    const submitted = await this.change(user, id, { from: EDITABLE, version, event: { action: 'submit' } }, (p) => {
      const problems = blockers(p);
      if (problems.length) throw new UnprocessableEntityException(problems.map((b) => b.message).join(' '));
      return { status: 'pending_approval', submitted_at: new Date(), review_comment: null };
    });
    await this.alertApprovers(user, submitted);
    return this.detail(user, id);
  }

  /** The proposal is waiting whether or not this works, so a failure only goes in the activity log. */
  private async alertApprovers(user: User, p: Proposal) {
    const event: Event = { action: 'alert' };
    try {
      const people = (await this.db.call<User[]>('list_profiles'))
        .filter((u) => PERMISSIONS[u.role].includes('proposal.review') && u.id !== user.id && u.id !== p.owner_id);
      if (!people.length) return;
      const to = people.map((u) => u.email).join(', ');
      await this.mailer.send({ ...approvalEmail(p, user.full_name), to, replyTo: user.email });
      event.detail = `To ${to}`;
    } catch (error) {
      Object.assign(event, { outcome: 'failed', detail: messageOf(error) });
    }
    await this.log(user, p.id, event).catch((e) => this.logger.warn(`Proposal ${p.id}: ${messageOf(e)}`));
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

  // ---- archive

  /** Off the list and locked, but nothing is lost, and a client who has the link can still open it. */
  async archive(user: User, id: string) {
    await this.change(user, id, { from: NOT_SENDING, event: { action: 'archive' } }, () => ({ archived_at: new Date() }));
    return this.detail(user, id);
  }

  async restore(user: User, id: string) {
    await this.change(user, id, { from: NOT_SENDING, archived: true, event: { action: 'restore' } }, () => ({ archived_at: null }));
    return this.detail(user, id);
  }

  // ---- the client's link, after sending

  /** Closing it shuts out everyone who has it. What the client already downloaded stays with them. */
  async setLink(user: User, id: string, open: boolean) {
    await this.change(user, id, { from: ['sent'], archived: 'either', event: { action: open ? 'open_link' : 'close_link' } }, (p) => {
      if (open === !p.link_closed_at) throw new ConflictException(`The client’s link is already ${open ? 'open' : 'closed'}.`);
      return { link_closed_at: open ? null : new Date() };
    });
    return this.detail(user, id);
  }

  // ---- delivery

  async send(user: User, id: string) {
    const p = await this.find(user, id);
    if (p.status !== 'approved') {
      const why = p.status === 'sent' || p.status === 'sending' ? `It is ${LABEL[p.status]}.` : 'It has not been approved.';
      await this.log(user, id, { action: 'send', outcome: 'refused', detail: why });
      throw new ConflictException(`This proposal cannot be sent. ${why}`);
    }
    return this.deliver(user, id);
  }

  private async deliver(user: User, id: string) {
    // Only one request can move approved → sending, so a double click sends one email.
    const pdfPath = `${id}/proposal-${randomUUID()}.pdf`;
    const p = await this.change(user, id, { from: ['approved'], event: { action: 'send', step: 'started' } }, () => ({
      status: 'sending', pdf_path: pdfPath, last_error: null,
    }));
    const done = (step: string, detail = '') => this.log(user, id, { action: 'send', step, detail });

    let step = 'pdf';
    try {
      const pdf = await renderPdf({ ...p, content: p.content!, draft: false });
      await done('pdf', `${Math.ceil(pdf.length / 1024)} KB`);
      step = 'storage';
      await this.files.put(pdfPath, pdf, 'application/pdf');
      await done('storage');
      step = 'email';
      await this.mailer.send({ ...clientEmail(p), replyTo: repliesTo(p, user) });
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
      if (!p.last_error && Date.now() - Date.parse(p.updated_at) < DELIVERY_LIMIT_MS) {
        throw new ConflictException('This proposal is still being sent. Check again in five minutes.');
      }
      return outcome === 'sent' ? { status: 'sent', sent_at: new Date(), last_error: null } : { status: 'approved', last_error: null };
    });
    return this.detail(user, id);
  }

  // ---- the client's private link

  private async byToken(token: string) {
    const p = await this.db.call<Proposal | null>('proposal_by_token', { p_token: token });
    if (!p?.content) throw new NotFoundException('This proposal link is not available.');
    return p;
  }

  async publicView(token: string) {
    const { client_name, company_name, salesperson_name, date_of_call, content } = await this.byToken(token);
    return { client_name, company_name, salesperson_name, date_of_call, content };
  }

  async publicPdf(token: string) {
    const p = await this.byToken(token);
    // Approved but not sent means the delivery stopped, maybe before the file was stored
    const pdf = p.status === 'approved' ? await renderPdf({ ...p, content: p.content!, draft: false }) : await this.fetch(p.pdf_path!);
    return { company_name: p.company_name, pdf };
  }

  // ---- helpers

  private async find(user: User, id: string) {
    const p = await this.db.call<Proposal | null>('get_proposal', { p_id: id, p_user: user.id, p_role: user.role });
    if (!p) throw new NotFoundException('Proposal not found.');
    return p;
  }

  /** Every change to a proposal goes through here. It is saved together with its log lines, or not at all. */
  private async change(
    user: User,
    id: string,
    rule: { from: Status[]; archived?: true | 'either'; version?: number; event: Event | Event[]; attach?: MaterialRow; detach?: string },
    update: (p: Proposal) => object,
  ): Promise<Proposal> {
    const p = await this.find(user, id);
    if (p.archived_at && !rule.archived) throw archived();
    if (!p.archived_at && rule.archived === true) throw new ConflictException('This proposal is not archived.');
    if (!rule.from.includes(p.status)) throw new ConflictException(`This proposal is ${LABEL[p.status]}, so that is not possible now.`);
    if (rule.version !== undefined && rule.version !== p.version) throw stale();
    const set = update(p); // may also fill in the event
    const saved = await this.write<Proposal | null>('change_proposal', {
      p_id: id,
      p_actor: user.id,
      p_seen: p.updated_at,
      p_set: set,
      p_events: [rule.event].flat(),
      p_keep_version: !!(rule.attach || rule.detach), // the text did not change, so an open edit stays valid
      p_attach: rule.attach,
      p_detach: rule.detach,
    });
    // Nothing is saved if someone else got in between. Start again, so the checks above see what they did.
    return saved ? { ...p, ...saved } : this.change(user, id, rule, update);
  }

  private log(user: User, id: string, event: Event) {
    return this.write<void>('log_events', { p_id: id, p_actor: user.id, p_events: [event] });
  }

  private write<T>(fn: string, args: object) {
    return this.db.call<T>(fn, args).catch((cause) => {
      if (cause.code === 'KDUP1') {
        const { id, owner_name, company_name, status, archived } = JSON.parse(cause.message) as { id: string | null; owner_name: string; company_name: string; status: Status; archived: boolean };
        throw new ConflictException({ message: `There is already a proposal for this client and call date: ${company_name}, by ${owner_name}. It is ${LABEL[status]}${archived ? ', now archived' : ''}.`, existing: id });
      }
      if (fn !== 'log_events' && cause.code !== 'KLOG1') throw cause;
      throw new StepError('log', 'The activity log could not be written, so this step was stopped.', 500, { cause });
    });
  }

  private async logged<T>(user: User, id: string, action: string, work: () => Promise<T>) {
    try {
      return await work();
    } catch (error) {
      await this.log(user, id, { action, step: 'generation', outcome: 'failed', detail: messageOf(error) });
      throw error;
    }
  }

  /** What Claude needs to write, if this person may ask for it now. */
  private async writable(user: User, id: string) {
    const p = await this.find(user, id);
    if (p.archived_at) throw archived();
    if (!EDITABLE.includes(p.status)) throw new ConflictException(`This proposal is ${LABEL[p.status]}, so it cannot be changed.`);
    await this.payFor(user);
    const materials: Material[] = await Promise.all(
      p.materials.map(async (m) =>
        m.kind === 'pdf' ? { name: m.name, pdf: await this.fetch(m.storage_path!) } : { name: m.name, text: m.text! },
      ),
    );
    return { p, materials };
  }

  /** Each use of Claude costs money. */
  private payFor = (user: User) => this.limits.use(`claude:${user.id}`, 60, 60 * 60);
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
const archived = () => new ConflictException('This proposal is archived. Restore it first.');
/** Whoever has left no longer reads their mail, so then it is the person who sends it. */
const repliesTo = (p: Pick<Proposal, 'owner_role' | 'owner_email'>, sender: User) => (p.owner_role === 'removed' ? sender.email : p.owner_email);
const intakeOf = (p: Proposal) => Object.fromEntries(INTAKE_FIELDS.map((f) => [f, p[f]])) as Intake;

/** Approvers cannot approve their own work. Admins can. */
function refuseOwn(user: User, p: Proposal) {
  if (p.owner_id === user.id && user.role !== 'admin') throw new ForbiddenException('You cannot review your own proposal.');
}

/** What stops a proposal from being submitted, and the section or call detail to fix. */
function blockers(p: Pick<Proposal, 'content' | 'client_email' | 'date_of_call'>) {
  if (!p.content) return [{ at: null, message: 'Generate the proposal first.' }];
  const found: { at: SectionKey | keyof Intake; message: string }[] = [];
  // Older drafts could be saved without these
  if (!p.client_email) found.push({ at: 'client_email', message: 'Add the client email.' });
  if (!p.date_of_call) found.push({ at: 'date_of_call', message: 'Add the date of the call.' });
  for (const key of SECTION_KEYS) {
    if (!p.content[key].trim()) found.push({ at: key, message: `${SECTIONS[key]} is empty.` });
    else if (hasMarker(p.content[key])) found.push({ at: key, message: `${SECTIONS[key]} still has something to be confirmed.` });
  }
  return found;
}

/** Text or a PDF that Claude can be given, or an error that says what is wrong with it. */
function checked({ name, text, file }: Upload): Material {
  if (file && /\.pdf$/i.test(name)) {
    if (file.subarray(0, 5).toString('latin1') !== '%PDF-') throw new UnsupportedMediaTypeException(`${name} is not a valid PDF.`);
    return { name, pdf: file };
  }
  text ??= readText(name, file!);
  if (!text.trim()) throw new UnprocessableEntityException(`${name} is empty.`);
  if (text.length > MAX_TEXT) throw new UnprocessableEntityException(`${name} is too long. Keep text under 200,000 characters.`);
  return { name, text };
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
