'use client';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { AppNav } from '@/components/app-nav';
import { LoadingPage, LoadingProposal } from '@/components/loading';
import { MeContext } from '@/components/me';
import { Notice } from '@/components/notice';
import { NoticesProvider } from '@/components/notices';
import { Button } from '@/components/ui/button';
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
  return (
    <MeContext.Provider value={me}>
      <NoticesProvider ready={!!me}>
        <AppNav me={me} />
        <main className="lg:pl-60">{me ? children : <Loading />}</main>
      </NoticesProvider>
    </MeContext.Provider>
  );
}
