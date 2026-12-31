import type { Metadata } from 'next';
import localFont from 'next/font/local';
import { applyTheme } from '@/lib/theme';
import './globals.css';

const plex = localFont({
  src: [
    { path: './fonts/IBMPlexSans-Regular.ttf', weight: '400' },
    { path: './fonts/IBMPlexSans-SemiBold.ttf', weight: '600' },
  ],
  display: 'swap',
  variable: '--font-plex',
});

export const metadata: Metadata = { title: 'Koya proposals', robots: { index: false, follow: false } };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The theme adds a class to <html>, and extensions such as Grammarly add attributes to <body>, before React loads. This covers only these two tags, not what is inside them.
    <html lang="en" className={plex.variable} suppressHydrationWarning>
      <body suppressHydrationWarning>
        <script dangerouslySetInnerHTML={{ __html: `(${applyTheme})()` }} />
        {children}
      </body>
    </html>
  );
}
