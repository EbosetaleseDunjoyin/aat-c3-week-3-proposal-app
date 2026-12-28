'use client';
import { useRouter } from 'next/navigation';
import { IntakeForm } from '@/components/intake-form';
import { api } from '@/lib/api';
import type { Proposal } from '@/lib/types';
import { useMe } from '@/components/me';

export default function NewProposal() {
  const router = useRouter();
  const me = useMe();
  return (
    <div className="page narrow">
      <h1>New proposal</h1>
      <p className="lead">Fill in what you know from the call. Next, you can attach supporting material and have the draft written.</p>
      <IntakeForm
        initial={{ salesperson_name: me.full_name }}
        action="Save and continue"
        onSave={async (values) => {
          const p = await api.post<Proposal>('/proposals', values);
          router.push(`/proposals/${p.id}`);
        }}
      />
    </div>
  );
}
