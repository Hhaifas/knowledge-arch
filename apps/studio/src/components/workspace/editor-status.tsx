'use client';

import { cn } from '@knowledge-arch/ui/react';
import { AlertTriangle, CircleCheck, CircleDot, Loader2, Radio, Unplug, Users } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { SaveStatus } from '@/hooks/use-document';
import type { CollabPeer, CollabStatus } from '@/lib/collab';

/** Status simpan dokumen di toolbar editor. */
export function StatusBadge({ status }: { status: SaveStatus }) {
  const t = useTranslations('editor.status');
  const icon = {
    clean: <CircleCheck className="text-success" />,
    saved: <CircleCheck className="text-success" />,
    dirty: <CircleDot className="text-warning" />,
    draft: <CircleDot className="text-warning" />,
    saving: <Loader2 className="animate-spin" />,
    conflict: <AlertTriangle className="text-danger" />,
    error: <AlertTriangle className="text-danger" />,
  }[status];
  return (
    <span
      role="status"
      data-status={status}
      className="flex items-center gap-1.5 text-xs text-muted-foreground [&_svg]:size-3.5"
    >
      {icon}
      {t(status)}
    </span>
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  const last = parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '';
  return ((parts[0]?.[0] ?? '') + last).toUpperCase();
}

/** Status kolaborasi + peserta lain di file ini (presence). */
export function CollabIndicator({
  status,
  peers,
  enabled,
  onToggle,
}: {
  status: CollabStatus;
  peers: CollabPeer[];
  enabled: boolean;
  onToggle(): void;
}) {
  const t = useTranslations('editor.collab');
  const state = !enabled ? 'off' : status;
  // Satu orang bisa membuka file yang sama di beberapa tab: tampilkan per user.
  const people = [...new Map(peers.map((p) => [p.id, p])).values()];
  const Icon =
    state === 'live'
      ? people.length > 0
        ? Users
        : Radio
      : state === 'connecting' || state === 'reconnecting'
        ? Loader2
        : Unplug;
  return (
    <div className="flex items-center gap-1.5" data-testid="collab" data-collab={state}>
      {people.length > 0 ? (
        <div className="flex -space-x-1.5" aria-label={t('peers', { count: people.length })}>
          {people.slice(0, 4).map((peer) => (
            <span
              key={peer.id}
              title={peer.readOnly ? t('peerViewer', { name: peer.name }) : peer.name}
              data-testid="collab-peer"
              className="grid size-6 place-items-center rounded-full border-2 border-background text-[10px] font-semibold text-white"
              style={{ backgroundColor: peer.color }}
            >
              {initials(peer.name)}
            </span>
          ))}
          {people.length > 4 ? (
            <span className="grid size-6 place-items-center rounded-full border-2 border-background bg-muted text-[10px]">
              {`+${people.length - 4}`}
            </span>
          ) : null}
        </div>
      ) : null}
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={enabled}
        title={enabled ? t('turnOff') : t('turnOn')}
        className={cn(
          'flex h-6 items-center gap-1 rounded-md px-1.5 text-xs text-muted-foreground hover:bg-muted [&_svg]:size-3.5',
          state === 'live' && 'text-success',
          state === 'reconnecting' && 'text-warning',
        )}
      >
        <Icon className={cn(Icon === Loader2 && 'animate-spin')} />
        <span className="hidden lg:inline">{t(state)}</span>
      </button>
    </div>
  );
}
