'use client';
import { CircleCheck, Search } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { LoadingRows } from '@/components/loading';
import { Problem } from '@/components/problem';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { api, errorText } from '@/lib/api';
import { dateTime } from '@/lib/format';
import type { ProblemRow } from '@/lib/types';

const WHAT: Record<string, string> = {
  generation: 'Claude could not answer', pdf: 'A PDF could not be made', storage: 'A file could not be stored or read', email: 'An email to a client could not be sent',
  alert: 'An email to a colleague could not be sent', record: 'A delivery could not be recorded', log: 'The activity log could not be written', 'sign-in': 'Signing in did not work',
};
const SHOWN = { open: 'Open', solved: 'Solved', all: 'All' };
type Shown = keyof typeof SHOWN;
const isIn = (p: ProblemRow, shown: Shown) => shown === 'all' || !!p.solved_at === (shown === 'solved');

export default function Problems() {
  const [rows, setRows] = useState<ProblemRow[] | null>(null);
  const [error, setError] = useState('');
  const [shown, setShown] = useState<Shown>('open');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState('');
  const load = () => api.get<ProblemRow[]>('/problems').then(setRows, (e) => setError(errorText(e)));
  useEffect(() => void load(), []);

  async function solve(p: ProblemRow) {
    setBusy(p.id);
    setError('');
    try {
      await api.post(`/problems/${p.id}/solved`, { solved: !p.solved_at });
      await load();
    } catch (e) {
      setError(errorText(e));
    }
    setBusy('');
  }

  const term = search.trim().toLowerCase();
  const found = rows?.filter((p) => [p.reference, p.message, p.note, p.user_name, p.company_name, WHAT[p.step]].join(' ').toLowerCase().includes(term));
  const list = found?.filter((p) => isIn(p, shown));

  return (
    <div className="mx-auto grid max-w-5xl gap-6 px-4 pt-6 pb-20 *:min-w-0 sm:px-8 sm:pt-10">
      <div className="grid max-w-prose gap-1">
        <h1>Problems</h1>
        <p className="text-muted-foreground">What went wrong in the app, and what colleagues reported. Mark a problem as solved when nobody has to look at it any more.</p>
      </div>
      <Problem>{error}</Problem>
      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Show" className="flex gap-2">
          {(Object.keys(SHOWN) as Shown[]).map((s) => (
            <Button key={s} variant="outline" className="rounded-full aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:text-accent-foreground" aria-pressed={shown === s} onClick={() => setShown(s)}>
              {SHOWN[s]} <span className="font-normal tabular-nums">{found?.filter((p) => isIn(p, s)).length}</span>
            </Button>
          ))}
        </div>
        <label className="relative grow">
          <span className="sr-only">Search</span>
          <Search aria-hidden className="absolute top-3 left-3 size-4 text-muted-foreground" />
          <Input type="search" className="pl-9 text-ellipsis" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Reference, person, company or message" />
        </label>
      </div>
      <Card className="py-0">
        {!rows && !error && <LoadingRows what="problems" className="p-5" />}
        {list && list.length > 0 && (
          <ul className="divide-y">
            {list.map((p) => (
              <li key={p.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-4 py-4 sm:px-5">
                <div className="grid min-w-0 basis-96 grow gap-1.5 wrap-anywhere">
                  <h2 className="text-base">{p.reference ? (WHAT[p.step] ?? 'Something unexpected went wrong') : `Reported by ${p.user_name}`}</h2>
                  {p.note && <blockquote className="rounded-lg bg-highlighter/25 px-3 py-2 whitespace-pre-wrap dark:bg-highlighter/15">{p.reference && <strong>{p.user_name} wrote: </strong>}{p.note}</blockquote>}
                  {p.message && <p>{p.message}</p>}
                  <p className="text-muted-foreground">
                    {dateTime(p.created_at)}, {p.user_name ?? 'on a client’s page'}
                    {p.company_name && <>, <Link className="font-medium text-primary underline underline-offset-4" href={`/proposals/${p.proposal_id}`}>{p.company_name}</Link></>}
                  </p>
                  {(p.reference || p.route) && <p className="font-mono text-xs text-muted-foreground">{[p.reference, p.route].filter(Boolean).join(' · ')}</p>}
                  {p.solved_at && <p className="flex items-center gap-1.5"><CircleCheck aria-hidden className="size-4 text-primary" />Solved by {p.solved_by}, {dateTime(p.solved_at)}</p>}
                </div>
                <Button variant="outline" disabled={!!busy} onClick={() => solve(p)}>{busy === p.id ? 'Working…' : p.solved_at ? 'Open it again' : 'Mark as solved'}</Button>
              </li>
            ))}
          </ul>
        )}
        {list?.length === 0 && (
          <div className="grid justify-items-center gap-3 px-6 py-16 text-center">
            <CircleCheck aria-hidden className="size-8 text-muted-foreground" />
            <p className="max-w-sm text-base text-balance">{term ? 'No problems match this.' : shown === 'open' ? 'No open problems.' : 'Nothing here yet.'}</p>
          </div>
        )}
      </Card>
    </div>
  );
}
