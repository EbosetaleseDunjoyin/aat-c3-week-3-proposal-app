import { Button } from './ui/button';

/** A file picker that looks like the other buttons. The same file can be picked again after it fails. */
export function FileButton({ busy, onFile, children }: { busy: boolean; onFile: (file: File) => Promise<unknown>; children: React.ReactNode }) {
  return (
    <Button asChild variant="outline"><label className="relative w-fit has-focus-visible:ring-3 has-focus-visible:ring-ring/50">
      {children}
      <input
        className="absolute inset-0 cursor-pointer opacity-0" type="file" accept=".pdf,.txt,.md" disabled={busy}
        onChange={async ({ target }) => {
          if (target.files?.[0]) await onFile(target.files[0]);
          target.value = '';
        }}
      />
    </label></Button>
  );
}
