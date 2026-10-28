# knowledge-arch

Platform dokumentasi Markdown/MDX berbasis Git.

- **Reader** (`apps/reader`): situs dokumentasi Docusaurus 3.10 yang membaca konten workspace.
- **Studio** (`apps/studio`): aplikasi Next.js untuk menulis dan mengelola file `.md` / `.mdx`.
- **API** (`apps/api`): Hono + Zod, satu-satunya pintu tulis ke Git.

Spesifikasi: [`documents/SPEC.md`](documents/SPEC.md) · Rencana: [`documents/PLAN.md`](documents/PLAN.md) · Keputusan: [`documents/DECISIONS.md`](documents/DECISIONS.md)

> Status: **Fase 0 (fondasi)**. Fitur editor, Git storage, dan auth menyusul di fase berikutnya.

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

## Reader dan workspace

Reader membaca `<WORKSPACE_PATH>/docs`. Bila `WORKSPACE_PATH` kosong, reader memakai `examples/sample-workspace`.

```powershell
$env:WORKSPACE_PATH = 'C:\path\ke\workspace'; pnpm dev:reader
```
