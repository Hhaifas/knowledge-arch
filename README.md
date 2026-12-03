# knowledge-arch

Platform dokumentasi Markdown/MDX berbasis Git.

- **Reader** (`apps/reader`): situs dokumentasi Docusaurus 3.10 yang membaca konten workspace.
- **Studio** (`apps/studio`): aplikasi Next.js untuk menulis dan mengelola file `.md` / `.mdx`.
- **API** (`apps/api`): Hono + Zod, satu-satunya pintu tulis ke Git.

> Status: **Fase 6 (polish dan rilis)**, ditambah unggah file lewat Explorer dan dashboard analitik dengan panel Reader tertanam.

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
  O --> N[Server situs<br/>origin terpisah :3003 / :8080]
  V[Pembaca] --> N
  N -- "kunjungan POST /__ka/hit" --> A
  S -. "iframe panel Reader (analitik)" .-> N
  G -. dev: WORKSPACE_PATH .-> R[Reader dev :3001]
```

- **API adalah satu-satunya pintu tulis ke Git.** Satu simpan = satu commit atas nama user.
- **Kolaborasi:** Yjs lewat WebSocket `/collab/:workspaceId/*path`; room diisi server dari Git, simpan tetap lewat API.
- **Build:** dev memakai dev server Docusaurus (HMR) yang menunjuk worktree; produksi membangun `main` di container builder tanpa secret dan tanpa internet, hasilnya disajikan dari origin terpisah.
- **Analitik:** situs mencatat kunjungan ke origin situs itu sendiri (tanpa cookie, tanpa IP); studio menampilkan statistik dan menyematkan situs di panel samping.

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
- Unggah file dari komputer (`.md`, `.mdx`, png/jpg/gif/webp/avif): tombol **Unggah** di Explorer (ke `docs/`), klik kanan folder → **Unggah ke sini**, atau seret file ke folder. Semua file masuk dalam satu commit; bila ada nama yang sudah dipakai, seluruh unggahan dibatalkan dan tidak ada file yang tertimpa.
- **Analitik:** ikon grafik di header workspace membuka `/w/<id>/analytics` (lihat bagian [Analitik](#analitik)).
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
- Unggah banyak file: `POST /workspaces/:id/files:upload` (multipart). Analitik: `GET /workspaces/:id/analytics/reader|activity|content`.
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

Build produksi per workspace lewat antrean API: `POST /workspaces/:id/build` (concurrency 1, debounce 3 detik, proses terpisah dengan batas waktu dan memori). Status di `GET /workspaces/:id/build/status` (juga tampil di header studio), hasil di `data/sites/<id>/`, disajikan API di origin sendiri `http://localhost:3003/sites/<id>/` (`SITES_PORT`). Tombol "Buka di Reader" membuka situs ini, bukan dev server.

Build manual: `pnpm --filter @knowledge-arch/reader build` (memakai Docusaurus Faster bila `DOCUSAURUS_FASTER=true`).

## Analitik

Halaman `/w/<id>/analytics` di studio, untuk semua anggota workspace:

- **Kunjungan Reader:** kunjungan dan pengunjung per hari, halaman terpopuler, dan situs rujukan (rentang 7/30/90 hari).
- **Aktivitas Studio:** simpan/ubah file, unggahan, publish, dan build dari audit log; kontributor teratas dan aktivitas terbaru.
- **Kesehatan konten:** jumlah dokumen, dokumen yang tidak berubah lebih dari 90 hari, dan ringkasan panel Problems.
- **Panel Reader** di sisi kanan: klik halaman atau dokumen untuk membukanya tanpa pindah tab; panel menampilkan judul halaman yang sedang dibuka dan tombol **Edit di Studio**.

Cara data kunjungan terkumpul:

- Setiap halaman dokumen di situs mengirim satu kunjungan ke `POST /__ka/hit` di origin situs itu sendiri (listener situs `:3003`, atau nginx `sites` yang meneruskannya ke API).
- Tanpa cookie dan tanpa IP. Pengunjung dihitung dengan hash yang berganti setiap hari, jadi "pengunjung" berarti pengunjung unik per hari.
- Kunjungan dari panel Reader di studio tidak dihitung. Data lebih tua dari `ANALYTICS_RETENTION_DAYS` (default 180) dihapus otomatis.
- Situs yang dibangun sebelum fitur ini belum mengirim kunjungan: tekan **Publish** atau **Build reader** sekali.
- Dev reader `:3001` ikut mencatat bila `WORKSPACE_PATH` menunjuk worktree workspace API (`data/workspaces/<id>/main`); origin-nya diizinkan lewat `READER_DEV_ORIGIN`.

## Portal publik

Satu halaman tanpa login untuk semua dokumentasi yang sudah terbit: `http://localhost:3003/` (dev, listener situs API) atau `http://localhost:8080/` (Docker Compose, lewat nginx `sites`). Tombol **Portal** ada di beranda Studio dan halaman analitik.

- **Beranda:** jumlah workspace terbit, dokumen, dan kunjungan; kartu per workspace; grafik kunjungan 7/30/90 hari; dokumen terpopuler lintas workspace.
- **Detail workspace** (`/w/<id>`): semua dokumen per folder dengan tombol **Pratinjau**, **Baca** (tab baru), dan **Edit di Studio** (butuh login di Studio).
- **Pencarian** (`/cari?q=`) di semua workspace terbit.
- **Pratinjau:** panel di kanan menampilkan situs Docusaurus tanpa pindah halaman.

Yang muncul hanya workspace yang situsnya sudah dibangun (**Publish** atau **Build reader**), karena isinya memang sudah terbuka di situs. Portal tidak menampilkan nama atau email penulis, tidak memakai cookie, dan tidak menjalankan JavaScript (HTML + SVG dari server, CSP tanpa `script-src`). Pratinjau memakai iframe sandbox tanpa `allow-same-origin`, jadi JS situs tidak bisa menyentuh halaman portal.

Pengaturan:

- `NEXT_PUBLIC_PORTAL_URL`: tujuan tombol Portal di Studio (default `http://localhost:3003/`; image Docker `http://localhost:8080/`). Tertanam saat build studio.
- `BUILD_PORTAL_URL` (opsional): tautan navbar **Semua dokumentasi** di setiap situs hasil build, mis. `/` (portal satu origin dengan situs). Kosong = tanpa tautan. Situs lama perlu dibangun ulang.
- Docker Compose: API menyajikan halaman portal saat `SITES_PORT=0`, dan nginx `sites` meneruskan `/`, `/w/`, `/cari`, `/_portal/` ke API.

## Fitur opsional

- **AI assist** (Improve / Summarize / Translate pada seleksi di editor source): `AI_ASSIST=true` + `ANTHROPIC_API_KEY`. Usulan selalu ditinjau sebelum diterapkan; teks seleksi dikirim ke Anthropic.
- **Magic link / OAuth GitHub & Google:** isi `SMTP_URL` dan `*_CLIENT_ID`/`*_CLIENT_SECRET`.
- **Remote Git** (push/pull HTTPS per workspace) di Settings workspace.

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
| studio   | http://localhost:3002             | Preview MDX di http://127.0.0.1:3002 (origin berbeda)                 |
| api      | http://localhost:4000             | `/health`, `/docs`                                                    |
| sites    | http://localhost:8080/&lt;id&gt;/ | Situs hasil build, origin terpisah; portal publik di `/` (dari API)   |
| builder  | (internal)                        | Jaringan `internal`, worktree read-only, tanpa secret/DB, memori 2 GB |
| postgres | (internal)                        | Volume `ka-pg`                                                        |

Catatan produksi:

- Build hanya untuk workspace yang disetujui: isi `BUILD_APPROVED_WORKSPACES` (ID dipisah koma) atau `BUILD_REQUIRE_APPROVAL=false` bila semua penulis tepercaya.
- Nilai studio dibakar saat `next build`: ubah build arg `API_ORIGIN`, `STUDIO_ORIGIN`, `NEXT_PUBLIC_PREVIEW_ORIGIN`, `NEXT_PUBLIC_READER_URL` (boleh memuat `{id}`), `NEXT_PUBLIC_PORTAL_URL` di `Dockerfile`/compose untuk domain sungguhan, dan pasang HTTPS di reverse proxy di depannya (`TRUST_PROXY=true`).
- Preview MDX wajib di origin berbeda dari studio (subdomain terpisah), begitu juga situs hasil build.
- `deploy/nginx-sites.conf` adalah template nginx: `${STUDIO_ORIGIN}` diisi saat container start, agar hanya studio yang boleh menyematkan situs (panel Reader). Bila dipakai di luar Docker, ganti nilainya secara manual.
- Data: volume `ka-data` (repo Git workspace, sampah) dan `ka-sites`; cadangkan keduanya bersama database.

Tanpa Docker (mode ringan): isi `.env` (variabel wajib dan penjelasannya ada di `.env.example`), lalu `pnpm build:prod` dan `pnpm start:prod` (atau `start:api` / `start:studio`); `start:prod` memeriksa env lebih dulu. Builder terpisah: `BUILD_RUNNER=remote` + `pnpm --filter @knowledge-arch/api start:builder` di mesin/akun lain.

## Keamanan (ringkas)

- Path dinormalisasi dan dikunci ke root workspace; symlink/submodule dari remote atau impor ditolak.
- RBAC dicek di setiap endpoint workspace; token API terbatas ke satu workspace dan peran pembuatnya.
- Preview MDX di iframe sandbox origin lain + CSP; impor MDX hanya dari allowlist.
- Build Docusaurus (mengeksekusi MDX) di proses/container terpisah tanpa secret, dengan batas waktu dan memori, hanya untuk workspace yang disetujui.
- Rate limit, batas ukuran unggahan (gambar dicek dari magic bytes, SVG ditolak; dokumen wajib UTF-8), audit log untuk aksi penting.
- Penerima kunjungan `/__ka/hit` publik tetapi hanya menulis: Origin dibatasi, rate limit per IP, tanpa cookie, IP tidak disimpan.
- Situs hasil build hanya boleh disematkan oleh studio (`frame-ancestors`); pesan navigasi situs → studio satu arah, dicek origin-nya, dan divalidasi.
