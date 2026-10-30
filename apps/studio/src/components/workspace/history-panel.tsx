'use client';

import { Button, cn } from '@knowledge-arch/ui/react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { GitCommitHorizontal, ScanText } from 'lucide-react';
import { useFormatter, useNow, useTranslations } from 'next-intl';
import { api, type HistoryEntry } from '@/lib/api';

const PAGE = 50;

interface Props {
  workspaceId: string;
  branch: string;
  path: string | null;
  /** Commit yang sedang dibuka di tampilan versi. */
  selected: string | null;
  blameActive: boolean;
  onSelect(entry: HistoryEntry, newer: HistoryEntry | null): void;
  onBlame(): void;
}

/** Timeline commit per file (SPEC 5.4 no. 8), terbaru di atas. */
export function HistoryPanel({
  workspaceId,
  branch,
  path,
  selected,
  blameActive,
  onSelect,
  onBlame,
}: Props) {
  const t = useTranslations('history');
  const format = useFormatter();
  // Waktu relatif ("5 menit lalu") diperbarui tiap menit.
  const now = useNow({ updateInterval: 60_000 });
  const query = useInfiniteQuery({
    queryKey: ['history', workspaceId, branch, path],
    enabled: path !== null,
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      api.history(workspaceId, { ref: branch, path: path ?? '', limit: PAGE, skip: pageParam }),
    getNextPageParam: (last, pages) =>
      last.entries.length < PAGE ? undefined : pages.length * PAGE,
  });
  const entries = query.data?.pages.flatMap((p) => p.entries) ?? [];

  if (!path) {
    return <p className="p-3 text-sm text-muted-foreground">{t('noFile')}</p>;
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-1.5">
        <span className="text-xs text-muted-foreground">
          {t('count', { count: entries.length, more: query.hasNextPage ? 'yes' : 'no' })}
        </span>
        <Button
          size="sm"
          variant="ghost"
          aria-pressed={blameActive}
          onClick={onBlame}
          className={cn(blameActive && 'bg-muted')}
        >
          <ScanText />
          {t('blame')}
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-1.5">
        {query.isPending ? (
          <p className="p-2 text-sm text-muted-foreground">{t('loading')}</p>
        ) : query.error ? (
          <p className="p-2 text-sm text-danger">{query.error.message}</p>
        ) : (
          <ol aria-label={t('title')} className="space-y-0.5">
            {entries.map((entry, i) => {
              const renamed = entry.path && entry.path !== path;
              return (
                <li key={entry.commit}>
                  <button
                    type="button"
                    data-commit={entry.commit}
                    aria-current={selected === entry.commit ? 'true' : undefined}
                    onClick={() => onSelect(entry, entries[i - 1] ?? null)}
                    className={cn(
                      'flex w-full gap-2 rounded-sm px-2 py-1.5 text-left hover:bg-muted',
                      selected === entry.commit && 'bg-accent-subtle hover:bg-accent-subtle',
                    )}
                  >
                    <GitCommitHorizontal className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 text-[13px] text-foreground">
                        {entry.subject}
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                        {entry.author.name} ·{' '}
                        <time dateTime={entry.date} title={entry.date}>
                          {format.relativeTime(new Date(entry.date), now)}
                        </time>{' '}
                        · <span className="font-mono">{entry.commit.slice(0, 7)}</span>
                        {i === 0 ? ` · ${t('latest')}` : ''}
                      </span>
                      {renamed ? (
                        <span className="block truncate text-xs text-muted-foreground">
                          {t('renamedFrom', { path: entry.path ?? '' })}
                        </span>
                      ) : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        )}
        {query.hasNextPage ? (
          <Button
            size="sm"
            variant="ghost"
            className="mt-1 w-full"
            disabled={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            {t('loadMore')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
