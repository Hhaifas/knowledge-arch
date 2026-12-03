'use client';

import { Button, cn } from '@knowledge-arch/ui/react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, Eye, Globe, PanelRight, PencilLine } from 'lucide-react';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { Group, Panel, Separator, usePanelRef } from 'react-resizable-panels';
import { AppHeader } from '@/components/app-header';
import {
  ACTIVITY_KINDS,
  activityTotal,
  editorHref,
  readerUrlForSource,
  readerUrlForVisit,
} from '@/lib/analytics';
import { api, type AnalyticsDays } from '@/lib/api';
import { PORTAL_URL, READER_URL, readerSiteUrl } from '@/lib/reader-url';
import { readerOrigin, type ReaderPage } from '@/lib/reader-bridge';
import { StackedBars, StatTile, TrendChart } from './charts';
import { ReaderPanel } from './reader-panel';

const RANGES: AnalyticsDays[] = [7, 30, 90];

function Section({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('rounded-lg border border-border bg-background p-4', className)}>
      <h2 className="text-sm font-semibold">{title}</h2>
      {description ? <p className="mt-0.5 text-xs text-muted-foreground">{description}</p> : null}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-muted-foreground">{children}</p>;
}

/**
 * Dashboard analitik workspace (D-060): kunjungan reader, aktivitas studio, kesehatan konten,
 * dan panel situs Reader di sampingnya. Klik halaman/dokumen membuka halaman itu di panel.
 */
