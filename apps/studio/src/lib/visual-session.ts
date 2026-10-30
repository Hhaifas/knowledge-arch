import type { DocFormat } from '@knowledge-arch/mdx-kit/format';
import {
  checkVisualSafety,
  hasPlaceholderCollision,
  mergeVisualEdit,
  protect,
  unprotect,
  type RawSegment,
  type SafetyResult,
} from '@knowledge-arch/mdx-kit/roundtrip';

export type VisualPrepared =
  { ok: true; markdown: string; raws: RawSegment[] } | { ok: false; line: number; reason: string };

/**
 * Satu sesi editor visual atas satu versi dokumen (D-032). Teks dokumen tetap sumber
 * kebenaran: editor hanya mengusulkan perubahan, dan sesi mengubahnya menjadi dokumen baru
 * yang menyentuh blok yang benar-benar diedit saja.
 */
export class VisualSession {
  readonly prepared: VisualPrepared;
  private normalized: string | null = null;
  private baselineSource: 'editor' | 'mount' | null = null;
  private last: string;

  constructor(
    readonly original: string,
    readonly format: DocFormat,
  ) {
    this.last = original;
    this.prepared = VisualSession.prepare(original, format);
  }

  private static prepare(source: string, format: DocFormat): VisualPrepared {
    if (hasPlaceholderCollision(source)) {
      return { ok: false, line: 1, reason: 'placeholder' };
    }
    try {
      return { ok: true, ...protect(source, format) };
    } catch (error) {
      const e = error as { line?: number; reason?: string; message?: string };
      return { ok: false, line: e.line ?? 1, reason: e.reason ?? e.message ?? 'parse' };
    }
  }

  /**
   * Ekspor editor tepat setelah dibuka (tanpa edit). Menentukan apakah visual aman.
   *
   * `source`: `'editor'` = event normalisasi awal MDXEditor (`onChange` dengan
   * `initialMarkdownNormalize`), sumber yang benar. `'mount'` = `getMarkdown()` saat mount,
   * hanya cadangan bila event tidak datang (ekspor sama dengan teks masukan); nilai ini bisa
   * masih berupa teks masukan, jadi tidak boleh menimpa baseline dari event.
   */
  init(exported: string, source: 'editor' | 'mount' = 'editor'): SafetyResult {
    if (!this.prepared.ok) return this.prepared;
    if (source === 'mount' && this.baselineSource === 'editor') return { ok: true };
    // Setelah pengguna mengedit, baseline tidak boleh berubah lagi.
    if (this.last !== this.original) return { ok: true };
    const normalized = unprotect(exported, this.prepared.raws);
    const result = checkVisualSafety(this.original, normalized, this.format);
    if (result.ok) {
      this.normalized = normalized;
      this.baselineSource = source;
    } else {
      this.normalized = null;
    }
    return result;
  }

  get ready(): boolean {
    return this.normalized !== null;
  }

  /**
   * Ekspor editor setelah perubahan. Mengembalikan dokumen baru, atau `null` bila tidak ada
   * perubahan isi dibanding pemanggilan sebelumnya (tidak boleh memicu simpan).
   */
  update(exported: string): string | null {
    if (!this.prepared.ok || this.normalized === null) return null;
    const edited = unprotect(exported, this.prepared.raws);
    const next = mergeVisualEdit(this.original, this.normalized, edited, this.format);
    if (next === this.last) return null;
    this.last = next;
    return next;
  }
}
