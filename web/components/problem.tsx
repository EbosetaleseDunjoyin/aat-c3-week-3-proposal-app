'use client';
import { CircleAlert } from 'lucide-react';
import { useContext, useState } from 'react';
import { MeContext } from './me';
import { ReportProblem } from './report-problem';
import { Alert, AlertDescription } from './ui/alert';

/** An error message, or nothing when there is none. Staff can report one that went wrong on the server. */
export function Problem({ children }: { children?: string }) {
  const me = useContext(MeContext);
  const [reporting, setReporting] = useState(false);
  if (!children) return null;
  const reference = me ? /Reference: ([\da-f]{8})/.exec(children)?.[1] : undefined;
  return (
    <Alert variant="destructive" className="border-destructive/30 bg-destructive/5 px-3 py-2.5">
      <CircleAlert aria-hidden />
      <AlertDescription className="wrap-anywhere">
        {children}{' '}
        {reference && <button type="button" className="ml-1 rounded-sm font-medium underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50" onClick={() => setReporting(true)}>Report this</button>}
      </AlertDescription>
      {reference && <ReportProblem reference={reference} open={reporting} onClose={() => setReporting(false)} />}
    </Alert>
  );
}
