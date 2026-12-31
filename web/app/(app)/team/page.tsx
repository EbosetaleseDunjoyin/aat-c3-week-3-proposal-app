'use client';
import { useEffect, useState } from 'react';
import { Field } from '@/components/field';
import { LoadingRows } from '@/components/loading';
import { useMe } from '@/components/me';
import { Panel } from '@/components/panel';
import { Problem } from '@/components/problem';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, errorText } from '@/lib/api';
import type { Role, User } from '@/lib/types';

const ROLES: Role[] = ['salesperson', 'approver', 'admin'];
const roleItems = ROLES.map((r) => <SelectItem key={r} value={r}>{r[0].toUpperCase() + r.slice(1)}</SelectItem>);

export default function Team() {
  const me = useMe();
  const [users, setUsers] = useState<User[] | null>(null);
  const [message, setMessage] = useState<{ error?: string; done?: string }>({});
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState(0);
  const [resetting, setResetting] = useState<User | null>(null);
  const load = () => api.get<User[]>('/users').then(setUsers, (e) => setMessage({ error: errorText(e) }));
  useEffect(() => void load(), []);

  async function run(work: () => Promise<unknown>, done: string) {
    setBusy(true);
    setMessage({});
    try {
      await work();
      setMessage({ done });
    } catch (e) {
      setMessage({ error: errorText(e) });
    }
    await load();
    setBusy(false);
  }

  function add(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    run(async () => {
      await api.post('/users', values);
      setAdded((n) => n + 1);
    }, `${values.full_name} added. Give them the password you chose, and ask them to change it under their name at the top.`);
  }

  function reset(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { id, full_name } = resetting!;
    const password = new FormData(event.currentTarget).get('password');
    setResetting(null);
    run(() => api.post(`/users/${id}/password`, { password }), `${full_name} has a new password and is signed out everywhere. Give it to them, and ask them to change it under their name at the top.`);
  }

  return (
    <div className="mx-auto grid max-w-7xl gap-6 px-4 pt-6 pb-20 *:min-w-0 sm:px-8 sm:pt-10">
      <h1>Team</h1>
      <div role="status" className="empty:hidden">
        {message.done && <p className="rounded-lg border border-primary/30 bg-accent px-3 py-2.5 text-sm text-accent-foreground">{message.done}</p>}
      </div>
      <Problem>{message.error}</Problem>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid gap-6">
          <Panel id="people" title="People" description="When someone leaves, set their role to removed. They lose access at once, and their proposals stay.">
            {!users && !message.error && <LoadingRows what="people" />}
            {users && (
              <Table>
                <TableHeader><TableRow className="[&>th]:text-muted-foreground"><TableHead className="pl-0">Name</TableHead><TableHead className="w-0">Role</TableHead></TableRow></TableHeader>
                <TableBody>
                  {users.map((u) => (
                    <TableRow key={u.id}>
                      <TableCell className="py-3 pl-0 whitespace-normal wrap-anywhere">
                        <span className="font-medium">{u.full_name}</span>
                        <span className="block text-muted-foreground">{u.email}</span>
                        {u.id !== me.id && u.role !== 'removed' && (
                          <Button variant="link" className="h-auto p-0" disabled={busy} aria-label={`Reset password for ${u.full_name}`} onClick={() => setResetting(u)}>Reset password</Button>
                        )}
                      </TableCell>
                      <TableCell className="pr-1">
                        {u.id === me.id ? 'Admin (you)' : (
                          <Select value={u.role} disabled={busy} onValueChange={(role) => run(() => api.patch(`/users/${u.id}`, { role }), `${u.full_name} is now ${role}.`)}>
                            <SelectTrigger aria-label={`Role for ${u.full_name}`} className="w-36 sm:w-48"><SelectValue /></SelectTrigger>
                            <SelectContent position="popper">
                              {roleItems}
                              <SelectItem value="removed">Removed, no access</SelectItem>
                            </SelectContent>
                          </Select>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Panel>
          <Panel id="credit" title="Claude credit">
            {/* Anthropic has no API for the balance, so this links to the page that shows it */}
            <p>
              See what is left, or add more, on the{' '}
              <a className="font-medium text-primary underline underline-offset-4" href="https://platform.claude.com/spending/billing" target="_blank" rel="noreferrer">Claude billing page</a>.
              You need a sign-in for Koya’s Claude Console account.
            </p>
            <p className="text-muted-foreground">Turn on auto-reload there, so writing proposals does not stop when the credit runs out.</p>
          </Panel>
        </div>
        <Panel id="add" title="Add someone" description="Salespeople write and submit their own proposals. Approvers review what is submitted. Admins can do everything, including approving their own.">
          {/* A new key empties the form. A plain reset would leave the last role picked. */}
          <form key={added} className="grid gap-4" onSubmit={add}>
            <Field label="Name"><Input name="full_name" required maxLength={200} autoComplete="off" /></Field>
            <Field label="Email"><Input name="email" type="email" required autoComplete="off" /></Field>
            <Field label="First password"><Input name="password" type="text" required minLength={10} maxLength={72} autoComplete="off" placeholder="At least 10 characters" /></Field>
            <div className="grid gap-1.5">
              <span id="new-role" className="font-medium">Role</span>
              <Select name="role" defaultValue="salesperson">
                <SelectTrigger aria-labelledby="new-role" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent position="popper">{roleItems}</SelectContent>
              </Select>
            </div>
            <Button disabled={busy}>Add to team</Button>
          </form>
        </Panel>
      </div>
      <Dialog open={!!resetting} onOpenChange={() => setResetting(null)}>
        <DialogContent>
          <form className="grid gap-4" onSubmit={reset}>
            <DialogTitle className="text-lg">Set a new password for {resetting?.full_name}</DialogTitle>
            <DialogDescription>For when they forgot theirs. The old one stops working and they are signed out everywhere.</DialogDescription>
            <Field label="New password"><Input name="password" type="text" required minLength={10} maxLength={72} autoComplete="off" placeholder="At least 10 characters" /></Field>
            <div className="flex flex-wrap gap-2">
              <Button>Set password</Button>
              <Button type="button" variant="outline" onClick={() => setResetting(null)}>Cancel</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
