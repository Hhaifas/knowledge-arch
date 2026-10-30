'use client';

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@knowledge-arch/ui/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { History, X } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import { ApiError, api, type HistoryEntry } from '@/lib/api';
import { DiffView } from './diff-view';

interface Props {
  workspaceId: string;
  branch: string;
  path: string;
  entry: HistoryEntry;
  /** Isi versi tersimpan terakhir di branch ini, dan SHA-nya (baseSha restore). */
  savedContent: string;
  savedSha: string | null;
  dirty: boolean;
  canWrite: boolean;
  onRestored(): Promise<void>;
  onClose(): void;
}

/** Versi lama sebuah file dibanding versi tersimpan saat ini, dengan aksi Pulihkan. */
export function VersionView({
  workspaceId,
  branch,
  path,
  entry,
  savedContent,
  savedSha,
  dirty,
  canWrite,
  onRestored,
  onClose,
}: Props) {
  const t = useTranslations('history');
  const format = useFormatter();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const sourcePath = entry.path ?? path;
  const version = useQuery({
    queryKey: ['file', workspaceId, entry.commit, sourcePath],
    queryFn: () => api.readFile(workspaceId, sourcePath, entry.commit),
    staleTime: Infinity,
  });

  const restore = useMutation({
    mutationFn: () =>
      api.restore(workspaceId, {
        branch,
        path,
        from: entry.commit,
        ...(sourcePath !== path && { sourcePath }),
        baseSha: savedSha,
      }),
    onSuccess: async () => {
      setConfirming(false);
      await onRestored();
      void queryClient.invalidateQueries({ queryKey: ['history', workspaceId, branch] });
      void queryClient.invalidateQueries({ queryKey: ['tree', workspaceId, branch] });
      void queryClient.invalidateQueries({ queryKey: ['branches', workspaceId] });
      toast.success(t('restored', { sha: entry.commit.slice(0, 7) }));
      onClose();
    },
    onError: (error) => {
      setConfirming(false);
      toast.error(
        error instanceof ApiError && error.isConflict
          ? t('restoreConflict')
          : t('restoreFailed', { message: error.message }),
      );
    },
  });

  const when = format.dateTime(new Date(entry.date), { dateStyle: 'medium', timeStyle: 'short' });
  const old = version.data;
  const binary = old?.encoding === 'base64';
  const same = old?.content === savedContent && !binary;

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="version-view">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-surface px-3 py-1.5 text-xs">
        <History className="size-3.5 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate">
          <span className="font-medium text-foreground">{entry.subject}</span>
          <span className="text-muted-foreground">
            {' '}
            · {entry.author.name} · {when} ·{' '}
            <span className="font-mono">{entry.commit.slice(0, 7)}</span>
          </span>
        </span>
        <Button
          size="sm"
          variant="primary"
          disabled={!canWrite || !old || same || restore.isPending}
          onClick={() => setConfirming(true)}
        >
          {t('restore')}
        </Button>
        <Button size="icon" variant="ghost" aria-label={t('close')} onClick={onClose}>
          <X />
        </Button>
      </div>
      <div className="min-h-0 flex-1">
        {version.isPending ? (
          <p className="p-4 text-sm text-muted-foreground">{t('loading')}</p>
        ) : version.error ? (
          <p className="p-4 text-sm text-danger">{version.error.message}</p>
        ) : binary ? (
          <p className="p-4 text-sm text-muted-foreground">{t('binary')}</p>
        ) : (
          <DiffView
            saved={old?.content ?? ''}
            current={savedContent}
            labels={[t('versionLabel', { sha: entry.commit.slice(0, 7) }), t('currentLabel')]}
          />
        )}
      </div>

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogTitle>{t('confirmTitle')}</DialogTitle>
          <DialogDescription>
            {t('confirmBody', { sha: entry.commit.slice(0, 7), when, branch })}
          </DialogDescription>
          {dirty ? <p className="mt-3 text-sm text-warning">{t('confirmDirty')}</p> : null}
          <DialogFooter>
            <Button onClick={() => setConfirming(false)}>{t('cancel')}</Button>
            <Button variant="primary" disabled={restore.isPending} onClick={() => restore.mutate()}>
              {t('restore')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
