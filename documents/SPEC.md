# SPEC: knowledge-arch

Peran agent: senior full-stack engineer dan product designer.

## 1. Tujuan produk

Platform dokumentasi Markdown/MDX dengan dua sisi:

1. **Reader:** situs dokumentasi bergaya Docusaurus yang membaca file `.md` / `.mdx`.
2. **Studio:** antarmuka modern untuk menulis, menambah, mengedit, memindah, dan menghapus file di workspace. Lebih nyaman daripada editor web GitHub: editor visual dan source, Mermaid, tabel, admonition, riwayat, branch, dan kolaborasi.

Keduanya memakai satu sumber kebenaran: **folder workspace berbasis Git**.

### Bukan tujuan (non-goals)

- Bukan pengganti GitHub penuh (tidak ada issue tracker, CI hosting, dll.).
- Bukan CMS visual untuk situs non-dokumentasi.
- Bukan editor kolaboratif skala besar (target awal: tim kecil, puluhan pengguna).

## 2. Tech stack

Wajib kecuali ada alasan kuat; jika mengganti, catat di `documents/DECISIONS.md`.

| Area               | Pilihan                                                                                                                               |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| Monorepo           | pnpm workspaces + Turborepo, TypeScript strict                                                                                        |
| `apps/reader`      | Docusaurus 3.10.x (preset classic, MDX v3), `@docusaurus/theme-mermaid`, `remark-math` + `rehype-katex`, pencarian lokal, tema custom |
| `apps/studio`      | Next.js (App Router, React 19), Tailwind CSS v4, shadcn/ui, Radix, Framer Motion, lucide-react                                        |
| `apps/api`         | Node.js + Hono, REST + WebSocket, Zod, OpenAPI otomatis                                                                               |
| `packages/ui`      | Design tokens dan komponen bersama                                                                                                    |
| `packages/mdx-kit` | Komponen MDX bersama + konfigurasi remark/rehype yang sama untuk reader dan preview studio                                            |
| Editor visual      | `@mdxeditor/editor` (Lexical, MIT)                                                                                                    |
| Editor source      | CodeMirror 6                                                                                                                          |
| Storage            | Git repo per workspace via `simple-git` (git harus terpasang)                                                                         |
| Database           | SQLite (dev) / PostgreSQL (prod) + Drizzle, hanya metadata                                                                            |
| Auth               | Better Auth (email+password, magic link, OAuth GitHub/Google), RBAC Owner/Admin/Editor/Viewer                                         |
| Realtime           | Yjs + y-websocket                                                                                                                     |
| Search             | Orama (studio), plugin pencarian lokal (reader)                                                                                       |
| Test               | Vitest, Playwright, ESLint + Prettier + Husky                                                                                         |
| DevOps             | Docker Compose, GitHub Actions                                                                                                        |

Catatan versi: Docusaurus v3.10 adalah rilis stabil terbaru saat spesifikasi ini ditulis, dan v4 sedang disiapkan. Pin ke `~3.10.x` dan jangan upgrade ke v4 tanpa keputusan tertulis.

## 3. Arsitektur

```mermaid
flowchart LR
  U[Pengguna] --> S[Studio<br/>Next.js :3002]
  S -- REST/WS --> A[API Hono :4000]
  A --> G[(Git repo per workspace<br/>data/workspaces/ID)]
  A --> D[(DB metadata<br/>SQLite/Postgres)]
  A -- webhook rebuild --> B[Build queue]
  B --> R[Reader Docusaurus]
  G --> R
  R --> O[Static site<br/>data/sites/ID]
  V[Pembaca] --> O
```

- Workspace: `data/workspaces/<workspace-id>/` (Git repo, di-gitignore dari repo aplikasi). Struktur mengikuti konvensi Docusaurus: `docs/`, `static/`, `sidebars.ts`, `_category_.json`, frontmatter.
- API adalah satu-satunya pintu tulis ke Git. Satu simpan = satu commit, author sesuai user yang login.
- **Reader read-only.** Docusaurus adalah static site generator: satu workspace = satu build.
  - **Dev/preview:** dev server Docusaurus dengan HMR menunjuk ke workspace aktif (lewat env `WORKSPACE_PATH`).
  - **Produksi:** perubahan yang dipublish memicu build di antrean (concurrency 1, debounce 3 sampai 5 detik), hasil ke `data/sites/<workspace-id>/`, disajikan sebagai static.
- **Draft lewat branch:** edit di branch, lihat diff, lalu "Publish" (merge ke `main`) ala pull request ringan. Reader produksi hanya membangun `main`.
- Sinkronisasi opsional dengan remote GitHub/GitLab (push/pull) per workspace.

### Struktur repo

```
knowledge-arch/
├─ CLAUDE.md
├─ documents/            # SPEC.md, PLAN.md, DECISIONS.md, dll.
├─ apps/
│  ├─ reader/            # Docusaurus
│  ├─ studio/            # Next.js
│  └─ api/               # Hono
├─ packages/
│  ├─ ui/
│  ├─ mdx-kit/
│  └─ config/            # tsconfig, eslint, tailwind preset
├─ data/                 # workspaces/, sites/ (gitignored)
├─ docker-compose.yml
└─ .env.example
```

