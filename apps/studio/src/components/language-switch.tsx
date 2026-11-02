'use client';

import { Button } from '@knowledge-arch/ui/react';
import { Languages } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { LOCALE_COOKIE, type Locale } from '@/i18n/locales';

/** Simpan pilihan bahasa di cookie (dibaca server, D-019) lalu render ulang. */
export function useSetLocale() {
  const router = useRouter();
  return (next: Locale) => {
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    router.refresh();
  };
}

/** Tombol ganti bahasa untuk halaman tanpa menu pengguna (landing, login). */
export function LanguageSwitch() {
  const t = useTranslations('header');
  const locale = useLocale();
  const setLocale = useSetLocale();
  const next: Locale = locale === 'en' ? 'id' : 'en';
  return (
    <Button
      size="sm"
      variant="ghost"
      lang={next}
      aria-label={t('switchLanguage')}
      onClick={() => setLocale(next)}
    >
      <Languages />
      {next === 'id' ? 'Bahasa Indonesia' : 'English'}
    </Button>
  );
}
