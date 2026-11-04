'use client';

import { cn } from '@knowledge-arch/ui/react';
import { CircleCheck, CircleDashed, CircleX, Loader2 } from 'lucide-react';
import { useFormatter, useNow, useTranslations } from 'next-intl';
import type { BuildStatus } from '@/lib/api';

export type BuildDisplay = 'none' | 'queued' | 'building' | 'success' | 'failed';

/**
 * Status build terakhir untuk ditampilkan: status antrean bila ada, selain itu situs yang
 * sudah ada di disk (antrean in-memory kosong setelah API restart).
 */
export function buildDisplay(status: BuildStatus | undefined): {
  state: BuildDisplay;
  at: string | null;
} {
  if (!status) return { state: 'none', at: null };
  switch (status.state) {
    case 'queued':
      return { state: 'queued', at: status.requestedAt };
    case 'building':
      return { state: 'building', at: status.startedAt };
    case 'success':
      return { state: 'success', at: status.finishedAt ?? status.siteBuiltAt };
    case 'failed':
      return { state: 'failed', at: status.finishedAt };
    default:
      return status.siteBuiltAt
        ? { state: 'success', at: status.siteBuiltAt }
        : { state: 'none', at: null };
  }
}

const ICONS = {
  none: CircleDashed,
  queued: Loader2,
  building: Loader2,
  success: CircleCheck,
  failed: CircleX,
} as const;

/** Lencana status build reader terakhir di header workspace. */
export function BuildStatusBadge({ status }: { status: BuildStatus | undefined }) {
  const t = useTranslations('header');
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const { state, at } = buildDisplay(status);
  const Icon = ICONS[state];
  const label = t(`buildState.${state}`);
  const when = at ? format.relativeTime(new Date(at), now) : null;
  const error = state === 'failed' ? status?.error?.split('\n')[0] : undefined;

  return (
    <span
      role="status"
      aria-live="polite"
      data-testid="build-status"
      data-state={state}
      title={error ?? (when ? `${label} · ${when}` : label)}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md px-2 text-xs',
        state === 'success' && 'text-success',
        state === 'failed' && 'text-danger',
        (state === 'none' || state === 'queued' || state === 'building') && 'text-muted-foreground',
      )}
    >
      <Icon
        aria-hidden
        className={cn('size-3.5', (state === 'queued' || state === 'building') && 'animate-spin')}
      />
      <span className="hidden lg:inline">
        {t('buildStatus', { state: label })}
        {when ? <span className="text-muted-foreground"> · {when}</span> : null}
      </span>
      <span className="sr-only lg:hidden">{t('buildStatus', { state: label })}</span>
    </span>
  );
}
