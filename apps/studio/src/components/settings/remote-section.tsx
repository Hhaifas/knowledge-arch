'use client';

import { Button, Input, Label } from '@knowledge-arch/ui/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownToLine, ArrowUpFromLine, RefreshCw } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { ApiError, api, type Role } from '@/lib/api';

/** Sinkronisasi remote Git opsional (D-042): konfigurasi (Admin), status, pull, dan push. */
export function RemoteSection({ workspaceId, myRole }: { workspaceId: string; myRole: Role }) {
  const t = useTranslations('settings.remote');
  const format = useFormatter();
  const queryClient = useQueryClient();
  const canConfigure = myRole === 'owner' || myRole === 'admin';
  const canSync = myRole !== 'viewer';
  const remote = useQuery({
    queryKey: ['remote', workspaceId],
    queryFn: () => api.remote(workspaceId),
  });
  const [status, setStatus] = useState<{
    ahead: number;
    behind: number;
    remote: string | null;
  } | null>(null);

  const describe = (error: Error) => {
    if (!(error instanceof ApiError)) return error.message;
    const { error: code, paths, message } = error.body;
    if (code === 'merge_conflict' && Array.isArray(paths))
      return t('error.merge_conflict', { paths: paths.join(', ') });
    if (
      typeof code === 'string' &&
      [
        'push_rejected',
        'unsafe_remote',
        'remote_failed',
        'invalid_remote_url',
        'remote_token_unreadable',
      ].includes(code)
    ) {
      return `${t(`error.${code}`)}${typeof message === 'string' && message ? ` (${message})` : ''}`;
    }
    return code ?? error.message;
  };
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['remote', workspaceId] });

  const save = useMutation({
    mutationFn: (input: { url: string; branch: string; token?: string | null }) =>
      api.saveRemote(workspaceId, input),
    onSuccess: () => {
      toast.success(t('saved'));
      setStatus(null);
      void refresh();
    },
    onError: (e) => toast.error(describe(e)),
  });
  const remove = useMutation({
    mutationFn: () => api.deleteRemote(workspaceId),
    onSuccess: () => {
      setStatus(null);
      void refresh();
    },
    onError: (e) => toast.error(describe(e)),
  });
  const check = useMutation({
    mutationFn: () => api.remoteStatus(workspaceId),
    onSuccess: (s) => setStatus(s),
    onError: (e) => toast.error(describe(e)),
  });
  const sync = useMutation({
    mutationFn: (action: 'pull' | 'push') => api.remoteSync(workspaceId, action),
    onSuccess: (result, action) => {
      toast.success(t(`done.${action === 'push' ? 'pushed' : result.status}`));
      void refresh();
      void queryClient.invalidateQueries({ queryKey: ['tree', workspaceId] });
      check.mutate();
    },
    onError: (e) => toast.error(describe(e)),
  });

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const token = String(form.get('token') ?? '');
    save.mutate({
      url: String(form.get('url') ?? ''),
      branch: String(form.get('branch') ?? 'main') || 'main',
      ...(token && { token }),
    });
  };

  const data = remote.data;
  const date = (iso: string | null) =>
    iso ? format.dateTime(new Date(iso), { dateStyle: 'medium', timeStyle: 'short' }) : '—';
  const busy = sync.isPending || check.isPending;

  return (
    <div className="space-y-4">
      <section className="rounded-lg border border-border bg-surface p-4">
        <h2 className="text-sm font-semibold">{t('title')}</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">{t('hint')}</p>
        {data ? (
          <form key={`${data.url}:${data.branch}`} onSubmit={onSubmit} className="mt-3 space-y-3">
            <div className="grid gap-3 sm:grid-cols-[1fr_140px]">
              <div className="space-y-1">
                <Label htmlFor="remote-url">{t('url')}</Label>
                <Input
                  id="remote-url"
                  name="url"
                  required
                  defaultValue={data.url ?? ''}
                  disabled={!canConfigure}
                  placeholder="https://github.com/tim/dokumen.git"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="remote-branch">{t('branch')}</Label>
                <Input
                  id="remote-branch"
                  name="branch"
                  defaultValue={data.branch}
                  disabled={!canConfigure}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="remote-token">{t('token')}</Label>
              <Input
                id="remote-token"
                name="token"
                type="password"
                autoComplete="off"
                disabled={!canConfigure}
                placeholder={data.hasToken ? t('tokenKept') : t('tokenPlaceholder')}
              />
              <p className="text-xs text-muted-foreground">{t('tokenHint')}</p>
            </div>
            {canConfigure ? (
              <div className="flex flex-wrap justify-end gap-2">
                {data.hasToken ? (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() =>
                      save.mutate({ url: data.url ?? '', branch: data.branch, token: null })
                    }
                  >
                    {t('removeToken')}
                  </Button>
                ) : null}
                {data.configured ? (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => window.confirm(t('confirmDelete')) && remove.mutate()}
                  >
                    {t('delete')}
                  </Button>
                ) : null}
                <Button type="submit" variant="primary" disabled={save.isPending}>
                  {t('save')}
                </Button>
              </div>
            ) : null}
          </form>
        ) : null}
      </section>
      {data?.configured ? (
        <section className="rounded-lg border border-border bg-surface p-4">
          <h2 className="text-sm font-semibold">{t('sync')}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {t('last', { pull: date(data.lastPullAt), push: date(data.lastPushAt) })}
          </p>
          {status ? (
            <p className="mt-2 text-sm" role="status" data-testid="remote-status">
              {status.remote === null
                ? t('remoteEmpty')
                : t('status', { ahead: status.ahead, behind: status.behind })}
            </p>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button disabled={!canSync || busy} onClick={() => check.mutate()}>
              <RefreshCw />
              {t('check')}
            </Button>
            <Button disabled={!canSync || busy} onClick={() => sync.mutate('pull')}>
              <ArrowDownToLine />
              {t('pull')}
            </Button>
            <Button
              variant="primary"
              disabled={!canSync || busy}
              onClick={() => sync.mutate('push')}
            >
              <ArrowUpFromLine />
              {t('push')}
            </Button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
