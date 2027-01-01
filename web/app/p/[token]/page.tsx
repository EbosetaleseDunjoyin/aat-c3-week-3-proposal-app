import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ClientProposal } from '@/components/client-proposal';
import { API_URL } from '@/lib/api';

export const metadata: Metadata = { title: 'Your proposal from Koya Talent', robots: { index: false, follow: false } };

export default async function ClientPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const res = await fetch(`${API_URL}/public/${encodeURIComponent(token)}`, { cache: 'no-store' });
  if (res.status === 404) notFound();
  if (!res.ok && res.status !== 401) throw new Error(`The proposal could not be loaded (${res.status}).`);
  return <ClientProposal token={token} initial={res.ok ? await res.json() : null} />;
}
