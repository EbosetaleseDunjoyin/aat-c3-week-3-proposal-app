'use client';
import { cn } from 'cn';
import { Bell, ChartColumn, FileText, LifeBuoy, LogOut, type LucideIcon, Menu, Sparkles, TriangleAlert, UserRound, Users, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Dialog as Drawer } from 'radix-ui';
import { useState } from 'react';
import { signOut } from '@/lib/api';
import type { Me } from '@/lib/types';
import { useNotices } from './notices';
import { ReportProblem } from './report-problem';
import { ThemePicker } from './theme-picker';
import { DialogOverlay } from './ui/dialog';
import { Skeleton } from './ui/skeleton';

/** Dark green in both themes, so what is in it always uses the dark colours. */
const GREEN = 'dark bg-[#084538] text-foreground dark:bg-[#0c2a23]';
const ITEM = 'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-foreground/85 outline-none hover:bg-white/10 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/60 aria-[current]:bg-white/15 aria-[current]:text-foreground [&>svg]:size-[1.125rem] [&>svg]:shrink-0';

const Count = ({ n, className }: { n: number; className?: string }) => (
  <span className={cn('grid h-5 min-w-5 place-items-center rounded-full bg-highlighter px-1.5 text-xs font-semibold text-highlighter-foreground tabular-nums', className)}>
    {n > 99 ? '99+' : n}<span className="sr-only"> new</span>
  </span>
);

const Brand = () => <Link href="/" className="rounded-md px-1 font-semibold whitespace-nowrap outline-none focus-visible:ring-3 focus-visible:ring-ring/60">Koya proposals</Link>;

/** The menu: always there on a laptop, and behind a button on anything smaller. */
export function AppNav({ me }: { me: Me | null }) {
  const path = usePathname();
  const { unread } = useNotices();
  const [open, setOpen] = useState(false);
  const [reporting, setReporting] = useState(false);

  const item = (href: string, label: string, Icon: LucideIcon, here = path === href, count = 0) => (
    <li>
      <Link href={href} aria-current={here ? 'page' : undefined} className={ITEM} onClick={() => setOpen(false)}>
        <Icon aria-hidden /><span className="grow">{label}</span>{count > 0 && <Count n={count} />}
      </Link>
    </li>
  );

  const menu = me ? (
    <>
      <nav aria-label="Main" className="grid gap-5">
        <ul className="grid gap-1">
          {item('/', 'Proposals', FileText, path === '/' || path.startsWith('/proposals'))}
          {item('/notifications', 'Notifications', Bell, undefined, unread)}
        </ul>
        {me.permissions.includes('report.view') && (
          <div className="grid gap-1">
            <h2 className="px-3 text-xs text-muted-foreground">Admin</h2>
            <ul className="grid gap-1">
              {item('/reports', 'Reports', ChartColumn)}
              {item('/usage', 'Claude usage', Sparkles)}
              {item('/problems', 'Problems', TriangleAlert)}
              {item('/team', 'Team', Users)}
            </ul>
          </div>
        )}
      </nav>
      <div className="mt-auto grid gap-1 border-t border-white/15 pt-4">
        <button type="button" className={ITEM} onClick={() => { setOpen(false); setReporting(true); }}><LifeBuoy aria-hidden />Report a problem</button>
        <ThemePicker />
        <Link href="/account" aria-current={path === '/account' ? 'page' : undefined} className={ITEM} onClick={() => setOpen(false)}>
          <UserRound aria-hidden />
          <span className="grid min-w-0 leading-tight"><span className="truncate">{me.full_name}</span><span className="text-xs font-normal text-muted-foreground capitalize">{me.role}</span></span>
          <span className="sr-only"> Your account</span>
        </Link>
        <button type="button" className={ITEM} onClick={signOut}><LogOut aria-hidden />Sign out</button>
      </div>
    </>
  ) : <div className="grid gap-3 px-3 pt-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-6 bg-white/10" />)}</div>;

  return (
    <>
      <aside className={cn('fixed inset-y-0 left-0 z-40 flex w-60 flex-col gap-4 overflow-y-auto p-3 pb-4 max-lg:hidden', GREEN)}>
        <div className="flex h-12 items-center px-2 text-lg"><Brand /></div>
        {menu}
      </aside>

      <header className={cn('sticky top-0 z-40 flex h-14 items-center gap-1 px-2 sm:px-6 lg:hidden', GREEN)}>
        <Drawer.Root open={open} onOpenChange={setOpen}>
          <Drawer.Trigger aria-label="Menu" disabled={!me} className={cn(ITEM, 'w-auto')}><Menu aria-hidden /></Drawer.Trigger>
          <Drawer.Portal>
            {/* Fades a little longer than the menu takes to leave. A tap on the menu button in between would open and close it at once */}
            <DialogOverlay className="duration-200" />
            <Drawer.Content
              aria-describedby={undefined}
              className={cn('fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col gap-4 overflow-y-auto p-3 pb-4 shadow-sheet outline-none duration-150 data-open:animate-in data-open:slide-in-from-left data-closed:animate-out data-closed:slide-out-to-left', GREEN)}
            >
              <div className="flex h-10 items-center justify-between pl-3">
                <Drawer.Title>Menu</Drawer.Title>
                <Drawer.Close aria-label="Close the menu" className={cn(ITEM, 'w-auto')}><X aria-hidden /></Drawer.Close>
              </div>
              {menu}
            </Drawer.Content>
          </Drawer.Portal>
        </Drawer.Root>
        <Brand />
        {me && (
          <Link href="/notifications" aria-current={path === '/notifications' ? 'page' : undefined} className={cn(ITEM, 'relative ml-auto w-auto')}>
            <Bell aria-hidden /><span className="sr-only">Notifications</span>{unread > 0 && <Count n={unread} className="absolute -top-0.5 -right-0.5" />}
          </Link>
        )}
      </header>
      <ReportProblem open={reporting} onClose={() => setReporting(false)} />
    </>
  );
}
