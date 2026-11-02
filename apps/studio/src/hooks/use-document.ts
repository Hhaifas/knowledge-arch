'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api, type FileDoc } from '@/lib/api';
import {
  LOCAL_ORIGIN,
  UNAVAILABLE,
  applyTextUpdate,
  type CollabClient,
  type CollabSnapshot,
} from '@/lib/collab';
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
 *
 * Dengan kolaborasi (D-039), isi dokumen adalah `Y.Text` room dan dasar simpan (`sha`, isi
 * tersimpan) datang dari room, sehingga semua peserta berbagi satu status "belum disimpan".
 * Tanpa kolaborasi (dimatikan atau tidak tersedia), isi dipegang lokal seperti biasa.
 */
export function useDocument(
  workspaceId: string,
  path: string,
  branch: string,
  collab: CollabSnapshot = UNAVAILABLE,
  collabClient: CollabClient | null = null,
) {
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

  const text =
    collab.text && (collab.status === 'live' || collab.status === 'reconnecting')
      ? collab.text
      : null;
  const live = text !== null;
  const collabRef = useRef(collab);
  collabRef.current = collab;
  const draftsChecked = useRef(false);

  const editable = query.data?.encoding === 'utf-8';
  const dirty = base !== null && content !== null && content !== base.content;

  // Tanpa kolaborasi: inisialisasi sekali dari REST (komponen di-key per path).
  useEffect(() => {
    const file = query.data;
    if (collab.status !== 'unavailable' || !file || base || file.encoding !== 'utf-8') return;
    const server = { sha: file.sha, content: file.content };
    const draft = drafts.get(workspaceId, draftKey);
    const decision = draftDecision(draft, server);
    draftsChecked.current = true;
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
  }, [collab.status, query.data, base, workspaceId, draftKey]);

  // Kolaborasi: isi = Y.Text room. Draf lokal hanya dipulihkan otomatis bila room belum diedit
  // siapa pun dan draf dibuat dari versi yang sama; selain itu pengguna ditanya.
  useEffect(() => {
    if (!text) return;
    const { sha, saved } = collabRef.current;
    if (!draftsChecked.current && sha !== null && saved !== null) {
      draftsChecked.current = true;
      const draft = drafts.get(workspaceId, draftKey);
      if (draft && draft.content !== text.toString()) {
        const roomClean = text.toString() === saved;
        if (roomClean && draftDecision(draft, { sha, content: saved }) === 'restore') {
          applyTextUpdate(text, draft.content, LOCAL_ORIGIN);
          setStatus('draft');
          setDraftNotice('restored');
        } else {
          staleDraft.current = draft;
          setDraftNotice('stale');
        }
      } else if (draft) {
        drafts.remove(workspaceId, draftKey);
      }
    }
    const sync = () => setContent(text.toString());
    sync();
    text.observe(sync);
    return () => text.unobserve(sync);
  }, [text, workspaceId, draftKey]);

  // Dasar simpan dari room (berubah saat siapa pun di room menyimpan, atau commit dari luar).
  useEffect(() => {
    if (live && collab.sha !== null && collab.saved !== null) {
      setBase({ sha: collab.sha, content: collab.saved });
    }
  }, [live, collab.sha, collab.saved]);

  // Status di room mengikuti isi bersama, termasuk edit peserta lain.
  useEffect(() => {
    if (!live || !base || content === null) return;
    setStatus((s) => {
      if (s === 'saving') return s;
      if (content === base.content) return s === 'saved' ? 'saved' : 'clean';
      return s === 'draft' ? s : 'dirty';
    });
  }, [live, content, base]);

  // Edit lokal yang tertinggal dari room lama (lihat CollabClient) → tawarkan sebagai draf.
  useEffect(() => {
    if (!collab.orphan) return;
    staleDraft.current = { content: collab.orphan, baseSha: null, updatedAt: Date.now() };
    setDraftNotice('stale');
    collabClient?.clearOrphan();
  }, [collab.orphan, collabClient]);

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
      if (text) {
        applyTextUpdate(text, value, LOCAL_ORIGIN); // isi & status menyusul lewat observer
        return;
      }
      setContent(value);
      setStatus((s) => {
        if (s === 'conflict' || s === 'saving') return s;
        return base && value === base.content ? 'clean' : 'dirty';
      });
    },
    [base, text],
  );

  const save = useCallback(
    async (options: { baseSha?: string | null } = {}) => {
      const value = text ? text.toString() : latest.current;
      if (!base || value === null) return;
      const forced = options.baseSha !== undefined;
      if (!forced && value === base.content) return; // tidak ada edit: jangan buat commit
      if (saving.current) return;
      saving.current = true;
      setStatus('saving');
      try {
        const session = text ? collabRef.current.session : null;
        const result = await api.writeFile(workspaceId, path, {
          branch,
          content: value,
          baseSha: forced ? (options.baseSha ?? null) : base.sha,
          ...(session && { collabSession: session }),
        });
        const saved = { sha: result.sha ?? base.sha, content: value };
        setBase(saved);
        setConflict(null);
        drafts.remove(workspaceId, draftKey);
        queryClient.setQueryData<FileDoc>(queryKey, (old) =>
          old ? { ...old, sha: saved.sha, content: value, commit: result.commit } : old,
        );
        void queryClient.invalidateQueries({ queryKey: ['tree', workspaceId, branch] });
        void queryClient.invalidateQueries({ queryKey: ['history', workspaceId, branch] });
        void queryClient.invalidateQueries({ queryKey: ['branches', workspaceId] });
        void queryClient.invalidateQueries({ queryKey: ['problems', workspaceId, branch] });
        // Pengguna (atau peserta lain) mungkin mengetik lagi selama request berjalan.
        const now = text ? text.toString() : latest.current;
        setStatus(now === value ? 'saved' : 'dirty');
      } catch (error) {
        if (error instanceof ApiError && error.isConflict && text) {
          // Peserta lain baru saja menyimpan; dasar baru tiba lewat room. Tidak ada yang
          // tertimpa: teks bersama tetap utuh dan bisa disimpan lagi.
          setStatus('dirty');
        } else if (error instanceof ApiError && error.isConflict) {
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
    [base, text, workspaceId, path, branch, draftKey, queryClient],
  );

  /** Muat versi server terbaru dan buang perubahan lokal (pilihan pengguna saat konflik). */
  const loadServerVersion = useCallback(async () => {
    const file = await queryClient.fetchQuery({
      queryKey,
      queryFn: () => api.readFile(workspaceId, path, branch),
      staleTime: 0,
    });
    // Di room, commit (mis. restore) sudah diterapkan server ke teks bersama.
    if (text) return;
    setBase({ sha: file.sha, content: file.content });
    setContent(file.content);
    setConflict(null);
    setStatus('clean');
    drafts.remove(workspaceId, draftKey);
  }, [queryClient, workspaceId, path, branch, draftKey, text]);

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
      if (text) applyTextUpdate(text, base.content, LOCAL_ORIGIN);
      else setContent(base.content);
      setStatus('clean');
    }
    setDraftNotice(null);
  }, [workspaceId, draftKey, draftNotice, base, text]);

  return {
    file: query.data,
    loading: query.isPending || (editable && (collab.status === 'connecting' || content === null)),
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
    /** Dokumen terikat ke room kolaborasi. */
    live,
    change,
    save,
    loadServerVersion,
    overwrite,
    dismissConflict,
    restoreStaleDraft,
    discardDraft,
  };
}
