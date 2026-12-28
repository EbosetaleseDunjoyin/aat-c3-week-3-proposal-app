import type { Metadata } from 'next';
import localFont from 'next/font/local';
import './globals.css';

const plex = localFont({
  src: [
    { path: './fonts/IBMPlexSans-Regular.ttf', weight: '400' },
    { path: './fonts/IBMPlexSans-SemiBold.ttf', weight: '600' },
  ],
  display: 'swap',
});

export const metadata: Metadata = { title: 'Koya proposals', robots: { index: false, follow: false } };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={plex.className}>
      <body>{children}</body>
    </html>
  );
}
