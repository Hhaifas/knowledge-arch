# knowledge-arch

Platform dokumentasi Markdown/MDX berbasis Git.

- **Reader** (`apps/reader`): situs dokumentasi Docusaurus 3.10 yang membaca konten workspace.
- **Studio** (`apps/studio`): aplikasi Next.js untuk menulis dan mengelola file `.md` / `.mdx`.
- **API** (`apps/api`): Hono + Zod, satu-satunya pintu tulis ke Git.

Spesifikasi: [`documents/SPEC.md`](documents/SPEC.md) · Rencana: [`documents/PLAN.md`](documents/PLAN.md) · Keputusan: [`documents/DECISIONS.md`](documents/DECISIONS.md)

> Status: **Fase 4 (riwayat, branch + publish, alat penulis)**. Kolaborasi realtime menyusul di Fase 5.

## Prasyarat

- Node.js ≥ 22.22.1 (dikembangkan dengan Node 24)
- pnpm 12 (versi dipin lewat `packageManager` di `package.json`)
- Git ≥ 2.38 (publish branch memakai `git merge-tree --write-tree`)

## Mulai

```bash
pnpm i
cp .env.example .env      # PowerShell: Copy-Item .env.example .env
pnpm dev:api              # http://localhost:4000/health
pnpm dev:studio           # http://localhost:3002
pnpm dev:reader           # http://localhost:3001
```

`pnpm dev` menjalankan ketiganya sekaligus. Di mesin bermemori terbatas, jalankan per app.

## Perintah

| Perintah         | Fungsi                                 |
| ---------------- | -------------------------------------- |
| `pnpm dev`       | Semua app (Turborepo)                  |
| `pnpm dev:<app>` | Satu app: `api`, `studio`, `reader`    |
| `pnpm build`     | Build semua                            |
| `pnpm lint`      | ESLint + Prettier check                |
| `pnpm format`    | Format semua file dengan Prettier      |
| `pnpm typecheck` | `tsc --noEmit` di semua package        |
| `pnpm test`      | Vitest                                 |
| `pnpm test:e2e`  | Playwright (menyalakan API dan studio) |

Sebelum `pnpm test:e2e` pertama kali: `pnpm exec playwright install chromium`. E2E menyalakan API (dengan data bersih di `e2e/.data`), studio, dan reader sendiri; matikan `dev:api` dan `dev:reader` lebih dulu karena port-nya dipakai.

## Arsitektur

```mermaid
flowchart LR
  U[Pengguna] --> S[Studio<br/>Next.js :3002]
  S -- "/api/* (rewrites)" --> A[API Hono :4000]
  A --> G[(Git repo per workspace<br/>data/workspaces/ID)]
  A --> D[(DB metadata<br/>PGlite/Postgres)]
  G --> R[Reader Docusaurus :3001]
  V[Pembaca] --> R
```

## Struktur

```
apps/
  api/        Hono REST + WebSocket
  reader/     Docusaurus (konten dari WORKSPACE_PATH, default examples/sample-workspace)
  studio/     Next.js App Router + Tailwind v4
packages/
  config/     tsconfig dan ESLint bersama
  ui/         design tokens (TS + CSS) bersama reader dan studio
  mdx-kit/    komponen MDX + konfigurasi remark/rehype bersama
examples/
  sample-workspace/   workspace contoh (di-commit)
e2e/          test Playwright
data/         workspaces/ dan sites/ (gitignored)
```

## Studio

Buka `http://localhost:3002` (butuh `pnpm dev:api` dan `pnpm dev:studio`), masuk dengan akun dari `pnpm seed` (`demo@knowledge-arch.local` / `demo-password-123`) atau daftar akun baru.

- Explorer: klik kanan untuk file/folder baru, ganti nama (F2), duplikat, hapus (Del); seret untuk memindah.
- Editor source (CodeMirror 6) dengan lint MDX, mode **Source** atau **Split** (preview di sebelah kanan, ikut scroll editor).
- `Ctrl+S` = simpan = satu commit. Ketikan yang belum disimpan dicadangkan sebagai draf lokal di browser.
- Bila orang lain menyimpan file yang sama lebih dulu, Studio menampilkan dialog konflik; tidak ada yang ditimpa tanpa pilihan Anda.
- Preview MDX berjalan di iframe sandbox dari origin terpisah (`NEXT_PUBLIC_PREVIEW_ORIGIN`, default `http://127.0.0.1:3002`), jadi buka studio lewat `localhost`, bukan `127.0.0.1`.
- Bahasa (Indonesia/English) dan tema ada di menu pengguna (kanan atas).

## API

- Dokumentasi interaktif: `http://localhost:4000/docs` (spec: `/openapi.json`).
- Auth: Better Auth di `/auth/*` (dari browser lewat studio: `/api/auth/*`). Fase 1: email + password.
- Peran per workspace: Owner, Admin, Editor, Viewer.
- Satu simpan = satu commit atas nama user. Kirim `baseSha` (SHA yang terakhir dibaca, atau `null` untuk file baru); bila file sudah berubah, API membalas `409` dengan `currentSha`.
- Data di `DATA_DIR` (default `data/`):

```
data/
  db/                         PGlite (dev)
  workspaces/<id>/repo.git    repo Git bare (sumber kebenaran)
  workspaces/<id>/main        worktree branch main (dibaca reader)
  trash/                      workspace yang dihapus
```

Skema DB diubah lewat `apps/api/src/db/schema.ts`, lalu `pnpm --filter @knowledge-arch/api db:generate`. Migrasi diterapkan otomatis saat API start.

## Reader dan workspace

Reader membaca `<WORKSPACE_PATH>/docs` (dan `<WORKSPACE_PATH>/static` untuk aset). Bila `WORKSPACE_PATH` kosong, reader memakai `examples/sample-workspace`.

Fitur: sidebar otomatis, TOC, pencarian lokal, admonition, tab, Mermaid, matematika (KaTeX), komponen `Cards`/`Card`/`Steps` dari `packages/mdx-kit`, dark/light mengikuti sistem. File `.md` diparse sebagai Markdown biasa, `.mdx` sebagai MDX. `import` di MDX hanya dari allowlist (`@theme/Tabs`, `@theme/TabItem`, `@theme/Admonition`, `@knowledge-arch/mdx-kit`, atau gambar/partial relatif di dalam workspace).

Mencoba reader dengan workspace yang dikelola API (edit via API langsung terlihat lewat HMR):

```powershell
pnpm seed                                   # buat user demo + workspace "contoh" dari examples/
pnpm dev:api
$env:WORKSPACE_PATH = '<path dari output seed>'; pnpm dev:reader
```

Build produksi per workspace lewat antrean API: `POST /workspaces/:id/build` (concurrency 1, debounce 3 detik, proses terpisah dengan batas waktu dan memori). Status di `GET /workspaces/:id/build/status`, hasil di `data/sites/<id>/`.

Build manual: `pnpm --filter @knowledge-arch/reader build` (memakai Docusaurus Faster bila `DOCUSAURUS_FASTER=true`).
