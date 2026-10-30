import type * as Y from 'yjs';

/**
 * Terapkan teks baru ke `Y.Text` sebagai satu hapus + satu sisip di rentang yang berbeda saja
 * (prefiks dan sufiks bersama dipertahankan). Dipakai untuk perubahan yang datang sebagai teks
 * utuh (mis. hasil `mergeVisualEdit`), agar edit pengguna lain di bagian dokumen lain tidak
 * tertimpa saat digabung CRDT (D-011, spike Fase 3b).
 */
export function applyTextUpdate(ytext: Y.Text, next: string, origin?: unknown): void {
  const current = ytext.toString();
  if (current === next) return;
  let start = 0;
  const max = Math.min(current.length, next.length);
  while (start < max && current.charCodeAt(start) === next.charCodeAt(start)) start++;
  let end = 0;
  while (
    end < max - start &&
    current.charCodeAt(current.length - 1 - end) === next.charCodeAt(next.length - 1 - end)
  ) {
    end++;
  }
  ytext.doc?.transact(() => {
    const removed = current.length - start - end;
    if (removed > 0) ytext.delete(start, removed);
    const inserted = next.slice(start, next.length - end);
    if (inserted) ytext.insert(start, inserted);
  }, origin);
}
