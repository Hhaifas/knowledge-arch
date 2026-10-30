'use client';

import { Button, cn } from '@knowledge-arch/ui/react';
import { useQuery } from '@tanstack/react-query';
import { ScanText, X } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useMemo } from 'react';
import { api, type CommitInfo } from '@/lib/api';

interface Props {
  workspaceId: string;
  branch: string;
  path: string;
  onClose(): void;
}

/** Blame: commit dan author terakhir untuk setiap baris versi tersimpan. */
export function BlameView({ workspaceId, branch, path, onClose }: Props) {
  const t = useTranslations('history');
  const format = useFormatter();
  const blame = useQuery({
    queryKey: ['blame', workspaceId, branch, path],
    queryFn: () => api.blame(workspaceId, path, branch),
  });
  // Isi pada commit yang sama dengan hasil blame (bukan isi editor yang mungkin belum disimpan).
  const commit = blame.data?.commit;
  const file = useQuery({
    queryKey: ['file', workspaceId, commit, path],
    enabled: Boolean(commit),
    queryFn: () => api.readFile(workspaceId, path, commit ?? ''),
    staleTime: Infinity,
  });

  const rows = useMemo(() => {
    if (!blame.data || !file.data) return [];
    const commits = new Map<string, CommitInfo>(blame.data.commits.map((c) => [c.commit, c]));
    const lines = file.data.content.split('\n');
    if (lines.at(-1) === '') lines.pop();
    const owner: { commit: string; first: boolean; band: number }[] = [];
    blame.data.ranges.forEach((range, band) => {
      for (let i = 0; i < range.count; i++) {
        owner[range.start - 1 + i] = { commit: range.commit, first: i === 0, band };
      }
    });
    return lines.map((text, i) => ({
      line: i + 1,
      text,
      info: owner[i] ? commits.get(owner[i].commit) : undefined,
      first: owner[i]?.first ?? false,
      band: owner[i]?.band ?? 0,
    }));
  }, [blame.data, file.data]);

  const error = blame.error ?? file.error;

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="blame-view">
      <div className="flex shrink-0 items-center gap-2 border-b border-border bg-surface px-3 py-1.5 text-xs">
        <ScanText className="size-3.5 text-muted-foreground" />
        <span className="flex-1 font-medium">{t('blameTitle', { branch })}</span>
        <Button size="icon" variant="ghost" aria-label={t('close')} onClick={onClose}>
          <X />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto font-mono text-[12.5px] leading-5">
        {error ? (
          <p className="p-4 font-sans text-sm text-danger">{error.message}</p>
        ) : rows.length === 0 ? (
          <p className="p-4 font-sans text-sm text-muted-foreground">{t('loading')}</p>
        ) : (
          <table className="w-full border-collapse">
            <tbody>
              {rows.map((row) => (
                <tr key={row.line} className={cn(row.band % 2 === 1 && 'bg-muted/40')}>
                  <td
                    className={cn(
                      'w-56 max-w-56 truncate border-r border-border px-2 align-top font-sans text-xs text-muted-foreground',
                      row.first && 'border-t',
                    )}
                    title={row.info ? `${row.info.subject}\n${row.info.author.email}` : undefined}
                  >
                    {row.first && row.info
                      ? `${row.info.commit.slice(0, 7)} · ${row.info.author.name} · ${format.dateTime(
                          new Date(row.info.date),
                          { dateStyle: 'short' },
                        )}`
                      : ''}
                  </td>
                  <td className="w-10 pr-2 text-right align-top text-muted-foreground select-none">
                    {row.line}
                  </td>
                  <td className="pr-4 break-all whitespace-pre-wrap">{row.text || ' '}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
