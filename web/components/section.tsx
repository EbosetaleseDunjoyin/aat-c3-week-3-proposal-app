'use client';
import { Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, errorText } from '@/lib/api';
import { type Proposal, type SectionKey, SECTIONS } from '@/lib/types';
import { Field } from './field';
import { Problem } from './problem';
import { Prose } from './prose';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';

const NOTE = 'border-l-4 border-highlighter pl-3 text-sm';

interface Props {
  proposal: Proposal;
  section: SectionKey;
  /** Whether Claude may be asked for a new version. Not while the whole proposal is being edited. */
  editable: boolean;
  /** The text being edited, which the page saves together with the other sections. Undefined when nobody is editing. */
  draft?: string;
  /** While that is being saved. */
  saving: boolean;
  onDraft: (text: string) => void;
  onSave: (text: string) => Promise<void>;
  onUnsaved: (what: string, unsaved: boolean) => void;
}

export function Section({ proposal: p, section, editable, draft, saving, onDraft, onSave, onUnsaved }: Props) {
  const text = p.content![section];
  const [open, setOpen] = useState(false);
  const [instruction, setInstruction] = useState('');
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const title = SECTIONS[section];
  // An instruction counts, and so does a suggestion nobody has accepted yet
  useEffect(() => onUnsaved(title, open), [onUnsaved, title, open]);

  const questions = p.checks.open_gaps.filter((g) => g.section === section);
  const figures = p.checks.unmatched_figures.filter((f) => f.section === section).map((f) => f.figure);

  function close() {
    setOpen(false);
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
      await onSave(value);
      close();
    });
  const suggest = () =>
    run(async () => {
      const { text } = await api.post<{ text: string }>(`/proposals/${p.id}/sections/${section}/regenerate`, { instruction });
      setSuggestion(text);
    });

  return (
    <section id={section} aria-labelledby={`${section}-title`} aria-busy={busy} className="grid gap-3">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-xl text-primary" id={`${section}-title`}>{title}</h2>
        {editable && !open && <Button variant="ghost" size="sm" className="shrink-0" onClick={() => setOpen(true)} aria-label={`Rewrite ${title} with Claude`}><Sparkles aria-hidden />Rewrite</Button>}
      </div>

      {draft !== undefined ? (
        <Field label={<span className="sr-only">{title} text</span>}>
          <Textarea className="leading-relaxed md:text-base" value={draft} maxLength={20_000} disabled={saving} rows={Math.max(3, draft.split('\n').length + Math.ceil(draft.length / 80))} onChange={(e) => onDraft(e.target.value)} />
        </Field>
      ) : (
        <>
          {suggestion !== null && <h3>Current version</h3>}
          <Prose text={text} />
        </>
      )}

      {open && suggestion === null && (
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); suggest(); }}>
          <Field label="What should change?" hint="Leave this blank for a better version of the same content.">
            <Input value={instruction} maxLength={2000} autoFocus onChange={(e) => setInstruction(e.target.value)} placeholder="For example: split the price into two payments" />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy}>{busy ? 'Writing…' : 'Suggest a new version'}</Button>
            <Button type="button" variant="outline" disabled={busy} onClick={close}>Cancel</Button>
          </div>
        </form>
      )}
      {suggestion !== null && (
        <div className="grid gap-3 rounded-lg border border-primary/25 bg-accent p-5" role="region" aria-label={`Suggested ${title}`}>
          <h3>Suggested version, not saved yet</h3>
          <Prose text={suggestion} />
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => save(suggestion)}>{busy ? 'Saving…' : 'Use this version'}</Button>
            <Button variant="outline" disabled={busy} onClick={close}>Keep the current one</Button>
          </div>
        </div>
      )}
      <Problem>{error}</Problem>

      {questions.map((g) => <p className={NOTE} key={g.question}>{g.question}</p>)}
      {section === 'timeline' && p.checks.unsourced_timeline && (
        <p className={NOTE}>No timeline is entered in the call details. Check that this one was agreed.</p>
      )}
      {figures.length > 0 && (
        <p className={NOTE}>
          Check {figures.join(', ')}. {figures.length > 1 ? 'These are' : 'This is'} not in the call details
          {p.checks.unchecked_files.length > 0 && `. It may come from ${p.checks.unchecked_files.join(', ')}, which cannot be checked automatically`}.
        </p>
      )}
    </section>
  );
}
