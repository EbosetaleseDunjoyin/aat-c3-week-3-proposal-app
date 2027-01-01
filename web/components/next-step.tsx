'use client';
import { ArchiveRestore, Check, Copy, Lock, LockOpen, type LucideIcon, MessageSquareText, Paperclip, PencilLine, RotateCw, Send, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { Fragment, useState } from 'react';
import { api, errorText } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { type Intake, type Proposal, SECTION_KEYS, type SectionKey, SECTIONS, stageOf, STATUS } from '@/lib/types';
import { Field } from './field';
import { useMe } from './me';
import { Panel } from './panel';
import { Problem } from './problem';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog';
import { Textarea } from './ui/textarea';

const ACTIONS = 'flex flex-wrap gap-2';

const STEP: Record<string, string> = {
  pdf: 'creating the PDF',
  storage: 'storing the PDF',
  email: 'sending the email',
  log: 'writing the activity log',
  record: 'recording the result',
};

interface Props {
  proposal: Proposal;
  /** What is open and not saved yet. The API cannot know about it. */
  unsaved: string[];
  onChange: (p: Proposal) => void;
  reload: () => Promise<void>;
  /** Opens a section or a call detail, to be fixed. */
  onGo: (at: SectionKey | keyof Intake) => void;
}

/** What has to happen next, and the buttons for it. The API makes the same checks. */
export function NextStep({ proposal: p, unsaved, onChange, reload, onGo }: Props) {
  const me = useMe();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [comment, setComment] = useState('');
  const [asking, setAsking] = useState<'approval' | 'changes' | null>(null);
  const [copied, setCopied] = useState(false);

  const canWrite = me.permissions.includes('proposal.write');
  const canReview = me.permissions.includes('proposal.review') && (me.role === 'admin' || p.owner_id !== me.id);

  async function act(name: string, path: string, body?: object) {
    setBusy(name);
    setError('');
    try {
      onChange(await api.post<Proposal>(`/proposals/${p.id}/${path}`, body));
    } catch (e) {
      await reload(); // the proposal may have moved on even though the request failed
      setError(errorText(e));
    } finally {
      setAsking(null);
      setBusy('');
    }
  }
  const button = (name: string, label: string, path: string, body?: object, primary = false, Icon?: LucideIcon) => (
    <Button variant={primary ? 'default' : 'outline'} disabled={!!busy} onClick={() => act(name, path, body)}>
      {Icon && <Icon aria-hidden />}{busy === name ? 'Working…' : label}
    </Button>
  );

  const go = (at: SectionKey | keyof Intake, label: string) => (
    <button type="button" className="rounded-sm text-left align-top font-medium text-primary underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50" onClick={() => onGo(at)}>{label}</button>
  );

  const clientLink = <a className="font-medium text-primary underline underline-offset-4" href={`/p/${p.share_token}`} target="_blank" rel="noreferrer">See what the client sees</a>;

  /** Once it is sent. Before that, reopening the proposal closes the link. */
  const linkStatus = p.link_closed_at
    ? <p>The client’s link is closed, so nobody can open it.</p>
    : <p>Anyone who has the client’s link{p.share_password && ' and its password'} can open it. {clientLink}</p>;
  /** From submitting onwards, so it can be with the client before the email is. */
  const password = p.share_password && !p.link_closed_at && (
    <div className="grid gap-2 rounded-lg border bg-muted p-3">
      <p>Password for the client’s link</p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className="font-mono text-lg tracking-wider">{p.share_password}</strong>
        <Button variant="outline" size="sm" onClick={() => { setError(''); navigator.clipboard.writeText(p.share_password!).then(() => setCopied(true), () => setError('Copying did not work. Select the password and copy it yourself.')); }}>
          {copied ? <><Check aria-hidden />Copied</> : <><Copy aria-hidden />Copy</>}
        </Button>
        <span role="status" className="sr-only">{copied && 'Copied'}</span>
      </div>
      <p className="text-muted-foreground">{p.sent_at ? `The same as before, so ${p.client_name} should have it already.` : `Send it to ${p.client_name} by phone or WhatsApp, not by email. It opens the page and the PDF in the email.`}</p>
    </div>
  );
  /** What the client wants changed or why they said no, until the next version is approved. The approver needs it too. */
  const request = p.client_asked_at && (
    <blockquote className="rounded-lg bg-highlighter/25 dark:bg-highlighter/15 p-3 whitespace-pre-wrap"><strong>{p.client_asked_by} {p.client_rejected ? 'rejected this' : 'asked for a change'}</strong> on {dateTime(p.client_asked_at)}{p.client_request ? `: ${p.client_request}` : ', without giving a reason.'}</blockquote>
  );
  const revise = (
    <>
      {request}
      <p>{p.client_rejected ? 'You can leave it here, or revise it to make a new offer.' : 'Revising opens the proposal for editing.'} An approver approves it again, and then {p.client_name} gets the updated version by email, with the same link and password. Until then they cannot approve it.</p>
      {canWrite && !p.link_closed_at && <div className={ACTIONS}>{button('reopen', 'Revise the proposal', 'reopen', undefined, !p.client_rejected, PencilLine)}</div>}
      {canWrite && p.link_closed_at && <p>Open the client’s link again first, because the updated version goes out with the same link.</p>}
    </>
  );
  const accepted = p.accepted_at && <p><strong>Approved by the client:</strong> {p.accepted_by}, on {dateTime(p.accepted_at)}.</p>;
  const linkButton = canWrite && p.status === 'sent' && (p.link_closed_at
    ? button('link', 'Open the client’s link again', 'open-link', undefined, false, LockOpen)
    : button('link', 'Close the client’s link', 'close-link', undefined, false, Lock));

  if (p.archived_at) return (
    <Panel id="next" title="Archived" className="max-lg:-order-1">
      <p>This proposal is off the list and locked. Nothing is lost{canWrite && ', and restoring it brings it back as it was'}.</p>
      {accepted}
      {request}
      {p.approved_at && <>{linkStatus}{password}</>}
      {canWrite && <div className={ACTIONS}>{button('restore', 'Restore', 'restore', undefined, true, ArchiveRestore)}{linkButton}</div>}
      <Problem>{error}</Problem>
    </Panel>
  );

  return (
    <Panel id="next" title={p.status === 'sent' && !p.client_asked_at ? 'Delivered' : 'Next step'} className="max-lg:-order-1">
      {p.status !== 'sent' && p.same_client.length > 0 && (
        <div role="note" className="grid gap-2 rounded-lg bg-highlighter/25 dark:bg-highlighter/15 p-3">
          <p><strong>This client has other proposals.</strong> Check with their owners before this one goes out.</p>
          <ul className="grid list-disc gap-1 pl-5">
            {p.same_client.map((s) => {
              const what = `${s.company_name}, by ${s.owner_name}`;
              return (
                <li key={s.id ?? s.owner_name + s.updated_at}>
                  {s.id ? <Link className="font-medium text-primary underline underline-offset-4" href={`/proposals/${s.id}`}>{what}</Link> : what} ({STATUS[stageOf(s)].toLowerCase()}{s.archived_at && ', archived'}, {dateTime(s.updated_at)})
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {(p.status === 'draft' || p.status === 'changes_requested') && (
        <>
          {request}
          {request && <p className="text-muted-foreground">The client’s page only says that an updated version is coming, until an approver approves this one.</p>}
          {p.review_comment && <blockquote className="rounded-lg bg-highlighter/25 dark:bg-highlighter/15 p-3 whitespace-pre-wrap"><strong>Changes requested:</strong> {p.review_comment}</blockquote>}
          {!p.content ? (
            <p>Check the call details, attach any supporting material, then write the proposal.</p>
          ) : p.checks.blockers.length ? (
            <>
              <p>Before this can go for approval:</p>
              <ul className="grid list-disc gap-1 pl-5">{p.checks.blockers.map((b) => <li key={b.message}>{b.at ? go(b.at, b.message) : b.message}</li>)}</ul>
            </>
          ) : (
            <p>Read it through, then send it to an approver. The text is locked while they review it.</p>
          )}
          {unsaved.length > 0 && <p role="status"><strong>Save or close {unsaved.map((what, i) => <Fragment key={what}>{i > 0 && ' and '}{go(SECTION_KEYS.find((k) => SECTIONS[k] === what) ?? (what === 'Call details' ? 'client_name' : SECTION_KEYS[0]), what)}</Fragment>)} first</strong>, so nothing you typed is left out.</p>}
          {canWrite && p.content && (
            <Button disabled={!!busy || p.checks.blockers.length > 0 || unsaved.length > 0} onClick={() => act('submit', 'submit', { version: p.version })}>
              <Send aria-hidden />{busy === 'submit' ? 'Working…' : 'Submit for approval'}
            </Button>
          )}
        </>
      )}

      {p.status === 'pending_approval' && request}
      {p.status === 'pending_approval' && (canReview ? (
        <>
          <p>Approving sends this proposal to <strong>{p.client_email}</strong> straight away.</p>
          <div className={ACTIONS}>
            <Button disabled={!!busy} onClick={() => setAsking('approval')}><Send aria-hidden />Approve and send</Button>
            <Button variant="outline" disabled={!!busy} onClick={() => setAsking('changes')}><MessageSquareText aria-hidden />Request changes</Button>
          </div>
        </>
      ) : (
        <p>Waiting for an approver. It goes to {p.client_email} as soon as they approve it.</p>
      ))}
      {p.status === 'pending_approval' && password}

      {p.status === 'approved' && (
        <>
          {p.last_error && (
            <div className="grid gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
              <p className="flex items-center gap-2 font-medium text-destructive"><TriangleAlert aria-hidden className="size-4 shrink-0" />The email did not reach {p.client_name}</p>
              <p>Nothing was sent to {p.client_email}. You can send it again, or send the client the link and the password yourself. If it keeps failing, show an admin this:</p>
              <p className="text-muted-foreground">It stopped while {STEP[p.last_error.step] ?? p.last_error.step}: {p.last_error.message}</p>
            </div>
          )}
          {!p.client_asked_at && canWrite && (
            <div className={ACTIONS}>
              {button('send', 'Send again', 'send', undefined, true, RotateCw)}
              {!p.accepted_at && button('reopen', 'Reopen for editing', 'reopen', undefined, false, PencilLine)}
            </div>
          )}
          {canWrite && !p.accepted_at && !p.client_asked_at && <p className="text-muted-foreground">Reopening clears the approval and closes the client’s link.</p>}
          {accepted}
          {p.client_asked_at && revise}
          <p>Approved by {p.approved_by_name}. The client’s link already works, so you can also send it to them yourself. {clientLink}</p>
          {password}
        </>
      )}

      {p.status === 'sending' && (
        <>
          <p>
            {p.last_error
              ? `It stopped while ${STEP[p.last_error.step] ?? p.last_error.step}, and the email may already have gone out. ${p.last_error.message}`
              : 'Sending now. If this does not change within five minutes, something interrupted it.'}
          </p>
          <Button variant="outline" onClick={reload}>Check again</Button>
          {canWrite && (
            <>
              <p>Look in the Sent folder of the Koya Gmail account for an email to {p.client_email}. Is it there?</p>
              <div className={ACTIONS}>
                {button('yes', 'Yes, it was sent', 'resolve-delivery', { outcome: 'sent' })}
                {button('no', 'No, it was not sent', 'resolve-delivery', { outcome: 'not_sent' })}
              </div>
            </>
          )}
        </>
      )}

      {p.status === 'sent' && (
        <>
          {accepted}
          {p.client_asked_at && revise}
          <p>Sent to {p.client_email} on {dateTime(p.sent_at!)}, approved by {p.approved_by_name}.</p>
          {linkStatus}
          {password}
          {linkButton && <div className={ACTIONS}>{linkButton}</div>}
        </>
      )}
      <Problem>{error}</Problem>

      <Dialog open={asking === 'approval'} onOpenChange={() => setAsking(null)}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
          <DialogTitle className="text-lg">Send this to the client?</DialogTitle>
          <DialogDescription>This cannot be undone once the email leaves.</DialogDescription>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 [&>dd]:font-medium [&>dd]:wrap-anywhere [&>dt]:text-muted-foreground">
            <dt>To</dt><dd>{p.email.to}</dd><dt>Replies to</dt><dd>{p.email.replyTo}</dd><dt>Subject</dt><dd>{p.email.subject}</dd>
          </dl>
          {/* Scrolls on its own, so the recipient and the buttons are always in view together */}
          <p className="flex items-center gap-1.5 wrap-anywhere"><Paperclip aria-hidden className="size-4 shrink-0 text-muted-foreground" /><span>{p.email.attached}{p.share_password && <span className="text-muted-foreground">, locked with the client’s password</span>}</span></p>
          <pre tabIndex={0} aria-label="Email text" className="max-h-[34dvh] overflow-auto rounded-lg border bg-muted p-4 font-sans whitespace-pre-wrap wrap-anywhere">{p.email.text}</pre>
          <div className={ACTIONS}>
            {button('approve', 'Approve and send', 'approve', { version: p.version }, true, Send)}
            <Button variant="outline" disabled={!!busy} onClick={() => setAsking(null)}>Cancel</Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={asking === 'changes'} onOpenChange={() => setAsking(null)}>
        <DialogContent className="sm:max-w-xl" aria-describedby={undefined}>
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); act('changes', 'request-changes', { version: p.version, comment }); }}>
            <DialogTitle className="text-lg">Request changes</DialogTitle>
            <Field label="What needs to change?">
              <Textarea className="max-h-[40dvh] min-h-32" required rows={5} maxLength={5000} value={comment} onChange={(e) => setComment(e.target.value)} />
            </Field>
            <div className={ACTIONS}>
              <Button disabled={!!busy || !comment.trim()}>{busy === 'changes' ? 'Working…' : 'Request changes'}</Button>
              <Button type="button" variant="outline" disabled={!!busy} onClick={() => setAsking(null)}>Cancel</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}