export function AnalyticsView({ workspaceId }: { workspaceId: string }) {
  const t = useTranslations('analytics');
  const format = useFormatter();
  const [days, setDays] = useState<AnalyticsDays>(30);
  const [target, setTarget] = useState<{ url: string; nonce: number } | null>(null);
  const [current, setCurrent] = useState<ReaderPage | null>(null);
  const [readerOpen, setReaderOpen] = useState(true);
  const readerPanel = usePanelRef();

  const workspace = useQuery({
    queryKey: ['workspace', workspaceId],
    queryFn: () => api.getWorkspace(workspaceId),
  });
  const build = useQuery({
    queryKey: ['build', workspaceId],
    queryFn: () => api.buildStatus(workspaceId),
  });
  const reader = useQuery({
    queryKey: ['analytics', 'reader', workspaceId, days],
    queryFn: () => api.analyticsReader(workspaceId, days),
  });
  const activity = useQuery({
    queryKey: ['analytics', 'activity', workspaceId, days],
    queryFn: () => api.analyticsActivity(workspaceId, days),
  });
  const content = useQuery({
    queryKey: ['analytics', 'content', workspaceId],
    queryFn: () => api.analyticsContent(workspaceId),
  });

  const origin = readerOrigin(READER_URL, workspaceId);
  const homeUrl = readerSiteUrl(READER_URL, workspaceId, '/');
  const n = (value: number) => format.number(value);
  const formatDay = (day: string) =>
    day
      ? format.dateTime(new Date(`${day}T00:00:00Z`), {
          day: 'numeric',
          month: 'short',
          timeZone: 'UTC',
        })
      : '';

  const open = (url: string | null) => {
    if (!url) return;
    setTarget({ url, nonce: Date.now() });
    if (!readerOpen) readerPanel.current?.expand();
  };

  const viewsByPath = useMemo(
    () => new Map((reader.data?.topPages ?? []).map((p) => [p.path, p.views])),
    [reader.data],
  );
  const viewsFor = useCallback((path: string) => viewsByPath.get(path) ?? null, [viewsByPath]);

  const studioTotal = (activity.data?.daily ?? []).reduce((sum, d) => sum + activityTotal(d), 0);
  const dayList = reader.data?.daily.map((d) => d.day) ?? [];

  return (
    <div className="flex h-dvh flex-col">
      <AppHeader
        actions={
          <>
            <Button asChild variant="ghost" size="icon" title={t('portal')}>
              <a href={PORTAL_URL} target="_blank" rel="noopener" aria-label={t('portal')}>
                <Globe />
              </a>
            </Button>
            <div
              role="radiogroup"
              aria-label={t('range')}
              className="flex gap-0.5 rounded-md bg-muted p-0.5"
            >
              {RANGES.map((r) => (
                <button
                  key={r}
                  type="button"
                  role="radio"
                  aria-checked={days === r}
                  onClick={() => setDays(r)}
                  className={cn(
                    'rounded-sm px-2 py-0.5 text-xs text-muted-foreground',
                    days === r && 'bg-background text-foreground shadow-sm',
                  )}
                >
                  {t('days', { count: r })}
                </button>
              ))}
            </div>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('reader.toggle')}
              title={t('reader.toggle')}
              aria-pressed={readerOpen}
              onClick={() =>
                readerOpen ? readerPanel.current?.collapse() : readerPanel.current?.expand()
              }
            >
              <PanelRight />
            </Button>
          </>
        }
      >
        <Link
          href={`/w/${workspaceId}`}
          className="flex items-center gap-1 rounded-md px-1.5 py-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          title={t('back')}
          aria-label={t('back')}
        >
          <ChevronLeft className="size-4" />
        </Link>
        <span className="truncate font-medium">{workspace.data?.name ?? '…'}</span>
        <h1 className="text-sm font-normal text-muted-foreground">
          <span aria-hidden="true">/ </span>
          {t('title')}
        </h1>
      </AppHeader>

      <Group orientation="horizontal" className="min-h-0 flex-1" id="ka-analytics-layout">
        <Panel defaultSize="58" minSize="35">
          <main id="main" className="h-full overflow-auto bg-surface">
            <div className="mx-auto grid max-w-5xl gap-4 p-4">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
                <StatTile
                  label={t('kpi.views')}
                  value={reader.data ? n(reader.data.totals.views) : '…'}
                />
                <StatTile
                  label={t('kpi.visitors')}
                  value={reader.data ? n(reader.data.totals.visitors) : '…'}
                  hint={t('kpi.visitorsHint')}
                />
                <StatTile label={t('kpi.changes')} value={activity.data ? n(studioTotal) : '…'} />
                <StatTile
                  label={t('kpi.documents')}
                  value={content.data ? n(content.data.documents) : '…'}
                />
                <StatTile
                  label={t('kpi.problems')}
                  value={content.data ? n(content.data.problems.total) : '…'}
                  hint={
                    content.data
                      ? t('kpi.problemsHint', {
                          errors: content.data.problems.errors,
                          warnings: content.data.problems.warnings,
                        })
                      : undefined
                  }
                />
              </div>

              <Section title={t('visits.title')} description={t('visits.description')}>
                {reader.isError ? (
                  <Empty>{t('error')}</Empty>
                ) : !reader.data ? (
                  <Empty>{t('loading')}</Empty>
                ) : reader.data.totals.views === 0 ? (
                  <Empty>{t('visits.empty')}</Empty>
                ) : (
                  <TrendChart
                    days={dayList}
                    series={[
                      {
                        key: 'views',
                        label: t('kpi.views'),
                        color: 'var(--series-1)',
                        values: reader.data.daily.map((d) => d.views),
                      },
                      {
                        key: 'visitors',
                        label: t('kpi.visitors'),
                        color: 'var(--series-2)',
                        values: reader.data.daily.map((d) => d.visitors),
                      },
                    ]}
                    formatDay={formatDay}
                    formatNumber={n}
                    label={t('visits.title')}
                    tableLabel={t('showTable')}
                    dayLabel={t('day')}
                  />
                )}
              </Section>

              <div className="grid gap-4 lg:grid-cols-2">
                <Section title={t('pages.title')} description={t('pages.description')}>
                  {reader.data && reader.data.topPages.length > 0 ? (
                    <ol className="divide-y divide-border text-sm">
                      {reader.data.topPages.map((p) => (
                        <li key={p.path} className="flex items-center gap-2 py-1.5">
                          <button
                            type="button"
                            onClick={() => open(readerUrlForVisit(origin, p.path))}
                            className={cn(
                              'min-w-0 flex-1 truncate text-left hover:underline',
                              current?.path === p.path && 'font-medium text-accent',
                            )}
                            title={t('pages.openInReader')}
                          >
                            {p.path}
                          </button>
                          <span className="tabular-nums text-muted-foreground">{n(p.views)}</span>
                          {p.source ? (
                            <Link
                              href={editorHref(workspaceId, p.source)}
                              aria-label={t('editFile', { path: p.source })}
                              title={t('editFile', { path: p.source })}
                              className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                            >
                              <PencilLine className="size-3.5" />
                            </Link>
                          ) : null}
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <Empty>{t('pages.empty')}</Empty>
                  )}
                </Section>
                <Section title={t('referrers.title')} description={t('referrers.description')}>
                  {reader.data && reader.data.referrers.length > 0 ? (
                    <ol className="divide-y divide-border text-sm">
                      {reader.data.referrers.map((r) => (
                        <li key={r.host} className="flex justify-between gap-2 py-1.5">
                          <span className="truncate">{r.host}</span>
                          <span className="tabular-nums text-muted-foreground">{n(r.views)}</span>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <Empty>{t('referrers.empty')}</Empty>
                  )}
                </Section>
              </div>

              <Section title={t('activity.title')} description={t('activity.description')}>
                {activity.isError ? (
                  <Empty>{t('error')}</Empty>
                ) : !activity.data ? (
                  <Empty>{t('loading')}</Empty>
                ) : studioTotal === 0 ? (
                  <Empty>{t('activity.empty')}</Empty>
                ) : (
                  <StackedBars
                    days={activity.data.daily.map((d) => d.day)}
                    series={ACTIVITY_KINDS.map((kind, i) => ({
                      key: kind,
                      label: t(`activity.kind.${kind}`),
                      color: `var(--series-${i + 1})`,
                      values: activity.data.daily.map((d) => d[kind]),
                    }))}
                    formatDay={formatDay}
                    formatNumber={n}
                    label={t('activity.title')}
                    tableLabel={t('showTable')}
                    dayLabel={t('day')}
                  />
                )}
              </Section>

              <div className="grid gap-4 lg:grid-cols-2">
                <Section title={t('contributors.title')}>
                  {activity.data && activity.data.byUser.length > 0 ? (
                    <ol className="divide-y divide-border text-sm">
                      {activity.data.byUser.map((u) => (
                        <li key={u.userId} className="flex justify-between gap-2 py-1.5">
                          <span className="truncate">{u.name ?? t('unknownUser')}</span>
                          <span className="tabular-nums text-muted-foreground">{n(u.count)}</span>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <Empty>{t('activity.empty')}</Empty>
                  )}
                </Section>
                <Section title={t('recent.title')}>
                  {activity.data && activity.data.recent.length > 0 ? (
                    <ol className="divide-y divide-border text-sm">
                      {activity.data.recent.map((r, i) => (
                        <li key={`${r.createdAt}-${i}`} className="py-1.5">
                          <div className="flex justify-between gap-2">
                            <span className="truncate">
                              <span className="font-medium">{r.userName ?? t('unknownUser')}</span>{' '}
                              <code className="text-xs text-muted-foreground">{r.action}</code>
                            </span>
                            <time
                              dateTime={r.createdAt}
                              className="shrink-0 text-xs text-muted-foreground"
                            >
                              {format.relativeTime(new Date(r.createdAt))}
                            </time>
                          </div>
                          {r.target ? (
                            <div className="truncate text-xs text-muted-foreground">{r.target}</div>
                          ) : null}
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <Empty>{t('activity.empty')}</Empty>
                  )}
                </Section>
              </div>

              <Section title={t('content.title')} description={t('content.description')}>
                {content.isError ? (
                  <Empty>{t('error')}</Empty>
                ) : !content.data ? (
                  <Empty>{t('content.loading')}</Empty>
                ) : (
                  <div className="grid gap-4 lg:grid-cols-2">
                    <div>
                      <dl className="grid grid-cols-2 gap-2 text-sm">
                        {(['md', 'mdx', 'images', 'other'] as const).map((kind) => (
                          <div key={kind} className="rounded-md bg-surface px-2.5 py-1.5">
                            <dt className="text-xs text-muted-foreground">
                              {t(`content.kind.${kind}`)}
                            </dt>
                            <dd className="font-semibold tabular-nums">
                              {n(content.data.byKind[kind])}
                            </dd>
                          </div>
                        ))}
                      </dl>
                      <h3 className="mt-4 text-xs font-semibold text-muted-foreground">
                        {t('content.problems')}
                      </h3>
                      {content.data.problems.total === 0 ? (
                        <p className="mt-1 text-sm text-muted-foreground">
                          {t('content.noProblems')}
                        </p>
                      ) : (
                        <ul className="mt-1 text-sm">
                          {Object.entries(content.data.problems.byCode).map(([code, count]) => (
                            <li key={code} className="flex justify-between gap-2 py-0.5">
                              <code className="text-xs">{code}</code>
                              <span className="tabular-nums text-muted-foreground">{n(count)}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <div>
                      <h3 className="text-xs font-semibold text-muted-foreground">
                        {t('content.stale', { days: content.data.staleDays })}
                      </h3>
                      {content.data.stale.length === 0 ? (
                        <p className="mt-1 text-sm text-muted-foreground">{t('content.noStale')}</p>
                      ) : (
                        <ul className="mt-1 divide-y divide-border text-sm">
                          {content.data.stale.map((d) => (
                            <li key={d.path} className="flex items-center gap-2 py-1.5">
                              <span className="min-w-0 flex-1 truncate" title={d.path}>
                                {d.path}
                              </span>
                              <span className="shrink-0 text-xs text-muted-foreground">
                                {format.relativeTime(new Date(d.updatedAt))}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  open(readerUrlForSource(READER_URL, workspaceId, d.path))
                                }
                                aria-label={t('pages.openInReader')}
                                title={t('pages.openInReader')}
                                className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                              >
                                <Eye className="size-3.5" />
                              </button>
                              <Link
                                href={editorHref(workspaceId, d.path)}
                                aria-label={t('editFile', { path: d.path })}
                                title={t('editFile', { path: d.path })}
                                className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                              >
                                <PencilLine className="size-3.5" />
                              </Link>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                )}
              </Section>
            </div>
          </main>
        </Panel>
        <Separator className="w-px bg-border transition-colors hover:bg-accent data-[separator=active]:bg-accent" />
        <Panel
          panelRef={readerPanel}
          defaultSize="42"
          minSize="25"
          collapsible
          collapsedSize="0"
          onResize={(size) => setReaderOpen(size.asPercentage > 0)}
        >
          <aside aria-label={t('reader.title')} className="h-full">
            <ReaderPanel
              workspaceId={workspaceId}
              origin={origin}
              homeUrl={homeUrl}
              target={target}
              siteBuilt={build.data ? Boolean(build.data.siteBuiltAt) : undefined}
              viewsFor={viewsFor}
              onPage={setCurrent}
            />
          </aside>
        </Panel>
      </Group>
    </div>
  );
}
