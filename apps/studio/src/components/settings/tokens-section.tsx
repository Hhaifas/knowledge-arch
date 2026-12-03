'use client';

import { Button, Input } from '@knowledge-arch/ui/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, KeyRound } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { api, type Role } from '@/lib/api';
import { Card, errorMessage, fieldClass } from './shared';

const TOKEN_ROLES = ['viewer', 'editor', 'admin'] as const;

/** Token API workspace: buat (rahasia tampil sekali), daftar, dan cabut. */
export function TokensSection({ workspaceId, myRole }: { workspaceId: string; myRole: Role }) {
  const t = useTranslations('settings.tokens');
  const tr = useTranslations('dashboard.role');
  const format = useFormatter();
  const queryClient = useQueryClient();
  const [secret, setSecret] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ['tokens', workspaceId],
    queryFn: () => api.tokens(workspaceId),
  });
  const rank = { viewer: 0, editor: 1, admin: 2, owner: 3 } as const;
  const create = useMutation({
    mutationFn: (input: {
      name: string;
      role: (typeof TOKEN_ROLES)[number];
      expiresInDays: number | null;
    }) => api.createToken(workspaceId, input),
    onSuccess: (result) => {
      setSecret(result.token);
      void queryClient.invalidateQueries({ queryKey: ['tokens', workspaceId] });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api.revokeToken(workspaceId, id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['tokens', workspaceId] }),
    onError: (error) => toast.error(errorMessage(error)),
  });

  const onCreate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const days = Number(form.get('expires'));
    create.mutate({
      name: String(form.get('name') ?? ''),
      role: String(form.get('role')) as (typeof TOKEN_ROLES)[number],
      expiresInDays: days > 0 ? days : null,
    });
    event.currentTarget.reset();
  };
  const date = (iso: string | null) =>
    iso ? format.dateTime(new Date(iso), { dateStyle: 'medium' }) : '—';

  return (
    <div className="space-y-4">
      <Card title={t('create')} description={t('createHint')}>
        <form onSubmit={onCreate} className="flex flex-wrap gap-2">
          <Input
            name="name"
            required
            maxLength={80}
            placeholder={t('name')}
            aria-label={t('name')}
            className="min-w-40 flex-1"
          />
          <select name="role" defaultValue="editor" aria-label={t('role')} className={fieldClass}>
            {TOKEN_ROLES.filter((r) => rank[r] <= rank[myRole]).map((r) => (
              <option key={r} value={r}>
                {tr(r)}
              </option>
            ))}
          </select>
          <select name="expires" defaultValue="90" aria-label={t('expires')} className={fieldClass}>
            {[30, 90, 365, 0].map((d) => (
              <option key={d} value={d}>
                {d ? t('days', { count: d }) : t('never')}
              </option>
            ))}
          </select>
          <Button type="submit" variant="primary" disabled={create.isPending}>
            <KeyRound />
            {t('createButton')}
          </Button>
        </form>
        {secret ? (
          <div
            role="status"
            className="space-y-1.5 rounded-md border border-warning/50 bg-warning/10 p-2"
          >
            <p className="text-xs">{t('copyOnce')}</p>
            <div className="flex items-center gap-1.5">
              <code
                className="min-w-0 flex-1 truncate rounded bg-background px-2 py-1 font-mono text-xs"
                data-testid="token-secret"
              >
                {secret}
              </code>
              <Button
                size="sm"
                onClick={() =>
                  void navigator.clipboard.writeText(secret).then(() => toast.success(t('copied')))
                }
              >
                <Copy />
                {t('copy')}
              </Button>
            </div>
          </div>
        ) : null}
      </Card>
      <Card title={t('title')}>
        {(query.data?.tokens ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('empty')}</p>
        ) : (
          <ul className="divide-y divide-border">
            {(query.data?.tokens ?? []).map((tok) => (
              <li key={tok.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate font-medium">{tok.name}</span>
                <span className="text-xs text-muted-foreground">{tr(tok.role)}</span>
                <span className="text-xs text-muted-foreground">
                  {t('expiresAt', { date: date(tok.expiresAt) })} ·{' '}
                  {t('lastUsed', { date: date(tok.lastUsedAt) })}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    window.confirm(t('confirmRevoke', { name: tok.name })) && revoke.mutate(tok.id)
                  }
                >
                  {t('revoke')}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
