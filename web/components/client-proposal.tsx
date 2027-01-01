'use client';
import { Check, Download, PencilLine, Send, X } from 'lucide-react';
import { useState } from 'react';
import { clientLink, errorText } from '@/lib/api';
import { day } from '@/lib/format';
import { type ClientView, SECTION_KEYS, SECTIONS } from '@/lib/types';
import { Field } from './field';
import { Notice } from './notice';
import { Panel } from './panel';
import { Problem } from './problem';
import { ProposalHeading } from './proposal-heading';
import { Prose } from './prose';
import { Sheet } from './sheet';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';

const focus = (el: HTMLElement | null) => el?.focus({ preventScroll: true });

/** What a client sees. Without an initial proposal, the link needs its password first. */
export function ClientProposal({ token, initial }: { token: string; initial: ClientView | null }) {
  const [p, setProposal] = useState(initial);
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [asking, setAsking] = useState<'change' | 'reject' | null>(null);
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const link = clientLink(token, password);

  async function run(what: string, work: () => Promise<unknown>) {
    setBusy(what);
    setError('');
    try {
      await work();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy('');
    }
  }

  if (!p) return (
    <Notice title="Open your proposal">
      <p>Enter the password we sent you separately. If you do not have it yet, reply to the email with this link and we will help.</p>
      <form className="grid w-full gap-4" onSubmit={(e) => { e.preventDefault(); run('open', async () => setProposal(await link.open())); }}>
        <Field label="Password">
          <Input value={password} onChange={(e) => setPassword(e.target.value)} required maxLength={50} autoComplete="off" autoCapitalize="characters" spellCheck={false} />
        </Field>
        <Problem>{error}</Problem>
        <Button disabled={!!busy}>{busy ? 'Opening…' : 'Open the proposal'}</Button>
      </form>
    </Notice>
  );

  const asked = p.client_asked_at && <>You {p.client_rejected ? 'rejected this proposal' : 'asked for a change'} on {day(p.client_asked_at)}{p.client_request ? ':' : '.'}</>;
  const quote = p.client_request && <blockquote className="border-l-4 border-primary/40 pl-3 whitespace-pre-wrap wrap-anywhere">{p.client_request}</blockquote>;

  const { content } = p;
  if (!content) return (
    <Notice title="An updated version is on its way">
      <p>{asked}</p>
      {quote}
      <p>{p.salesperson_name} is working on it. We will email you when it is ready. This link and your password stay the same.</p>
    </Notice>
  );

  const answer = { name, edition: p.edition };
  return (
    // After the password, whoever listens to the page is taken to the proposal, not left where the form was
    <main ref={initial ? undefined : focus} tabIndex={-1} className="mx-auto grid max-w-4xl gap-6 pb-12 outline-none sm:px-6 sm:pt-10">
      <Sheet>
        <ProposalHeading {...p} />
        {SECTION_KEYS.map((key) => (
          <section key={key} className="grid gap-3">
            <h2 className="text-xl text-primary">{SECTIONS[key]}</h2>
            <Prose text={content[key]} />
          </section>
        ))}
      </Sheet>
      <div role="status" className="empty:hidden max-sm:mx-4 *:rounded-lg *:border *:border-primary/30 *:bg-accent *:px-5 *:py-4 *:text-accent-foreground">
        {p.accepted_at && <p><strong>Approved by {p.accepted_by} on {day(p.accepted_at)}.</strong> Thank you. {p.salesperson_name} will be in touch about what happens next.</p>}
        {p.client_asked_at && (
          <div className="grid gap-3">
            <p><strong>{asked}</strong></p>
            {quote}
            <p>{p.client_rejected ? 'Thank you for telling us. If you change your mind, reply to the email you got this with.' : 'We will email you when the updated version is ready. You can approve it then.'}</p>
          </div>
        )}
      </div>
      {p.can_answer && (
        <Panel id="answer" title="What do you think of this proposal?" description="Approve it to tell us to go ahead, ask for a change to get an updated version, or reject it. You can answer once for each version." className="max-sm:mx-4">
          {/* Enter in the name does nothing, because approving cannot be undone */}
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (asking) run('ask', async () => setProposal(asking === 'reject' ? await link.reject({ ...answer, reason: words }) : await link.requestChange({ ...answer, request: words }))); }}>
            <Field label="Your name"><Input value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} autoComplete="name" /></Field>
            {asking && (
              <Field
                key={asking} label={asking === 'reject' ? 'Why not? (optional)' : 'What should change?'}
                hint={asking === 'reject' ? 'It helps us to know, but you can leave this blank.' : 'Put everything in here. You cannot approve this version after you send it.'}
              >
                <Textarea value={words} onChange={(e) => setWords(e.target.value)} required={asking === 'change'} autoFocus maxLength={5000} className="max-h-[50dvh] min-h-32" />
              </Field>
            )}
            {asking ? (
              <div className="flex flex-wrap gap-2">
                {asking === 'reject'
                  ? <Button key="reject" variant="destructive" disabled={!!busy || !name.trim()}><X aria-hidden />{busy === 'ask' ? 'Sending…' : 'Reject this proposal'}</Button>
                  : <Button disabled={!!busy || !name.trim() || !words.trim()}><Send aria-hidden />{busy === 'ask' ? 'Sending…' : 'Send the request'}</Button>}
                <Button type="button" variant="outline" disabled={!!busy} onClick={() => setAsking(null)}>Cancel</Button>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button type="button" disabled={!!busy || !name.trim()} onClick={() => run('approve', async () => setProposal(await link.approve(answer)))}><Check aria-hidden />{busy === 'approve' ? 'Approving…' : 'Approve this proposal'}</Button>
                <Button type="button" variant="outline" disabled={!!busy} onClick={() => setAsking('change')}><PencilLine aria-hidden />Ask for a change</Button>
                <Button type="button" variant="outline" disabled={!!busy} onClick={() => setAsking('reject')}><X aria-hidden />Reject</Button>
              </div>
            )}
          </form>
        </Panel>
      )}
      <Problem>{error}</Problem>
      <Button variant={p.can_answer ? 'outline' : 'default'} className="justify-self-center" disabled={!!busy} onClick={() => run('pdf', () => link.pdf(p.company_name))}>
        <Download aria-hidden />{busy === 'pdf' ? 'Preparing the PDF…' : 'Download as PDF'}
      </Button>
    </main>
  );
}
