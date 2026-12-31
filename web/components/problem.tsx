import { CircleAlert } from 'lucide-react';
import { Alert, AlertDescription } from './ui/alert';

/** An error message, or nothing when there is none. */
export function Problem({ children }: { children?: string }) {
  if (!children) return null;
  return (
    <Alert variant="destructive" className="border-destructive/30 bg-destructive/5 px-3 py-2.5">
      <CircleAlert aria-hidden />
      <AlertDescription className="wrap-anywhere">{children}</AlertDescription>
    </Alert>
  );
}
