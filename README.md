# knowledge-arch

Platform dokumentasi Markdown/MDX berbasis Git.

- **Reader** (`apps/reader`): situs dokumentasi Docusaurus 3.10 yang membaca konten workspace.
- **Studio** (`apps/studio`): aplikasi Next.js untuk menulis dan mengelola file `.md` / `.mdx`.
- **API** (`apps/api`): Hono + Zod, satu-satunya pintu tulis ke Git.

Spesifikasi: [`documents/SPEC.md`](documents/SPEC.md) · Rencana: [`documents/PLAN.md`](documents/PLAN.md) · Keputusan: [`documents/DECISIONS.md`](documents/DECISIONS.md)

> Status: **Fase 2 (reader)**. Editor studio menyusul di Fase 3.

## Prasyarat

- Node.js ≥ 22.22.1 (dikembangkan dengan Node 24)
- pnpm 12 (versi dipin lewat `packageManager` di `package.json`)
- Git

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

Sebelum `pnpm test:e2e` pertama kali: `pnpm exec playwright install chromium`.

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
