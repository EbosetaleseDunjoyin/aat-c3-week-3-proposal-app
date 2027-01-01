'use client';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import type { StaffNotice } from '@/lib/types';

const EVERY_MS = 60_000;

const NoticesContext = createContext<{ items: StaffNotice[] | null; unread: number; markSeen: () => void }>({ items: null, unread: 0, markSeen: () => {} });
export const useNotices = () => useContext(NoticesContext);

/** Looks for news once a minute while someone is looking at the app. */
export function NoticesProvider({ ready, children }: { ready: boolean; children: React.ReactNode }) {
  const [items, setItems] = useState<StaffNotice[] | null>(null);
  const [seen, setSeen] = useState('');

  useEffect(() => {
    if (!ready) return; // the page itself asks first
    // Not worth a message when it fails: the next look is a minute away
    const look = () => void (document.visibilityState === 'visible' && api.get<{ items: StaffNotice[] }>('/notices').then((n) => setItems(n.items), () => {}));
    look();
    const timer = setInterval(look, EVERY_MS);
    document.addEventListener('visibilitychange', look);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, [ready]);

  const unread = items?.filter((n) => n.fresh && n.created_at > seen).length ?? 0;
  const markSeen = useCallback(() => {
    const newest = items?.[0]?.created_at;
    if (!newest) return;
    setSeen(newest);
    api.post('/notices/seen', { until: newest }).catch(() => {}); // then they count as new next time, which is no harm
  }, [items]);

  return <NoticesContext.Provider value={{ items, unread, markSeen }}>{children}</NoticesContext.Provider>;
}
