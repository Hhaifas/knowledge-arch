# CLAUDE.md

Proyek: **knowledge-arch**. Platform dokumentasi Markdown/MDX berbasis Git.

- **Reader:** Docusaurus untuk membaca dokumen (tampilan situs dokumentasi).
- **Studio:** aplikasi web untuk menulis dan mengelola file `.md` / `.mdx` (editor visual + source, Mermaid, tabel, admonition, dll.), dengan riwayat, branch, dan kolaborasi.

Ini repo baru dari nol. Tidak ada kode lama yang perlu dipertahankan.

## Sebelum mulai

1. Baca `documents/SPEC.md` (apa yang dibangun) dan `documents/PLAN.md` (urutan kerja).
2. Kerjakan **satu fase per permintaan**. Jangan lompat ke fase berikutnya tanpa diminta.
3. Setelah fase selesai: jalankan `pnpm lint && pnpm typecheck && pnpm test`, centang tugas di `documents/PLAN.md`, ringkas hasil, lalu berhenti. Jangan commit kecuali diminta.
4. Keputusan teknis yang dibuat agent dicatat di `documents/DECISIONS.md` (format di dalam file itu).

## Stack ringkas

| Area           | Pilihan                                                        |
| -------------- | -------------------------------------------------------------- |
| Monorepo       | pnpm workspaces + Turborepo, TypeScript strict                 |
| Reader         | Docusaurus 3.10.x (MDX v3), `@docusaurus/theme-mermaid`, KaTeX |
| Studio         | Next.js (App Router) + React 19, Tailwind v4, shadcn/ui        |
| Editor visual  | `@mdxeditor/editor` (Lexical), plugin Mermaid kustom           |
| Editor source  | CodeMirror 6                                                   |
| API            | Hono + Zod (REST + WebSocket)                                  |
| Storage konten | Git repo per workspace, via `simple-git` (butuh git terpasang) |
| Database       | PGlite (dev) / PostgreSQL (prod) + Drizzle, hanya metadata (D-012) |
| Auth           | Better Auth, RBAC: Owner/Admin/Editor/Viewer                   |
| Realtime       | Yjs + y-websocket                                              |
| Test           | Vitest, Playwright                                             |

## Port dev

- Studio: `http://localhost:3002`
- Reader: `http://localhost:3001`
- API: `http://localhost:4000` (health: `/health`)
- Situs hasil build (listener kedua API, D-054): `http://localhost:3003/sites/<id>/`

## Perintah

```bash
pnpm i                 # install
pnpm dev               # semua app
pnpm dev:api           # hanya API
pnpm dev:studio        # hanya studio
pnpm dev:reader        # hanya reader
pnpm build             # build semua
pnpm build:prod        # next build studio produksi dengan .env root (D-053)
pnpm start:prod        # API + studio produksi, cek env dulu; juga start:api / start:studio (documents/RUNBOOK.md)
pnpm lint              # eslint + prettier check
pnpm format            # prettier --write
pnpm typecheck         # tsc --noEmit (semua package + e2e)
pnpm test              # vitest (satu proses di root, D-020)
pnpm test:e2e          # playwright: menyalakan api+studio+reader sendiri (matikan dev:api/dev:reader dulu)
pnpm --filter @knowledge-arch/api db:generate   # buat migrasi dari src/db/schema.ts
pnpm seed              # user demo + workspace "contoh" dari examples/sample-workspace
docker compose up --build   # full stack: isi BETTER_AUTH_SECRET + BUILDER_TOKEN di .env dulu (D-048)
```

Perbarui bagian ini jika perintah berubah.

## Lingkungan pengembang

- Dikembangkan di **Windows** (PowerShell) dan mesin dengan memori terbatas. Karena itu:
  - Selalu sediakan skrip `dev:*` per app agar tidak wajib menjalankan semuanya sekaligus.
  - Build Docusaurus berjalan dalam antrean dengan concurrency 1; aktifkan mode Docusaurus Faster jika stabil.
  - Pakai path yang aman untuk Windows (`node:path`, bukan string concat), tambahkan `.gitattributes` untuk line ending (`* text=auto eol=lf`), dan hindari skrip bash-only (pakai Node/`cross-env`).
- `pnpm` harus tersedia di PATH. Jika tidak, berhenti dan beri tahu pengguna, jangan membuat shim permanen.

## Aturan kode

- TypeScript strict, tanpa `any` kecuali dengan komentar alasan.
- Validasi semua input eksternal dengan Zod.
- Komponen UI bersama di `packages/ui`; komponen MDX dan konfigurasi remark/rehype di `packages/mdx-kit`. Jangan duplikasi antara reader dan studio.
- Conventional Commits. Komponen kecil dan bisa dites.
- Tulis test untuk logika Git, path-safety, RBAC, dan **round-trip editor** (lihat SPEC bagian 5).

## Aturan editor (penting)

- File di Git adalah sumber kebenaran, bukan state editor. Editor visual tidak boleh **mengubah isi dokumen secara diam-diam**: simpan hanya jika pengguna mengedit, dan pertahankan konstruksi yang tidak dikenali.
- Jika sebuah file berisi sintaks yang tidak bisa dibuka aman di mode visual, buka di mode **source** dan tampilkan peringatan, jangan paksa konversi.
- Semua sintaks yang didukung Docusaurus (admonition `:::`, Tabs, Mermaid, math, frontmatter, import/export MDX) harus bisa dibuka, diedit (visual atau source), dan disimpan tanpa kehilangan isi.

## Aturan keselamatan (wajib)

- **API adalah satu-satunya pintu tulis ke Git.** Reader tidak menulis apa pun.
- Normalisasi semua path dan pastikan berada di dalam root workspace (cegah path traversal).
- MDX adalah kode. Preview di studio harus disandbox (iframe sandbox atau allowlist komponen). Jangan eksekusi MDX tidak tepercaya di server tanpa isolasi.
- Jangan commit secrets. Gunakan `.env`, perbarui `.env.example`.
- Jangan menghapus file di luar tugas fase tanpa konfirmasi pengguna.
- Berhenti dan tanya sebelum tindakan yang berisiko kehilangan data atau mengubah skema DB secara destruktif.

## Keputusan ambigu

Pilih opsi paling sederhana yang sesuai tujuan, catat di `documents/DECISIONS.md`, lanjutkan. Kecuali menyangkut keamanan atau kehilangan data: tanya dulu.
di