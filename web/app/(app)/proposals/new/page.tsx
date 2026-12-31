'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { BackLink } from '@/components/back-link';
import { IntakeForm } from '@/components/intake-form';
import { useMe } from '@/components/me';
import { api } from '@/lib/api';
import type { Proposal } from '@/lib/types';

export default function NewProposal() {
  const router = useRouter();
  const me = useMe();
  const [typed, setTyped] = useState(false);
  return (
    <div className="mx-auto grid max-w-3xl gap-6 px-4 pt-4 pb-20 sm:px-8 sm:pt-6">
      <div className="grid gap-2">
        <BackLink unsaved={typed} />
        <h1>New proposal</h1>
        <p className="max-w-prose text-muted-foreground">Fill in what you know from the call, or let a file do it. Next, you can attach supporting material and have the draft written.</p>
      </div>
      <IntakeForm
        initial={{ salesperson_name: me.full_name }}
        action="Save and continue"
        onEdit={() => setTyped(true)}
        onSave={async (values, separate) => {
          const p = await api.post<Proposal>('/proposals', separate ? { ...values, separate } : values);
          router.push(`/proposals/${p.id}`);
        }}
      />
    </div>
  );
}
