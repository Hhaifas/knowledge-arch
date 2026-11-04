# knowledge-arch

Platform dokumentasi Markdown/MDX berbasis Git.

- **Reader** (`apps/reader`): situs dokumentasi Docusaurus 3.10 yang membaca konten workspace.
- **Studio** (`apps/studio`): aplikasi Next.js untuk menulis dan mengelola file `.md` / `.mdx`.
- **API** (`apps/api`): Hono + Zod, satu-satunya pintu tulis ke Git.

Spesifikasi: [`documents/SPEC.md`](documents/SPEC.md) · Rencana: [`documents/PLAN.md`](documents/PLAN.md) · Keputusan: [`documents/DECISIONS.md`](documents/DECISIONS.md)

> Status: **Fase 6 (polish dan rilis)**. Semua fitur SPEC sudah ada; lihat `documents/PLAN.md` untuk butir yang belum terverifikasi.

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

| Perintah         | Fungsi                                                             |
| ---------------- | ------------------------------------------------------------------ |
| `pnpm dev`       | Semua app (Turborepo)                                              |
| `pnpm dev:<app>` | Satu app: `api`, `studio`, `reader`                                |
| `pnpm build`     | Build semua                                                        |
| `pnpm lint`      | ESLint + Prettier check                                            |
| `pnpm format`    | Format semua file dengan Prettier                                  |
| `pnpm typecheck` | `tsc --noEmit` di semua package                                    |
| `pnpm test`      | Vitest                                                             |
| `pnpm test:e2e`  | Playwright (API, studio, reader; termasuk audit aksesibilitas axe) |

Sebelum `pnpm test:e2e` pertama kali: `pnpm exec playwright install chromium`. E2E menyalakan API (dengan data bersih di `e2e/.data`), studio, dan reader sendiri; matikan `dev:api` dan `dev:reader` lebih dulu karena port-nya dipakai.

## Arsitektur

```mermaid
flowchart LR
  U[Penulis] --> S[Studio<br/>Next.js :3002]
  S -- "/api/* + WebSocket /api/collab (rewrites)" --> A[API Hono :4000]
  S -. iframe sandbox, origin lain .-> P[Preview MDX]
  A --> G[(Git repo per workspace<br/>data/workspaces/ID)]
  A --> D[(DB metadata<br/>PGlite / Postgres)]
  A -- "antrean build (concurrency 1)" --> B[Builder terisolasi<br/>Docusaurus]
  G -- read-only --> B
  B --> O[(Situs statis<br/>data/sites/ID)]
  O --> N[Server statis<br/>origin terpisah :8080]
  V[Pembaca] --> N
  G -. dev: WORKSPACE_PATH .-> R[Reader dev :3001]
```

- **API adalah satu-satunya pintu tulis ke Git.** Satu simpan = satu commit atas nama user.
- **Kolaborasi:** Yjs lewat WebSocket `/collab/:workspaceId/*path`; room diisi server dari Git, simpan tetap lewat API (D-039).
- **Build:** dev memakai dev server Docusaurus (HMR) yang menunjuk worktree; produksi membangun `main` di container builder tanpa secret dan tanpa internet, hasilnya disajikan dari origin terpisah (D-043, D-048).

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
- Auth: Better Auth di `/auth/*` (dari browser lewat studio: `/api/auth/*`). Email + password, magic link, dan OAuth GitHub/Google (bila dikonfigurasi). Token API (`Bearer ka_…`) dibuat di Settings workspace.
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

Build produksi per workspace lewat antrean API: `POST /workspaces/:id/build` (concurrency 1, debounce 3 detik, proses terpisah dengan batas waktu dan memori). Status di `GET /workspaces/:id/build/status` (juga tampil di header studio), hasil di `data/sites/<id>/`, disajikan API di origin sendiri `http://localhost:3003/sites/<id>/` (`SITES_PORT`, D-054). Tombol "Buka di Reader" membuka situs ini, bukan dev server.

