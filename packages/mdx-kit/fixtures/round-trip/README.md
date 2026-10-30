# Fixture round-trip

Kumpulan file Markdown/MDX representatif untuk test round-trip editor (SPEC 5.3, Fase 3b):
buka di editor visual → simpan tanpa edit → hasil harus identik byte demi byte, atau hanya
berbeda pada normalisasi yang disepakati di `documents/DECISIONS.md`.

Aturan:

- Jangan memformat ulang file di folder ini (dikecualikan dari Prettier).
- `*-crlf.md` sengaja memakai CRLF dan dikecualikan dari normalisasi line ending (`.gitattributes`).
- Setiap file harus valid: test `fixtures.test.ts` mengompilasi semuanya dengan konfigurasi mdx-kit.
- Test round-trip editor visual ada di `apps/studio/src/components/visual/visual-roundtrip.test.tsx`
  (MDXEditor sungguhan, konfigurasi studio) dan memakai semua file di sini plus workspace contoh.
  Strategi dan normalisasi yang disepakati: D-032.
- Tambahkan kasus baru setiap kali menemukan dokumen yang rusak saat round-trip.
