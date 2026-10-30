import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import './globals.css';
import type { Metadata } from 'next';
import { getLocale } from 'next-intl/server';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'knowledge-arch Studio',
  description: 'Tulis dan kelola dokumentasi Markdown/MDX berbasis Git.',
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // suppressHydrationWarning: next-themes memasang kelas tema sebelum hydrate (tanpa flash).
  return (
    <html lang={await getLocale()} suppressHydrationWarning>
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
