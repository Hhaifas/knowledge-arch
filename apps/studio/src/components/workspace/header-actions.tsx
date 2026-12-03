'use client';

import { Button, cn } from '@knowledge-arch/ui/react';
import {
  ChartColumn,
  ExternalLink,
  Hammer,
  Loader2,
  Rocket,
  Search,
  Settings,
  TextSearch,
} from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { useBuild } from '@/hooks/use-build';
import { DEFAULT_BRANCH } from '@/lib/api';
import { READER_URL, readerSiteUrl } from '@/lib/reader-url';
import { BuildStatusBadge } from './build-status';

interface Props {
  workspaceId: string;
  branch: string;
  canWrite: boolean;
  build: ReturnType<typeof useBuild>;
  /** Path halaman dokumen aktif di situs; null bila tidak ada (cabang lain, bukan dokumen). */
  readerPath: string | null;
  onPalette(): void;
  onSearch(): void;
  onPublish(): void;
}

/** Tombol di kanan header workspace: palette, cari, publish, buka reader, build, analitik, settings. */
export function HeaderActions({
  workspaceId,
  branch,
  canWrite,
  build,
  readerPath,
  onPalette,
  onSearch,
  onPublish,
}: Props) {
  const t = useTranslations();
  const hasSite = Boolean(build.status?.siteBuiltAt);
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        onClick={onPalette}
        title="Ctrl+K"
        aria-label={`${t('palette.title')} Ctrl K`}
        aria-keyshortcuts="Control+K"
      >
        <Search />
        <kbd className="hidden font-mono text-[11px] text-muted-foreground lg:inline">Ctrl K</kbd>
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={onSearch}
        title="Ctrl+Shift+F"
        aria-label={t('search.title')}
        data-testid="search-open"
      >
        <TextSearch />
      </Button>
      {branch !== DEFAULT_BRANCH ? (
        <Button
          variant="primary"
          size="sm"
          disabled={!canWrite}
          onClick={onPublish}
          data-testid="publish-open"
        >
          <Rocket />
          <span className="hidden md:inline">{t('branches.publish')}</span>
        </Button>
      ) : null}
      {hasSite ? (
        // Situs hasil build workspace, bukan dev server reader (D-054).
        <Button
          variant="ghost"
          size="sm"
          asChild
          className={cn(!readerPath && 'pointer-events-none opacity-50')}
        >
          <a
            href={readerSiteUrl(READER_URL, workspaceId, readerPath)}
            target="_blank"
            rel="noreferrer"
            aria-disabled={!readerPath}
            data-testid="open-reader"
          >
            <ExternalLink />
            <span className="hidden md:inline">{t('header.openReader')}</span>
          </a>
        </Button>
      ) : (
        // Span pembungkus: tombol disabled tidak memicu hover, jadi title ditaruh di luar.
        <span title={t('header.noBuild')} className="inline-flex">
          <Button
            variant="ghost"
            size="sm"
            disabled
            aria-describedby="open-reader-hint"
            data-testid="open-reader"
          >
            <ExternalLink />
            <span className="hidden md:inline">{t('header.openReader')}</span>
          </Button>
          <span id="open-reader-hint" className="sr-only">
            {t('header.noBuild')}
          </span>
        </span>
      )}
      <BuildStatusBadge status={build.status} />
      <Button variant="ghost" size="sm" disabled={!canWrite || build.busy} onClick={build.start}>
        {build.busy ? <Loader2 className="animate-spin" /> : <Hammer />}
        <span className="hidden md:inline">{t('header.build')}</span>
      </Button>
      <Button variant="ghost" size="icon" asChild>
        <Link
          href={`/w/${workspaceId}/analytics`}
          aria-label={t('analytics.title')}
          title={t('analytics.title')}
          data-testid="open-analytics"
        >
          <ChartColumn />
        </Link>
      </Button>
      <Button variant="ghost" size="icon" asChild>
        <Link
          href={`/w/${workspaceId}/settings`}
          aria-label={t('settings.title')}
          title={t('settings.title')}
        >
          <Settings />
        </Link>
      </Button>
    </>
  );
}
