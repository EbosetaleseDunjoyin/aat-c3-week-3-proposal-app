import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ProposalHeading } from '@/components/proposal-heading';
import { Prose } from '@/components/prose';
import { Sheet } from '@/components/sheet';
import { Button } from '@/components/ui/button';
import { API_URL } from '@/lib/api';
import { type Proposal, SECTION_KEYS, SECTIONS } from '@/lib/types';

export const metadata: Metadata = { title: 'Your proposal from Koya Talent', robots: { index: false, follow: false } };

export default async function ClientProposal({ params }: { params: Promise<{ token: string }> }) {
  const url = `${API_URL}/public/${encodeURIComponent((await params).token)}`;
  const res = await fetch(url, { cache: 'no-store' });
  if (res.status === 404) notFound();
  if (!res.ok) throw new Error(`The proposal could not be loaded (${res.status}).`);
  const p = (await res.json()) as Pick<Proposal, 'client_name' | 'company_name' | 'salesperson_name' | 'date_of_call'> & { content: NonNullable<Proposal['content']> };

  return (
    <main className="mx-auto grid max-w-4xl gap-6 pb-12 sm:px-6 sm:pt-10">
      <Sheet>
        <ProposalHeading {...p} />
        {SECTION_KEYS.map((key) => (
          <section key={key} className="grid gap-3">
            <h2 className="text-xl text-primary">{SECTIONS[key]}</h2>
            <Prose text={p.content[key]} />
          </section>
        ))}
      </Sheet>
      <Button asChild className="justify-self-center"><a href={`${url}/pdf`}>Open as PDF</a></Button>
    </main>
  );
}
