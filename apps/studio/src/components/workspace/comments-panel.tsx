'use client';

import { Button, cn } from '@knowledge-arch/ui/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, MessageSquarePlus, RotateCcw, Trash2, Unlink } from 'lucide-react';
import { useFormatter, useNow, useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { toast } from 'sonner';
import { useSession } from '@/components/user-menu';
import { api, type Comment, type CommentAnchor, type Member, type Role } from '@/lib/api';
import {
  encodeMentions,
  locateAnchor,
  makeAnchor,
  mentionQuery,
  parseBody,
  toThreads,
  type Thread,
} from '@/lib/comments';
import type { EditorActions } from './file-editor';

interface Props {
  workspaceId: string;
  branch: string;
  path: string | null;
  content: string;
  role: Role | undefined;
  actions(): EditorActions | null;
  /** Thread yang dipilih (mis. klik pada teks yang dikomentari di editor). */
  activeId: string | null;
  onActiveChange(id: string | null): void;
}

const POLL_MS = 20_000;

function CommentBody({ body }: { body: string }) {
  return (
    <p className="whitespace-pre-wrap break-words text-[13px]">
      {parseBody(body).map((segment, i) =>
        segment.kind === 'text' ? (
          segment.text
        ) : (
          <span key={i} className="rounded bg-accent-subtle px-0.5 font-medium text-accent">
            @{segment.name}
          </span>
        ),
      )}
    </p>
  );
}

/**
 * Textarea dengan autocomplete `@nama` dari daftar member. Pengguna melihat `@Nama`; saat
 * dikirim, nama yang dipilih dari daftar diubah menjadi token mention.
 */
function Composer({
  members,
  placeholder,
  submitLabel,
  busy,
  autoFocus,
  onSubmit,
  onCancel,
}: {
  members: Member[];
  placeholder: string;
  submitLabel: string;
  busy: boolean;
  autoFocus?: boolean;
  onSubmit(body: string): Promise<unknown>;
  onCancel?: () => void;
}) {
  const t = useTranslations('comments');
  const [text, setText] = useState('');
  const [query, setQuery] = useState<{ start: number; query: string } | null>(null);
  const [highlight, setHighlight] = useState(0);
  const picked = useRef(new Map<string, string>());
  const area = useRef<HTMLTextAreaElement>(null);

  const options = useMemo(() => {
    if (!query) return [];
    const q = query.query.toLowerCase();
    return members.filter((m) => m.name.toLowerCase().includes(q)).slice(0, 6);
  }, [members, query]);

  const pick = (member: Member) => {
    if (!query) return;
    const cursor = area.current?.selectionStart ?? text.length;
    const insert = `@${member.name} `;
    const next = text.slice(0, query.start) + insert + text.slice(cursor);
    picked.current.set(member.name, member.userId);
    setText(next);
    setQuery(null);
    requestAnimationFrame(() => {
      const pos = query.start + insert.length;
      area.current?.setSelectionRange(pos, pos);
      area.current?.focus();
    });
  };

  const submit = async () => {
    if (!text.trim() || busy) return;
    await onSubmit(encodeMentions(text.trim(), picked.current));
    setText('');
    picked.current.clear();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (options.length > 0) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setHighlight((h) => (h + step + options.length) % options.length);
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        const option = options[Math.min(highlight, options.length - 1)];
        if (option) pick(option);
        return;
      }
      if (event.key === 'Escape') {
        setQuery(null);
        return;
      }
    }
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void submit();
    } else if (event.key === 'Escape') {
      onCancel?.();
    }
  };

  return (
    <div className="relative space-y-1.5">
      <textarea
        ref={area}
        value={text}
        rows={2}
        autoFocus={autoFocus}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(event) => {
          setText(event.target.value);
          setQuery(mentionQuery(event.target.value, event.target.selectionStart));
          setHighlight(0);
        }}
        onKeyDown={onKeyDown}
        className="w-full resize-y rounded-md border border-border bg-background px-2 py-1.5 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      {options.length > 0 ? (
        <ul
          role="listbox"
          aria-label={t('mentionList')}
          className="absolute left-0 right-0 top-full z-10 mt-0.5 rounded-md border border-border bg-background p-1 shadow-md"
        >
          {options.map((m, i) => (
            <li key={m.userId} role="option" aria-selected={i === highlight}>
              <button
                type="button"
                onMouseDown={(event) => {
                  event.preventDefault();
                  pick(m);
                }}
                className={cn(
                  'flex w-full items-center justify-between gap-2 rounded-sm px-2 py-1 text-left text-[13px]',
                  i === highlight && 'bg-muted',
                )}
              >
                <span className="truncate">{m.name}</span>
                <span className="truncate text-[11px] text-muted-foreground">{m.email}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex justify-end gap-1">
        {onCancel ? (
          <Button size="sm" variant="ghost" onClick={onCancel}>
            {t('cancel')}
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="primary"
          disabled={!text.trim() || busy}
          onClick={() => void submit()}
          title="Ctrl+Enter"
        >
          {submitLabel}
        </Button>
      </div>
    </div>
  );
}

export function CommentsPanel({
  workspaceId,
  branch,
  path,
  content,
  role,
  actions,
  activeId,
  onActiveChange,
}: Props) {
  const t = useTranslations('comments');
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const queryClient = useQueryClient();
  const { data: me } = useSession();
  const [showResolved, setShowResolved] = useState(false);
  const [draftAnchor, setDraftAnchor] = useState<CommentAnchor | null | undefined>(undefined);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const key = ['comments', workspaceId, path];

  const comments = useQuery({
    queryKey: key,
    enabled: path !== null,
    queryFn: () => api.comments(workspaceId, path ?? ''),
    refetchInterval: POLL_MS,
  });
  const members = useQuery({
    queryKey: ['members', workspaceId],
    queryFn: () => api.members(workspaceId),
    staleTime: 60_000,
  });
  const threads = useMemo(() => toThreads(comments.data?.comments ?? []), [comments.data]);

  // Posisi jangkar di teks terkini (komentar yang kutipannya sudah hilang = terlepas).
  const located = useMemo(() => {
    const map = new Map<string, { from: number; to: number } | null>();
    for (const { root } of threads) {
      map.set(root.id, root.anchor ? locateAnchor(content, root.anchor) : null);
    }
    return map;
  }, [threads, content]);

  const visible = threads.filter((th) => showResolved || !th.root.resolvedAt);
  const openCount = threads.filter((th) => !th.root.resolvedAt).length;

  // Sorot teks yang dikomentari (thread terbuka) di editor source.
  useEffect(() => {
    const ranges = threads.flatMap(({ root }) => {
      const at = located.get(root.id);
      return at && !root.resolvedAt ? [{ id: root.id, ...at, active: root.id === activeId }] : [];
    });
    actions()?.setCommentHighlights(ranges);
  }, [threads, located, activeId, actions]);
  useEffect(() => () => actions()?.setCommentHighlights([]), [actions]);

  // Thread yang diklik di editor: gulir ke kartunya.
  useEffect(() => {
    if (!activeId) return;
    document.getElementById(`comment-${activeId}`)?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);

  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: key }),
      queryClient.invalidateQueries({ queryKey: ['mentions'] }),
    ]);
  const onError = (error: Error) => toast.error(t('error', { message: error.message }));
  const create = useMutation({
    mutationFn: (input: { body: string; anchor?: CommentAnchor; parentId?: string }) =>
      api.createComment(workspaceId, { path: path ?? '', branch, ...input }),
    onSuccess: (created) => {
      void invalidate();
      if (!created.parentId) onActiveChange(created.id);
    },
    onError,
  });
  const update = useMutation({
    mutationFn: (input: { id: string; resolved: boolean }) =>
      api.updateComment(workspaceId, input.id, { resolved: input.resolved }),
    onSuccess: () => void invalidate(),
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.deleteComment(workspaceId, id),
    onSuccess: () => void invalidate(),
    onError,
  });

  if (!path) return <p className="p-3 text-sm text-muted-foreground">{t('noFile')}</p>;

  const memberList = members.data?.members ?? [];
  const canModerate = role === 'editor' || role === 'admin' || role === 'owner';
  const canDeleteAny = role === 'admin' || role === 'owner';

  const startThread = () => {
    const selection = actions()?.selection();
    setDraftAnchor(selection ? makeAnchor(content, selection.from, selection.to) : null);
  };

  const focus = (thread: Thread) => {
    onActiveChange(thread.root.id);
    const at = located.get(thread.root.id);
    if (at) actions()?.scrollToPos(at.from);
    else if (thread.root.anchor) actions()?.jump(thread.root.anchor.line);
  };

  const time = (iso: string) => format.relativeTime(new Date(iso), now);

  return (
    <div className="flex h-full flex-col" data-testid="comments-panel">
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2">
        <Button
          size="sm"
          variant="primary"
          onClick={startThread}
          disabled={draftAnchor !== undefined}
        >
          <MessageSquarePlus />
          {t('new')}
        </Button>
        <label className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={showResolved}
            onChange={(event) => setShowResolved(event.target.checked)}
          />
          {t('showResolved')}
        </label>
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-auto p-2">
        {draftAnchor !== undefined ? (
          <div className="space-y-1.5 rounded-lg border border-accent bg-background p-2">
            {draftAnchor ? (
              <blockquote className="line-clamp-3 border-l-2 border-warning pl-2 text-xs text-muted-foreground">
                {draftAnchor.quote}
              </blockquote>
            ) : (
              <p className="text-xs text-muted-foreground">{t('noSelection')}</p>
            )}
            <Composer
              autoFocus
              members={memberList}
              placeholder={t('placeholder')}
              submitLabel={t('submit')}
              busy={create.isPending}
              onSubmit={(body) =>
                create
                  .mutateAsync({ body, ...(draftAnchor && { anchor: draftAnchor }) })
                  .then(() => setDraftAnchor(undefined))
              }
              onCancel={() => setDraftAnchor(undefined)}
            />
          </div>
        ) : null}

        {comments.isPending ? (
          <p className="p-1 text-sm text-muted-foreground">{t('loading')}</p>
        ) : visible.length === 0 && draftAnchor === undefined ? (
          <p className="p-1 text-sm text-muted-foreground">
            {openCount === 0 && threads.length > 0 ? t('allResolved') : t('empty')}
          </p>
        ) : null}

        {visible.map((thread) => {
          const { root, replies } = thread;
          const detached = root.anchor !== null && located.get(root.id) === null;
          const mine = (c: Comment) => c.author?.id === me?.id;
          return (
            <article
              key={root.id}
              id={`comment-${root.id}`}
              data-testid="comment-thread"
              aria-current={activeId === root.id}
              className={cn(
                'space-y-2 rounded-lg border border-border bg-background p-2',
                activeId === root.id && 'border-accent ring-1 ring-accent',
                root.resolvedAt && 'opacity-70',
              )}
            >
              {root.anchor ? (
                <button
                  type="button"
                  onClick={() => focus(thread)}
                  className="block w-full text-left"
                  title={t('jump')}
                >
                  <blockquote className="line-clamp-2 border-l-2 border-warning pl-2 text-xs text-muted-foreground">
                    {root.anchor.quote}
                  </blockquote>
                  {detached ? (
                    <span className="mt-1 flex items-center gap-1 text-[11px] text-warning">
                      <Unlink className="size-3" />
                      {t('detached', { line: root.anchor.line })}
                    </span>
                  ) : null}
                </button>
              ) : null}
              {[root, ...replies].map((c) => (
                <div key={c.id} className="group space-y-0.5">
                  <div className="flex items-center gap-1.5 text-xs">
                    <span className="font-medium">{c.author?.name ?? t('deletedUser')}</span>
                    <span className="text-muted-foreground">{time(c.createdAt)}</span>
                    {mine(c) || canDeleteAny ? (
                      <button
                        type="button"
                        aria-label={t('delete')}
                        title={t('delete')}
                        onClick={() => {
                          if (
                            window.confirm(t(c.parentId ? 'confirmDeleteReply' : 'confirmDelete'))
                          ) {
                            remove.mutate(c.id);
                          }
                        }}
                        className="ml-auto rounded p-0.5 text-muted-foreground opacity-0 hover:bg-muted hover:text-danger focus-visible:opacity-100 group-hover:opacity-100"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    ) : null}
                  </div>
                  <CommentBody body={c.body} />
                </div>
              ))}
              <div className="flex items-center gap-1">
                {replyTo === root.id ? null : (
                  <Button size="sm" variant="ghost" onClick={() => setReplyTo(root.id)}>
                    {t('reply')}
                  </Button>
                )}
                {mine(root) || canModerate ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="ml-auto"
                    onClick={() => update.mutate({ id: root.id, resolved: !root.resolvedAt })}
                  >
                    {root.resolvedAt ? <RotateCcw /> : <Check />}
                    {root.resolvedAt ? t('reopen') : t('resolve')}
                  </Button>
                ) : null}
              </div>
              {replyTo === root.id ? (
                <Composer
                  autoFocus
                  members={memberList}
                  placeholder={t('replyPlaceholder')}
                  submitLabel={t('reply')}
                  busy={create.isPending}
                  onSubmit={(body) =>
                    create.mutateAsync({ body, parentId: root.id }).then(() => setReplyTo(null))
                  }
                  onCancel={() => setReplyTo(null)}
                />
              ) : null}
            </article>
          );
        })}
      </div>
      {draftAnchor === undefined && threads.length === 0 ? (
        <p className="shrink-0 border-t border-border p-2 text-[11px] text-muted-foreground">
          {t('hint')}
        </p>
      ) : null}
    </div>
  );
}
