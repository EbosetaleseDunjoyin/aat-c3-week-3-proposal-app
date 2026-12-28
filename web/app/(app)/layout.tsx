'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { MeContext } from '@/components/me';
import { api, ApiError, errorText, supabase } from '@/lib/api';
import type { Me } from '@/lib/types';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get<Me>('/me').then(setMe, (e) => {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setError(errorText(e));
    });
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') router.replace('/login');
    });
    return () => data.subscription.unsubscribe();
  }, [router]);

  const signOut = () => supabase.auth.signOut({ scope: 'local' });

  if (error) {
    return (
      <main className="login"><div>
        <h1>You are not in yet</h1>
        <p role="alert">{error}</p>
        <button onClick={signOut}>Sign out</button>
      </div></main>
    );
  }
  if (!me) return <p className="loading" role="status">Loading…</p>;

  return (
    <MeContext.Provider value={me}>
      <header className="bar">
        <Link href="/" className="brand">Koya proposals</Link>
        <nav>
          <Link href="/" aria-current={path === '/' ? 'page' : undefined}>Proposals</Link>
          {me.permissions.includes('user.manage') && (
            <Link href="/team" aria-current={path === '/team' ? 'page' : undefined}>Team</Link>
          )}
        </nav>
        <p className="who">{me.full_name}, {me.role}</p>
        <button className="quiet" onClick={signOut}>Sign out</button>
      </header>
      <main>{children}</main>
    </MeContext.Provider>
  );
}
