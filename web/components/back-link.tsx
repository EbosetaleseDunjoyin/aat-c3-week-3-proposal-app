import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';

/** To the list. Asks first when leaving would lose something that was typed. */
export function BackLink({ unsaved }: { unsaved: boolean }) {
  return (
    <Link
      href="/"
      onClick={(e) => { if (unsaved && !confirm('Leave without saving what you typed?')) e.preventDefault(); }}
      className="-ml-2 inline-flex h-9 w-fit items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <ArrowLeft aria-hidden className="size-4" />Back to proposals
    </Link>
  );
}
