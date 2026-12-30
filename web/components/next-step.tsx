'use client';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { api, errorText } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { type Proposal, STATUS } from '@/lib/types';
import { useMe } from './me';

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
}

/** What has to happen next, and the buttons for it. The API makes the same checks. */
export function NextStep({ proposal: p, unsaved, onChange, reload }: Props) {
  const me = useMe();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [comment, setComment] = useState('');
  const approval = useRef<HTMLDialogElement>(null);
  const changes = useRef<HTMLDialogElement>(null);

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
      approval.current?.close();
      changes.current?.close();
      setBusy('');
    }
  }
  const button = (name: string, label: string, path: string, body?: object, primary = false) => (
    <button className={primary ? 'primary' : ''} disabled={!!busy} onClick={() => act(name, path, body)}>
      {busy === name ? 'Working…' : label}
    </button>
  );

  return (
    <section className="next" aria-labelledby="next-title">
      <h2 id="next-title">{p.status === 'sent' ? 'Delivered' : 'Next step'}</h2>

      {p.status !== 'sent' && p.same_client.length > 0 && (
        <div role="note">
          <p><strong>This client has other proposals.</strong> Check with their owners before this one goes out.</p>
          <ul>
            {p.same_client.map((s) => {
              const what = `${s.company_name}, by ${s.owner_name}`;
              return (
                <li key={s.id ?? s.owner_name + s.updated_at}>
                  {s.id ? <Link href={`/proposals/${s.id}`}>{what}</Link> : what} ({STATUS[s.status].toLowerCase()}, {dateTime(s.updated_at)})
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {(p.status === 'draft' || p.status === 'changes_requested') && (
        <>
          {p.review_comment && <blockquote><strong>Changes requested:</strong> {p.review_comment}</blockquote>}
          {!p.content ? (
            <p>Check the call details, attach any supporting material, then write the proposal.</p>
          ) : p.checks.blockers.length ? (
            <>
              <p>Before this can go for approval:</p>
              <ul>{p.checks.blockers.map((b) => <li key={b}>{b}</li>)}</ul>
            </>
          ) : (
            <p>Read it through, then send it to an approver. The text is locked while they review it.</p>
          )}
          {unsaved.length > 0 && <p role="status"><strong>Save or close {unsaved.join(' and ')} first</strong>, so nothing you typed is left out.</p>}
          {canWrite && p.content && (
            <button className="primary" disabled={!!busy || p.checks.blockers.length > 0 || unsaved.length > 0} onClick={() => act('submit', 'submit', { version: p.version })}>
              {busy === 'submit' ? 'Working…' : 'Submit for approval'}
            </button>
          )}
        </>
      )}

      {p.status === 'pending_approval' && (canReview ? (
        <>
          <p>Approving sends this proposal to <strong>{p.client_email}</strong> straight away.</p>
          <div className="actions">
            <button className="primary" disabled={!!busy} onClick={() => approval.current?.showModal()}>Approve and send</button>
            <button disabled={!!busy} onClick={() => changes.current?.showModal()}>Request changes</button>
          </div>
        </>
      ) : (
        <p>Waiting for an approver. It goes to {p.client_email} as soon as they approve it.</p>
      ))}

      {p.status === 'approved' && (
        <>
          <p>Approved by {p.approved_by_name}, but not sent.</p>
          {p.last_error && (
            <p className="error">It stopped while {STEP[p.last_error.step] ?? p.last_error.step}: {p.last_error.message}</p>
          )}
          {canWrite && (
            <div className="actions">
              {button('send', 'Send again', 'send', undefined, true)}
              {button('reopen', 'Reopen for editing', 'reopen')}
            </div>
          )}
          {canWrite && <p className="muted">Reopening clears the approval.</p>}
        </>
      )}

      {p.status === 'sending' && (
        <>
          <p>
            {p.last_error
              ? `It stopped while ${STEP[p.last_error.step] ?? p.last_error.step}, and the email may already have gone out. ${p.last_error.message}`
              : 'Sending now. If this does not change within five minutes, something interrupted it.'}
          </p>
          <button className="quiet" onClick={reload}>Check again</button>
          {canWrite && (
            <>
              <p>Look in the Sent folder of the Koya Gmail account for an email to {p.client_email}. Is it there?</p>
              <div className="actions">
                {button('yes', 'Yes, it was sent', 'resolve-delivery', { outcome: 'sent' })}
                {button('no', 'No, it was not sent', 'resolve-delivery', { outcome: 'not_sent' })}
              </div>
            </>
          )}
        </>
      )}

      {p.status === 'sent' && (
        <p>
          Sent to {p.client_email} on {dateTime(p.sent_at!)}, approved by {p.approved_by_name}.{' '}
          <a href={`/p/${p.share_token}`} target="_blank" rel="noreferrer">See what the client sees</a>
        </p>
      )}
      {error && <p className="error" role="alert">{error}</p>}

      <dialog ref={approval} aria-labelledby="approve-title">
        <h2 id="approve-title">Send this to the client?</h2>
        <p>This cannot be undone once the email leaves.</p>
        <dl><dt>To</dt><dd>{p.email.to}</dd><dt>Subject</dt><dd>{p.email.subject}</dd></dl>
        {/* Scrolls on its own, so the recipient and the buttons are always in view together */}
        <pre tabIndex={0} aria-label="Email text">{p.email.text}</pre>
        <div className="actions">
          {button('approve', 'Approve and send', 'approve', { version: p.version }, true)}
          <button disabled={!!busy} onClick={() => approval.current?.close()}>Cancel</button>
        </div>
      </dialog>
      <dialog ref={changes} aria-labelledby="changes-title">
        <form onSubmit={(e) => { e.preventDefault(); act('changes', 'request-changes', { version: p.version, comment }); }}>
          <h2 id="changes-title">Request changes</h2>
          <label className="field">
            <span>What needs to change?</span>
            <textarea required rows={5} maxLength={5000} value={comment} onChange={(e) => setComment(e.target.value)} />
          </label>
          <div className="actions">
            <button className="primary" disabled={!!busy || !comment.trim()}>{busy === 'changes' ? 'Working…' : 'Request changes'}</button>
            <button type="button" disabled={!!busy} onClick={() => changes.current?.close()}>Cancel</button>
          </div>
        </form>
      </dialog>
    </section>
  );
}
