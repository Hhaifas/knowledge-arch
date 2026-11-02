'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { CollabClient, UNAVAILABLE, type CollabSnapshot } from '@/lib/collab';

const PREF_KEY = 'ka:collab';
const CONNECTING: CollabSnapshot = { ...UNAVAILABLE, status: 'connecting' };
const noSubscribe = () => () => undefined;

function collabUrl(): string {
  const configured = process.env.NEXT_PUBLIC_COLLAB_URL;
  if (configured) return configured.replace(/\/$/, '');
  // Lewat rewrites studio (`/api/*` → API), sama seperti REST: cookie sesi ikut terkirim.
  const { protocol, host } = window.location;
  return `${protocol === 'https:' ? 'wss' : 'ws'}://${host}/api/collab`;
}

function readPreference(): boolean {
  try {
    return window.localStorage.getItem(PREF_KEY) !== 'off';
  } catch {
    return true;
  }
}

/** Preferensi pengguna: kolaborasi langsung aktif (default) atau mati. */
export function useCollabPreference(): [boolean, (enabled: boolean) => void] {
  const [enabled, setEnabled] = useState(readPreference);
  const update = useCallback((next: boolean) => {
    try {
      window.localStorage.setItem(PREF_KEY, next ? 'on' : 'off');
    } catch {
      // preferensi hanya kenyamanan
    }
    setEnabled(next);
  }, []);
  return [enabled, update];
}

/** Sesi kolaborasi untuk satu file (D-039); `enabled: false` = editor bekerja sendiri. */
export function useCollab(
  workspaceId: string,
  branch: string,
  path: string,
  enabled: boolean,
): { snapshot: CollabSnapshot; client: CollabClient | null } {
  const [client, setClient] = useState<CollabClient | null>(null);
  useEffect(() => {
    if (!enabled) {
      setClient(null);
      return;
    }
    const next = new CollabClient({ url: collabUrl(), workspaceId, branch, path });
    setClient(next);
    return () => next.destroy();
  }, [workspaceId, branch, path, enabled]);

  const fallback = enabled ? CONNECTING : UNAVAILABLE;
  const snapshot = useSyncExternalStore(
    client?.subscribe ?? noSubscribe,
    client?.getSnapshot ?? (() => fallback),
    () => fallback,
  );
  return { snapshot, client };
}
