'use client';
import { Save, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { api, ApiError, errorText } from '@/lib/api';
import type { Intake } from '@/lib/types';
import { Field } from './field';
import { FileButton } from './file-button';
import { Panel } from './panel';
import { Problem } from './problem';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';

/** What a file can fill here. The salesperson is not one of them: that is whoever fills in the form. */
const CLIENT: { name: keyof Intake; label: string; type?: string }[] = [
  { name: 'client_name', label: 'Client name' },
  { name: 'company_name', label: 'Company' },
  { name: 'client_email', label: 'Client email', type: 'email' },
  { name: 'date_of_call', label: 'Date of call', type: 'date' },
];
const LONG: { id: string; title: string; fields: { name: keyof Intake; label: string; hint: string; rows: number }[] }[] = [
  {
    id: 'needs', title: 'What they told you',
    fields: [
      { name: 'client_needs_summary', label: 'What the client needs', hint: 'The problem they want solved, in their words where you can.', rows: 4 },
      { name: 'project_scope', label: 'Project scope', hint: 'What they want built or delivered.', rows: 4 },
      { name: 'goals_and_objectives', label: 'Goals', hint: 'The outcomes they are after, such as less manual work or faster hiring.', rows: 3 },
    ],
  },
  {
    id: 'offer', title: 'What you will offer',
    fields: [
      { name: 'recommended_services', label: 'Recommended services or deliverables', hint: 'What we propose to provide.', rows: 3 },
      { name: 'proposed_timeline', label: 'Timeline', hint: 'Duration, phases or a delivery window. Leave blank if it is not agreed.', rows: 2 },
      { name: 'estimated_pricing', label: 'Pricing', hint: 'A price, a range or notes. Leave blank if it is not agreed. The draft will ask, not guess.', rows: 2 },
    ],
  },
];

const FIELDS = [...CLIENT, ...LONG.flatMap((panel) => panel.fields)];

/** What typed notes are called once they are attached. */
export const NOTES = 'Call notes.txt';

/** Capitals, spaces and an added "Ltd" do not make it another client. */
function sameName(one: string, other: string) {
  const [a, b] = [one, other].map((name) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''));
  return a.includes(b) || b.includes(a);
}

interface Props {
  initial?: Partial<Intake>;
  action: string;
  /** Whether it can also be saved without having the proposal written. */
  optional?: boolean;
  /** Whether notes can be typed in here. A saved proposal takes them under its supporting material. */
  takesNotes?: boolean;
  disabled?: boolean;
  onEdit?: () => void;
  /**
   * separate: the person was told that this client and call date have a proposal, and wants another.
   * files: what the boxes were filled in from, and the typed notes, to attach once the rest is saved.
   * write: the person also wants the proposal written.
   */
  onSave: (values: Record<string, string>, separate: boolean, files: File[], write: boolean) => Promise<unknown>;
}

