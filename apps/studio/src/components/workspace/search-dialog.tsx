'use client';

import { Dialog, DialogContent, DialogTitle, Input, cn } from '@knowledge-arch/ui/react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { FileText, Loader2, Search } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import { api, type SearchHit } from '@/lib/api';

interface Props {
  open: boolean;
  onOpenChange(open: boolean): void;
  workspaceId: string;
  branch: string;
  onOpen(path: string, line: number | null): void;
}

function Highlighted({ text, ranges }: { text: string; ranges: [number, number][] }) {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const [start, end] of ranges) {
    if (start > last) parts.push(text.slice(last, start));
    parts.push(
      <mark key={start} className="rounded-sm bg-warning/25 px-0.5 text-foreground">
        {text.slice(start, end)}
      </mark>,
    );
    last = end;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}

function useDebounced<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

const selectClass =
  'h-8 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** Pencarian global (SPEC 5.4 no. 11): full-text + filter folder/tag/author, dengan sorotan. */
export function SearchDialog({ open, onOpenChange, workspaceId, branch, onOpen }: Props) {
  const t = useTranslations('search');
  const [q, setQ] = useState('');
  const [folder, setFolder] = useState('');
  const [tag, setTag] = useState('');
  const [author, setAuthor] = useState('');
  const [active, setActive] = useState(0);
  const query = useDebounced(q, 200);
  const filtered = Boolean(folder || tag || author);

  const result = useQuery({
    queryKey: ['search', workspaceId, branch, query, folder, tag, author],
    queryFn: () =>
      api.search(workspaceId, {
        q: query,
        ref: branch,
        ...(folder && { folder }),
        ...(tag && { tag }),
        ...(author && { author }),
      }),
    enabled: open && (query.trim().length > 0 || filtered),
    placeholderData: keepPreviousData,
  });
  // Nilai filter dari indeks (juga saat belum ada kata kunci).
  const facets = useQuery({
    queryKey: ['search-facets', workspaceId, branch],
    queryFn: () => api.search(workspaceId, { q: '', ref: branch, limit: 1 }),
    enabled: open,
    staleTime: 30_000,
  });
  const options = facets.data?.facets ?? { tags: [], authors: [], folders: [] };
  const hits = query.trim() || filtered ? (result.data?.hits ?? []) : [];

  useEffect(() => setActive(0), [query, folder, tag, author]);

  const choose = (hit: SearchHit) => {
    onOpenChange(false);
    onOpen(hit.path, hit.snippet?.line ?? null);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((i) => (hits.length === 0 ? 0 : (i + step + hits.length) % hits.length));
    } else if (event.key === 'Enter' && hits[active]) {
      event.preventDefault();
      choose(hits[active]);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="top-[12%] max-w-2xl translate-y-0 p-0" onKeyDown={onKeyDown}>
        <DialogTitle className="sr-only">{t('title')}</DialogTitle>
        <div className="flex items-center gap-2 border-b border-border px-3">
          <Search className="size-4 text-muted-foreground" />
          <Input
            autoFocus
            value={q}
            onChange={(event) => setQ(event.target.value)}
            placeholder={t('placeholder')}
            aria-label={t('placeholder')}
            className="h-11 border-0 px-0 shadow-none focus-visible:ring-0"
          />
          {result.isFetching ? (
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
          ) : null}
        </div>
        <div className="flex gap-2 border-b border-border px-3 py-2">
          <select
            aria-label={t('folder')}
            value={folder}
            onChange={(e) => setFolder(e.target.value)}
            className={selectClass}
          >
            <option value="">{t('allFolders')}</option>
            {options.folders.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
          <select
            aria-label={t('tag')}
            value={tag}
            onChange={(e) => setTag(e.target.value)}
            className={selectClass}
          >
            <option value="">{t('allTags')}</option>
            {options.tags.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
          <select
            aria-label={t('author')}
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
            className={selectClass}
          >
            <option value="">{t('allAuthors')}</option>
            {options.authors.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </div>
        <ul role="listbox" aria-label={t('results')} className="max-h-[60vh] overflow-auto p-1.5">
          {!query.trim() && !filtered ? (
            <li className="px-3 py-6 text-center text-sm text-muted-foreground">{t('hint')}</li>
          ) : hits.length === 0 && !result.isFetching ? (
            <li className="px-3 py-6 text-center text-sm text-muted-foreground">{t('empty')}</li>
          ) : (
            hits.map((hit, i) => (
              <li key={hit.path} role="option" aria-selected={i === active}>
                <button
                  type="button"
                  onClick={() => choose(hit)}
                  onMouseEnter={() => setActive(i)}
                  className={cn(
                    'w-full space-y-0.5 rounded-md px-3 py-2 text-left',
                    i === active && 'bg-muted',
                  )}
                  data-testid="search-hit"
                >
                  <span className="flex items-center gap-2 text-sm font-medium">
                    <FileText className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate">{hit.title}</span>
                    {hit.tags.map((tg) => (
                      <span
                        key={tg}
                        className="rounded-full bg-accent-subtle px-1.5 text-[10px] font-normal text-accent"
                      >
                        {tg}
                      </span>
                    ))}
                  </span>
                  {hit.snippet ? (
                    <span className="line-clamp-2 block text-xs text-muted-foreground">
                      <Highlighted text={hit.snippet.text} ranges={hit.snippet.highlights} />
                    </span>
                  ) : null}
                  <span className="block truncate font-mono text-[11px] text-muted-foreground">
                    {hit.path}
                    {hit.snippet ? `:${hit.snippet.line}` : ''}
                    {hit.lastAuthor ? ` · ${hit.lastAuthor}` : ''}
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
