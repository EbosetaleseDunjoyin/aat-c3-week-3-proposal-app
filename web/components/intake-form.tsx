'use client';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { api, ApiError, errorText } from '@/lib/api';
import type { Intake } from '@/lib/types';
import { Field } from './field';
import { FileButton } from './file-button';
import { Panel } from './panel';
import { Problem } from './problem';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';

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

const FIELDS = LONG.flatMap((panel) => panel.fields);

interface Props {
  initial?: Partial<Intake>;
  action: string;
  disabled?: boolean;
  onEdit?: () => void;
  /** separate: the person was told that this client and call date have a proposal, and wants another. */
  onSave: (values: Record<string, string>, separate: boolean) => Promise<unknown>;
}

export function IntakeForm({ initial = {}, action, disabled, onEdit, onSave }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const existing = error instanceof ApiError ? error.existing : undefined; // null when it is someone else's
  const form = useRef<HTMLFormElement>(null);
  const [reading, setReading] = useState(false);
  const [fileError, setFileError] = useState('');
  const [result, setResult] = useState<string[]>([]);

  /** Fills only the empty boxes, so nothing a person typed is lost. */
  async function fillFrom(file: File) {
    setReading(true);
    setFileError('');
    setResult([]);
    try {
      const found = await api.upload<Partial<Record<keyof Intake, string>>>('/proposals/read-file', file);
      const labels = { filled: [] as string[], kept: [] as string[], missing: [] as string[] };
      for (const { name, label } of FIELDS) {
        const box = form.current?.elements.namedItem(name) as HTMLTextAreaElement | null;
        if (!box) return; // the person left the page
        if (!found[name]) labels.missing.push(label);
        else if (box.value.trim()) labels.kept.push(label);
        else {
          box.value = found[name];
          labels.filled.push(label);
        }
      }
      if (labels.missing.length === FIELDS.length) return setFileError(`Nothing about the client’s needs or our offer was found in ${file.name}.`);
      if (labels.filled.length) onEdit?.();
      setResult([
        labels.filled.length ? `Filled in from ${file.name}: ${labels.filled.join(', ')}. Check them before you save, above all the price and timeline.` : '',
        labels.kept.length ? `Kept what you wrote in: ${labels.kept.join(', ')}.` : '',
        labels.missing.length ? `Not in the file: ${labels.missing.join(', ')}.` : '',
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
      await onSave(values, separate);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  const short = (name: keyof Intake, label: string, props: React.ComponentProps<'input'> = {}) => (
    <Field label={label}><Input name={name} defaultValue={initial[name] ?? ''} maxLength={200} {...props} /></Field>
  );

  return (
    <form ref={form} onSubmit={(e) => { e.preventDefault(); save(); }} onInput={(e) => (e.target as HTMLInputElement).type !== 'file' && onEdit?.()}>
      <fieldset disabled={disabled || busy} className="grid min-w-0 gap-5">
        <Panel id="client" title="Client and call" description={disabled ? undefined : 'Fields marked * are needed to save. The rest can wait.'}>
          <div className="grid gap-4 sm:grid-cols-2">
            {short('client_name', 'Client name', { required: !disabled, autoComplete: 'off' })}
            {short('company_name', 'Company', { required: !disabled, autoComplete: 'off' })}
            {short('client_email', 'Client email', { type: 'email', required: !disabled, autoComplete: 'off' })}
            {short('date_of_call', 'Date of call', { type: 'date', required: !disabled })}
            {short('salesperson_name', 'Salesperson', { required: !disabled })}
          </div>
        </Panel>
        {!disabled && (
          <Panel
            id="from-file" title="Fill in from a file"
            description="Call notes, a transcript or a brief for this client. Claude reads it and fills in the empty boxes below for you to check. PDF, TXT or MD, up to 4 MB. The file itself is not kept."
          >
            <div>
              <FileButton busy={reading} onFile={fillFrom}>{reading ? 'Reading…' : 'Choose a file'}</FileButton>
              {/* Always on the page, so screen readers announce what appears in it */}
              <div role="status" className="grid gap-1 text-sm not-empty:mt-4">{result.map((line) => <p key={line}>{line}</p>)}</div>
            </div>
            <Problem>{fileError}</Problem>
          </Panel>
        )}
        {LONG.map(({ id, title, fields }) => (
          <Panel key={id} id={id} title={title}>
            {fields.map(({ name, label, hint, rows }) => (
              <Field key={name} label={label} hint={hint} hintId={`${name}-hint`}>
                <Textarea name={name} rows={rows} className={rows > 2 ? 'min-h-24' : ''} maxLength={10_000} defaultValue={initial[name] ?? ''} aria-describedby={`${name}-hint`} />
              </Field>
            ))}
          </Panel>
        ))}
        <Problem>{error ? errorText(error) : ''}</Problem>
        {existing !== undefined && (
          <div className="flex flex-wrap gap-2">
            {existing && <Button asChild variant="outline"><Link href={`/proposals/${existing}`} target="_blank">Open it in a new tab</Link></Button>}
            {/* Not a submit button: Enter would press it, as the first one in the form */}
            <Button type="button" variant="outline" disabled={reading} onClick={() => form.current!.reportValidity() && save(true)}>Save it as a separate proposal</Button>
          </div>
        )}
        {!disabled && <Button disabled={reading} className="w-full sm:w-fit sm:justify-self-end">{busy ? 'Saving…' : action}</Button>}
      </fieldset>
    </form>
  );
}
