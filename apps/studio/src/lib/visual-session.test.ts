import { describe, expect, it } from 'vitest';
import { VisualSession } from './visual-session';

const original = '# Judul\n\n__tebal__ dan _miring_.\n\nParagraf dua.\n';
// Ekspor editor tanpa edit (gaya emphasis dinormalisasi).
const normalized = '# Judul\n\n**tebal** dan *miring*.\n\nParagraf dua.';

describe('VisualSession', () => {
  it('baseline dari event editor tidak ditimpa getMarkdown() saat mount', () => {
    const session = new VisualSession(original, 'md');
    expect(session.init(normalized, 'editor')).toEqual({ ok: true });
    // Saat mount (StrictMode), getMarkdown() bisa masih berupa teks masukan.
    expect(session.init(original, 'mount')).toEqual({ ok: true });

    const edited = normalized.replace('Paragraf dua.', 'Paragraf dua diubah.');
    expect(session.update(edited)).toBe(original.replace('Paragraf dua.', 'Paragraf dua diubah.'));
  });

  it('baseline cadangan dari mount diganti event editor yang datang kemudian', () => {
    const session = new VisualSession(original, 'md');
    session.init(original, 'mount');
    session.init(normalized, 'editor');
    expect(session.update(normalized)).toBeNull();
  });

  it('tanpa edit tidak pernah menghasilkan dokumen baru', () => {
    const session = new VisualSession(original, 'md');
    session.init(normalized);
    expect(session.update(normalized)).toBeNull();
    expect(session.update(`${normalized}\n`)).toBeNull();
  });

  it('baseline tidak berubah lagi setelah pengguna mengedit', () => {
    const session = new VisualSession(original, 'md');
    session.init(normalized);
    const edited = `${normalized}\n\nBaru.`;
    expect(session.update(edited)).toBe(`${original}\nBaru.\n`);
    session.init(edited, 'editor');
    expect(session.update(normalized)).toBe(original);
  });

  it('dokumen yang tidak aman dan dokumen dengan placeholder ditolak', () => {
    const unsafe = new VisualSession('5. lima\n', 'md');
    expect(unsafe.init('1. lima').ok).toBe(false);
    expect(unsafe.ready).toBe(false);
    expect(unsafe.update('1. lima diubah')).toBeNull();

    expect(new VisualSession('teks :kaRaw{#r0}\n', 'md').prepared.ok).toBe(false);
    expect(new VisualSession('<Rusak\n', 'mdx').prepared.ok).toBe(false);
  });
});
