/**
 * Draf lokal (autosave) di localStorage: menyelamatkan ketikan bila tab tertutup sebelum
 * disimpan. Draf tidak pernah ditulis ke Git tanpa aksi Simpan dari pengguna.
 */

export interface Draft {
  content: string;
  /** SHA versi server tempat draf ini dimulai. */
  baseSha: string | null;
  updatedAt: number;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

// `path` boleh berupa `branch:path` untuk branch selain main (lihat draftPath); kunci main
// tetap sama seperti sebelum ada branch agar draf lama tidak hilang.
const key = (workspaceId: string, path: string) => `ka:draft:${workspaceId}:${path}`;

/** Identitas draf per branch: draf di branch draf tidak bercampur dengan draf di main. */
export function draftPath(branch: string, path: string): string {
  return branch === 'main' ? path : `@${branch}:${path}`;
}

export function createDraftStore(storage: () => StorageLike | undefined) {
  // Akses storage bisa melempar (mode privat, kuota penuh); draf hanya kenyamanan.
  const safe = <T>(fn: (s: StorageLike) => T, fallback: T): T => {
    try {
      const s = storage();
      return s ? fn(s) : fallback;
    } catch {
      return fallback;
    }
  };

  return {
    get(workspaceId: string, path: string): Draft | null {
      return safe((s) => {
        const raw = s.getItem(key(workspaceId, path));
        if (!raw) return null;
        const draft = JSON.parse(raw) as Partial<Draft>;
        return typeof draft.content === 'string'
          ? {
              content: draft.content,
              baseSha: draft.baseSha ?? null,
              updatedAt: draft.updatedAt ?? 0,
            }
          : null;
      }, null);
    },
    set(workspaceId: string, path: string, draft: Omit<Draft, 'updatedAt'>): boolean {
      return safe((s) => {
        s.setItem(key(workspaceId, path), JSON.stringify({ ...draft, updatedAt: Date.now() }));
        return true;
      }, false);
    },
    remove(workspaceId: string, path: string): void {
      safe((s) => s.removeItem(key(workspaceId, path)), undefined);
    },
  };
}

export type DraftStore = ReturnType<typeof createDraftStore>;

export const drafts = createDraftStore(() =>
  typeof window === 'undefined' ? undefined : window.localStorage,
);

/**
 * Apa yang dilakukan saat membuka file yang punya draf:
 * - `restore`: draf dimulai dari versi server yang sama → pulihkan ke editor (dengan pemberitahuan).
 * - `stale`: server sudah berubah sejak draf dibuat → tanyakan, jangan pulihkan otomatis.
 * - `none`: tidak ada draf, atau isinya sama dengan server.
 */
export function draftDecision(
  draft: Draft | null,
  server: { sha: string; content: string },
): 'restore' | 'stale' | 'none' {
  if (!draft || draft.content === server.content) return 'none';
  return draft.baseSha === server.sha ? 'restore' : 'stale';
}
