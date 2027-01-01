'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { BackLink } from '@/components/back-link';
import { IntakeForm, NOTES } from '@/components/intake-form';
import { useMe } from '@/components/me';
import { api, errorText, keep } from '@/lib/api';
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
        <p className="max-w-prose text-muted-foreground">Start with your notes or a file from the call, or fill it in yourself. Claude writes the draft when you save. To attach more material first, save without writing.</p>
      </div>
      <IntakeForm
        initial={{ salesperson_name: me.full_name }}
        action="Save and write the proposal"
        optional
        takesNotes
        onEdit={() => setTyped(true)}
        onSave={async (values, separate, files, write) => {
          const p = await api.post<Proposal>('/proposals', separate ? { ...values, separate } : values);
          let whole = true;
          for (const file of files) {
            // Not an error on this page: saving again would make a second proposal
            await api.upload(`/proposals/${p.id}/materials`, file)
              .catch((e) => {
                whole = false;
                const typed = file.name === NOTES;
                if (typed) keep(file, NOTES); // nobody has another copy of what was typed here
                alert(`The proposal is saved, but ${file.name} is not attached. ${errorText(e)} ${typed ? 'Your notes were downloaded to this computer instead. ' : ''}You can attach it on the next page, and have the proposal written there.`);
              });
          }
          router.push(`/proposals/${p.id}${write && whole ? '#write' : ''}`); // the page starts the writing
        }}
      />
    </div>
  );
}
