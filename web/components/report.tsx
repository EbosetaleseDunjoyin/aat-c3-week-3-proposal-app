'use client';
import { useEffect, useState } from 'react';
import { api, errorText } from '@/lib/api';
import { LoadingRows } from './loading';
import { Problem } from './problem';
import { Card } from './ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';

const PERIODS = { days90: 'Last 90 days', month: 'This month', before: 'Last month', year: 'This year', all: 'All time' };
type Period = keyof typeof PERIODS;

/** Whole days, in the reader's own time zone. */
function query(period: Period) {
  const now = new Date();
  const [y, m] = [now.getFullYear(), now.getMonth()];
  const [from, to] = {
    days90: [new Date(y, m, now.getDate() - 89)], month: [new Date(y, m, 1)], before: [new Date(y, m - 1, 1), new Date(y, m, 1)], year: [new Date(y, 0, 1)], all: [],
  }[period] as (Date | undefined)[];
  return `?${new URLSearchParams({ ...(from && { from: from.toISOString() }), ...(to && { to: to.toISOString() }) })}`;
}

interface Props<T> {
  title: string;
  about: string;
  path: string;
  children: (data: T) => React.ReactNode;
}

/** A page with figures about a period that the reader picks. */
export function Report<T>({ title, about, path, children }: Props<T>) {
  const [period, setPeriod] = useState<Period>('days90');
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true; // a slow answer about another period must not replace this one's
    setData(null);
    setError('');
    api.get<T>(path + query(period)).then((d) => current && setData(d), (e) => current && setError(errorText(e)));
    return () => { current = false; };
  }, [path, period]);

  return (
    <div className="mx-auto grid max-w-5xl gap-6 px-4 pt-6 pb-20 *:min-w-0 sm:px-8 sm:pt-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="grid max-w-prose gap-1">
          <h1>{title}</h1>
          <p className="text-muted-foreground">{about}</p>
        </div>
        <Select value={period} onValueChange={(next: Period) => setPeriod(next)}>
          <SelectTrigger aria-label="Period" className="w-40"><SelectValue /></SelectTrigger>
          <SelectContent position="popper" align="end">{Object.entries(PERIODS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <Problem>{error}</Problem>
      {data ? children(data) : !error && <Card><LoadingRows what="the figures" className="px-5" /></Card>}
    </div>
  );
}

/** The figures to take away from the page. */
export function Figures({ list }: { list: { label: string; value: string | number; note?: string }[] }) {
  return (
    <Card className="py-0">
      {/* The gaps let the border colour through, which draws the lines between the cells */}
      <dl className="grid grid-cols-2 gap-px bg-border md:grid-cols-4">
        {list.map(({ label, value, note }) => (
          <div key={label} className="flex flex-col gap-1 bg-card px-4 py-4 sm:px-5">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-2xl font-semibold tracking-tight sm:text-3xl">{value}</dd>
            {note && <dd className="text-muted-foreground">{note}</dd>}
          </div>
        ))}
      </dl>
    </Card>
  );
}

/** Amounts next to each other, each with its value in words. The bars only repeat that, so nobody has to read them. */
export function Bars({ rows, of }: { rows: { name: string; value: number; text: string }[]; of?: number }) {
  const whole = of ?? Math.max(...rows.map((r) => r.value));
  return (
    <ul className="grid gap-4">
      {rows.map((r, i) => (
        <li key={i} className="grid gap-1.5">
          <span className="flex flex-wrap justify-between gap-x-4"><span className="font-medium">{r.name}</span><span className="tabular-nums">{r.text}</span></span>
          <span aria-hidden className="h-2 overflow-hidden rounded-full bg-primary/15"><span className="block h-full rounded-full bg-primary" style={{ width: `${whole ? (r.value / whole) * 100 : 0}%` }} /></span>
        </li>
      ))}
    </ul>
  );
}
