import { cn } from 'cn';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';

interface Props {
  id: string;
  title: string;
  description?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

/** A titled card that screen readers can list as a region. */
export function Panel({ id, title, description, className, children }: Props) {
  return (
    <section aria-labelledby={id} className={cn('min-w-0', className)}>
      <Card>
        <CardHeader>
          <CardTitle><h2 id={id}>{title}</h2></CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </CardHeader>
        <CardContent className="grid gap-4 wrap-anywhere empty:hidden">{children}</CardContent>
      </Card>
    </section>
  );
}
