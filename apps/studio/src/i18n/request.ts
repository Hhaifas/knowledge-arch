import { cookies, headers } from 'next/headers';
import { getRequestConfig } from 'next-intl/server';
import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale, type Locale } from './locales';

/**
 * next-intl tanpa routing per locale: bahasa dari cookie `locale`, lalu Accept-Language,
 * lalu Indonesia. URL tetap sama untuk semua bahasa.
 */
export default getRequestConfig(async () => {
  const fromCookie = (await cookies()).get(LOCALE_COOKIE)?.value;
  let locale: Locale = DEFAULT_LOCALE;
  if (fromCookie && isLocale(fromCookie)) {
    locale = fromCookie;
  } else {
    const accept = (await headers()).get('accept-language') ?? '';
    if (/^en\b/i.test(accept)) locale = 'en';
  }
  const messages = (await import(`../../messages/${locale}.json`)) as { default: object };
  return { locale, messages: messages.default };
});
