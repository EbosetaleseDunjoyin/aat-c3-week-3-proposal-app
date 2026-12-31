'use client';
import { useState } from 'react';
import { api, download, errorText } from '@/lib/api';
import type { Proposal } from '@/lib/types';
import { Field } from './field';
import { FileButton } from './file-button';
import { Panel } from './panel';
import { Problem } from './problem';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';

const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

export function Attachments({ proposal: p, editable, onChange }: { proposal: Proposal; editable: boolean; onChange: (p: Proposal) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pasting, setPasting] = useState(false);

  async function run(work: () => Promise<Proposal>) {
    setBusy(true);
    setError('');
    try {
      onChange(await work());
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  function open({ id, name }: Proposal['materials'][number]) {
    setError('');
    // Pasted text has a name but no file type
    download(`/proposals/${p.id}/materials/${id}`, /\.(pdf|txt|md)$/i.test(name) ? name : `${name}.txt`).catch((e) => setError(errorText(e)));
  }

  async function paste(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { name, text } = Object.fromEntries(new FormData(event.currentTarget));
    if (await run(() => api.post(`/proposals/${p.id}/materials`, { name: name || undefined, text }))) setPasting(false);
  }

  return (
    <Panel
      id="files" title="Supporting material" className="max-lg:-order-1"
      description={editable ? 'Call notes, a brief or an earlier proposal for Claude to draw on. PDF, TXT or MD, up to 4 MB each.' : p.materials.length === 0 && 'None attached.'}
    >
      {p.materials.length > 0 && (
        <ul className="grid divide-y">
          {p.materials.map((m) => {
            const used = p.materials_used.find((u) => u.name === m.name);
            return (
              <li key={m.id} className="flex items-start justify-between gap-2 py-2 first:pt-0 last:pb-0">
                <div>
                  <Button variant="link" className="h-auto justify-start p-0 text-left wrap-anywhere whitespace-normal" aria-label={`Download ${m.name}`} onClick={() => open(m)}>{m.name}</Button>{' '}
                  <span className="text-muted-foreground">{size(m.size_bytes)}</span>
                  {used && <p className="text-muted-foreground">{used.how}</p>}
                </div>
                {editable && (
                  <Button variant="ghost" size="sm" className="-mr-2" disabled={busy} aria-label={`Remove ${m.name}`} onClick={() => run(() => api.delete(`/proposals/${p.id}/materials/${m.id}`))}>Remove</Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {editable && !pasting && (
        <div className="flex flex-wrap gap-2">
          <FileButton busy={busy} onFile={(file) => run(() => api.upload(`/proposals/${p.id}/materials`, file))}>{busy ? 'Adding…' : 'Attach a file'}</FileButton>
          <Button variant="outline" disabled={busy} onClick={() => setPasting(true)}>Paste text</Button>
        </div>
      )}
      {pasting && (
        <form onSubmit={paste} className="grid gap-4">
          <Field label="Name"><Input name="name" maxLength={200} placeholder="Call notes" autoFocus /></Field>
          <Field label="Text"><Textarea name="text" className="max-h-80 min-h-32" required rows={6} maxLength={200_000} /></Field>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy}>{busy ? 'Adding…' : 'Add text'}</Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setPasting(false)}>Cancel</Button>
          </div>
        </form>
      )}
      <Problem>{error}</Problem>
    </Panel>
  );
}
