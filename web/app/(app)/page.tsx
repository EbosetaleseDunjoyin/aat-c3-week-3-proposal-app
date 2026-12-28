'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, errorText } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { type ProposalRow, STATUS, type Status } from '@/lib/types';
import { useMe } from '@/components/me';

export default function Register() {
  const me = useMe();
  const canWrite = me.permissions.includes('proposal.write');
  const [rows, setRows] = useState<ProposalRow[] | null>(null);
  const [error, setError] = useState('');
  // Approvers come here to find what is waiting for them
  const [status, setStatus] = useState<Status | ''>(me.role === 'approver' ? 'pending_approval' : '');
  const [search, setSearch] = useState('');

  useEffect(() => {
    api.get<ProposalRow[]>('/proposals').then(setRows, (e) => setError(errorText(e)));
  }, []);

  const term = search.trim().toLowerCase();
  const shown = rows?.filter(
    (r) => (!status || r.status === status) && `${r.company_name} ${r.client_name} ${r.salesperson_name}`.toLowerCase().includes(term),
  );

  return (
    <div className="page">
      <div className="title-row">
        <h1>Proposals</h1>
        {canWrite && <Link className="button primary" href="/proposals/new">New proposal</Link>}
      </div>
      <div className="filters">
        <label className="field"><span>Search</span>
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Company, client or salesperson" />
        </label>
        <label className="field"><span>Status</span>
          <select value={status} onChange={(e) => setStatus(e.target.value as Status | '')}>
            <option value="">Any status</option>
            {Object.entries(STATUS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {!rows && !error && <p className="muted" role="status">Loading proposals…</p>}
      {shown && shown.length > 0 && (
        <div className="scroll">
          <table>
            <thead><tr><th>Company</th><th>Client</th><th>Salesperson</th><th>Status</th><th>Last change</th></tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id}>
                  <td><Link href={`/proposals/${r.id}`}>{r.company_name}</Link></td>
                  <td>{r.client_name}</td>
                  <td>{r.salesperson_name}</td>
                  <td><span className={`status ${r.status}`}>{STATUS[r.status]}</span>{r.has_error && <span className="problem">Delivery problem</span>}</td>
                  <td>{dateTime(r.updated_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {shown?.length === 0 && (
        <p className="empty">
          {rows!.length === 0
            ? canWrite ? 'No proposals yet. Start one with the notes from your last discovery call.' : 'No proposals have been submitted yet.'
            : status === 'pending_approval' && !term ? 'Nothing is waiting for approval.' : 'No proposals match this search.'}
        </p>
      )}
    </div>
  );
}
