'use client';

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  cn,
} from '@knowledge-arch/ui/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, FileMinus, FilePen, FilePlus, Loader2, Rocket } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ApiError, DEFAULT_BRANCH, api, type Branch, type FileChange } from '@/lib/api';
import { DiffView } from './diff-view';

interface Props {
  workspaceId: string;
  branch: string;
  open: boolean;
  onOpenChange(open: boolean): void;
  /** Dokumen yang terbuka punya perubahan yang belum disimpan. */
  unsavedChanges: boolean;
  onPublished(result: { branchDeleted: boolean }): void;
}

const STATUS_ICON = {
  added: FilePlus,
  deleted: FileMinus,
  modified: FilePen,
  renamed: FilePen,
  copied: FilePlus,
  type: FilePen,
} as const;

/**
 * Publish ala pull request ringan (SPEC 3): tinjau perubahan branch sejak bercabang dari
 * main (diff berdampingan per file), lalu merge ke main. Yang dipublish selalu commit yang
 * sedang ditinjau (`expected`), bukan commit yang masuk belakangan.
 */
export function PublishDialog({
  workspaceId,
  branch,
  open,
  onOpenChange,
  unsavedChanges,
  onPublished,
}: Props) {
  const t = useTranslations('publish');
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<FileChange | null>(null);
  const [deleteBranch, setDeleteBranch] = useState(true);
  const [conflicts, setConflicts] = useState<string[] | null>(null);
  const branches = useQuery({
    queryKey: ['branches', workspaceId],
    queryFn: () => api.branches(workspaceId),
    enabled: open,
    staleTime: 0,
  });
  const info: Branch | undefined = branches.data?.branches.find((b) => b.name === branch);
  const diff = useQuery({
    queryKey: ['diff', workspaceId, info?.mergeBase, info?.commit],
    enabled: open && Boolean(info?.mergeBase && info.ahead > 0),
    queryFn: () => api.diff(workspaceId, { from: info?.mergeBase ?? '', to: info?.commit ?? '' }),
  });
  const files = diff.data?.files ?? [];

  useEffect(() => {
    if (!open) {
      setSelected(null);
      setConflicts(null);
    }
  }, [open]);
  useEffect(() => {
    if (open && !selected && files[0]) setSelected(files[0]);
  }, [open, selected, files]);

  const publish = useMutation({
    mutationFn: () =>
      api.publish(workspaceId, branch, { expected: info?.commit ?? '', deleteBranch }),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ['branches', workspaceId] });
      void queryClient.invalidateQueries({ queryKey: ['tree', workspaceId, DEFAULT_BRANCH] });
      void queryClient.invalidateQueries({ queryKey: ['file', workspaceId, DEFAULT_BRANCH] });
      void queryClient.invalidateQueries({ queryKey: ['history', workspaceId, DEFAULT_BRANCH] });
      toast.success(t('done', { count: result.files.length }));
      onOpenChange(false);
      onPublished({ branchDeleted: result.branchDeleted });
    },
    onError: (error) => {
      if (error instanceof ApiError && error.body.error === 'merge_conflict') {
        setConflicts((error.body.paths as string[] | undefined) ?? []);
      } else if (error instanceof ApiError && error.isConflict) {
        toast.warning(t('branchMoved'));
        void branches.refetch();
      } else {
        toast.error(t('failed', { message: error.message }));
      }
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[min(85vh,760px)] max-w-6xl flex-col p-0">
        <div className="border-b border-border px-5 py-4">
          <DialogTitle>{t('title', { branch })}</DialogTitle>
          <DialogDescription>
            {info
              ? t('summary', { ahead: info.ahead, files: files.length, behind: info.behind })
              : t('loading')}
          </DialogDescription>
        </div>

        {unsavedChanges ? (
          <p className="flex items-center gap-2 border-b border-border bg-accent-subtle px-5 py-2 text-xs">
            <AlertTriangle className="size-3.5 text-warning" />
            {t('unsaved')}
          </p>
        ) : null}
        {conflicts ? (
          <div role="alert" className="border-b border-border bg-danger/10 px-5 py-2 text-xs">
            <p className="font-medium text-danger">{t('conflictTitle')}</p>
            <ul className="mt-1 list-disc pl-5 font-mono">
              {conflicts.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            <p className="mt-1 text-muted-foreground">{t('conflictHint')}</p>
          </div>
        ) : null}

        <div className="flex min-h-0 flex-1">
          {info && info.ahead === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">{t('nothing')}</p>
          ) : (
            <>
              <ul
                aria-label={t('files')}
                className="w-64 shrink-0 overflow-auto border-r border-border p-1.5"
              >
                {diff.isPending && info ? (
                  <li className="p-2 text-sm text-muted-foreground">{t('loading')}</li>
                ) : null}
                {files.map((file) => {
                  const Icon = STATUS_ICON[file.status];
                  return (
                    <li key={`${file.oldPath ?? ''}>${file.path}`}>
                      <button
                        type="button"
                        onClick={() => setSelected(file)}
                        aria-current={selected?.path === file.path ? 'true' : undefined}
                        className={cn(
                          'flex w-full items-start gap-1.5 rounded-sm px-2 py-1.5 text-left text-xs hover:bg-muted',
                          selected?.path === file.path && 'bg-accent-subtle',
                        )}
                      >
                        <Icon className="mt-px size-3.5 shrink-0 text-muted-foreground" />
                        <span className="min-w-0">
                          <span className="block font-mono break-all">{file.path}</span>
                          <span className="text-muted-foreground">
                            {t(`status.${file.status}`)}
                            {file.oldPath ? ` ← ${file.oldPath}` : ''}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <div className="min-w-0 flex-1">
                {selected && info?.mergeBase ? (
                  <FileCompare
                    key={`${selected.path}@${info.commit}`}
                    workspaceId={workspaceId}
                    file={selected}
                    base={info.mergeBase}
                    head={info.commit}
                    branch={branch}
                  />
                ) : null}
              </div>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-border px-5 py-3">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={deleteBranch}
              onChange={(e) => setDeleteBranch(e.target.checked)}
            />
            {t('deleteBranch')}
          </label>
          <div className="ml-auto flex gap-2">
            <Button onClick={() => onOpenChange(false)}>{t('cancel')}</Button>
            <Button
              variant="primary"
              disabled={!info || info.ahead === 0 || publish.isPending}
              onClick={() => {
                setConflicts(null);
                publish.mutate();
              }}
              data-testid="publish-confirm"
            >
              {publish.isPending ? <Loader2 className="animate-spin" /> : <Rocket />}
              {t('submit')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function FileCompare({
  workspaceId,
  file,
  base,
  head,
  branch,
}: {
  workspaceId: string;
  file: FileChange;
  base: string;
  head: string;
  branch: string;
}) {
  const t = useTranslations('publish');
  const before = useQuery({
    queryKey: ['file', workspaceId, base, file.oldPath ?? file.path],
    enabled: file.status !== 'added',
    queryFn: () => api.readFile(workspaceId, file.oldPath ?? file.path, base),
    staleTime: Infinity,
  });
  const after = useQuery({
    queryKey: ['file', workspaceId, head, file.path],
    enabled: file.status !== 'deleted',
    queryFn: () => api.readFile(workspaceId, file.path, head),
    staleTime: Infinity,
  });
  const loading =
    (file.status !== 'added' && before.isPending) || (file.status !== 'deleted' && after.isPending);
  if (loading) return <p className="p-4 text-sm text-muted-foreground">{t('loading')}</p>;
  if (before.data?.encoding === 'base64' || after.data?.encoding === 'base64') {
    return <p className="p-4 text-sm text-muted-foreground">{t('binary')}</p>;
  }
  return (
    <DiffView
      saved={before.data?.content ?? ''}
      current={after.data?.content ?? ''}
      labels={[t('before'), t('after', { branch })]}
    />
  );
}
