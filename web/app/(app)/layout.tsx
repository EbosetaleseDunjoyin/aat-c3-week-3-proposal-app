'use client';
import { LogOut, UserRound } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { MeContext } from '@/components/me';
import { LoadingPage, LoadingProposal } from '@/components/loading';
import { Notice } from '@/components/notice';
import { ThemePicker } from '@/components/theme-picker';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { api, ApiError, askAhead, errorText, onSignedOut, signOut } from '@/lib/api';
import type { Me } from '@/lib/types';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState('');
  const isProposal = path.startsWith('/proposals/') && path !== '/proposals/new';

  useEffect(() => {
    api.get<Me>('/me').then(setMe, (e) => {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setError(errorText(e));
    });
    // Only on arrival: after that, pages open at once and ask for themselves
    if (path === '/' || isProposal) askAhead(isProposal ? path : '/proposals');
    return onSignedOut(() => router.replace('/login'));
  }, [router]);

  // A file let go anywhere but on a file area would be opened by the browser, over this page or in a new tab
  useEffect(() => {
    const stop = (e: DragEvent) => {
      const area = e.target instanceof Element && e.target.matches('input[type=file]:enabled');
      if (!area && e.dataTransfer?.types.includes('Files')) e.preventDefault();
    };
    window.addEventListener('dragover', stop);
    window.addEventListener('drop', stop);
    return () => {
      window.removeEventListener('dragover', stop);
      window.removeEventListener('drop', stop);
    };
  }, []);

  if (error) {
    return (
      <Notice title="You are not in yet">
        <p role="alert">{error}</p>
        <Button variant="outline" onClick={signOut}>Sign out</Button>
      </Notice>
    );
  }
  const Loading = isProposal ? LoadingProposal : LoadingPage;

  const tab = (href: string, label: string, here: boolean) => (
    <Link
      href={href} aria-current={here ? 'page' : undefined}
      className="rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none aria-[current]:bg-accent aria-[current]:text-accent-foreground"
    >
      {label}
    </Link>
  );

  return (
    <MeContext.Provider value={me}>
      <header className="sticky top-0 z-40 border-b bg-card">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-4 sm:gap-4 sm:px-8">
          <Link href="/" className="mr-1 font-semibold whitespace-nowrap text-primary sm:mr-4">Koya<span className="max-sm:hidden"> proposals</span></Link>
          <nav className="mr-auto flex gap-1">
            {tab('/', 'Proposals', path === '/' || path.startsWith('/proposals'))}
            {me?.permissions.includes('user.manage') && tab('/team', 'Team', path === '/team')}
          </nav>
          {me ? (
            <>
              <Link
                href="/account" aria-current={path === '/account' ? 'page' : undefined}
                className="rounded-lg px-3 py-1.5 text-right text-sm leading-tight hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none aria-[current]:bg-accent max-sm:p-2.5"
              >
                <UserRound aria-hidden className="size-4 sm:hidden" />
                <span className="block font-medium max-sm:hidden">{me.full_name}</span>
                <span className="text-muted-foreground capitalize max-sm:hidden">{me.role}</span>
                <span className="sr-only"> Your account</span>
              </Link>
              <ThemePicker />
              <Button variant="ghost" className="px-3" onClick={signOut}>
                <LogOut aria-hidden /><span className="max-sm:sr-only">Sign out</span>
              </Button>
            </>
          ) : <Skeleton className="h-8 w-24 sm:w-56" />}
        </div>
      </header>
      <main>{me ? children : <Loading />}</main>
    </MeContext.Provider>
  );
}
