'use client';
import Link from 'next/link';
import { Panel } from '@/components/panel';
import { Bars, Figures, Report } from '@/components/report';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { day } from '@/lib/format';
import type { ProposalReport } from '@/lib/types';

const COLUMNS = { created: 'New', approved: 'Ready for client', accepted: 'Approved', changes: 'Wants changes', rejected: 'Rejected', waiting: 'No answer yet' } as const;
const KEYS = Object.keys(COLUMNS) as (keyof typeof COLUMNS)[];

const share = (part: number, of: number) => (of ? `${Math.round((part / of) * 100)}%` : '–');
/** Under a day, the hours say more. */
const time = (days: number | null) => {
  if (days === null) return '–';
  const [n, unit] = days < 1 ? [Math.max(1, Math.round(days * 24)), 'hour'] : [Math.round(days), 'day'];
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
};

export default function Reports() {
  return (
    <Report<ProposalReport> title="Reports" about="Proposals that became ready for the client in this period, by where they stand today." path="/reports/proposals">
      {(r) => (
        <>
          <Figures list={[
            { label: 'New proposals', value: r.created },
            { label: 'Ready for client', value: r.approved, note: 'Approved by Koya' },
            { label: 'Approved by clients', value: r.accepted, note: r.approved ? `${share(r.accepted, r.approved)} of those ready` : undefined },
            { label: 'Time to an answer', value: time(r.days_to_answer), note: 'On average' },
          ]} />
          {r.approved > 0 && (
            <Panel id="stands" title="What clients said">
              <Bars of={r.approved} rows={([['Approved', r.accepted], ['Wants changes', r.changes], ['Rejected', r.rejected], ['No answer yet', r.waiting]] as const).map(([name, value]) => ({ name, value, text: `${value} (${share(value, r.approved)})` }))} />
            </Panel>
          )}
          <Panel id="people" title="By person" description="Who created the proposal.">
            {r.people.length === 0 ? <p>No proposals in this period.</p> : (
              // On a phone each person is a block with the figures named one by one
              <Table className="max-md:block">
                <TableHeader className="max-md:hidden">
                  <TableRow className="[&>th]:text-right [&>th]:text-muted-foreground"><TableHead className="pl-0 text-left!">Name</TableHead>{KEYS.map((k) => <TableHead key={k}>{COLUMNS[k]}</TableHead>)}</TableRow>
                </TableHeader>
                <TableBody className="max-md:block">
                  {r.people.map((p, i) => (
                    <TableRow key={i} className="max-md:grid max-md:grid-cols-3 max-md:gap-3 max-md:py-4 max-md:hover:bg-transparent max-md:first:pt-0 max-md:[&>td]:p-0">
                      <TableCell className="pl-0 font-medium whitespace-normal max-md:col-span-full">{p.name}</TableCell>
                      {KEYS.map((k) => <TableCell key={k} className="tabular-nums md:text-right"><span className="block text-xs whitespace-normal text-muted-foreground md:hidden">{COLUMNS[k]}</span>{p[k]}</TableCell>)}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Panel>
          {r.rejections.length > 0 && (
            <Panel id="rejections" title="Why clients said no" description="Every rejection in this period, also when the proposal was revised afterwards.">
              <ul className="grid divide-y">
                {r.rejections.map((x) => (
                  <li key={x.proposal_id + x.created_at} className="grid gap-0.5 py-3 first:pt-0 last:pb-0">
                    <Link className="justify-self-start font-medium text-primary underline-offset-4 hover:underline" href={`/proposals/${x.proposal_id}`}>{x.company_name}</Link>
                    <span>{x.detail}</span>
                    <span className="text-muted-foreground">{day(x.created_at)}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </>
      )}
    </Report>
  );
}
