'use client';

import { Button } from '@knowledge-arch/ui/react';
import { AlertTriangle, ExternalLink, Home, PencilLine, RotateCw } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { editorHref } from '@/lib/analytics';
import { READER_FRAME_SANDBOX, parseReaderMessage, type ReaderPage } from '@/lib/reader-bridge';

interface Props {
  workspaceId: string;
  /** Origin situs reader workspace; null bila template URL tidak valid. */
  origin: string | null;
  homeUrl: string;
  /** URL yang diminta dashboard (klik halaman/dokumen); `nonce` memaksa muat ulang. */
  target: { url: string; nonce: number } | null;
  siteBuilt: boolean | undefined;
  /** Jumlah kunjungan halaman yang sedang dibuka (bila ada di data rentang aktif). */
  viewsFor: (path: string) => number | null;
  onPage: (page: ReaderPage | null) => void;
}

/**
 * Panel situs Reader di dashboard (D-059). Iframe lintas origin tersandbox; studio hanya
 * mendengar pesan `ka:reader-page` dari origin situs dan dari iframe ini sendiri.
 */
export function ReaderPanel({
  workspaceId,
  origin,
  homeUrl,
  target,
  siteBuilt,
  viewsFor,
  onPage,
}: Props) {
  const t = useTranslations('analytics.reader');
  const frame = useRef<HTMLIFrameElement>(null);
  const [src, setSrc] = useState(homeUrl);
  const [reloads, setReloads] = useState(0);
  const [page, setPage] = useState<ReaderPage | null>(null);

  useEffect(() => {
    if (target) {
      setSrc(target.url);
      setReloads((n) => n + 1);
    }
  }, [target]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      const message = parseReaderMessage(event, origin);
      if (!message) return;
      setPage(message);
      onPage(message);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [origin, onPage]);

  const navigate = (url: string) => {
    setPage(null);
    onPage(null);
    setSrc(url);
    setReloads((n) => n + 1);
  };

  if (siteBuilt === false || !origin) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="max-w-xs text-sm text-muted-foreground">
          {origin ? t('notBuilt') : t('invalidUrl')}
        </p>
        <Button asChild size="sm">
          <Link href={`/w/${workspaceId}`}>{t('openWorkspace')}</Link>
        </Button>
      </div>
    );
  }

  const views = page ? viewsFor(page.path) : null;
  const otherSite = page?.site != null && page.site !== workspaceId;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-1 border-b border-border px-2">
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('home')}
          title={t('home')}
          onClick={() => navigate(homeUrl)}
        >
          <Home />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('reload')}
          title={t('reload')}
          onClick={() => setReloads((n) => n + 1)}
        >
          <RotateCw />
        </Button>
        <div className="min-w-0 flex-1 px-1" aria-live="polite">
          <div className="truncate text-sm font-medium">{page?.title ?? t('untracked')}</div>
          {page ? (
            <div className="truncate text-xs text-muted-foreground">
              {views === null ? t('viewsUnknown') : t('views', { count: views })}
            </div>
          ) : null}
        </div>
        {page?.source && !otherSite ? (
          <Button variant="ghost" size="sm" asChild>
            <Link href={editorHref(workspaceId, page.source)} data-testid="reader-edit">
              <PencilLine />
              <span className="hidden lg:inline">{t('edit')}</span>
            </Link>
          </Button>
        ) : null}
        <Button variant="ghost" size="icon" asChild>
          <a
            href={src}
            target="_blank"
            rel="noreferrer"
            aria-label={t('newTab')}
            title={t('newTab')}
          >
            <ExternalLink />
          </a>
        </Button>
      </div>
      {otherSite ? (
        <p className="flex items-center gap-1.5 border-b border-border bg-surface px-3 py-1.5 text-xs text-muted-foreground">
          <AlertTriangle className="size-3.5 shrink-0" />
          {t('otherSite')}
        </p>
      ) : null}
      <iframe
        ref={frame}
        key={reloads}
        src={src}
        title={t('title')}
        sandbox={READER_FRAME_SANDBOX}
        referrerPolicy="no-referrer"
        className="min-h-0 w-full flex-1 bg-white"
        data-testid="reader-frame"
      />
    </div>
  );
}
