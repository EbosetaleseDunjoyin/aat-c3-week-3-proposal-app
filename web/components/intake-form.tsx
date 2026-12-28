'use client';
import { useState } from 'react';
import { errorText } from '@/lib/api';
import type { Intake } from '@/lib/types';

const LONG: { name: keyof Intake; label: string; hint: string; rows?: number }[] = [
  { name: 'client_needs_summary', label: 'What the client needs', hint: 'The problem they want solved, in their words where you can.', rows: 4 },
  { name: 'project_scope', label: 'Project scope', hint: 'What they want built or delivered.', rows: 4 },
  { name: 'goals_and_objectives', label: 'Goals', hint: 'The outcomes they are after, such as less manual work or faster hiring.', rows: 3 },
  { name: 'recommended_services', label: 'Recommended services or deliverables', hint: 'What we propose to provide.', rows: 3 },
  { name: 'proposed_timeline', label: 'Timeline', hint: 'Duration, phases or a delivery window. Leave blank if it is not agreed.', rows: 2 },
  { name: 'estimated_pricing', label: 'Pricing', hint: 'A price, a range or notes. Leave blank if it is not agreed. The draft will ask, not guess.', rows: 2 },
];

interface Props {
  initial?: Partial<Intake>;
  action: string;
  disabled?: boolean;
  onEdit?: () => void;
  onSave: (values: Record<string, string>) => Promise<unknown>;
}

export function IntakeForm({ initial = {}, action, disabled, onEdit, onSave }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await onSave(Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const short = (name: keyof Intake, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="field">
      <span>{label}</span>
      <input name={name} defaultValue={initial[name] ?? ''} maxLength={200} {...props} />
    </label>
  );

  return (
    <form onSubmit={save} onInput={onEdit} className="intake">
      <fieldset disabled={disabled || busy}>
        <div className="pair">
          {short('client_name', 'Client contact', { required: true, autoComplete: 'off' })}
          {short('company_name', 'Company', { required: true, autoComplete: 'off' })}
          {short('client_email', 'Client email', { type: 'email', autoComplete: 'off' })}
          {short('date_of_call', 'Date of call', { type: 'date' })}
          {short('salesperson_name', 'Salesperson', { required: true })}
        </div>
        {LONG.map(({ name, label, hint, rows }) => (
          <label className="field" key={name}>
            <span>{label}</span>
            <small id={`${name}-hint`}>{hint}</small>
            <textarea name={name} rows={rows} maxLength={10_000} defaultValue={initial[name] ?? ''} aria-describedby={`${name}-hint`} />
          </label>
        ))}
        {error && <p className="error" role="alert">{error}</p>}
        {!disabled && <button className="primary">{busy ? 'Saving…' : action}</button>}
      </fieldset>
    </form>
  );
}
