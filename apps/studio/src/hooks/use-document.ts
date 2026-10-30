'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api, type FileDoc } from '@/lib/api';
import { draftDecision, draftPath, drafts, type Draft } from '@/lib/drafts';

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
export function useDocument(workspaceId: string, path: string, branch: string) {
  const queryClient = useQueryClient();
  const queryKey = ['file', workspaceId, branch, path];
  // Kunci draf lokal per branch.
  const draftKey = draftPath(branch, path);
  const query = useQuery({
    queryKey,
    queryFn: () => api.readFile(workspaceId, path, branch),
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
  // Satu simpan pada satu waktu: dua PUT dengan baseSha sama akan saling konflik.
  const saving = useRef(false);

  const editable = query.data?.encoding === 'utf-8';
  const dirty = base !== null && content !== null && content !== base.content;

  // Inisialisasi sekali saat file pertama kali termuat (komponen di-key per path).
  useEffect(() => {
    const file = query.data;
    if (!file || base || file.encoding !== 'utf-8') return;
    const server = { sha: file.sha, content: file.content };
    const draft = drafts.get(workspaceId, draftKey);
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
        drafts.remove(workspaceId, draftKey); // draf sama dengan server: tidak berguna lagi
      }
    }
  }, [query.data, base, workspaceId, draftKey]);

  // Autosave draf lokal (debounce). Draf dihapus begitu isi kembali sama dengan server.
  useEffect(() => {
    if (!base || content === null || draftNotice === 'stale') return;
    if (!dirty) {
      drafts.remove(workspaceId, draftKey);
      return;
    }
    const timer = setTimeout(() => {
      if (drafts.set(workspaceId, draftKey, { content, baseSha: base.sha })) {
        setStatus((s) => (s === 'dirty' ? 'draft' : s));
      }
    }, DRAFT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [content, base, dirty, draftNotice, workspaceId, draftKey]);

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
      if (saving.current) return;
      saving.current = true;
      setStatus('saving');
      try {
        const result = await api.writeFile(workspaceId, path, {
          branch,
          content: text,
          baseSha: forced ? (options.baseSha ?? null) : base.sha,
        });
        const saved = { sha: result.sha ?? base.sha, content: text };
        setBase(saved);
        setConflict(null);
        drafts.remove(workspaceId, draftKey);
        queryClient.setQueryData<FileDoc>(queryKey, (old) =>
          old ? { ...old, sha: saved.sha, content: text, commit: result.commit } : old,
        );
        void queryClient.invalidateQueries({ queryKey: ['tree', workspaceId, branch] });
        void queryClient.invalidateQueries({ queryKey: ['history', workspaceId, branch] });
        void queryClient.invalidateQueries({ queryKey: ['branches', workspaceId] });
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
      } finally {
        saving.current = false;
      }
    },
    [base, workspaceId, path, branch, draftKey, queryClient],
  );

  /** Muat versi server terbaru dan buang perubahan lokal (pilihan pengguna saat konflik). */
  const loadServerVersion = useCallback(async () => {
    const file = await queryClient.fetchQuery({
      queryKey,
      queryFn: () => api.readFile(workspaceId, path, branch),
      staleTime: 0,
    });
    setBase({ sha: file.sha, content: file.content });
    setContent(file.content);
    setConflict(null);
    setStatus('clean');
    drafts.remove(workspaceId, draftKey);
  }, [queryClient, workspaceId, path, branch, draftKey]);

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
    drafts.remove(workspaceId, draftKey);
    staleDraft.current = null;
    if (draftNotice === 'restored' && base) {
      setContent(base.content);
      setStatus('clean');
    }
    setDraftNotice(null);
  }, [workspaceId, draftKey, draftNotice, base]);

  return {
    file: query.data,
    loading: query.isPending,
    error: query.error,
    editable,
    content,
    /** Isi versi server terakhir (dasar diff dan deteksi perubahan). */
    savedContent: base?.content ?? null,
    /** SHA versi server terakhir (baseSha untuk simpan/restore). */
    savedSha: base?.sha ?? null,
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
