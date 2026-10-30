'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api, type FileDoc } from '@/lib/api';
import { draftDecision, drafts, type Draft } from '@/lib/drafts';

export type SaveStatus = 'clean' | 'dirty' | 'draft' | 'saving' | 'saved' | 'conflict' | 'error';

interface Base {
  sha: string;
  content: string;
}

const DRAFT_DELAY_MS = 800;

/**
 * State satu dokumen yang sedang diedit. Aturan (CLAUDE.md "Aturan editor"):
 * - File di Git adalah sumber kebenaran; simpan hanya bila isi berbeda dari versi server.
 * - Draf lokal hanya cadangan di browser; tidak pernah dikirim ke Git tanpa aksi Simpan.
 * - Konflik (409) tidak pernah diselesaikan otomatis: pengguna memilih.
 */
export function useDocument(workspaceId: string, path: string) {
  const queryClient = useQueryClient();
  const queryKey = ['file', workspaceId, path];
  const query = useQuery({
    queryKey,
    queryFn: () => api.readFile(workspaceId, path),
    staleTime: Infinity,
  });

  const [base, setBase] = useState<Base | null>(null);
  const [content, setContent] = useState<string | null>(null);
  const [status, setStatus] = useState<SaveStatus>('clean');
  const [draftNotice, setDraftNotice] = useState<'restored' | 'stale' | null>(null);
  const [conflict, setConflict] = useState<{ currentSha: string | null } | null>(null);
  const staleDraft = useRef<Draft | null>(null);
  const latest = useRef<string | null>(null);
  latest.current = content;

  const editable = query.data?.encoding === 'utf-8';
  const dirty = base !== null && content !== null && content !== base.content;

  // Inisialisasi sekali saat file pertama kali termuat (komponen di-key per path).
  useEffect(() => {
    const file = query.data;
    if (!file || base || file.encoding !== 'utf-8') return;
    const server = { sha: file.sha, content: file.content };
    const draft = drafts.get(workspaceId, path);
    const decision = draftDecision(draft, server);
    setBase(server);
    if (decision === 'restore' && draft) {
      setContent(draft.content);
      setStatus('draft');
      setDraftNotice('restored');
    } else {
      setContent(server.content);
      if (decision === 'stale') {
        staleDraft.current = draft;
        setDraftNotice('stale');
      } else if (draft) {
        drafts.remove(workspaceId, path); // draf sama dengan server: tidak berguna lagi
      }
    }
  }, [query.data, base, workspaceId, path]);

  // Autosave draf lokal (debounce). Draf dihapus begitu isi kembali sama dengan server.
  useEffect(() => {
    if (!base || content === null || draftNotice === 'stale') return;
    if (!dirty) {
      drafts.remove(workspaceId, path);
      return;
    }
    const timer = setTimeout(() => {
      if (drafts.set(workspaceId, path, { content, baseSha: base.sha })) {
        setStatus((s) => (s === 'dirty' ? 'draft' : s));
      }
    }, DRAFT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [content, base, dirty, draftNotice, workspaceId, path]);

  // Peringatan saat menutup tab dengan perubahan belum disimpan.
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  const change = useCallback(
    (value: string) => {
      setContent(value);
      setStatus((s) => {
        if (s === 'conflict' || s === 'saving') return s;
        return base && value === base.content ? 'clean' : 'dirty';
      });
    },
    [base],
  );

  const save = useCallback(
    async (options: { baseSha?: string | null } = {}) => {
      const text = latest.current;
      if (!base || text === null) return;
      const forced = options.baseSha !== undefined;
      if (!forced && text === base.content) return; // tidak ada edit: jangan buat commit
      setStatus('saving');
      try {
        const result = await api.writeFile(workspaceId, path, {
          content: text,
          baseSha: forced ? (options.baseSha ?? null) : base.sha,
        });
        const saved = { sha: result.sha ?? base.sha, content: text };
        setBase(saved);
        setConflict(null);
        drafts.remove(workspaceId, path);
        queryClient.setQueryData<FileDoc>(queryKey, (old) =>
          old ? { ...old, sha: saved.sha, content: text, commit: result.commit } : old,
        );
        void queryClient.invalidateQueries({ queryKey: ['tree', workspaceId] });
        // Pengguna mungkin mengetik lagi selama request berjalan.
        setStatus(latest.current === text ? 'saved' : 'dirty');
      } catch (error) {
        if (error instanceof ApiError && error.isConflict) {
          setConflict({ currentSha: error.body.currentSha ?? null });
          setStatus('conflict');
        } else {
          setStatus('error');
          throw error;
        }
      }
    },
    [base, workspaceId, path, queryClient],
  );

  /** Muat versi server terbaru dan buang perubahan lokal (pilihan pengguna saat konflik). */
  const loadServerVersion = useCallback(async () => {
    const file = await queryClient.fetchQuery({
      queryKey,
      queryFn: () => api.readFile(workspaceId, path),
      staleTime: 0,
    });
    setBase({ sha: file.sha, content: file.content });
    setContent(file.content);
    setConflict(null);
    setStatus('clean');
    drafts.remove(workspaceId, path);
  }, [queryClient, workspaceId, path]);

  const overwrite = useCallback(
    () => save({ baseSha: conflict?.currentSha ?? null }),
    [save, conflict],
  );

  const dismissConflict = useCallback(() => setConflict(null), []);

  const restoreStaleDraft = useCallback(() => {
    if (staleDraft.current) change(staleDraft.current.content);
    staleDraft.current = null;
    setDraftNotice(null);
  }, [change]);

  const discardDraft = useCallback(() => {
    drafts.remove(workspaceId, path);
    staleDraft.current = null;
    if (draftNotice === 'restored' && base) {
      setContent(base.content);
      setStatus('clean');
    }
    setDraftNotice(null);
  }, [workspaceId, path, draftNotice, base]);

  return {
    file: query.data,
    loading: query.isPending,
    error: query.error,
    editable,
    content,
    dirty,
    status,
    conflict,
    draftNotice,
    change,
    save,
    loadServerVersion,
    overwrite,
    dismissConflict,
    restoreStaleDraft,
    discardDraft,
  };
}
