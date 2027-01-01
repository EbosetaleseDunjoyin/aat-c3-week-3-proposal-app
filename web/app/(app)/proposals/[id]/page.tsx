'use client';
import { ClipboardList, Download, FileText, Pencil, Sparkles } from 'lucide-react';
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
import { type Content, type Intake, type Proposal, SECTION_KEYS, type SectionKey, stageOf } from '@/lib/types';

const DETAILS = 'Call details';
const TEXT = 'Proposal text';

export default function Workspace() {
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  const [p, setProposal] = useState<Proposal | null>(null);
  const version = useRef(0);
  const lastSave = useRef<Promise<unknown>>(Promise.resolve());
  const [view, setView] = useState<'proposal' | 'details'>('proposal');
  const [opened, setUnsaved] = useState<string[]>([]);
  /** What was typed while editing the proposal. Null when nobody is, and only the sections that were touched. */
  const [edits, setEdits] = useState<Partial<Content> | null>(null);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState('');
  const unsaved = edits ? [...opened, TEXT] : opened;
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
  // Saving a new proposal leads here to have it written
  useEffect(() => {
    if (!p || location.hash !== '#write') return;
    history.replaceState(null, '', location.pathname); // so that reloading the page does not write it again
    if (!p.content) write();
  });

  if (!p) return error ? (
    <div className="mx-auto grid max-w-7xl gap-4 px-4 pt-4 sm:px-8 sm:pt-6">
      <BackLink unsaved={false} />
      <Problem>{error}</Problem>
    </div>
  ) : <LoadingProposal />;

  const editable = !p.archived_at && me.permissions.includes('proposal.write') && (p.status === 'draft' || p.status === 'changes_requested');
  const showDetails = !p.content || view === 'details';
  const rewriting = opened.some((what) => what !== DETAILS);

  /** Shows the call details or the proposal, unless the person wants to stay with what is not saved. */
  function show(next: 'proposal' | 'details') {
    if (next === 'proposal' && showDetails) {
      if (unsaved.includes(DETAILS) && !confirm('Leave without saving the call details?')) return false;
      markUnsaved(DETAILS, false);
    }
    setView(next);
    return true;
  }

  /** To a section or a call detail, ready to type in if this person may. */
  function go(at: SectionKey | keyof Intake) {
    const section = SECTION_KEYS.find((k) => k === at);
    if (!show(section ? 'proposal' : 'details')) return;
    // With a rewrite open there is a choice to make first, so then it only goes there
    if (section && editable && !writing && !rewriting) setEdits((typed) => typed ?? {});
    // By the next frame what was asked for is on the page
    requestAnimationFrame(() => {
      const place = section ? document.getElementById(section) : document.getElementsByName(at)[0];
      if (!place) return;
      place.scrollIntoView();
      (section ? place.querySelector<HTMLElement>('textarea, input') : place)?.focus({ preventScroll: true });
    });
  }

  const changed = Object.entries(edits ?? {}).filter(([key, text]) => text.trim() !== p.content![key as SectionKey].trim());
  const blank = changed.some(([, text]) => !text.trim());

  async function saveEdits() {
    setSaving(true);
    setEditError('');
    try {
      if (changed.length) await save((version) => api.put(`/proposals/${id}/sections`, { version, content: Object.fromEntries(changed) }));
      setEdits(null);
    } catch (e) {
      setEditError(errorText(e));
    } finally {
      setSaving(false);
    }
  }
  function cancelEdits() {
    if (changed.length && !confirm('Leave without saving your changes to the proposal?')) return;
    setEdits(null);
    setEditError('');
  }

  async function write(question = 'Write the whole proposal again? This replaces every section, including your edits.') {
    if (p!.content && !confirm(question)) return;
    setWriting(true);
    setError('');
    try {
      setP(await api.post<Proposal>(`/proposals/${id}/generate`, { version: version.current }));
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
          <StatusBadge status={stageOf(p)} />
          {p.archived_at && <StatusBadge status="archived" />}
          <div className="flex flex-wrap gap-2 sm:ml-auto">
            {p.content && (
              <Button variant="outline" onClick={() => show(showDetails ? 'proposal' : 'details')}>
                {showDetails ? <><FileText aria-hidden />Back to the proposal</> : <><ClipboardList aria-hidden />Call details</>}
              </Button>
            )}
            {p.content && <Button variant="outline" onClick={() => { setError(''); downloadPdf(p).catch((e) => setError(errorText(e))); }}><Download aria-hidden />Download PDF</Button>}
            {editable && p.content && <Button variant="outline" disabled={writing || unsaved.length > 0} onClick={() => go(SECTION_KEYS[0])}><Pencil aria-hidden />Edit</Button>}
            {editable && (
              <Button variant={p.content ? 'outline' : 'default'} disabled={writing || unsaved.length > 0} onClick={() => write()}>
                <Sparkles aria-hidden />{writing ? 'Writing…' : p.content ? 'Write it again' : 'Write the proposal'}
              </Button>
            )}
          </div>
        </div>
      </div>
      {writing && <p className="rounded-lg border border-primary/30 bg-accent px-4 py-3 text-sm text-accent-foreground" role="status">Claude is writing the proposal. This usually takes well under a minute, so keep this page open.</p>}
      <Problem>{error}</Problem>

      {/* On a phone the next step and attachments come first, then the document, then the activity */}
      <div className="grid items-start gap-6 *:min-w-0 lg:grid-cols-[minmax(0,1fr)_21rem] lg:gap-8">
        {showDetails && (
          <div className="grid gap-4">
            <h2 className="text-lg">Call details</h2>
            {p.content && editable && <p className="text-sm text-muted-foreground">When you save these, you can have the proposal written again with them, or keep the text and change it yourself.</p>}
            <IntakeForm
              key={p.version} initial={p} action={p.content ? 'Save details' : 'Save and write the proposal'} optional={!p.content} disabled={!editable || writing}
              onEdit={() => markUnsaved(DETAILS, true)}
              onSave={async (values, _separate, files, wanted) => {
                await save((version) => api.patch(`/proposals/${id}`, { ...values, version }));
                markUnsaved(DETAILS, false);
                setError('');
                let whole = true;
                for (const file of files) {
                  if (p.materials.some((m) => m.name === file.name && m.size_bytes === file.size)) continue;
                  await save(() => api.upload(`/proposals/${id}/materials`, file))
                    .catch((e) => { whole = false; setError(`The details are saved, but ${file.name} is not attached. ${errorText(e)}`); });
                }
                // Not awaited, because the details are saved. Never over text that is still being edited, or without a file that was meant to be read
                if (wanted && whole && !edits && !rewriting) write('The details are saved. Write the whole proposal again with them? This replaces every section, including your edits.');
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
                key={key} proposal={p} section={key} editable={editable && !writing && !edits} onUnsaved={markUnsaved}
                draft={edits ? (edits[key] ?? p.content![key]) : undefined} saving={saving} onDraft={(text) => setEdits((typed) => ({ ...typed, [key]: text }))}
                onSave={(text) => save((version) => api.put(`/proposals/${id}/sections`, { version, content: { [key]: text } }))}
              />
            ))}
            {edits && (
              <div className="sticky bottom-0 grid gap-3 border-t bg-card py-4">
                <Problem>{editError}</Problem>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <div className="flex gap-2">
                    <Button disabled={saving || blank} onClick={saveEdits}>{saving ? 'Saving…' : 'Save proposal'}</Button>
                    <Button variant="outline" disabled={saving} onClick={cancelEdits}>Cancel</Button>
                  </div>
                  <p role="status" className="text-sm text-muted-foreground">{blank ? 'A section is empty. Write something in it to save.' : 'Start a line with “- ” to make a list item.'}</p>
                </div>
              </div>
            )}
          </Sheet>
        )}
        {/* Stays in view, so the next item to fix is one click away. The padding keeps the shadows whole, and the fade shows there is more below */}
        <aside className="grid gap-5 max-lg:contents lg:sticky lg:top-4 lg:-m-2 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto lg:p-2 lg:pb-6 lg:mask-b-from-[calc(100%-1.5rem)]">
          <NextStep proposal={p} unsaved={unsaved} onChange={setP} reload={load} onGo={go} />
          <Attachments proposal={p} editable={editable && !writing} onChange={setP} />
          <Activity events={p.events} />
        </aside>
      </div>
    </div>
  );
}
