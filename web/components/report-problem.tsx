'use client';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { api, errorText } from '@/lib/api';
import { Field } from './field';
import { Alert, AlertDescription } from './ui/alert';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog';
import { Textarea } from './ui/textarea';

/** Tells the admins what went wrong. With a reference, it is added to the error that gave it. */
export function ReportProblem({ open, onClose, reference }: { open: boolean; onClose: () => void; reference?: string }) {
  const page = usePathname();
  const [note, setNote] = useState('');
  const [state, setState] = useState<'' | 'sending' | 'sent'>('');
  const [error, setError] = useState('');

  async function send(event: React.FormEvent) {
    event.preventDefault();
    event.stopPropagation(); // it can be opened from inside another form, which must not be sent too
    setState('sending');
    setError('');
    try {
      await api.post('/problems', { note, reference, page });
      setNote('');
      setState('sent');
    } catch (e) {
      setError(errorText(e));
      setState('');
    }
  }
  function close() {
    onClose();
    setState('');
    setError('');
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-md" onInput={(e) => e.stopPropagation()}>
        <DialogTitle className="text-lg">{state === 'sent' ? 'Thank you' : 'Report a problem'}</DialogTitle>
        <DialogDescription role={state === 'sent' ? 'status' : undefined}>
          {state === 'sent' ? 'The admins can see your report now.' : `The admins get this with your name, the page you are on${reference ? ` and error ${reference}` : ''}.`}
        </DialogDescription>
        {state === 'sent' ? <Button className="justify-self-start" onClick={close}>Close</Button> : (
          <form className="grid gap-4" onSubmit={send}>
            <Field label="What were you doing, and what happened?">
              <Textarea value={note} onChange={(e) => setNote(e.target.value)} required rows={4} maxLength={2000} className="max-h-[40dvh] min-h-28" />
            </Field>
            {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
            <div className="flex flex-wrap gap-2">
              <Button disabled={state === 'sending' || !note.trim()}>{state === 'sending' ? 'Sending…' : 'Send the report'}</Button>
              <Button type="button" variant="outline" onClick={close}>Cancel</Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
