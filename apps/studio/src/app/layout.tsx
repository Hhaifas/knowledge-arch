import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import './globals.css';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('meta');
  return { title: 'knowledge-arch Studio', description: t('description') };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  // suppressHydrationWarning: next-themes memasang kelas tema sebelum hydrate (tanpa flash).
  return (
    <html lang={await getLocale()} suppressHydrationWarning>
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
