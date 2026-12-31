import { Card, CardContent } from './ui/card';

/** One message in the middle of an otherwise empty page. */
export function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <Card className="w-full max-w-md py-8">
        <CardContent className="grid justify-items-start gap-4 px-8 text-base">
          <p className="font-semibold text-primary">Koya Talent</p>
          <h1>{title}</h1>
          {children}
        </CardContent>
      </Card>
    </main>
  );
}
