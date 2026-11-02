import { NextIntlClientProvider } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { Providers } from './providers';

export default async function AppLayout({ children }: { children: ReactNode }) {
  const t = await getTranslations('common');
  return (
    <NextIntlClientProvider>
      {/* Lompat ke konten utama (WCAG 2.4.1); setiap halaman punya <main id="main">. */}
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-accent px-3 py-2 text-sm font-medium text-accent-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {t('skipToContent')}
      </a>
      <Providers>{children}</Providers>
    </NextIntlClientProvider>
  );
}
