'use client';
import { useState } from 'react';
import { Field } from '@/components/field';
import { useMe } from '@/components/me';
import { Panel } from '@/components/panel';
import { Problem } from '@/components/problem';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { changePassword, errorText } from '@/lib/api';

export default function Account() {
  const me = useMe();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  async function change(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const { current, password, again } = Object.fromEntries(new FormData(form)) as Record<string, string>;
    setDone(false);
    if (password !== again) return setError('The two new passwords are not the same.');
    setBusy(true);
    setError('');
    try {
      await changePassword(current, password);
      form.reset();
      setDone(true);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto grid max-w-xl gap-6 px-4 pt-6 pb-20 *:min-w-0 sm:px-8 sm:pt-10">
      <div className="grid gap-1">
        <h1>Your account</h1>
        <p className="wrap-anywhere text-muted-foreground">{me.full_name}, {me.email}</p>
      </div>
      <Panel id="password" title="Change password" description="Choose one that only you know. This signs you out everywhere else.">
        <form className="grid gap-4" onSubmit={change}>
          {/* Tells a password manager whose password this is */}
          <input type="email" autoComplete="username" value={me.email} readOnly hidden />
          <Field label="Current password"><Input name="current" type="password" required autoComplete="current-password" /></Field>
          <Field label="New password"><Input name="password" type="password" required minLength={10} maxLength={72} autoComplete="new-password" placeholder="At least 10 characters" /></Field>
          <Field label="New password again"><Input name="again" type="password" required maxLength={72} autoComplete="new-password" /></Field>
          <Problem>{error}</Problem>
          <div role="status" className="empty:hidden">
            {done && <p className="rounded-lg border border-primary/30 bg-accent px-3 py-2.5 text-sm text-accent-foreground">Your password is changed.</p>}
          </div>
          <Button className="sm:w-fit" disabled={busy}>{busy ? 'Changing…' : 'Change password'}</Button>
        </form>
      </Panel>
    </div>
  );
}
