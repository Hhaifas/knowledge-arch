import { Button } from '@knowledge-arch/ui/react';
import { House } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { MentionsMenu } from './mentions-menu';
import { UserMenu } from './user-menu';

export function AppHeader({ children, actions }: { children?: ReactNode; actions?: ReactNode }) {
  const t = useTranslations('common');
  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border bg-background/80 px-3 backdrop-blur">
      <Link
        href="/"
        className="flex items-center gap-2 rounded-md px-1 text-sm font-semibold tracking-tight"
      >
        <span
          aria-hidden="true"
          className="grid size-6 place-items-center rounded-md bg-accent text-xs font-bold text-accent-foreground"
        >
          K
        </span>
        <span className="hidden sm:inline">knowledge-arch</span>
      </Link>
      <div className="flex min-w-0 flex-1 items-center gap-2 text-sm">{children}</div>
      <div className="flex items-center gap-1">
        {actions}
        {/* Kembali ke landing: dokumentasi terbit dan statistiknya (D-065). */}
        <Button variant="ghost" size="icon" asChild>
          <Link
            href="/welcome"
            aria-label={t('home')}
            title={t('home')}
            data-testid="back-to-landing"
          >
            <House />
          </Link>
        </Button>
        <MentionsMenu />
        <UserMenu />
      </div>
    </header>
  );
}
