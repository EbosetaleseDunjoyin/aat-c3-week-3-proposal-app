'use client';
import { cn } from 'cn';
import { Bell, CircleCheck, CircleX, ClipboardCheck, LifeBuoy, type LucideIcon, MessageSquareText, PencilLine, Send, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useEffect } from 'react';
import { LoadingRows } from '@/components/loading';
import { useNotices } from '@/components/notices';
import { Card } from '@/components/ui/card';
import { dateTime } from '@/lib/format';
import type { StaffNotice } from '@/lib/types';

const KIND: Record<StaffNotice['kind'], [LucideIcon, (n: StaffNotice) => string]> = {
  submit: [ClipboardCheck, (n) => `${n.company_name} is waiting for your approval`],
  request_changes: [PencilLine, (n) => `${n.actor_name} asked you to change ${n.company_name}`],
  sent: [Send, (n) => `${n.company_name} was sent to the client`],
  accept: [CircleCheck, (n) => `The client approved ${n.company_name}`],
  ask_change: [MessageSquareText, (n) => `The client asked for a change to ${n.company_name}`],
  reject: [CircleX, (n) => `The client rejected ${n.company_name}`],
  'send failed': [TriangleAlert, (n) => `${n.company_name} could not be sent to the client`],
  problem: [TriangleAlert, (n) => `Something went wrong${n.company_name ? ` with ${n.company_name}` : ''}`],
  report: [LifeBuoy, (n) => `${n.actor_name ?? 'Someone'} reported a problem`],
};
const BAD = ['reject', 'send failed', 'problem'];

export default function Notifications() {
  const { items, unread, markSeen } = useNotices();
  useEffect(() => void (unread > 0 && markSeen()), [unread, markSeen]);

  return (
    <div className="mx-auto grid max-w-3xl gap-6 px-4 pt-6 pb-20 *:min-w-0 sm:px-8 sm:pt-10">
      <div className="grid gap-1">
        <h1>Notifications</h1>
        <p className="text-muted-foreground">What needs you, and what clients answered. Kept for 60 days.</p>
      </div>
      <Card className="py-0">
        {!items && <LoadingRows what="notifications" className="p-5" />}
        {items && items.length > 0 && (
          <ul className="divide-y">
            {items.map((n) => {
              const [Icon, say] = KIND[n.kind];
              const problem = n.kind === 'problem' || n.kind === 'report';
              return (
                <li key={n.id}>
                  <Link href={problem ? '/problems' : `/proposals/${n.proposal_id}`} className="flex gap-3.5 px-4 py-4 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset sm:px-5">
                    <span aria-hidden className={cn('grid size-9 shrink-0 place-items-center rounded-full bg-accent text-accent-foreground [&>svg]:size-[1.125rem]', BAD.includes(n.kind) && 'bg-destructive/10 text-destructive')}><Icon /></span>
                    <span className="grid min-w-0 grow gap-0.5 wrap-anywhere">
                      <span className="flex flex-wrap items-center gap-x-2"><span className="font-medium">{say(n)}</span>{n.fresh && <span className="rounded-full bg-highlighter px-2 text-xs leading-5 font-medium text-highlighter-foreground">New</span>}</span>
                      {n.detail && <span className="line-clamp-2">{n.detail}</span>}
                      <span className="text-muted-foreground">{dateTime(n.created_at)}</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        {items?.length === 0 && (
          <div className="grid justify-items-center gap-3 px-6 py-16 text-center">
            <Bell aria-hidden className="size-8 text-muted-foreground" />
            <p className="max-w-sm text-base text-balance">Nothing yet. You will see it here when a proposal needs you, or when a client answers.</p>
          </div>
        )}
      </Card>
    </div>
  );
}
