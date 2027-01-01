import { cn } from 'cn';
import { type Stage, STATUS } from '@/lib/types';
import { Badge } from './ui/badge';

/** Yellow waits for one of us, an outline is not done yet, half green is with the client, solid green is a yes, red is a no. */
export const DOT: Record<Stage, string> = {
  draft: 'border-muted-foreground',
  pending_approval: 'border-foreground bg-highlighter',
  changes_requested: 'border-foreground bg-highlighter',
  approved: 'border-primary',
  sending: 'border-primary',
  sent: 'border-primary bg-primary/40',
  client_changes: 'border-foreground bg-highlighter',
  accepted: 'border-primary bg-primary',
  rejected: 'border-destructive bg-destructive',
  archived: 'border-muted-foreground bg-muted-foreground',
};

export function StatusBadge({ status }: { status: Stage }) {
  return (
    <Badge variant="outline" className="h-6 gap-1.5 bg-card px-2.5">
      <span aria-hidden className={cn('size-2 rounded-full border-[1.5px]', DOT[status])} />
      {STATUS[status]}
    </Badge>
  );
}
