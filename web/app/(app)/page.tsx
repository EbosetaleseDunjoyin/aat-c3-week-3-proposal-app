'use client';
import { cn } from 'cn';
import { Archive, ArchiveRestore, ClipboardCheck, Download, Eye, FileText, ListFilter, Pencil, PencilLine, Plus, Search, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Field } from '@/components/field';
import { LoadingRows } from '@/components/loading';
import { useMe } from '@/components/me';
import { Problem } from '@/components/problem';
import { RowAction, RowMenu } from '@/components/row-menu';
import { SearchSelect } from '@/components/search-select';
import { DOT, StatusBadge } from '@/components/status-badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, downloadPdf, errorText } from '@/lib/api';
import { dateTime, day, fieldDay } from '@/lib/format';
import { type ProposalRow, type Stage, stageOf, STATUS } from '@/lib/types';

const STAGES = Object.keys(STATUS) as Stage[];
const PER_PAGE = 10;
const EVERYTHING = { status: '' as Stage | '', search: '', client: '', owner: '', from: '', to: '' };

/** What an empty stage says when nothing else narrows the list. */
const EMPTY: Partial<Record<Stage | '', string>> = {
  '': 'Every proposal is archived.', pending_approval: 'Nothing is waiting for approval.', client_changes: 'No client is waiting for a change.', rejected: 'No client has rejected a proposal.', archived: 'Nothing is archived.',
};

/** These wait for one of us. */
const WAITS: (Stage | '')[] = ['pending_approval', 'changes_requested', 'client_changes'];
const ICON = { View: Eye, Edit: Pencil, Revise: PencilLine, Review: ClipboardCheck };
/** Archived ones are only listed under Archived. */
const isIn = (r: ProposalRow, stage: Stage | '') => (r.archived_at ? stage === 'archived' : !stage || stageOf(r) === stage);
/** The same company typed with other capitals or a stray space is one client. */
const clientOf = (r: ProposalRow) => r.company_name.trim().toLowerCase();
/** With a time it is read as local, so it is the same day wherever the reader is. */
const callDay = (r: ProposalRow) => r.date_of_call && day(`${r.date_of_call}T00:00`);
/** Names a value on a card. In the table the heading does. */
const Label = ({ children }: { children: string }) => <span className="block text-xs text-muted-foreground lg:hidden">{children}</span>;
const HALF = 'max-lg:basis-[calc(50%-0.5rem)]'; // two to a line on a card
function NextIcon({ of }: { of: keyof typeof ICON }) {
  const Icon = ICON[of];
  return <Icon aria-hidden />;
}
/** Each value once, by name. */
const choices = (list: [value: string, name: string][] = []) => [...new Map(list)].sort(([, a], [, b]) => a.localeCompare(b));

