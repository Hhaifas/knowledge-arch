'use client';

import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@knowledge-arch/ui/react';
import { useQuery } from '@tanstack/react-query';
import { AtSign } from 'lucide-react';
import Link from 'next/link';
import { useFormatter, useNow, useTranslations } from 'next-intl';
import { api } from '@/lib/api';
import { parseBody } from '@/lib/comments';

/** Kotak masuk mention `@user` di thread yang belum selesai (semua workspace). */
export function MentionsMenu() {
  const t = useTranslations('mentions');
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const { data } = useQuery({
    queryKey: ['mentions'],
    queryFn: api.mentions,
    refetchInterval: 60_000,
  });
  const mentions = data?.mentions ?? [];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('title', { count: mentions.length })}
          className="relative"
          data-testid="mentions"
        >
          <AtSign />
          {mentions.length > 0 ? (
            <span className="absolute right-1 top-1 grid min-w-4 place-items-center rounded-full bg-accent px-1 text-[10px] font-semibold leading-4 text-accent-foreground">
              {mentions.length > 9 ? '9+' : mentions.length}
            </span>
          ) : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuLabel>{t('heading')}</DropdownMenuLabel>
        {mentions.length === 0 ? (
          <p className="px-2 py-3 text-sm text-muted-foreground">{t('empty')}</p>
        ) : (
          mentions.map(({ workspaceId, workspaceName, comment }) => {
            const preview = parseBody(comment.body)
              .map((s) => (s.kind === 'text' ? s.text : `@${s.name}`))
              .join('');
            const query = new URLSearchParams({ path: comment.path });
            if (comment.branch !== 'main') query.set('branch', comment.branch);
            query.set('comment', comment.parentId ?? comment.id);
            return (
              <DropdownMenuItem key={comment.id} asChild>
                <Link href={`/w/${workspaceId}?${query.toString()}`} className="block space-y-0.5">
                  <span className="block text-xs text-muted-foreground">
                    {t('from', {
                      name: comment.author?.name ?? '?',
                      when: format.relativeTime(new Date(comment.createdAt), now),
                    })}
                  </span>
                  <span className="line-clamp-2 block text-[13px]">{preview}</span>
                  <span className="block truncate font-mono text-[11px] text-muted-foreground">
                    {workspaceName} · {comment.path}
                  </span>
                </Link>
              </DropdownMenuItem>
            );
          })
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
