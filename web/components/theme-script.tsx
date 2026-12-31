'use client';
import { applyTheme } from '@/lib/theme';

/** Runs from the page the server sends. React draws "not found" pages again in the browser, where a script never runs and is reported as an error, so there it is plain text. */
export function ThemeScript() {
  return (
    <script
      type={typeof window === 'undefined' ? 'text/javascript' : 'text/plain'}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: `(${applyTheme})()` }}
    />
  );
}
