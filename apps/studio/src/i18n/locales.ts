export const locales = ['id', 'en'] as const;
export type Locale = (typeof locales)[number];
export const DEFAULT_LOCALE: Locale = 'id';
export const LOCALE_COOKIE = 'locale';

export function isLocale(value: string): value is Locale {
  return (locales as readonly string[]).includes(value);
}
