'use client';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Activity } from '@/components/activity';
import { Attachments } from '@/components/attachments';
import { IntakeForm } from '@/components/intake-form';
import { useMe } from '@/components/me';
import { NextStep } from '@/components/next-step';
import { ProposalHeading } from '@/components/proposal-heading';
import { Section } from '@/components/section';
import { api, errorText } from '@/lib/api';
import { type Proposal, SECTION_KEYS, STATUS } from '@/lib/types';

const DETAILS = 'Call details';

export default function Workspace() {
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  const [p, setP] = useState<Proposal | null>(null);
  const [view, setView] = useState<'proposal' | 'details'>('proposal');
  const [unsaved, setUnsaved] = useState<string[]>([]);
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState('');

  const markUnsaved = useCallback((what: string, is: boolean) => {
    setUnsaved((list) => (list.includes(what) === is ? list : is ? [...list, what] : list.filter((x) => x !== what)));
  }, []);
  const load = useCallback(async () => {
    try {
      setP(await api.get<Proposal>(`/proposals/${id}`));
    } catch (e) {
      setError(errorText(e));
    }
  }, [id]);
  useEffect(() => void load(), [load]);

  if (!p) return <div className="page">{error ? <p className="error" role="alert">{error}</p> : <p className="muted" role="status">Loading proposal…</p>}</div>;

  const editable = me.permissions.includes('proposal.write') && (p.status === 'draft' || p.status === 'changes_requested');
  const showDetails = !p.content || view === 'details';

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

  async function downloadPdf() {
    setError('');
    try {
      const url = URL.createObjectURL(await api.file(`/proposals/${id}/pdf`));
      Object.assign(document.createElement('a'), { href: url, download: `${p!.company_name} proposal.pdf` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <div className="workspace">
      <div className="workspace-head">
        <h1>{p.company_name}</h1>
        <span className={`status ${p.status}`}>{STATUS[p.status]}</span>
        <div className="actions">
          {p.content && (
            <button onClick={() => {
              if (unsaved.includes(DETAILS) && !confirm('Leave without saving the call details?')) return;
              markUnsaved(DETAILS, false);
              setView(showDetails ? 'proposal' : 'details');
            }}>
              {showDetails ? 'Back to the proposal' : 'Call details'}
            </button>
          )}
          {p.content && <button onClick={downloadPdf}>Download PDF</button>}
          {editable && (
            <button className={p.content ? '' : 'primary'} disabled={writing || unsaved.length > 0} onClick={write}>
              {writing ? 'Writing…' : p.content ? 'Write it again' : 'Write the proposal'}
            </button>
          )}
        </div>
      </div>
      {writing && <p className="working" role="status">Claude is writing the proposal. This can take a minute or two, so keep this page open.</p>}
      {error && <p className="error" role="alert">{error}</p>}

      <div className="columns">
        {showDetails && (
          <div className="details">
            <h2>Call details</h2>
            {p.content && editable && <p className="muted">Changing these does not change the text already written. Rewrite the sections they affect.</p>}
            <IntakeForm
              key={p.version} initial={p} action="Save details" disabled={!editable || writing}
              onEdit={() => markUnsaved(DETAILS, true)}
              onSave={async (values) => {
                setP(await api.patch<Proposal>(`/proposals/${id}`, { ...values, version: p.version }));
                markUnsaved(DETAILS, false);
                setError('');
              }}
            />
          </div>
        )}
        {/* Hidden, not removed, while the call details are open: it may hold text that is not saved */}
        {p.content && (
          <article className="document" hidden={showDetails}>
            <ProposalHeading {...p} />
            {SECTION_KEYS.map((key) => (
              <Section key={key} proposal={p} section={key} editable={editable && !writing} onChange={setP} onUnsaved={markUnsaved} />
            ))}
          </article>
        )}
        <aside>
          <NextStep proposal={p} unsaved={unsaved} onChange={setP} reload={load} />
          <Attachments proposal={p} editable={editable && !writing} onChange={setP} />
          <Activity events={p.events} />
        </aside>
      </div>
    </div>
  );
}