Build manual: `pnpm --filter @knowledge-arch/reader build` (memakai Docusaurus Faster bila `DOCUSAURUS_FASTER=true`).

## Fitur opsional

- **AI assist** (Improve / Summarize / Translate pada seleksi di editor source): `AI_ASSIST=true` + `ANTHROPIC_API_KEY`. Usulan selalu ditinjau sebelum diterapkan; teks seleksi dikirim ke Anthropic (D-047).
- **Magic link / OAuth GitHub & Google:** isi `SMTP_URL` dan `*_CLIENT_ID`/`*_CLIENT_SECRET` (D-046).
- **Remote Git** (push/pull HTTPS per workspace) di Settings workspace (D-042).

## Deploy (Docker Compose)

Satu image (`Dockerfile`) dipakai untuk `api`, `builder`, dan `studio`; ditambah `postgres` dan `sites` (nginx).

```bash
cp .env.example .env
# Wajib (masing-masing >= 32 karakter acak):
#   BETTER_AUTH_SECRET=...   BUILDER_TOKEN=...
# Buat dengan: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
docker compose up --build
docker compose exec api node --import tsx src/scripts/seed.ts   # opsional: user + workspace contoh
```

| Service  | URL                               | Catatan                                                               |
| -------- | --------------------------------- | --------------------------------------------------------------------- |
| studio   | http://localhost:3002             | Preview MDX di http://127.0.0.1:3002 (origin berbeda, D-029)          |
| api      | http://localhost:4000             | `/health`, `/docs`                                                    |
| sites    | http://localhost:8080/&lt;id&gt;/ | Situs hasil build, origin terpisah dari studio/API (JS pengguna)      |
| builder  | (internal)                        | Jaringan `internal`, worktree read-only, tanpa secret/DB, memori 2 GB |
| postgres | (internal)                        | Volume `ka-pg`                                                        |

Catatan produksi:

- Build hanya untuk workspace yang disetujui: isi `BUILD_APPROVED_WORKSPACES` (ID dipisah koma) atau `BUILD_REQUIRE_APPROVAL=false` bila semua penulis tepercaya.
- Nilai studio dibakar saat `next build`: ubah build arg `API_ORIGIN`, `STUDIO_ORIGIN`, `NEXT_PUBLIC_PREVIEW_ORIGIN`, `NEXT_PUBLIC_READER_URL` (boleh memuat `{id}`) di `Dockerfile`/compose untuk domain sungguhan, dan pasang HTTPS di reverse proxy di depannya (`TRUST_PROXY=true`).
- Preview MDX wajib di origin berbeda dari studio (subdomain terpisah), begitu juga situs hasil build.
- Data: volume `ka-data` (repo Git workspace, sampah) dan `ka-sites`; cadangkan keduanya bersama database.

Tanpa Docker (mode ringan, D-053): isi `.env`, lalu `pnpm build:prod` dan `pnpm start:prod` (atau `start:api` / `start:studio`). Env wajib, angka memori, VPS, dan hosting statis: `documents/RUNBOOK.md`. Builder terpisah: `BUILD_RUNNER=remote` + `pnpm --filter @knowledge-arch/api start:builder` di mesin/akun lain.

## Keamanan (ringkas)

- Path dinormalisasi dan dikunci ke root workspace; symlink/submodule dari remote atau impor ditolak.
- RBAC dicek di setiap endpoint workspace; token API terbatas ke satu workspace dan peran pembuatnya.
- Preview MDX di iframe sandbox origin lain + CSP; impor MDX hanya dari allowlist.
- Build Docusaurus (mengeksekusi MDX) di proses/container terpisah tanpa secret, dengan batas waktu dan memori, hanya untuk workspace yang disetujui.
- Rate limit, batas ukuran unggahan (gambar dicek dari magic bytes, SVG ditolak), audit log untuk aksi penting.

Hasil audit dan batasan yang tersisa: `documents/DECISIONS.md` (D-050).
