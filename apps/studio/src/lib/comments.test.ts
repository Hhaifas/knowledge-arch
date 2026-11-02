import { describe, expect, it } from 'vitest';
import type { Comment } from './api';
import {
  encodeMentions,
  locateAnchor,
  makeAnchor,
  mentionQuery,
  parseBody,
  toThreads,
} from './comments';

function must<T>(value: T | null): T {
  if (value === null) throw new Error('Nilai tidak ada');
  return value;
}

const doc = '# Judul\n\nKalimat penting di sini.\n\nKalimat penting di sini.\n';

describe('jangkar komentar', () => {
  it('membuat jangkar dengan konteks dan baris', () => {
    const from = doc.lastIndexOf('penting');
    const anchor = must(makeAnchor(doc, from, from + 'penting'.length));
    expect(anchor).toMatchObject({ quote: 'penting', line: 5 });
    expect(anchor.prefix.endsWith('Kalimat ')).toBe(true);
    expect(makeAnchor(doc, 3, 3)).toBeNull();
    expect(makeAnchor(doc, 7, 9)).toBeNull(); // hanya spasi/baris kosong
  });

  it('menemukan kemunculan yang benar setelah teks di atasnya diedit', () => {
    const from = doc.lastIndexOf('penting');
    const anchor = must(makeAnchor(doc, from, from + 7));
    const edited = `Paragraf baru.\n\n${doc}`;
    const found = must(locateAnchor(edited, anchor));
    expect(found.from).toBe(edited.lastIndexOf('penting'));
    expect(edited.slice(found.from, found.to)).toBe('penting');
  });

  it('null bila kutipan sudah tidak ada', () => {
    const anchor = must(makeAnchor(doc, 2, 7)); // "Judul"
    expect(locateAnchor(doc.replace('Judul', 'Kepala'), anchor)).toBeNull();
  });
});

describe('mention', () => {
  it('mengubah @Nama pilihan menjadi token dan menguraikannya kembali', () => {
    const picked = new Map([
      ['Budi', 'u1'],
      ['Budi Santoso', 'u2'],
    ]);
    const body = encodeMentions('Halo @Budi Santoso dan @Budi, cc @Ani.', picked);
    expect(body).toBe('Halo @[Budi Santoso](user:u2) dan @[Budi](user:u1), cc @Ani.');
    expect(parseBody(body)).toEqual([
      { kind: 'text', text: 'Halo ' },
      { kind: 'mention', name: 'Budi Santoso', id: 'u2' },
      { kind: 'text', text: ' dan ' },
      { kind: 'mention', name: 'Budi', id: 'u1' },
      { kind: 'text', text: ', cc @Ani.' },
    ]);
    // Bukan mention bila diikuti huruf (mis. @Budiman).
    expect(encodeMentions('@Budiman', picked)).toBe('@Budiman');
  });

  it('mendeteksi kueri @ di posisi kursor', () => {
    expect(mentionQuery('halo @bu', 8)).toEqual({ start: 5, query: 'bu' });
    expect(mentionQuery('@', 1)).toEqual({ start: 0, query: '' });
    expect(mentionQuery('email@contoh', 12)).toBeNull();
  });
});

describe('thread', () => {
  it('mengelompokkan balasan di bawah akarnya', () => {
    const base = {
      path: 'a.md',
      branch: 'main',
      author: null,
      body: '',
      anchor: null,
      mentions: [],
      resolvedAt: null,
      resolvedBy: null,
      createdAt: '',
      updatedAt: '',
    };
    const list: Comment[] = [
      { ...base, id: '1', parentId: null },
      { ...base, id: '2', parentId: '1' },
      { ...base, id: '3', parentId: null },
    ];
    expect(toThreads(list).map((t) => [t.root.id, t.replies.map((r) => r.id)])).toEqual([
      ['1', ['2']],
      ['3', []],
    ]);
  });
});
