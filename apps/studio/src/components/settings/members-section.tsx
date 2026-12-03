'use client';

import { Button, Input } from '@knowledge-arch/ui/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2, UserPlus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { FormEvent } from 'react';
import { toast } from 'sonner';
import { useSession } from '@/components/user-menu';
import { ApiError, api, type Role } from '@/lib/api';
import { Card, errorMessage, fieldClass } from './shared';

const ROLES: Role[] = ['owner', 'admin', 'editor', 'viewer'];

/** Anggota workspace: tambah lewat email, ubah peran, keluarkan, atau keluar sendiri. */
export function MembersSection({ workspaceId, myRole }: { workspaceId: string; myRole: Role }) {
  const t = useTranslations('settings.members');
  const tr = useTranslations('dashboard.role');
  const queryClient = useQueryClient();
  const { data: me } = useSession();
  const query = useQuery({
    queryKey: ['members', workspaceId],
    queryFn: () => api.members(workspaceId),
  });
  const canManage = myRole === 'owner' || myRole === 'admin';
  const assignable = ROLES.filter((r) => r !== 'owner' || myRole === 'owner');
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['members', workspaceId] });
  const onError = (error: Error) => {
    const code = error instanceof ApiError ? error.body.error : '';
    const reason = error instanceof ApiError ? error.body.reason : '';
    toast.error(
      code === 'user_not_found'
        ? t('userNotFound')
        : code === 'member_exists'
          ? t('exists')
          : code === 'last_owner'
            ? t('lastOwner')
            : reason === 'owner_only'
              ? t('ownerOnly')
              : errorMessage(error),
    );
  };
  const add = useMutation({
    mutationFn: (input: { email: string; role: Role }) => api.addMember(workspaceId, input),
    onSuccess: () => {
      toast.success(t('added'));
      void refresh();
    },
    onError,
  });
  const update = useMutation({
    mutationFn: (input: { userId: string; role: Role }) =>
      api.updateMember(workspaceId, input.userId, input.role),
    onSuccess: () => void refresh(),
    onError,
  });
  const remove = useMutation({
    mutationFn: (userId: string) => api.removeMember(workspaceId, userId),
    onSuccess: () => void refresh(),
    onError,
  });

  const onAdd = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    add.mutate({ email: String(form.get('email') ?? ''), role: String(form.get('role')) as Role });
    event.currentTarget.reset();
  };

  return (
    <div className="space-y-4">
      {canManage ? (
        <Card title={t('add')} description={t('addHint')}>
          <form onSubmit={onAdd} className="flex flex-wrap gap-2">
            <Input
              name="email"
              type="email"
              required
              placeholder={t('emailPlaceholder')}
              aria-label={t('email')}
              className="min-w-48 flex-1"
            />
            <select name="role" defaultValue="editor" aria-label={t('role')} className={fieldClass}>
              {assignable.map((r) => (
                <option key={r} value={r}>
                  {tr(r)}
                </option>
              ))}
            </select>
            <Button type="submit" variant="primary" disabled={add.isPending}>
              <UserPlus />
              {t('addButton')}
            </Button>
          </form>
        </Card>
      ) : null}
      <Card title={t('title')}>
        <ul className="divide-y divide-border">
          {(query.data?.members ?? []).map((m) => {
            const self = m.userId === me?.id;
            const editable = canManage && (m.role !== 'owner' || myRole === 'owner');
            return (
              <li
                key={m.userId}
                className="flex flex-wrap items-center gap-2 py-2"
                data-testid="member-row"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {m.name}{' '}
                    {self ? (
                      <span className="text-xs text-muted-foreground">({t('you')})</span>
                    ) : null}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">{m.email}</p>
                </div>
                <select
                  aria-label={t('roleOf', { name: m.name })}
                  value={m.role}
                  disabled={!editable || update.isPending}
                  onChange={(e) =>
                    update.mutate({ userId: m.userId, role: e.target.value as Role })
                  }
                  className={fieldClass}
                >
                  {(editable ? assignable : ROLES).map((r) => (
                    <option key={r} value={r}>
                      {tr(r)}
                    </option>
                  ))}
                </select>
                {editable || self ? (
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={self ? t('leave') : t('remove', { name: m.name })}
                    title={self ? t('leave') : t('remove', { name: m.name })}
                    onClick={() => {
                      if (
                        window.confirm(
                          self ? t('confirmLeave') : t('confirmRemove', { name: m.name }),
                        )
                      ) {
                        remove.mutate(m.userId);
                      }
                    }}
                  >
                    <Trash2 />
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}
