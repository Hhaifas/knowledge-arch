'use client';

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
  Input,
} from '@knowledge-arch/ui/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderGit2, Globe, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { AppHeader } from '@/components/app-header';
import { ImportDialog } from '@/components/import-dialog';
import { api } from '@/lib/api';
import { PORTAL_URL } from '@/lib/reader-url';

function NewWorkspaceDialog() {
  const t = useTranslations();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const create = useMutation({
    mutationFn: api.createWorkspace,
    onSuccess: async (ws) => {
      await queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      setOpen(false);
      router.push(`/w/${ws.id}`);
    },
    onError: (e) => toast.error(t('common.errorGeneric', { message: e.message })),
  });
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get('name') ?? '').trim();
    if (name) create.mutate(name);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="primary">
          <Plus />
          {t('dashboard.newWorkspace')}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={onSubmit}>
          <DialogTitle>{t('dashboard.newWorkspaceTitle')}</DialogTitle>
          <DialogDescription>{t('dashboard.subtitle')}</DialogDescription>
          <Input
            name="name"
            className="mt-4"
            placeholder={t('dashboard.namePlaceholder')}
            aria-label={t('explorer.nameLabel')}
            maxLength={100}
            autoFocus
            required
          />
          <DialogFooter>
            <Button onClick={() => setOpen(false)}>{t('common.cancel')}</Button>
            <Button type="submit" variant="primary" disabled={create.isPending}>
              {t('common.create')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function DashboardPage() {
  const t = useTranslations();
  const { data, isPending, error, refetch } = useQuery({
    queryKey: ['workspaces'],
    queryFn: api.listWorkspaces,
  });

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />
      <main id="main" className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{t('dashboard.title')}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{t('dashboard.subtitle')}</p>
          </div>
          <div className="flex gap-2">
            <Button asChild>
              <a href={PORTAL_URL} target="_blank" rel="noopener" title={t('dashboard.portalHint')}>
                <Globe />
                {t('dashboard.portal')}
              </a>
            </Button>
            <ImportDialog />
            <NewWorkspaceDialog />
          </div>
        </div>

        {isPending ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-24 animate-pulse rounded-lg border border-border bg-muted"
              />
            ))}
          </div>
        ) : error ? (
          <div className="rounded-lg border border-border p-6 text-sm">
            <p>{t('common.errorGeneric', { message: error.message })}</p>
            <Button className="mt-3" onClick={() => void refetch()}>
              {t('common.retry')}
            </Button>
          </div>
        ) : data.workspaces.length === 0 ? (
          <div className="grid place-items-center rounded-lg border border-dashed border-border px-6 py-16 text-center">
            <FolderGit2 className="mb-3 size-8 text-muted-foreground" />
            <p className="font-medium">{t('dashboard.empty')}</p>
            <p className="mt-1 text-sm text-muted-foreground">{t('dashboard.emptyHint')}</p>
          </div>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {data.workspaces.map((ws) => (
              <li key={ws.id}>
                <Link
                  href={`/w/${ws.id}`}
                  className="block rounded-lg border border-border bg-surface p-4 shadow-sm transition hover:border-accent hover:shadow-md"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-medium">{ws.name}</span>
                    <span className="rounded-sm bg-accent-subtle px-1.5 py-0.5 text-xs text-accent">
                      {t(`dashboard.role.${ws.role}`)}
                    </span>
                  </div>
                  <p className="mt-1 font-mono text-xs text-muted-foreground">{ws.slug}</p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
