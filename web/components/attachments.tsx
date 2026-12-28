'use client';
import { useState } from 'react';
import { api, errorText } from '@/lib/api';
import type { Proposal } from '@/lib/types';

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

  async function upload(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    if (file.size > 4 * 1024 * 1024) setError(`${file.name} is too large. Files can be up to 4 MB.`);
    else await run(() => api.post(`/proposals/${p.id}/materials`, form));
    input.value = '';
  }

  async function paste(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { name, text } = Object.fromEntries(new FormData(event.currentTarget));
    if (await run(() => api.post(`/proposals/${p.id}/materials`, { name: name || undefined, text }))) setPasting(false);
  }

  return (
    <section aria-labelledby="files-title">
      <h2 id="files-title">Supporting material</h2>
      {p.materials.length === 0 && <p className="muted">{editable ? 'Add call notes, a brief or an earlier proposal for Claude to draw on.' : 'None attached.'}</p>}
      <ul className="files">
        {p.materials.map((m) => {
          const used = p.materials_used.find((u) => u.name === m.name);
          return (
            <li key={m.id}>
              <div>
                <strong>{m.name}</strong> <span className="muted">{size(m.size_bytes)}</span>
                {used && <p className="muted">{used.how}</p>}
              </div>
              {editable && (
                <button className="quiet" disabled={busy} aria-label={`Remove ${m.name}`} onClick={() => run(() => api.delete(`/proposals/${p.id}/materials/${m.id}`))}>Remove</button>
              )}
            </li>
          );
        })}
      </ul>
      {editable && !pasting && (
        <div className="actions">
          <label className="button file">
            {busy ? 'Adding…' : 'Attach a file'}
            <input type="file" accept=".pdf,.txt,.md" disabled={busy} onChange={(e) => upload(e.target)} />
          </label>
          <button disabled={busy} onClick={() => setPasting(true)}>Paste text</button>
        </div>
      )}
      {editable && <p className="muted">PDF, TXT or MD, up to 4 MB each.</p>}
      {pasting && (
        <form onSubmit={paste}>
          <label className="field"><span>Name</span><input name="name" maxLength={200} placeholder="Call notes" autoFocus /></label>
          <label className="field"><span>Text</span><textarea name="text" required rows={6} maxLength={200_000} /></label>
          <div className="actions">
            <button className="primary" disabled={busy}>{busy ? 'Adding…' : 'Add text'}</button>
            <button type="button" disabled={busy} onClick={() => setPasting(false)}>Cancel</button>
          </div>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