export function IntakeForm({ initial = {}, action, optional, takesNotes, disabled, onEdit, onSave }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const existing = error instanceof ApiError ? error.existing : undefined; // null when it is someone else's
  const form = useRef<HTMLFormElement>(null);
  const write = useRef(true); // which button was pressed, also for the question about a separate proposal
  const [reading, setReading] = useState(false);
  const [fileError, setFileError] = useState('');
  const [result, setResult] = useState<string[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [notes, setNotes] = useState('');
  const outcome = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (result.length || fileError) outcome.current?.scrollIntoView({ block: 'nearest' }); // or it appears behind the save buttons
  }, [result, fileError]);
  const notesFile = () => new File([notes], NOTES, { type: 'text/plain' });

  /** Fills only the empty boxes, so nothing a person typed is lost. What is about another client is only used to start again. */
  async function fillFrom(file: File, typed = false) {
    const source = typed ? 'your notes' : file.name;
    setReading(true);
    setFileError('');
    setResult([]);
    try {
      const found = await api.upload<Partial<Record<keyof Intake, string>>>('/proposals/read-file', file);
      const box = (name: string) => form.current?.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement | null;
      if (!box('client_name')) return; // the person left the page
      if (!FIELDS.some(({ name }) => found[name])) return setFileError(`Nothing about the client, their needs or our offer was found in ${source}.`);
      // The company says whose it is. Without one, the person does
      const who = (['company_name', 'client_name'] as const).find((name) => found[name] && box(name)!.value.trim());
      const other = !!who && !sameName(found[who]!, box(who)!.value);
      if (other) {
        const about = `${typed ? 'Your notes are' : `${file.name} is`} about ${found[who]}, but this form is for ${box(who)!.value.trim()}.`;
        const replaced = typed ? 'Everything else in the form is replaced.' : `Everything in the form is replaced${notes.trim() ? ', and your notes are removed' : ''}.`;
        if (!confirm(`${about}\n\nStart again with ${typed ? 'them' : 'this file'}? ${replaced}`)) {
          return setFileError(typed ? `${about} Nothing was filled in. Clear the notes if they do not belong here, because they are attached when you save.` : `${file.name} was not used, because it is about ${found[who]}.`);
        }
        for (const { name } of FIELDS) box(name)!.value = '';
      }
      const labels = { filled: [] as string[], kept: [] as string[], missing: [] as string[] };
      for (const { name, label } of FIELDS) {
        if (!found[name]) labels.missing.push(label);
        else if (box(name)!.value.trim()) labels.kept.push(label);
        else {
          box(name)!.value = found[name];
          labels.filled.push(label);
        }
      }
      onEdit?.();
      if (other && !typed) setNotes('');
      setFiles((list) => {
        const kept = other ? [] : list;
        return typed ? kept : [...kept.filter((f) => f.name !== file.name), file];
      });
      setResult([
        labels.filled.length ? `Filled in from ${source}: ${labels.filled.join(', ')}. Check them before you save, above all the client email, price and timeline.` : '',
        labels.kept.length ? `Kept what you wrote in: ${labels.kept.join(', ')}.` : '',
        labels.missing.length ? `Not in ${typed ? 'your notes' : 'the file'}: ${labels.missing.join(', ')}.` : '',
      ].filter(Boolean));
    } catch (e) {
      setFileError(errorText(e));
    } finally {
      setReading(false);
    }
  }

  async function save(separate = false) {
    const values = Object.fromEntries(new FormData(form.current!)) as Record<string, string>;
    setBusy(true);
    setError(null);
    try {
      await onSave(values, separate, notes.trim() ? [notesFile(), ...files] : files, write.current);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  const short = (name: keyof Intake, label: string, props: React.ComponentProps<'input'> = {}) => (
    <Field key={name} label={label}><Input name={name} defaultValue={initial[name] ?? ''} maxLength={200} {...props} /></Field>
  );

  return (
    <form ref={form} onSubmit={(e) => { e.preventDefault(); write.current = (e.nativeEvent as SubmitEvent).submitter?.id !== 'only-save'; save(); }} onInput={(e) => (e.target as HTMLInputElement).type !== 'file' && onEdit?.()}>
      <fieldset disabled={disabled || busy} className="grid min-w-0 gap-5">
        {!disabled && (
          <Panel
            id="from-file" title={takesNotes ? 'Fill in from notes or a file' : 'Fill in from a file'}
            description={takesNotes
              ? 'Claude reads what you give it and fills in the empty boxes below for you to check. What it does not say stays blank for you to type. Your notes and files are attached to the proposal when you save.'
              : 'Call notes, a transcript or a brief for this client. Claude reads it and fills in the empty boxes below for you to check. What it does not say stays blank for you to type. The file is attached to the proposal when you save. PDF, TXT or MD, up to 4 MB.'}
          >
            {takesNotes && (
              <div className="grid justify-items-start gap-3">
                <Field label="Your notes" hint="Type or paste what was said on the call. Plain text, in any order." hintId="notes-hint">
                  <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} className="max-h-80 min-h-32" rows={5} maxLength={200_000} aria-describedby="notes-hint" />
                </Field>
                <Button type="button" variant="outline" disabled={reading || !notes.trim()} className="max-sm:w-full" onClick={() => fillFrom(notesFile(), true)}>
                  <Sparkles aria-hidden />Fill in from these notes
                </Button>
              </div>
            )}
            <div>
              <FileButton busy={reading} onFile={fillFrom}>{reading ? 'Reading…' : 'Choose a file'}</FileButton>
              {takesNotes && <p className="mt-2 text-sm text-muted-foreground">A transcript or a brief, for example. PDF, TXT or MD, up to 4 MB.</p>}
              <div ref={outcome} className="scroll-mb-6 *:not-empty:mt-4">
                {/* Always on the page, so screen readers announce what appears in it */}
                <div role="status" className="grid gap-1 text-sm">
                  {result.map((line) => <p key={line}>{line}</p>)}
                  {files.length > 0 && <p>Attached when you save: {files.map((f) => f.name).join(', ')}</p>}
                </div>
                <Problem>{fileError}</Problem>
              </div>
            </div>
          </Panel>
        )}
        <Panel id="client" title="Client and call" description={disabled ? undefined : 'Fields marked * are needed to save. The rest can wait.'}>
          <div className="grid gap-4 sm:grid-cols-2">
            {CLIENT.map(({ name, label, type }) => short(name, label, { type, required: !disabled, autoComplete: 'off' }))}
            {short('salesperson_name', 'Salesperson', { required: !disabled })}
          </div>
        </Panel>
        {LONG.map(({ id, title, fields }) => (
          <Panel key={id} id={id} title={title}>
            {fields.map(({ name, label, hint, rows }) => (
              <Field key={name} label={label} hint={hint} hintId={`${name}-hint`}>
                <Textarea name={name} rows={rows} className={rows > 2 ? 'min-h-24' : ''} maxLength={10_000} defaultValue={initial[name] ?? ''} aria-describedby={`${name}-hint`} />
              </Field>
            ))}
          </Panel>
        ))}
        {!disabled && (
          // Stays in view, with what went wrong, wherever they are in the form
          <div className="sticky bottom-3 z-10 grid gap-3 rounded-xl bg-card p-3 shadow-sheet ring-1 ring-foreground/10">
            <Problem>{error ? errorText(error) : ''}</Problem>
            {existing !== undefined && (
              <div className="flex flex-wrap gap-2">
                {existing && <Button asChild variant="outline"><Link href={`/proposals/${existing}`} target="_blank">Open it in a new tab</Link></Button>}
                {/* Not a submit button: Enter would press it, as the first one in the form */}
                <Button type="button" variant="outline" disabled={reading} onClick={() => form.current!.reportValidity() && save(true)}>Save it as a separate proposal</Button>
              </div>
            )}
            {/* The main one is first on the page, because Enter presses the first. On a computer it is shown last */}
            <div className="flex flex-wrap gap-2 sm:flex-row-reverse">
              <Button disabled={reading} className="max-sm:w-full"><Save aria-hidden />{busy ? 'Saving…' : action}</Button>
              {optional && <Button id="only-save" variant="outline" disabled={reading} className="max-sm:w-full">Save without writing</Button>}
            </div>
          </div>
        )}
      </fieldset>
    </form>
  );
}
