'use client';
import { useEffect, useState } from 'react';
import { api, errorText } from '@/lib/api';
import type { Role, User } from '@/lib/types';
import { useMe } from '@/components/me';

const ROLES: Role[] = ['salesperson', 'approver', 'admin'];

export default function Team() {
  const me = useMe();
  const [users, setUsers] = useState<User[] | null>(null);
  const [message, setMessage] = useState<{ error?: string; done?: string }>({});
  const [busy, setBusy] = useState(false);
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
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    run(async () => {
      await api.post('/users', values);
      form.reset();
    }, `${values.full_name} added. Give them the password you chose.`);
  }

  return (
    <div className="page">
      <h1>Team</h1>
      <div role="status">{message.done && <p className="done">{message.done}</p>}</div>
      {message.error && <p className="error" role="alert">{message.error}</p>}
      {users && (
        <div className="scroll">
          <table>
            <thead><tr><th>Name</th><th>Email</th><th>Role</th></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>{u.full_name}</td>
                  <td>{u.email}</td>
                  <td>
                    {u.id === me.id ? 'admin (you)' : (
                      <select
                        aria-label={`Role for ${u.full_name}`} value={u.role} disabled={busy}
                        onChange={(e) => run(() => api.patch(`/users/${u.id}`, { role: e.target.value }), `${u.full_name} is now ${e.target.value}.`)}
                      >
                        {ROLES.map((r) => <option key={r}>{r}</option>)}
                        <option value="removed">removed, no access</option>
                      </select>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted">When someone leaves, set their role to removed. They lose access at once, and their proposals stay.</p>
      <h2>Add someone</h2>
      <form className="narrow" onSubmit={add}>
        <div className="pair">
          <label className="field"><span>Name</span><input name="full_name" required maxLength={200} autoComplete="off" /></label>
          <label className="field"><span>Email</span><input name="email" type="email" required autoComplete="off" /></label>
          <label className="field"><span>First password</span><input name="password" type="text" required minLength={10} maxLength={72} autoComplete="off" placeholder="At least 10 characters" /></label>
          <label className="field"><span>Role</span>
            <select name="role">{ROLES.map((r) => <option key={r}>{r}</option>)}</select>
          </label>
        </div>
        <p className="muted">Salespeople write and submit their own proposals. Approvers review what is submitted. Admins can do everything, including approving their own.</p>
        <button className="primary" disabled={busy}>Add to team</button>
      </form>
      <h2>Claude credit</h2>
      {/* Anthropic has no API for the balance, so this links to the page that shows it */}
      <p>
        See what is left, or add more, on the{' '}
        <a href="https://platform.claude.com/spending/billing" target="_blank" rel="noreferrer">Claude billing page</a>.
        You need a sign-in for Koya’s Claude Console account.
      </p>
      <p className="muted">Turn on auto-reload there, so writing proposals does not stop when the credit runs out.</p>
    </div>
  );
}
