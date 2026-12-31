'use client';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity } from '@/components/activity';
import { Attachments } from '@/components/attachments';
import { BackLink } from '@/components/back-link';
import { IntakeForm } from '@/components/intake-form';
import { LoadingProposal } from '@/components/loading';
import { useMe } from '@/components/me';
import { NextStep } from '@/components/next-step';
import { Problem } from '@/components/problem';
import { ProposalHeading } from '@/components/proposal-heading';
import { Section } from '@/components/section';
import { Sheet } from '@/components/sheet';
import { StatusBadge } from '@/components/status-badge';
import { Button } from '@/components/ui/button';
import { api, downloadPdf, errorText } from '@/lib/api';
import { type Intake, type Proposal, SECTION_KEYS, type SectionKey } from '@/lib/types';

const DETAILS = 'Call details';

export default function Workspace() {
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  const [p, setProposal] = useState<Proposal | null>(null);
  const version = useRef(0);
  const lastSave = useRef<Promise<unknown>>(Promise.resolve());
  const [view, setView] = useState<'proposal' | 'details'>('proposal');
  const [unsaved, setUnsaved] = useState<string[]>([]);
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState('');

  const markUnsaved = useCallback((what: string, is: boolean) => {
    setUnsaved((list) => (list.includes(what) === is ? list : is ? [...list, what] : list.filter((x) => x !== what)));
  }, []);
  const setP = useCallback((next: Proposal) => {
    version.current = next.version;
    setProposal(next);
  }, []);
  /** One save at a time, each with the version the last one left. Otherwise two quick saves look like two people. */
  const save = (send: (version: number) => Promise<Proposal>) => {
    const mine = lastSave.current.then(async () => setP(await send(version.current)));
    lastSave.current = mine.catch(() => {}); // the one who asked shows the error, and the next save still runs
    return mine;
  };
  const load = useCallback(async () => {
    try {
      setP(await api.get<Proposal>(`/proposals/${id}`));
    } catch (e) {
      setError(errorText(e));
    }
  }, [id, setP]);
  useEffect(() => void load(), [load]);

  if (!p) return error ? (
    <div className="mx-auto grid max-w-7xl gap-4 px-4 pt-4 sm:px-8 sm:pt-6">
      <BackLink unsaved={false} />
      <Problem>{error}</Problem>
    </div>
  ) : <LoadingProposal />;

  const editable = !p.archived_at && me.permissions.includes('proposal.write') && (p.status === 'draft' || p.status === 'changes_requested');
  const showDetails = !p.content || view === 'details';

  /** Shows the call details or the proposal, unless the person wants to stay with what is not saved. */
  function show(next: 'proposal' | 'details') {
    if (next === 'proposal' && showDetails) {
      if (unsaved.includes(DETAILS) && !confirm('Leave without saving the call details?')) return false;
      markUnsaved(DETAILS, false);
    }
    setView(next);
    return true;
  }

  function go(at: SectionKey | keyof Intake) {
    const section = SECTION_KEYS.find((k) => k === at);
    if (!show(section ? 'proposal' : 'details')) return;
    // By the next frame the view that was asked for is on the page
    requestAnimationFrame(() => {
      const place = section ? document.getElementById(section) : document.getElementsByName(at)[0];
      if (!place) return;
      place.scrollIntoView();
      // A closed section has an Edit button, unless this person may only read it. One with a suggestion has neither: they choose
      const box = section ? place.querySelector<HTMLElement>('textarea, input') : place;
      if (box) box.focus({ preventScroll: true });
      else document.getElementById(`edit-${section}`)?.click();
    });
  }

  async function write() {
    if (p!.content && !confirm('Write the whole proposal again? This replaces every section, including your edits.')) return;
    setWriting(true);
    setError('');
    try {
      setP(await api.post<Proposal>(`/proposals/${id}/generate`, { version: p!.version }));
      setView('proposal');
    } catch (e) {
      await load();
      setError(errorText(e));
    } finally {
      setWriting(false);
    }
  }

  return (
    <div className="mx-auto grid max-w-7xl gap-6 px-4 pt-4 pb-20 *:min-w-0 sm:px-8 sm:pt-6">
      <div className="grid gap-2">
        <BackLink unsaved={unsaved.length > 0} />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <h1 className="wrap-anywhere">{p.company_name}</h1>
          <StatusBadge status={p.status} />
          {p.archived_at && <StatusBadge status="archived" />}
          <div className="flex flex-wrap gap-2 sm:ml-auto">
            {p.content && (
              <Button variant="outline" onClick={() => show(showDetails ? 'proposal' : 'details')}>
                {showDetails ? 'Back to the proposal' : 'Call details'}
              </Button>
            )}
            {p.content && <Button variant="outline" onClick={() => { setError(''); downloadPdf(p).catch((e) => setError(errorText(e))); }}>Download PDF</Button>}
            {editable && (
              <Button variant={p.content ? 'outline' : 'default'} disabled={writing || unsaved.length > 0} onClick={write}>
                {writing ? 'Writing…' : p.content ? 'Write it again' : 'Write the proposal'}
              </Button>
            )}
          </div>
        </div>
      </div>
      {writing && <p className="rounded-lg border border-primary/30 bg-accent px-4 py-3 text-sm text-accent-foreground" role="status">Claude is writing the proposal. This can take a minute or two, so keep this page open.</p>}
      <Problem>{error}</Problem>

      {/* On a phone the next step and attachments come first, then the document, then the activity */}
      <div className="grid items-start gap-6 *:min-w-0 lg:grid-cols-[minmax(0,1fr)_21rem] lg:gap-8">
        {showDetails && (
          <div className="grid gap-4">
            <h2 className="text-lg">Call details</h2>
            {p.content && editable && <p className="text-sm text-muted-foreground">Changing these does not change the text already written. Rewrite the sections they affect.</p>}
            <IntakeForm
              key={p.version} initial={p} action="Save details" disabled={!editable || writing}
              onEdit={() => markUnsaved(DETAILS, true)}
              onSave={async (values, _separate, files) => {
                await save((version) => api.patch(`/proposals/${id}`, { ...values, version }));
                markUnsaved(DETAILS, false);
                setError('');
                for (const file of files) {
                  if (p.materials.some((m) => m.name === file.name && m.size_bytes === file.size)) continue;
                  await save(() => api.upload(`/proposals/${id}/materials`, file))
                    .catch((e) => setError(`The details are saved, but ${file.name} is not attached. ${errorText(e)}`));
                }
              }}
            />
          </div>
        )}
        {/* Hidden, not removed, while the call details are open: it may hold text that is not saved */}
        {p.content && (
          <Sheet hidden={showDetails}>
            <ProposalHeading {...p} />
            {SECTION_KEYS.map((key) => (
              <Section
                key={key} proposal={p} section={key} editable={editable && !writing} onUnsaved={markUnsaved}
                onSave={(text) => save((version) => api.put(`/proposals/${id}/sections/${key}`, { version, text }))}
              />
            ))}
          </Sheet>
        )}
        {/* Stays in view, so the next item to fix is one click away. The padding keeps the shadows whole, and the fade shows there is more below */}
        <aside className="grid gap-5 max-lg:contents lg:sticky lg:top-18 lg:-m-2 lg:max-h-[calc(100dvh-5rem)] lg:overflow-y-auto lg:p-2 lg:pb-6 lg:mask-b-from-[calc(100%-1.5rem)]">
          <NextStep proposal={p} unsaved={unsaved} onChange={setP} reload={load} onGo={go} />
          <Attachments proposal={p} editable={editable && !writing} onChange={setP} />
          <Activity events={p.events} />
        </aside>
      </div>
    </div>
  );
}