export default function Register() {
  const me = useMe();
  const canWrite = me.permissions.includes('proposal.write');
  const [rows, setRows] = useState<ProposalRow[] | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [note, setNote] = useState({ id: '', problem: '' }); // on a row: its PDF is on its way, or what went wrong
  const [wanted, setPage] = useState(1);
  const list = useRef<HTMLDivElement>(null);
  // Approvers come here to find what is waiting for them
  const [filters, setFilters] = useState<typeof EVERYTHING>({ ...EVERYTHING, status: me.role === 'approver' ? 'pending_approval' : '' });
  const [open, setOpen] = useState(false);
  const { status, search, client, owner, from, to } = filters;
  const set = (change: Partial<typeof EVERYTHING>) => {
    setFilters((f) => ({ ...f, ...change }));
    setPage(1);
  };

  useEffect(() => {
    api.get<ProposalRow[]>('/proposals').then(setRows, (e) => setError(errorText(e)));
  }, []);

  function savePdf(r: ProposalRow) {
    setNote({ id: r.id, problem: '' });
    // Unless another one was started since, which the message is about by then
    const say = (id: string, problem = '') => setNote((now) => (now.id === r.id ? { id, problem } : now));
    downloadPdf(r).then(() => say(''), (e) => say(r.id, errorText(e)));
  }
  async function move(r: ProposalRow, to: 'archive' | 'restore') {
    setDone('');
    setNote({ id: '', problem: '' });
    try {
      const { archived_at, updated_at } = await api.post<ProposalRow>(`/proposals/${r.id}/${to}`);
      setRows((all) => all!.map((x) => (x.id === r.id ? { ...x, archived_at, updated_at } : x)));
      setDone(to === 'archive' ? `${r.company_name} is archived. You can find it under Archived.` : `${r.company_name} is restored.`);
      list.current?.focus({ preventScroll: true }); // the row that had the focus is gone
    } catch (e) {
      setNote({ id: r.id, problem: errorText(e) });
    }
  }
  function turn(to: number) {
    setPage(to);
    list.current!.scrollIntoView(); // the buttons are below the list, and the new rows start above it
  }
  /** What this person can do next with a proposal. */
  const next = (r: ProposalRow): keyof typeof ICON => {
    if (r.archived_at) return 'View';
    if (canWrite && (r.status === 'draft' || r.status === 'changes_requested')) return 'Edit';
    if (canWrite && ['client_changes', 'rejected'].includes(stageOf(r))) return 'Revise';
    const canReview = me.permissions.includes('proposal.review') && (me.role === 'admin' || r.owner_id !== me.id);
    return canReview && r.status === 'pending_approval' ? 'Review' : 'View';
  };

  const term = search.trim().toLowerCase();
  const on = [client, owner, from, to].filter(Boolean).length;
  const found = rows?.filter((r) =>
    `${r.company_name} ${r.client_name} ${r.salesperson_name}`.toLowerCase().includes(term)
    && (!client || clientOf(r) === client) && (!owner || r.owner_id === owner)
    && (!from || fieldDay(r.created_at) >= from) && (!to || fieldDay(r.created_at) <= to));
  const shown = found?.filter((r) => isIn(r, status));
  const page = Math.min(wanted, Math.ceil((shown?.length || 1) / PER_PAGE)); // archiving can empty the last one
  const start = (page - 1) * PER_PAGE;
  const end = Math.min(start + PER_PAGE, shown?.length ?? 0);
  // shortcut: the API returns the 1000 newest proposals, so these count only those; count in the database when there are more
  const count = (s: Stage | '') => found?.filter((r) => isIn(r, s)).length;

  const stage = (value: Stage | '', label: string) => (
    <button
      key={value} type="button" aria-pressed={status === value} onClick={() => set({ status: value })}
      className={cn(
        'flex h-10 items-center gap-2 rounded-full border bg-card px-3.5 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:text-accent-foreground',
        // On a phone an empty stage would only push the list down
        count(value) ? WAITS.includes(value) && 'bg-highlighter/30 hover:bg-highlighter/45 dark:bg-highlighter/15' : value && status !== value && 'text-muted-foreground max-sm:hidden',
      )}
    >
      {value && <span aria-hidden className={cn('size-2 shrink-0 rounded-full border-[1.5px]', DOT[value])} />}
      {label}
      <span className="font-normal tabular-nums">{count(value) ?? (error ? '–' : <Skeleton className="h-4 w-4" />)}</span>
    </button>
  );

  const pick = (id: 'client' | 'owner', label: string, search: string, all: string, list: [string, string][], className?: string) => (
    <div className={cn('grid min-w-0 gap-1.5 text-sm', className)}>
      <span id={`by-${id}`} className="font-medium">{label}</span>
      <SearchSelect labelledBy={`by-${id}`} search={search} value={filters[id]} options={[['', all], ...list]} onChange={(value) => set({ [id]: value })} />
    </div>
  );
  const seesOthers = me.role !== 'salesperson';

  return (
    <div className="mx-auto grid max-w-7xl gap-6 px-4 pt-6 pb-20 *:min-w-0 sm:px-8 sm:pt-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1>Proposals</h1>
        {canWrite && <Button asChild><Link href="/proposals/new"><Plus aria-hidden />New proposal</Link></Button>}
      </div>
      <div role="status" className="empty:hidden">
        {done && <p className="rounded-lg border border-primary/30 bg-accent px-3 py-2.5 text-sm text-accent-foreground">{done}</p>}
      </div>
      <Problem>{error}</Problem>

      <div role="group" aria-label="Stage" className="flex flex-wrap gap-2">
        {stage('', 'All')}
        {/* Sending lasts seconds, so it only takes up room when something is in it */}
        {STAGES.filter((s) => s !== 'sending' || status === s || count(s)).map((s) => stage(s, STATUS[s]))}
      </div>

      {/* Below a laptop this box dissolves: the filters and each proposal are cards of their own */}
      <Card ref={list} tabIndex={-1} className="outline-none gap-0 py-0 max-lg:gap-3 max-lg:overflow-visible max-lg:bg-transparent max-lg:shadow-none max-lg:ring-0">
        <div className="grid gap-4 p-3 max-lg:rounded-xl max-lg:border max-lg:bg-card max-lg:shadow-xs sm:p-4 lg:border-b">
          <div className="flex gap-2">
            <label className="relative flex-1">
              <span className="sr-only">Search</span>
              <Search aria-hidden className="absolute top-3 left-3 size-4 text-muted-foreground" />
              <Input type="search" className="pl-9 text-ellipsis" value={search} onChange={(e) => set({ search: e.target.value })} placeholder="Company, client or salesperson" />
            </label>
            <Button variant="outline" aria-expanded={open} aria-label={on ? `Filters, ${on} on` : 'Filters'} onClick={() => setOpen(!open)}>
              <ListFilter aria-hidden />Filters{on > 0 && <span className="tabular-nums">{on}</span>}
            </Button>
          </div>
          <div className={cn('grid grid-cols-2 items-end gap-3 lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none', !open && 'hidden')}>
            {pick('client', 'Client', 'Search clients', 'All clients', choices(rows?.map((r) => [clientOf(r), r.company_name.trim()])), seesOthers ? '' : 'max-lg:col-span-2')}
            {/* Salespeople are only sent their own, so there is nobody to choose between */}
            {seesOthers && pick('owner', 'Created by', 'Search people', 'Whole team', choices(rows?.map((r) => [r.owner_id, r.owner_name])))}
            <Field label="Created from"><Input type="date" value={from} max={to} onChange={(e) => set({ from: e.target.value })} /></Field>
            <Field label="Created to"><Input type="date" value={to} min={from} onChange={(e) => set({ to: e.target.value })} /></Field>
            {/* Always there, so the filters do not move when the first one is set */}
            <Button variant="outline" className="max-lg:col-span-2" disabled={!on} onClick={() => set({ client: '', owner: '', from: '', to: '' })}>Clear filters</Button>
          </div>
        </div>
        {!rows && !error && <LoadingRows what="proposals" className="p-5" />}
        {shown && shown.length > 0 && (
          <Table className="max-lg:block">
            <TableHeader className="bg-muted max-lg:hidden">
              <TableRow className="[&>th]:px-4 [&>th]:text-muted-foreground xl:[&>th]:px-5">
                <TableHead>Company</TableHead>
                <TableHead>Salesperson</TableHead>
                <TableHead>Date of call</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Created</TableHead>
                <TableHead>Last change</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="max-lg:grid max-lg:gap-3 sm:max-lg:grid-cols-2 max-lg:[&_tr:last-child]:border">
              {shown.slice(start, end).map((r) => (
                <TableRow key={r.id} className="max-lg:flex max-lg:flex-wrap max-lg:content-start max-lg:justify-between max-lg:gap-x-4 max-lg:gap-y-3 max-lg:rounded-xl max-lg:border max-lg:bg-card max-lg:p-4 max-lg:hover:bg-card max-lg:[&>td]:p-0 lg:[&>td]:px-4 lg:[&>td]:py-3.5 xl:[&>td]:px-5">
                  <TableCell className="whitespace-normal wrap-anywhere max-lg:-order-2 max-lg:grow max-lg:basis-28">
                    <Link href={`/proposals/${r.id}`} className="font-medium text-primary underline-offset-4 hover:underline max-lg:text-base">{r.company_name}</Link>
                    <span className="block text-muted-foreground">{r.client_name}</span>
                    {note.id === r.id && (note.problem ? <span role="alert" className="block text-destructive">{note.problem}</span> : <span role="status" className="block">Preparing the PDF…</span>)}
                  </TableCell>
                  <TableCell className={cn('whitespace-normal wrap-anywhere', HALF)}>
                    <Label>Salesperson</Label>
                    {r.salesperson_name}
                    {r.owner_name !== r.salesperson_name && <span className="block text-muted-foreground">Created by {r.owner_name}</span>}
                  </TableCell>
                  <TableCell className={cn('tabular-nums lg:text-muted-foreground', HALF)}><Label>Date of call</Label>{callDay(r) ?? '–'}</TableCell>
                  <TableCell className="max-lg:-order-1 max-lg:basis-full">
                    <StatusBadge status={stageOf(r)} />
                    {r.client_asked_at && !['client_changes', 'rejected'].includes(stageOf(r)) && <span className="mt-1 block text-muted-foreground">{r.client_rejected ? 'Client rejected the last version' : 'Client wants changes'}</span>}
                    {r.has_error && <span className="mt-1 flex items-center gap-1 text-destructive"><TriangleAlert aria-hidden className="size-3.5" />Not delivered</span>}
                  </TableCell>
                  <TableCell className={cn('tabular-nums lg:text-muted-foreground', HALF)}><Label>Created</Label>{day(r.created_at)}</TableCell>
                  <TableCell className={cn('tabular-nums lg:text-muted-foreground', HALF)}><Label>Last change</Label>{dateTime(r.updated_at)}</TableCell>
                  <TableCell className="text-right max-lg:-order-2 max-lg:-mt-1.5 max-lg:-mr-2 lg:py-0! lg:pr-1! xl:pr-2!">
                    <RowMenu name={r.company_name}>
                      <RowAction asChild><Link href={`/proposals/${r.id}`}><NextIcon of={next(r)} />{next(r)}</Link></RowAction>
                      <RowAction disabled={note.id === r.id && !note.problem} onSelect={() => savePdf(r)}><Download aria-hidden />Download PDF</RowAction>
                      {canWrite && r.status !== 'sending' && (
                        <RowAction onSelect={() => move(r, r.archived_at ? 'restore' : 'archive')}>{r.archived_at ? <><ArchiveRestore aria-hidden />Restore</> : <><Archive aria-hidden />Archive</>}</RowAction>
                      )}
                    </RowMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {shown && shown.length > PER_PAGE && (
          <nav aria-label="Pages" className="flex items-center justify-between gap-3 lg:border-t lg:px-4 lg:py-3 xl:px-5">
            <p role="status" className="text-muted-foreground tabular-nums">{start + 1}–{end} of {shown.length}</p>
            <div className="flex gap-2">
              <Button variant="outline" disabled={page === 1} onClick={() => turn(page - 1)}>Previous</Button>
              <Button variant="outline" disabled={end === shown.length} onClick={() => turn(page + 1)}>Next</Button>
            </div>
          </nav>
        )}
        {shown?.length === 0 && (
          <div className="grid justify-items-center gap-3 px-6 py-16 text-center">
            <FileText aria-hidden className="size-8 text-muted-foreground" />
            <p className="max-w-sm text-base text-balance">
              {rows!.length === 0
                ? canWrite ? 'No proposals yet. Start one with the notes from your last discovery call.' : 'No proposals have been submitted yet.'
                : (!term && !on && EMPTY[status]) || 'No proposals match this.'}
            </p>
            {(status || term || on > 0) && rows!.length > 0 && (
              <Button variant="outline" onClick={() => set(EVERYTHING)}>Show all proposals</Button>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
