'use client';

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
} from '@knowledge-arch/ui/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronDown, GitBranch, GitBranchPlus, Rocket, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { ApiError, DEFAULT_BRANCH, api } from '@/lib/api';
import { isValidBranchName } from '@/lib/branches';

interface Props {
  workspaceId: string;
  branch: string;
  canWrite: boolean;
  onSwitch(name: string): void;
  createOpen: boolean;
  onCreateOpenChange(open: boolean): void;
  onPublish(): void;
}

/** Pemilih branch: ganti branch, buat branch draf, publish, hapus branch. */
export function BranchMenu({
  workspaceId,
  branch,
  canWrite,
  onSwitch,
  createOpen,
  onCreateOpenChange,
  onPublish,
}: Props) {
  const t = useTranslations('branches');
  const queryClient = useQueryClient();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const branches = useQuery({
    queryKey: ['branches', workspaceId],
    queryFn: () => api.branches(workspaceId),
  });
  const current = branches.data?.branches.find((b) => b.name === branch);

  const remove = useMutation({
    mutationFn: () => api.deleteBranch(workspaceId, branch, current?.commit ?? ''),
    onSuccess: async () => {
      setConfirmDelete(false);
      await queryClient.invalidateQueries({ queryKey: ['branches', workspaceId] });
      toast.success(t('deleted', { name: branch }));
      onSwitch(DEFAULT_BRANCH);
    },
    onError: (error) => {
      setConfirmDelete(false);
      toast.error(
        error instanceof ApiError && error.isConflict
          ? t('changedSinceLoaded')
          : t('failed', { message: error.message }),
      );
      void queryClient.invalidateQueries({ queryKey: ['branches', workspaceId] });
    },
  });

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className="max-w-56 font-mono text-xs"
            data-testid="branch-menu"
            title={t('switch')}
          >
            <GitBranch />
            <span className="sr-only">{t('switch')}: </span>
            <span className="truncate">{branch}</span>
            {current && current.ahead > 0 ? (
              <span className="rounded-sm bg-accent-subtle px-1 text-[10px] text-accent">
                +{current.ahead}
              </span>
            ) : null}
            <ChevronDown />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          <DropdownMenuLabel>{t('title')}</DropdownMenuLabel>
          {(branches.data?.branches ?? []).map((b) => (
            <DropdownMenuItem key={b.name} onSelect={() => onSwitch(b.name)}>
              {b.name === branch ? <Check /> : <span className="w-4" />}
              <span className="min-w-0 flex-1 truncate font-mono text-xs">{b.name}</span>
              {b.name !== DEFAULT_BRANCH ? (
                <span className="text-[11px] text-muted-foreground">
                  {t('aheadBehind', { ahead: b.ahead, behind: b.behind })}
                </span>
              ) : null}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={!canWrite} onSelect={() => onCreateOpenChange(true)}>
            <GitBranchPlus />
            {t('create')}
          </DropdownMenuItem>
          {branch !== DEFAULT_BRANCH ? (
            <>
              <DropdownMenuItem disabled={!canWrite} onSelect={onPublish}>
                <Rocket />
                {t('publish')}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!canWrite || !current}
                variant="danger"
                onSelect={() => setConfirmDelete(true)}
              >
                <Trash2 />
                {t('delete')}
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={createOpen} onOpenChange={onCreateOpenChange}>
        <DialogContent>
          {createOpen ? (
            <CreateBranchForm
              workspaceId={workspaceId}
              from={branch}
              onCancel={() => onCreateOpenChange(false)}
              onCreated={(name) => {
                onCreateOpenChange(false);
                onSwitch(name);
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent>
          <DialogTitle>{t('deleteTitle', { name: branch })}</DialogTitle>
          <DialogDescription>
            {t(current && current.ahead > 0 ? 'deleteUnpublished' : 'deleteBody', {
              count: current?.ahead ?? 0,
            })}
          </DialogDescription>
          <DialogFooter>
            <Button onClick={() => setConfirmDelete(false)}>{t('cancel')}</Button>
            <Button variant="danger" disabled={remove.isPending} onClick={() => remove.mutate()}>
              {t('delete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function CreateBranchForm({
  workspaceId,
  from,
  onCancel,
  onCreated,
}: {
  workspaceId: string;
  from: string;
  onCancel(): void;
  onCreated(name: string): void;
}) {
  const t = useTranslations('branches');
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [touched, setTouched] = useState(false);
  const valid = isValidBranchName(name.trim());
  const create = useMutation({
    mutationFn: () => api.createBranch(workspaceId, name.trim(), from),
    onSuccess: async (branch) => {
      await queryClient.invalidateQueries({ queryKey: ['branches', workspaceId] });
      toast.success(t('created', { name: branch.name }));
      onCreated(branch.name);
    },
    onError: (error) =>
      toast.error(
        error instanceof ApiError && error.body.error === 'branch_exists'
          ? t('exists')
          : t('failed', { message: error.message }),
      ),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (valid) create.mutate();
  };
  return (
    <form onSubmit={submit}>
      <DialogTitle>{t('createTitle')}</DialogTitle>
      <DialogDescription>{t('createBody', { from })}</DialogDescription>
      <Input
        className="mt-4 font-mono"
        value={name}
        placeholder={t('namePlaceholder')}
        aria-label={t('name')}
        aria-invalid={touched && !valid}
        autoFocus
        onChange={(e) => setName(e.target.value)}
      />
      {touched && !valid ? (
        <p role="alert" className="mt-1.5 text-xs text-danger">
          {t('invalidName')}
        </p>
      ) : null}
      <DialogFooter>
        <Button onClick={onCancel}>{t('cancel')}</Button>
        <Button type="submit" variant="primary" disabled={create.isPending}>
          {t('createSubmit')}
        </Button>
      </DialogFooter>
    </form>
  );
}
