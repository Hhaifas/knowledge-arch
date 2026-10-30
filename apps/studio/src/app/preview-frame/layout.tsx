import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';

export default function PreviewFrameLayout({ children }: { children: ReactNode }) {
  return <NextIntlClientProvider>{children}</NextIntlClientProvider>;
}