## 4. Reader (Docusaurus)

- Membaca konten workspace via `docs.path` (tanpa memakai folder `docs/` bawaan di dalam `apps/reader`).
- Dukungan wajib: sidebar otomatis (`_category_.json`, `sidebar_position`), navbar, footer, TOC dengan scroll-spy, dark/light mode, pencarian lokal, tab, admonition (`:::note`), code block dengan judul dan highlight baris, **Mermaid**, **math (KaTeX)**, tabel GFM, tag, halaman Next/Previous, versioning (opsional per workspace), i18n.
- Tema custom: navbar blur-glass, sidebar rapi, kartu Next/Previous, tombol copy di code block, callout modern. Swizzle seperlunya; pertahankan kompatibilitas upgrade.
- Konfigurasi `docusaurus.config.ts` dibuat dari template, dengan nilai workspace disuntik lewat env atau berkas konfigurasi JSON di workspace (`knowledge-arch.config.json`). Konfigurasi tidak boleh bisa dipakai menjalankan kode sembarang dari input pengguna.

## 5. Studio: menulis MD dan MDX

### 5.1 Tiga mode editor

Toggle bebas antar mode untuk file yang sama:

1. **Visual (WYSIWYG):** `@mdxeditor/editor`.
2. **Source:** CodeMirror 6 dengan syntax highlighting MDX/YAML, lint, dan autocomplete komponen MDX.
3. **Split:** source di kiri, preview di kanan (preview memakai `mdx-kit`, sinkron scroll). Mode **diff** tersedia untuk melihat perubahan dibanding versi tersimpan.

### 5.2 Matriks dukungan sintaks

Tingkat dukungan: **V** = bisa diedit di visual, **S** = hanya source (tetap tampil di preview), **P** = tampil di preview.

