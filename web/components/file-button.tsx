import { cn } from 'cn';
import { FileUp } from 'lucide-react';
import { useState } from 'react';

/**
 * A place to choose a file or drop one. The input lies over all of it, and browsers accept a dropped file on an input.
 * The same file can be picked again after it fails.
 */
export function FileButton({ busy, onFile, children }: { busy: boolean; onFile: (file: File) => Promise<unknown>; children: React.ReactNode }) {
  const [over, setOver] = useState(false);
  return (
    <label className={cn(
      'relative grid w-full justify-items-center gap-1.5 rounded-lg border-2 border-dashed border-input px-4 py-6 text-center text-sm transition-colors hover:bg-muted has-focus-visible:ring-3 has-focus-visible:ring-ring/50 has-disabled:opacity-60',
      over && 'border-primary bg-accent',
    )}>
      <FileUp aria-hidden className="size-5 text-muted-foreground" />
      <span><span className="font-medium text-primary">{children}</span>{!busy && <span className="pointer-coarse:hidden"> or drag it here</span>}</span>
      <input
        className="absolute inset-0 cursor-pointer opacity-0 disabled:cursor-default" type="file" accept=".pdf,.txt,.md" disabled={busy}
        onDragEnter={() => setOver(true)} onDragLeave={() => setOver(false)} onDrop={() => setOver(false)}
        onChange={async ({ target }) => {
          if (target.files?.[0]) await onFile(target.files[0]);
          target.value = '';
        }}
      />
    </label>
  );
}
