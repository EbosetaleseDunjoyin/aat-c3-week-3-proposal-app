'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { supabase } from '@/lib/api';

export default function Login() {
  const router = useRouter();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function signIn(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const form = new FormData(event.currentTarget);
    const { error } = await supabase.auth.signInWithPassword({
      email: String(form.get('email')),
      password: String(form.get('password')),
    });
    if (!error) return router.replace('/');
    setError(error.status === 400 ? 'That email and password do not match an account.' : 'Sign-in is not available right now. Try again in a moment.');
    setBusy(false);
  }

  return (
    <main className="login">
      <form onSubmit={signIn}>
        <p className="brand">Koya Talent</p>
        <h1>Sign in to proposals</h1>
        <label className="field"><span>Email</span><input name="email" type="email" autoComplete="username" required /></label>
        <label className="field"><span>Password</span><input name="password" type="password" autoComplete="current-password" required /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="muted">No account? An admin can add you.</p>
      </form>
    </main>
  );
}
