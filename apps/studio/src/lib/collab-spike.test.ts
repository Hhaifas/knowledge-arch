// @vitest-environment jsdom
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { mergeVisualEdit } from '@knowledge-arch/mdx-kit/roundtrip';
import { describe, expect, it } from 'vitest';
import { yCollab } from 'y-codemirror.next';
import * as Y from 'yjs';
import { applyTextUpdate } from './collab';

/**
 * Spike D-011: dokumen bersama = satu `Y.Text` berisi source markdown. Memastikan desain
 * editor Fase 3b kompatibel sebelum kolaborasi penuh di Fase 5.
 */

/**
 * Dua replika yang saling meneruskan update (pengganti y-websocket). Dengan `delayed`, update
 * ditahan sampai `flush()` untuk mensimulasikan latensi jaringan.
 */
function connectedPair(initial: string, delayed = false) {
  const a = new Y.Doc();
  const b = new Y.Doc();
  a.getText('source').insert(0, initial);
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  const queue: (() => void)[] = [];
  const forward = (to: Y.Doc) => (update: Uint8Array, origin: unknown) => {
    if (origin === 'remote') return;
    const send = () => Y.applyUpdate(to, update, 'remote');
    if (delayed) queue.push(send);
    else send();
  };
  a.on('update', forward(b));
  b.on('update', forward(a));
  const flush = () => queue.splice(0).forEach((send) => send());
  return { a: a.getText('source'), b: b.getText('source'), flush };
}

const doc = ['# Judul', '', 'Paragraf satu.', '', 'Paragraf dua.', ''].join('\n');

describe('spike Yjs (D-011)', () => {
  it('CodeMirror terikat ke Y.Text menerima edit pengguna lain', () => {
    const { a, b } = connectedPair(doc);
    const view = new EditorView({
      state: EditorState.create({ doc: a.toString(), extensions: [yCollab(a, null)] }),
      parent: document.body,
    });

    b.insert(b.toString().indexOf('Paragraf dua'), 'Sisipan B. ');
    expect(view.state.doc.toString()).toContain('Sisipan B. Paragraf dua.');

    view.dispatch({ changes: { from: 0, insert: 'X' } });
    expect(b.toString().startsWith('X# Judul')).toBe(true);
    view.destroy();
  });

  // Pengguna A mengedit paragraf satu di mode visual (merge hanya menyentuh blok itu),
  // pengguna B bersamaan mengedit paragraf dua di source.
  const visualEdit = (base: string) =>
    mergeVisualEdit(base, base, base.replace('Paragraf satu.', 'Paragraf satu (visual A).'), 'md');

  it('edit visual bersamaan diterapkan sebagai delta kecil; kedua edit bertahan', () => {
    const { a, b, flush } = connectedPair(doc, true);
    applyTextUpdate(a, visualEdit(a.toString()), 'visual');
    b.insert(b.toString().indexOf('dua.'), 'kedua/');
    flush();

    expect(a.toString()).toBe(b.toString());
    expect(a.toString()).toContain('Paragraf satu (visual A).');
    expect(a.toString()).toContain('Paragraf kedua/dua.');
  });

  it('teks visual dari versi basi menimpa edit orang lain → visual read-only saat kolaborasi', () => {
    const { a, b } = connectedPair(doc);
    // Editor visual A dibuka dari teks lama; edit B sudah tiba di A sebelum A menyimpan.
    const stale = visualEdit(a.toString());
    b.insert(b.toString().indexOf('dua.'), 'kedua/');
    applyTextUpdate(a, stale, 'visual');

    expect(a.toString()).not.toContain('kedua/');
  });

  it('applyTextUpdate tanpa perubahan tidak membuat update', () => {
    const { a } = connectedPair(doc);
    let updates = 0;
    a.doc?.on('update', () => updates++);
    applyTextUpdate(a, doc);
    expect(updates).toBe(0);
  });
});
