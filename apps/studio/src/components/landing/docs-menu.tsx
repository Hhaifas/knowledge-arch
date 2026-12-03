'use client';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  buttonVariants,
  cn,
} from '@knowledge-arch/ui/react';
import { BookOpen, ChevronDown } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { siteHome, usePublicOverview } from './use-public-overview';

/**
 * Tombol "Baca dokumentasi" (D-065, D-066): satu situs terbit = tautan langsung ke situs
 * Docusaurus itu; beberapa situs = menu pilihan; belum ada = tombol nonaktif. `hero` untuk
 * section pertama landing, `compact` untuk header di samping tombol masuk.
 */
export function DocsMenu({ variant }: { variant: 'hero' | 'compact' }) {
  const t = useTranslations('landing');
  const overview = usePublicOverview();
  const sites = overview.data?.workspaces ?? [];
  const hero = variant === 'hero';
  const className = hero
    ? cn(
        buttonVariants({ variant: 'secondary' }),
        'h-10 border-accent/40 bg-accent-subtle px-5 text-sm text-accent hover:bg-accent-subtle hover:border-accent',
      )
    : // Di layar sempit cukup tombol di hero; header tetap muat.
      cn(buttonVariants({ size: 'sm', variant: 'ghost' }), 'hidden sm:inline-flex');
  const testId = hero ? 'docs-menu' : 'docs-menu-compact';
  const label = hero ? t('readDocs') : t('docs');

  const [only] = sites;
  if (only && sites.length === 1) {
    return (
      <a href={siteHome(only.id)} className={className} data-testid={testId} title={only.name}>
        <BookOpen />
        {label}
      </a>
    );
  }
  if (sites.length === 0) {
    const pending = overview.isPending;
    return (
      // Span pembungkus: tombol disabled tidak memicu hover, jadi title ditaruh di luar.
      <span title={pending ? t('docsLoading') : t('docsEmpty')} className="inline-flex">
        <button type="button" disabled className={cn(className, 'opacity-60')} data-testid={testId}>
          <BookOpen />
          {label}
        </button>
      </span>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={className} data-testid={testId}>
        <BookOpen />
        {label}
        <ChevronDown className="opacity-70" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align={hero ? 'center' : 'end'} className="w-72">
        <DropdownMenuLabel>{t('docsMenuLabel')}</DropdownMenuLabel>
        {sites.map((site) => (
          <DropdownMenuItem key={site.id} asChild>
            <a href={siteHome(site.id)} className="flex items-center justify-between gap-3">
              <span className="truncate font-medium">{site.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {t('docsCount', { count: site.documents })}
              </span>
            </a>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
