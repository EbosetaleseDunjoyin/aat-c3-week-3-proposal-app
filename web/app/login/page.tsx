'use client';
import { Eye, EyeOff } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Field } from '@/components/field';
import { PaperShader } from '@/components/paper-shader';
import { Problem } from '@/components/problem';
import { StatusBadge } from '@/components/status-badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { errorText, signIn } from '@/lib/api';

export default function Login() {
  const router = useRouter();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setShown(false); // not left on screen once it is sent
    const form = new FormData(event.currentTarget);
    try {
      await signIn(String(form.get('email')), String(form.get('password')));
      router.replace('/');
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-dvh bg-card min-[64rem]:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <form onSubmit={submit} className="mx-auto grid w-full max-w-sm content-center gap-5 px-5 py-10 sm:px-0">
        <p className="font-semibold text-primary">Koya Talent</p>
        <div className="mb-2 grid gap-1.5">
          <h1>Sign in to proposals</h1>
          <p className="text-muted-foreground">No account? An admin can add you.</p>
        </div>
        <Field label="Email"><Input name="email" type="email" autoComplete="username" required /></Field>
        <div className="relative">
          {/* A shown password is plain text to the browser, so spelling checkers are kept off it. Edge has an eye of its own. */}
          <Field label="Password">
            <Input name="password" type={shown ? 'text' : 'password'} autoComplete="current-password" required spellCheck={false} autoCapitalize="none" className="pr-11 [&::-ms-reveal]:hidden" />
          </Field>
          {/* Outside the label, or it would become part of the field's name */}
          <Button type="button" variant="ghost" size="icon" className="absolute right-0 bottom-0 text-muted-foreground" aria-label={shown ? 'Hide password' : 'Show password'} onClick={() => setShown(!shown)}>
            {shown ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
          </Button>
        </div>
        <Problem>{error}</Problem>
        <Button className="w-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</Button>
      </form>

      <div className="relative m-3 grid content-center justify-items-center gap-10 overflow-hidden rounded-2xl bg-[#084538] p-10 max-[64rem]:hidden">
        <PaperShader />
        <div aria-hidden className="relative grid w-full max-w-md -rotate-2 gap-4 rounded-md bg-card p-8 shadow-sheet">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-primary">Koya Talent</span>
            <StatusBadge status="draft" />
          </div>
          <p className="text-2xl font-semibold tracking-tight">Proposal for Lumen Health</p>
          <p className="mt-2 text-lg font-semibold text-primary">Timeline</p>
          <p>We expect this to take 8 weeks.</p>
          <p className="mt-2 text-lg font-semibold text-primary">Pricing</p>
          <p>The estimated cost for this work is <mark className="rounded-sm bg-highlighter px-1 text-highlighter-foreground">[To be confirmed: pricing]</mark>.</p>
          <p className="border-l-4 border-highlighter pl-3 text-sm">What price should this proposal quote?</p>
        </div>
        <p className="relative max-w-md text-lg text-balance text-white">
          Your call notes become a proposal. Anything you have not agreed yet is marked, never guessed.
        </p>
      </div>
    </main>
  );
}
