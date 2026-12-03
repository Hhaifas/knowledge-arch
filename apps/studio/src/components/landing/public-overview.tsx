'use client';

import { buttonVariants, cn } from '@knowledge-arch/ui/react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { StatTile, TrendChart } from '@/components/analytics/charts';
import { readerUrlForVisit } from '@/lib/analytics';
import { api, type AnalyticsDays, type PublicOverview as Overview } from '@/lib/api';
import { READER_URL } from '@/lib/reader-url';
import { readerOrigin } from '@/lib/reader-bridge';
import { siteHome, usePublicOverview } from './use-public-overview';

const RANGES: AnalyticsDays[] = [7, 30, 90];

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-border bg-background p-4">
      <h3 className="text-sm font-semibold">{title}</h3>
      <div className="mt-3">{children}</div>
    </div>
  );
}

type Card = { id: string; name: string; site: Overview['workspaces'][number] | undefined };

/**
 * Section kedua landing (D-065): situs dokumentasi yang sudah terbit beserta statistik
 * kunjungannya, memakai komponen grafik dashboard analitik. Publik, tanpa data penulis.
 * Pengguna yang login juga melihat workspace miliknya yang belum terbit (D-066), urut seperti
 * dashboard studio; pengunjung anonim hanya melihat yang terbit (D-061).
 */
export function PublicOverview({ signedIn }: { signedIn: boolean }) {
  const t = useTranslations('landing.overview');
  const tl = useTranslations('landing');
  const format = useFormatter();
  const [days, setDays] = useState<AnalyticsDays>(30);
  const overview = usePublicOverview(days);
  const data = overview.data;
  // Cookie sesi bisa kedaluwarsa: 401 berarti tampil seperti pengunjung anonim.
  const mine = useQuery({
    queryKey: ['workspaces'],
    queryFn: api.listWorkspaces,
    enabled: signedIn,
    retry: false,
  });
  const own = mine.data?.workspaces ?? [];
  const published = new Map((data?.workspaces ?? []).map((w) => [w.id, w]));
  const cards: Card[] = [
    ...own.map((w) => ({ id: w.id, name: w.name, site: published.get(w.id) })),
    ...(data?.workspaces ?? [])
      .filter((w) => !own.some((o) => o.id === w.id))
      .map((w) => ({ id: w.id, name: w.name, site: w })),
  ];
  const n = (value: number) => format.number(value);
  const formatDay = (day: string) =>
    day
      ? format.dateTime(new Date(`${day}T00:00:00Z`), {
          day: 'numeric',
          month: 'short',
          timeZone: 'UTC',
        })
      : '';

  return (
    <section
      id="dokumentasi"
      aria-labelledby="overview-title"
      className="scroll-mt-16 border-b border-border bg-surface"
    >
      <div className="mx-auto max-w-6xl px-4 py-16">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 id="overview-title" className="text-2xl font-semibold tracking-tight">
              {t('title')}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">{t('subtitle')}</p>
          </div>
          <div
            role="radiogroup"
            aria-label={t('range')}
            className="flex gap-0.5 rounded-md bg-muted p-0.5"
          >
            {RANGES.map((range) => (
              <button
                key={range}
                type="button"
                role="radio"
                aria-checked={days === range}
                onClick={() => setDays(range)}
                className={cn(
                  'rounded px-2.5 py-1 text-xs font-medium text-muted-foreground hover:text-foreground',
                  days === range && 'bg-background text-foreground shadow-sm',
                )}
              >
                {t('days', { count: range })}
              </button>
            ))}
          </div>
        </div>

        {overview.isError ? (
          <p className="mt-8 text-sm text-muted-foreground">{t('error')}</p>
        ) : !data ? (
          <p className="mt-8 text-sm text-muted-foreground" aria-busy="true">
            {t('loading')}
          </p>
        ) : cards.length === 0 ? (
          <p className="mt-8 rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
            {t('empty')}
          </p>
        ) : (
          <div className="mt-8 grid gap-4">
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {cards.map(({ id, name, site }) => (
                <li
                  key={id}
                  className="flex flex-col gap-1 rounded-lg border border-border bg-background p-5 shadow-sm"
                >
                  <h3 className="font-medium">{name}</h3>
                  {site ? (
                    <>
                      <p className="text-sm text-muted-foreground">
                        {tl('docsCount', { count: site.documents })} ·{' '}
                        {t('updated', {
                          date: format.dateTime(new Date(site.updatedAt ?? site.builtAt), {
                            dateStyle: 'medium',
                          }),
                        })}
                      </p>
                      <a
                        href={siteHome(id)}
                        className={cn(
                          buttonVariants({ variant: 'primary', size: 'sm' }),
                          'mt-3 self-start',
                        )}
                      >
                        {t('open')}
                        <ArrowRight />
                      </a>
                    </>
                  ) : (
                    <>
                      <p className="text-sm text-muted-foreground">
                        <span className="rounded-full bg-muted px-2 py-0.5 text-xs">
                          {t('unpublished')}
                        </span>{' '}
                        {t('unpublishedHint')}
                      </p>
                      <Link
                        href={`/w/${id}`}
                        className={cn(
                          buttonVariants({ variant: 'secondary', size: 'sm' }),
                          'mt-3 self-start',
                        )}
                      >
                        {t('openInStudio')}
                        <ArrowRight />
                      </Link>
                    </>
                  )}
                </li>
              ))}
            </ul>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <StatTile label={t('kpi.workspaces')} value={n(data.totals.workspaces)} />
              <StatTile label={t('kpi.documents')} value={n(data.totals.documents)} />
              <StatTile
                label={t('kpi.views')}
                value={n(data.totals.views)}
                hint={t('days', { count: days })}
              />
            </div>

            <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
              <Panel title={t('visits')}>
                {data.totals.views === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">
                    {t('visitsEmpty')}
                  </p>
                ) : (
                  <TrendChart
                    days={data.daily.map((d) => d.day)}
                    series={[
                      {
                        key: 'views',
                        label: t('kpi.views'),
                        color: 'var(--series-1)',
                        values: data.daily.map((d) => d.views),
                      },
                    ]}
                    formatDay={formatDay}
                    formatNumber={n}
                    label={t('visits')}
                    tableLabel={t('showTable')}
                    dayLabel={t('day')}
                  />
                )}
              </Panel>
              <Panel title={t('top')}>
                {data.topDocuments.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">
                    {t('visitsEmpty')}
                  </p>
                ) : (
                  <ol className="divide-y divide-border text-sm">
                    {data.topDocuments.map((d) => {
                      const url = readerUrlForVisit(
                        readerOrigin(READER_URL, d.workspaceId),
                        d.path,
                      );
                      return (
                        <li
                          key={`${d.workspaceId}:${d.path}`}
                          className="flex items-center gap-2 py-1.5"
                        >
                          <span className="min-w-0 flex-1 truncate">
                            {url ? (
                              <a href={url} className="hover:underline">
                                {d.path}
                              </a>
                            ) : (
                              d.path
                            )}
                            <span className="ml-1 text-xs text-muted-foreground">
                              · {d.workspaceName}
                            </span>
                          </span>
                          <span className="tabular-nums text-muted-foreground">{n(d.views)}</span>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </Panel>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
