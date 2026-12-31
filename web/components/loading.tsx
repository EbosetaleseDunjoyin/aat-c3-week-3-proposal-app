import { cn } from 'cn';
import { BackLink } from './back-link';
import { Sheet } from './sheet';
import { Card } from './ui/card';
import { Skeleton } from './ui/skeleton';

/** The shapes mean nothing to a screen reader, so it is told in words. */
const Say = ({ what }: { what: string }) => <span role="status" className="sr-only">Loading {what}…</span>;

export function LoadingRows({ what, className }: { what: string; className?: string }) {
  return (
    <div className={cn('grid gap-3', className)}>
      <Say what={what} />
      {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-10" />)}
    </div>
  );
}

/** A title and a card, for any page whose shape is not known yet. */
export function LoadingPage() {
  return (
    <div className="mx-auto grid max-w-7xl gap-6 px-4 pt-6 sm:px-8 sm:pt-10">
      <Skeleton className="h-9 w-44" />
      <Card><LoadingRows what="the page" className="px-5" /></Card>
    </div>
  );
}

/** The same places as the proposal page, so little moves when the proposal arrives. */
export function LoadingProposal() {
  return (
    <div className="mx-auto grid max-w-7xl gap-6 px-4 pt-4 pb-20 sm:px-8 sm:pt-6">
      <Say what="proposal" />
      <div className="grid gap-2">
        <BackLink unsaved={false} />
        <Skeleton className="h-9 w-64 max-w-full" />
      </div>
      <div className="grid items-start gap-6 *:min-w-0 lg:grid-cols-[minmax(0,1fr)_21rem] lg:gap-8">
        <Sheet>
          {[0, 1, 2].map((i) => (
            <div key={i} className="grid gap-3">
              <Skeleton className="mb-1 h-6 w-40" />
              <Skeleton className="h-4" />
              <Skeleton className="h-4" />
              <Skeleton className="h-4 w-2/3" />
            </div>
          ))}
        </Sheet>
        <aside className="grid gap-5 max-lg:-order-1">
          {[0, 1].map((i) => (
            <Card key={i} className="px-5">
              <Skeleton className="h-5 w-28" />
              <Skeleton className="h-10" />
            </Card>
          ))}
        </aside>
      </div>
    </div>
  );
}
