'use client';
import { useEffect, useState } from 'react';
import { api, errorText } from '@/lib/api';
import { type Proposal, type SectionKey, SECTIONS } from '@/lib/types';
import { Prose } from './prose';

interface Props {
  proposal: Proposal;
  section: SectionKey;
  editable: boolean;
  onChange: (p: Proposal) => void;
  onUnsaved: (what: string, unsaved: boolean) => void;
}

export function Section({ proposal: p, section, editable, onChange, onUnsaved }: Props) {
  const text = p.content![section];
  const [mode, setMode] = useState<'read' | 'edit' | 'rewrite'>('read');
  const [draft, setDraft] = useState('');
  const [instruction, setInstruction] = useState('');
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const title = SECTIONS[section];
  // Anything open counts: typed text, an instruction, or a suggestion nobody has accepted yet
  const open = mode !== 'read';
  useEffect(() => onUnsaved(title, open), [onUnsaved, title, open]);

  const questions = p.checks.open_gaps.filter((g) => g.section === section);
  const figures = p.checks.unmatched_figures.filter((f) => f.section === section).map((f) => f.figure);

  function close() {
    setMode('read');
    setSuggestion(null);
    setInstruction('');
    setError('');
  }

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const save = (value: string) =>
    run(async () => {
      onChange(await api.put<Proposal>(`/proposals/${p.id}/sections/${section}`, { version: p.version, text: value }));
      close();
    });
  const suggest = () =>
    run(async () => {
      const { text } = await api.post<{ text: string }>(`/proposals/${p.id}/sections/${section}/regenerate`, { instruction });
      setSuggestion(text);
    });

  return (
    <section aria-labelledby={`${section}-title`} aria-busy={busy}>
      <div className="section-head">
        <h2 id={`${section}-title`}>{title}</h2>
        {editable && mode === 'read' && (
          <div className="section-tools">
            <button className="quiet" onClick={() => { setDraft(text); setMode('edit'); }} aria-label={`Edit ${title}`}>Edit</button>
            <button className="quiet" onClick={() => setMode('rewrite')} aria-label={`Rewrite ${title} with Claude`}>Rewrite</button>
          </div>
        )}
      </div>

      {mode === 'edit' ? (
        <div className="editor">
          <label className="field">
            <span className="hidden">{title} text</span>
            <textarea value={draft} rows={Math.max(5, draft.split('\n').length + Math.ceil(draft.length / 80))} autoFocus onChange={(e) => setDraft(e.target.value)} />
            <small>Start a line with “- ” to make a list item.</small>
          </label>
          <div className="actions">
            <button className="primary" disabled={busy || !draft.trim()} onClick={() => save(draft)}>{busy ? 'Saving…' : 'Save section'}</button>
            <button disabled={busy} onClick={close}>Cancel</button>
          </div>
        </div>
      ) : (
        <>
          {suggestion !== null && <h3>Current version</h3>}
          <Prose text={text} />
        </>
      )}

      {mode === 'rewrite' && suggestion === null && (
        <form className="editor" onSubmit={(e) => { e.preventDefault(); suggest(); }}>
          <label className="field">
            <span>What should change?</span>
            <input value={instruction} maxLength={2000} autoFocus onChange={(e) => setInstruction(e.target.value)} placeholder="For example: split the price into two payments" />
            <small>Leave this blank for a better version of the same content.</small>
          </label>
          <div className="actions">
            <button className="primary" disabled={busy}>{busy ? 'Writing…' : 'Suggest a new version'}</button>
            <button type="button" disabled={busy} onClick={close}>Cancel</button>
          </div>
        </form>
      )}
      {suggestion !== null && (
        <div className="suggestion" role="region" aria-label={`Suggested ${title}`}>
          <h3>Suggested version, not saved yet</h3>
          <Prose text={suggestion} />
          <div className="actions">
            <button className="primary" disabled={busy} onClick={() => save(suggestion)}>{busy ? 'Saving…' : 'Use this version'}</button>
            <button disabled={busy} onClick={close}>Keep the current one</button>
          </div>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}

      {questions.map((g) => <p className="margin-note" key={g.question}>{g.question}</p>)}
      {section === 'timeline' && p.checks.unsourced_timeline && (
        <p className="margin-note">No timeline is entered in the call details. Check that this one was agreed.</p>
      )}
      {figures.length > 0 && (
        <p className="margin-note">
          Check {figures.join(', ')}. {figures.length > 1 ? 'These are' : 'This is'} not in the call details
          {p.checks.unchecked_files.length > 0 && `. It may come from ${p.checks.unchecked_files.join(', ')}, which cannot be checked automatically`}.
        </p>
      )}
    </section>
  );
}
