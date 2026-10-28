# Fixture round-trip

Kumpulan file Markdown/MDX representatif untuk test round-trip editor (SPEC 5.3, Fase 3b):
buka di editor visual → simpan tanpa edit → hasil harus identik byte demi byte, atau hanya
berbeda pada normalisasi yang disepakati di `documents/DECISIONS.md`.

Aturan:

- Jangan memformat ulang file di folder ini (dikecualikan dari Prettier).
- `*-crlf.md` sengaja memakai CRLF dan dikecualikan dari normalisasi line ending (`.gitattributes`).
- Setiap file harus valid: test `fixtures.test.ts` mengompilasi semuanya dengan konfigurasi mdx-kit.
- Tambahkan kasus baru setiap kali menemukan dokumen yang rusak saat round-trip.