| Fitur                                                         | Visual         | Source | Preview | Catatan                                                                    |
| ------------------------------------------------------------- | -------------- | ------ | ------- | -------------------------------------------------------------------------- |
| Heading, paragraf, bold/italic/strike, inline code, quote, hr | V              | ✓      | ✓       |                                                                            |
| Daftar (ordered, bullet, task list)                           | V              | ✓      | ✓       |                                                                            |
| Tabel GFM                                                     | V              | ✓      | ✓       | Editor tabel di visual                                                     |
| Link dan gambar                                               | V              | ✓      | ✓       | Upload gambar ke `static/` atau `assets` relatif                           |
| Code block dengan bahasa                                      | V              | ✓      | ✓       | CodeMirror di dalam editor visual; judul/highlight baris lewat meta string |
| **Mermaid** (` ```mermaid `)                                  | V              | ✓      | ✓       | Plugin kustom: kode di kiri, SVG live di kanan; error sintaks tampil jelas |
| Admonition Docusaurus (`:::note` dst.)                        | V              | ✓      | ✓       | Lewat directive plugin                                                     |
| Frontmatter (YAML)                                            | V              | ✓      | n/a     | Form + YAML, divalidasi Zod                                                |
| Komponen JSX/MDX (Tabs, TabItem, Cards, dll.)                 | V (editor JSX) | ✓      | ✓       | Komponen dari allowlist `mdx-kit`                                          |
| `import` / `export` MDX                                       | S              | ✓      | ✓       | Hanya dari allowlist                                                       |
| Math (`$...$`, `$$...$$`)                                     | S              | ✓      | ✓       | KaTeX; edit di source, tampil di preview                                   |
| Footnote, definition list, HTML mentah                        | S              | ✓      | P       | Dipertahankan apa adanya                                                   |
| Komentar MDX `{/* */}`                                        | S              | ✓      | n/a     | Harus dipertahankan                                                        |

### 5.3 Aturan round-trip (kualitas utama)

Editor visual cenderung menormalisasi markdown saat menyimpan. Itu tidak boleh merusak dokumen:

- Buat **fixture suite** (≥ 30 file MDX representatif, termasuk kasus aneh dari dokumentasi Docusaurus) dan test otomatis: buka di visual → simpan tanpa edit → hasilnya identik (atau hanya berbeda pada normalisasi yang disepakati dan dicatat di DECISIONS).
- Jika sebuah file gagal round-trip, studio membukanya di mode source dengan peringatan.
- Perubahan format yang tidak disengaja tidak boleh muncul di diff Git (hindari "noise" diff).

### 5.4 Fitur studio

**Prioritas tinggi**

1. **File explorer:** tree, drag-and-drop, rename inline, context menu, multi-select, icon per tipe, shortcut.
2. **Command palette (Cmd/Ctrl+K):** cari file, new file/folder, ganti branch, publish, toggle theme/mode editor.
3. **Tab editor:** multi-tab, autosave (draft lokal) dengan indikator, undo/redo, error sintaks MDX live.
4. **Slash menu dan toolbar:** `/` menyisipkan admonition, tabs, code block, tabel, gambar, diagram Mermaid, math.
5. **Frontmatter editor:** form (title, description, sidebar_position, tags, slug), sinkron dua arah dengan YAML.
6. **Upload aset:** drag-drop/paste gambar, simpan di folder aset, sisipkan tautan relatif.
7. **Template file baru:** kosong, tutorial, API reference, changelog, ADR.
8. **Riwayat versi:** timeline commit per file, diff side-by-side, restore, blame.
9. **Branch dan publish:** buat branch, diff, merge ke `main`, pemicu rebuild reader.

**Prioritas menengah** 10. **Kolaborasi:** presence, cursor user lain, komentar inline, mention `@user` (Yjs). 11. **Pencarian global:** full-text, filter folder/tag/author, highlight. 12. **Link checker & lint:** broken link, gambar hilang, frontmatter tidak valid, tampil di panel "Problems". 13. **Import/Export:** ZIP atau repo GitHub, export ZIP. 14. **Settings workspace:** builder navbar/footer/sidebar yang menghasilkan konfigurasi dengan aman, member, domain, token.

**Opsional (feature flag)** 15. **AI assist:** Improve / Summarize / Translate pada seleksi teks.

## 6. Desain UI (modern SaaS)

- Gaya bersih dan lapang, mirip Linear / Vercel / Notion / Stripe Docs. Tidak boleh terlihat seperti template default.
- Tokens: palet netral (zinc/slate) + satu aksen (indigo/violet), radius 10 sampai 12px, bayangan halus, border 1px tipis, Inter (UI) + JetBrains Mono (kode).
- Dark/light penuh, mengikuti sistem, tanpa flash saat load.
- Layout studio: sidebar kiri (explorer), tengah (editor/preview), panel kanan (outline, history, comments, problems) yang bisa dilipat dan di-resize.
- Halaman: landing, login, dashboard workspace (kartu, aktivitas, statistik), pengaturan.
- Micro-interaction: transisi halus, skeleton, optimistic update, toast, empty state informatif.
- Responsif (reader penuh mobile; studio minimal tablet), aksesibel (WCAG AA, keyboard penuh, focus ring jelas), i18n Indonesia + English.
- Reader dan studio berbagi design tokens dari `packages/ui` agar terasa satu produk.

## 7. API (minimal)

- `POST /auth/*` (Better Auth)
- `GET /health`
- `GET/POST /workspaces`, `GET/PATCH/DELETE /workspaces/:id`
- `GET /workspaces/:id/tree?ref=<branch>`
- `GET/PUT/DELETE /workspaces/:id/files/*path?ref=<branch>` (PUT: `message`, `baseSha` untuk deteksi konflik)
- `POST /workspaces/:id/files:move` dan `:copy`
- `POST /workspaces/:id/files:upload` (multipart: `.md`/`.mdx`/gambar, satu commit, D-056)
- `POST /workspaces/:id/assets` (multipart)
- `GET /workspaces/:id/history?path=` dan `GET /workspaces/:id/diff?from=&to=`
- `GET/POST /workspaces/:id/branches`, `POST /workspaces/:id/branches/:name/publish`
- `GET /workspaces/:id/search?q=`
- `POST /workspaces/:id/build`, `GET /workspaces/:id/build/status`
- WebSocket `/collab/:workspaceId/*path` untuk Yjs

## 8. Keamanan

- Cegah path traversal (normalisasi, whitelist di dalam root workspace), batasi ukuran dan tipe upload, rate limiting, CSRF/CORS benar.
- MDX adalah kode: sandbox preview (iframe sandbox atau allowlist komponen). **Build Docusaurus mengeksekusi MDX/JS**, jadi build workspace dari pengguna harus dijalankan terisolasi (proses terpisah dengan batas waktu dan memori, idealnya container) dan hanya untuk workspace yang disetujui. Catat batasannya di DECISIONS.
- Secrets hanya lewat env, audit log untuk aksi penting, RBAC dicek di setiap endpoint.

## 9. Deliverables

- Kode berjalan dengan `pnpm i && pnpm dev` dan `docker compose up`.
- `README.md` (setup, arsitektur, diagram), `documents/DECISIONS.md`, `.env.example`.
- Workspace contoh dengan 10+ dokumen MDX yang memakai semua fitur di matriks 5.2.
- Unit test untuk modul Git dan path-safety, fixture suite round-trip, dan minimal 3 skenario e2e: buat file → edit → lihat di reader; konflik edit; restore versi lama.

## 10. Kriteria selesai

- Dokumen yang dibuat di studio (heading, tabel, admonition, Mermaid, math, tabs) tampil benar di reader setelah publish.
- Fixture suite round-trip lulus; tidak ada perubahan diam-diam pada isi dokumen.
- Edit di studio muncul di reader < 10 detik (dev) setelah publish.
- Dua user mengedit file yang sama tanpa kehilangan data.
- Setiap perubahan terlihat sebagai commit Git valid di repo workspace.
- Lighthouse reader ≥ 95 (performance, accessibility, SEO).
- Tanpa error TypeScript/ESLint dan semua test lulus.
