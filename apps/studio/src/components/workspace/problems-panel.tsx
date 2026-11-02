'use client';

import { cn } from '@knowledge-arch/ui/react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CircleX, FileText, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { api, type Problem } from '@/lib/api';

interface Props {
  workspaceId: string;
  branch: string;
  selectedPath: string | null;
  onOpen(path: string, line: number): void;
}

export function useProblems(workspaceId: string, branch: string) {
  return useQuery({
    queryKey: ['problems', workspaceId, branch],
    queryFn: () => api.problems(workspaceId, branch),
    refetchInterval: 30_000,
  });
}

/**
 * Panel "Problems" (SPEC 5.4 no. 12): sintaks MDX, frontmatter, tautan dokumen, anchor, gambar,
 * dan `_category_.json` di seluruh branch, dari versi tersimpan.
 */
export function ProblemsPanel({ workspaceId, branch, selectedPath, onOpen }: Props) {
  const t = useTranslations('problems');
  const [onlyCurrent, setOnlyCurrent] = useState(false);
  const query = useProblems(workspaceId, branch);
  const problems = query.data?.problems ?? [];
  const groups = useMemo(() => {
    const map = new Map<string, Problem[]>();
    for (const p of problems) {
      if (onlyCurrent && p.path !== selectedPath) continue;
      map.set(p.path, [...(map.get(p.path) ?? []), p]);
    }
    return [...map];
  }, [problems, onlyCurrent, selectedPath]);
  const errors = problems.filter((p) => p.severity === 'error').length;

  return (
    <div className="flex h-full flex-col" data-testid="problems-panel">
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2 text-xs">
        <span className="flex items-center gap-1 text-danger">
          <CircleX className="size-3.5" />
          {errors}
        </span>
        <span className="flex items-center gap-1 text-warning">
          <AlertTriangle className="size-3.5" />
          {problems.length - errors}
        </span>
        {query.isFetching ? (
          <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
        ) : null}
        <label className="ml-auto flex items-center gap-1.5 text-muted-foreground">
          <input
            type="checkbox"
            checked={onlyCurrent}
            disabled={!selectedPath}
            onChange={(event) => setOnlyCurrent(event.target.checked)}
          />
          {t('onlyCurrent')}
        </label>
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-1.5">
        {query.isPending ? (
          <p className="p-2 text-sm text-muted-foreground">{t('loading')}</p>
        ) : query.error ? (
          <p className="p-2 text-sm text-danger">{t('error', { message: query.error.message })}</p>
        ) : groups.length === 0 ? (
          <p className="p-2 text-sm text-muted-foreground">{t('none')}</p>
        ) : (
          groups.map(([path, items]) => (
            <section key={path} className="mb-2">
              <h3
                className={cn(
                  'flex items-center gap-1.5 px-1.5 py-1 font-mono text-[11px] text-muted-foreground',
                  path === selectedPath && 'text-foreground',
                )}
                title={path}
              >
                <FileText className="size-3 shrink-0" />
                <span className="truncate">{path}</span>
              </h3>
              <ul>
                {items.map((p, i) => (
                  <li key={`${p.line}-${i}`}>
                    <button
                      type="button"
                      onClick={() => onOpen(p.path, p.line)}
                      data-testid="problem"
                      data-code={p.code}
                      className="flex w-full items-start gap-1.5 rounded-sm px-1.5 py-1 text-left text-[12px] hover:bg-muted"
                    >
                      {p.severity === 'error' ? (
                        <CircleX className="mt-0.5 size-3.5 shrink-0 text-danger" />
                      ) : (
                        <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" />
                      )}
                      <span className="min-w-0 flex-1 break-words">
                        {t(`code.${p.code}`)}: {p.message}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                        {p.line}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
      <p className="shrink-0 border-t border-border p-2 text-[11px] text-muted-foreground">
        {t('savedOnly')}
      </p>
    </div>
  );
}
