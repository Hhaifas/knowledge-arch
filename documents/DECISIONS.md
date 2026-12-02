# DECISIONS

Catatan keputusan teknis (ringkas, gaya ADR). Agent menambah entri baru di bagian bawah dengan nomor berikutnya. Jangan menghapus entri lama; jika keputusan berubah, tambahkan entri baru dan tandai yang lama `Digantikan oleh D-xxx`.

## Format entri

```
## D-xxx: Judul singkat
- Status: Diusulkan | Diterima | Digantikan oleh D-xxx
- Tanggal: YYYY-MM-DD
- Konteks: masalah atau pilihan yang dihadapi
- Keputusan: apa yang dipilih
- Alasan: kenapa
- Konsekuensi: trade-off, risiko, hal yang perlu dipantau
```

---

## D-001: Satu repo baru bernama knowledge-arch

- Status: Diterima
- Tanggal: 2026-10-28
- Konteks: Proyek lama dibatalkan; dimulai dari folder baru tanpa kode warisan.
- Keputusan: Repo `knowledge-arch` dari nol. Dokumen kerja di `documents/` (SPEC, PLAN, DECISIONS), aturan agent di `CLAUDE.md` pada root.
- Alasan: Menghindari bentrok dengan struktur lama dan menyederhanakan fase kerja (tanpa fase audit/reset).
- Konsekuensi: Tidak ada migrasi dari kode lama.

## D-002: Git sebagai storage konten

- Status: Diterima
- Tanggal: 2026-10-28
- Konteks: Perlu riwayat, diff, branch, dan import/export dari GitHub tanpa membangun dari nol.
- Keputusan: Setiap workspace adalah Git repo di `data/workspaces/<id>/`. Database hanya untuk metadata.
- Alasan: Riwayat, diff, branch, dan merge tersedia langsung; konten portabel.
- Konsekuensi: Perlu penanganan konflik dan penguncian operasi tulis per workspace.

## D-003: `simple-git` (git native) dipilih, bukan `isomorphic-git`

- Status: Diterima
- Tanggal: 2026-10-28
- Konteks: Dibutuhkan blame, diff, merge, dan branch yang andal.
- Keputusan: Pakai `simple-git` yang membungkus binary git. Git wajib terpasang di mesin dev dan image Docker.
- Alasan: Fitur lengkap dan perilaku identik dengan git sungguhan; `isomorphic-git` lebih terbatas untuk merge dan blame.
- Konsekuensi: Dependensi pada binary git. Jalankan perintah git dengan argumen terstruktur (tanpa string shell) untuk mencegah injeksi perintah.

## D-004: Docusaurus 3.10.x untuk reader, dipin

- Status: Diterima
- Tanggal: 2026-10-28
- Konteks: Docusaurus v3.10 adalah rilis stabil terbaru; v4 sedang disiapkan.
- Keputusan: Pin `~3.10.x`. Upgrade ke v4 hanya lewat keputusan baru.
- Alasan: Stabil, MDX v3, mendukung Mermaid dan math lewat plugin resmi.
- Konsekuensi: Docusaurus adalah static site generator; satu workspace = satu build (lihat D-006).

## D-005: `@mdxeditor/editor` untuk editor visual, CodeMirror 6 untuk source

- Status: Diterima
- Tanggal: 2026-10-28
- Konteks: Butuh editor yang memahami MDX (JSX, directive, frontmatter, tabel, code block), bukan sekadar markdown.
- Keputusan: Editor visual memakai `@mdxeditor/editor` (berbasis Lexical, MIT). Mode source memakai CodeMirror 6. Mermaid ditambahkan lewat plugin code block kustom (tidak bawaan).
- Alasan: Dukungan MDX/JSX dan directive bawaan, code block berbasis CodeMirror, serta mode diff/source. Alternatif yang dipertimbangkan: Tiptap dan Milkdown (lebih fleksibel tetapi MDX harus dibangun sendiri).
- Konsekuensi: Editor visual menormalisasi markdown saat menyimpan, sehingga perlu fixture suite round-trip dan fallback ke mode source (lihat SPEC 5.3). Math, footnote, dan HTML mentah diperlakukan source-only di editor visual.

## D-006: Reader dibangun per workspace lewat antrean build

- Status: Diterima
- Tanggal: 2026-10-28
- Konteks: Docusaurus tidak multi-tenant. Mesin dev memiliki memori terbatas.
- Keputusan: Dev: satu dev server untuk workspace aktif (`WORKSPACE_PATH`). Produksi: antrean build dengan concurrency 1 dan debounce 3 sampai 5 detik; output ke `data/sites/<id>/`. Uji mode Docusaurus Faster di Fase 2.
- Alasan: Menjaga penggunaan memori dan CPU dapat diprediksi.
- Konsekuensi: Latensi publish bergantung ukuran situs. Perlu indikator status build di studio.

## D-007: Preview studio dikompilasi di browser dengan konfigurasi remark/rehype bersama

- Status: Diterima
- Tanggal: 2026-10-28
- Konteks: Preview harus mendekati hasil reader tanpa menunggu build.
- Keputusan: `packages/mdx-kit` menyediakan komponen dan konfigurasi remark/rehype yang sama untuk reader dan preview (`@mdx-js/mdx`), dijalankan dalam iframe sandbox.
- Alasan: Konsistensi dan keamanan (MDX adalah kode).
- Konsekuensi: Preview adalah pendekatan, bukan identik 100% dengan Docusaurus; sediakan tombol "Buka di Reader" untuk hasil final.

## D-008: Build workspace dianggap menjalankan kode

- Status: Diterima
- Tanggal: 2026-10-28
- Konteks: Docusaurus mengeksekusi MDX dan JS saat build.
- Keputusan: Build dijalankan di proses terpisah dengan batas waktu dan memori, idealnya container. Konfigurasi workspace hanya berupa data JSON yang divalidasi, bukan kode.
- Alasan: Mencegah eksekusi kode sembarang dari input pengguna.
- Konsekuensi: Isolasi penuh dikerjakan di Fase 5; sebelum itu hanya untuk workspace tepercaya (lokal).

## D-009: Windows adalah lingkungan dev utama

- Status: Diterima
- Tanggal: 2026-10-28
- Konteks: Pengembangan di Windows dengan memori terbatas.
- Keputusan: Skrip dev per app, path via `node:path`, `.gitattributes` eol=lf, tanpa skrip bash-only. Port: studio 3002, reader 3001, API 4000.
- Alasan: Menghindari masalah lintas platform dan beban memori.
- Konsekuensi: Docker Desktop (WSL2) dicoba terakhir dan terpisah dari alur dev harian.

## D-010: Repo workspace bare, tulis via plumbing, reader lewat worktree

- Status: Diterima
- Tanggal: 2026-10-28
- Konteks: API menerima `?ref=<branch>`. Dengan satu working tree, menulis ke branch lain butuh `checkout`, yang rawan race dan mengganggu reader yang membaca folder yang sama.
- Keputusan: Repo workspace dibuat bare. Baca/tulis per ref memakai perintah plumbing git (`cat-file`, `ls-tree`, `hash-object`, `mktree`, `commit-tree`, `update-ref`). Reader membaca dari `git worktree` (checkout `main` atau branch draft) yang diperbarui setelah commit. Semua operasi tulis per workspace diserialisasi dengan mutex.
- Alasan: Tidak ada state checkout bersama, branch bisa ditulis bersamaan tanpa saling mengganggu, `update-ref` dengan old-value memberi deteksi konflik atomik.
- Konsekuensi: Logika Git lebih rendah-level dan wajib dites. Worktree reader harus disinkronkan setelah tiap commit/publish. Mutex in-process hanya aman untuk satu instance API.

## D-011: Model kolaborasi: `Y.Text` source sebagai dokumen bersama

- Status: Diterima
- Tanggal: 2026-10-28
- Konteks: `@mdxeditor/editor` tidak punya binding Yjs yang matang; menyinkronkan mode visual dan source di atas satu dokumen Yjs sulit dan rawan kehilangan isi.
- Keputusan: Dokumen bersama berupa satu `Y.Text` berisi source markdown, diikat ke CodeMirror lewat `y-codemirror.next`. Selama sesi kolaborasi aktif, mode visual read-only (atau dimuat ulang dari teks). Simpan tetap lewat API dengan `baseSha` + merge 3 arah sebagai pengaman.
- Alasan: Teks source adalah sumber kebenaran (sesuai aturan editor), CRDT di level teks andal, dan tidak bergantung pada normalisasi editor visual.
- Konsekuensi: Pengalaman visual saat kolaborasi terbatas. Spike di Fase 3b untuk memastikan desain editor kompatibel.

## D-012: PGlite untuk DB dev, menggantikan SQLite

- Status: Diterima
- Tanggal: 2026-10-28
- Konteks: Stack menetapkan SQLite (dev) / PostgreSQL (prod). Di Drizzle skema per dialek berbeda (`sqliteTable` vs `pgTable`), sehingga skema harus ditulis ganda.
- Keputusan: Dev memakai PGlite (Postgres in-process, berkas di `data/`), prod memakai PostgreSQL. Satu skema `pgTable`, satu dialek migrasi.
- Alasan: Satu skema dan perilaku SQL identik dev/prod, tanpa Docker, aman di Windows.
- Konsekuensi: PGlite single-connection; cukup untuk dev dan test. Better Auth dipakai dengan adapter Drizzle dialek `pg`.

## D-013: Studio mengakses API lewat rewrites (same-origin); auth bertahap

- Status: Diterima
- Tanggal: 2026-10-28
- Konteks: Studio (:3002) dan API (:4000) berbeda origin, sehingga cookie Better Auth dan CSRF menjadi rumit. SPEC juga meminta magic link dan OAuth yang butuh kredensial eksternal.
- Keputusan: Studio meneruskan `/api/*` ke API lewat rewrites Next.js, jadi browser hanya melihat satu origin. Fase 1 hanya email + password; magic link dan OAuth GitHub/Google di Fase 5.
- Alasan: Cookie first-party sederhana dan aman; fase awal tidak bergantung pada layanan email/OAuth.
- Konsekuensi: WebSocket kolaborasi perlu diteruskan juga (atau CORS khusus WS) di Fase 5. CORS API tetap dikonfigurasi ketat untuk akses langsung.

## D-014: Revisi struktur PLAN

- Status: Diterima
- Tanggal: 2026-10-28
- Konteks: Tinjauan PLAN awal menemukan ketergantungan antar fase yang terbalik, fase terlalu besar, dan butir SPEC yang belum punya tugas.
- Keputusan:
  - Workspace contoh pindah dari Fase 1 ke Fase 2 (butuh komponen `mdx-kit` dan reader untuk divalidasi). Templatenya di `examples/sample-workspace/` (di-commit), seed menyalinnya ke `data/workspaces/`. Fase 0 sudah menyediakan versi minimal untuk reader.
  - Fase 3 dipecah: 3a (layout, explorer, source, preview, simpan) dan 3b (visual, Mermaid, round-trip). Fixture round-trip mulai dikumpulkan di Fase 2.
  - Dipindah lebih awal: Playwright (Fase 0, skenario e2e ditulis saat fiturnya jadi), kerangka i18n (Fase 3a), tabel audit log (Fase 1).
  - Kriteria Fase 0: setiap `dev:*` berjalan sendiri-sendiri (memori terbatas); CI cukup lulus di lokal sampai remote ada. `docker-compose.yml` pindah ke Fase 6 (sejalan D-009).
  - Butir SPEC yang ditambahkan: magic link/OAuth (Fase 5), batas upload (Fase 4), Lighthouse ≥ 95 dan latensi < 10 detik (Fase 6), pilihan plugin pencarian lokal (Fase 2).
- Alasan: Urutan mengikuti ketergantungan nyata dan risiko terbesar (round-trip, kolaborasi) dihadapi lebih awal.
- Konsekuensi: Jumlah fase bertambah satu (3a/3b).

## D-015: TypeScript dipin ke `~6.0`, bukan 7

- Status: Diterima
- Tanggal: 2026-10-28
- Konteks: TypeScript 7 (compiler native) sudah rilis, tetapi `typescript-eslint` 8.x baru mendukung `>=4.8.4 <6.1.0`.
- Keputusan: Pin `typescript@~6.0.3` di root dan semua package.
- Alasan: Linting bertipe (`typescript-eslint`) wajib jalan; TS 6.0 kompatibel dengan Next.js, Docusaurus, dan Vitest.
- Konsekuensi: Evaluasi ulang saat `typescript-eslint` mendukung TS 7.

## D-016: Versi toolchain: Node ≥ 22.22.1, pnpm 12 dipin, allowlist build script

- Status: Diterima
- Tanggal: 2026-10-28
- Konteks: Vitest 5 butuh Node `^22.12 || ^24`, lint-staged 17 butuh `>=22.22.1`. pnpm 12 memblokir build script dependency secara default.
- Keputusan: `engines.node >=22.22.1` (dev dan CI memakai Node 24), `packageManager: pnpm@12.15.0` dengan `engine-strict`. Build script hanya diizinkan lewat `allowBuilds` di `pnpm-workspace.yaml` (awal: `esbuild`).
- Alasan: Versi identik di mesin dev, CI, dan nanti Docker; build script dependency adalah permukaan serangan supply-chain.
- Konsekuensi: Dependency baru dengan binary native perlu ditambahkan ke `allowBuilds` secara sadar.

## D-017: Font di-self-host lewat `@fontsource-variable`

- Status: Diterima
- Tanggal: 2026-10-28
- Konteks: SPEC meminta Inter + JetBrains Mono. `next/font/google` mengunduh font saat build, yang bisa gagal di jaringan terbatas atau offline.
- Keputusan: Pakai `@fontsource-variable/inter` dan `@fontsource-variable/jetbrains-mono` (di-bundle bersama app). Token font punya fallback system font.
- Alasan: Build deterministik tanpa akses jaringan ke Google Fonts; tidak ada request pihak ketiga dari browser pembaca.
- Konsekuensi: Reader memakai paket yang sama saat tema custom dibuat (Fase 2).

## D-018: Satu konfigurasi ESLint di root; Playwright di root

- Status: Diterima
- Tanggal: 2026-10-28
- Konteks: Lint per package lewat Turborepo berarti satu proses ESLint per package (boros memori). Playwright menguji beberapa app sekaligus.
- Keputusan: Aturan ESLint (flat config) didefinisikan di `packages/config/eslint.config.js` dan dijalankan sekali dari root (`eslint . && prettier --check .`). Playwright (`playwright.config.ts`, `e2e/`) di root dengan `workers: 1`, menyalakan API dan studio lewat `webServer`. `tsconfig.json` root hanya untuk file e2e dan ikut dicek oleh `pnpm typecheck`.
- Alasan: Satu proses lint, aturan terpusat, e2e lintas app tanpa package tambahan.
- Konsekuensi: Lint tidak di-cache per package oleh Turborepo; bisa dipecah nanti jika repo membesar.

## D-019: Reader: docs di root URL, memuat `.env` root sendiri

- Status: Diterima
- Tanggal: 2026-10-28
- Konteks: Reader adalah situs dokumentasi murni; Docusaurus tidak membaca `.env`.
- Keputusan: `routeBasePath: '/'`, blog dan pages dimatikan. `docusaurus.config.ts` memanggil `process.loadEnvFile` untuk `.env` root bila ada (env yang sudah diset tidak ditimpa). `WORKSPACE_PATH` kosong berarti `examples/sample-workspace`.
- Alasan: Satu `.env` untuk semua app; reader bisa jalan tanpa konfigurasi apa pun.
- Konsekuensi: Saat build produksi per workspace (Fase 2), `WORKSPACE_PATH` diset oleh antrean build, bukan `.env`. `apps/reader/package.json` sengaja tanpa `"type": "module"`: dengan ESM, webpack memperlakukan file `.docusaurus/*.js` (CommonJS) sebagai ESM murni dan browser gagal dengan `require is not defined`. Dokumen pembuka workspace butuh `slug: /` agar tampil di root URL.

## D-020: Satu proses Vitest di root (`projects`)

- Status: Diterima
- Tanggal: 2026-10-28
- Konteks: `turbo run test` menjalankan satu proses Vitest per package secara paralel. Di Windows, Vitest 5 gagal dengan `ENOTEMPTY` karena semua proses berebut `node_modules/.vitest-cache` di root.
- Keputusan: `pnpm test` = `vitest run` di root dengan `test.projects: ['apps/*', 'packages/*']`. Skrip `test` per package tetap ada untuk dijalankan sendiri-sendiri.
- Alasan: Menghilangkan race, memakai satu proses (hemat memori), output terkumpul di satu tempat.
- Konsekuensi: Hasil test tidak di-cache Turborepo; Vitest sendiri cukup cepat untuk ukuran repo ini.

## D-021: Detail implementasi storage Git (melengkapi D-010)

- Status: Diterima
- Tanggal: 2026-10-28
- Konteks: D-010 menetapkan repo bare + plumbing. Implementasi di Windows menemukan beberapa jebakan.
- Keputusan:
  - Layout: `data/workspaces/<uuid>/repo.git` (bare) dan `data/workspaces/<uuid>/main` (worktree untuk reader). ID workspace selalu UUID, sehingga aman dipakai sebagai nama folder.
  - Tulis: index sementara (`GIT_INDEX_FILE`) + `GIT_WORK_TREE` ke folder kosong sekali pakai (`update-index --force-remove` menolak jalan tanpa work tree) → `read-tree`, `hash-object -w --no-filters` (byte apa adanya, tanpa konversi CRLF), `update-index` dalam batch, `write-tree`, `commit-tree --no-gpg-sign`, lalu `update-ref <baru> <lama>` sebagai compare-and-swap. Bila tree tidak berubah, tidak ada commit.
  - Environment proses git diisolasi: hanya `PATH`/`SystemRoot`/`TEMP` dan sejenisnya yang diwariskan, `GIT_CONFIG_NOSYSTEM=1`, `GIT_CONFIG_GLOBAL=/dev/null` (literal ini dikenali Git for Windows, `os.devNull` tidak), `GIT_TERMINAL_PROMPT=0`. simple-git 4 mewajibkan setiap variabel `GIT_*` didaftarkan di `allowEnvironment`; hanya variabel di atas plus identitas author yang didaftarkan.
  - Repo dibuat dengan `core.autocrlf=false` dan `core.eol=lf`. Worktree disinkronkan dengan `reset --hard` setelah commit ke `main`; gagal sinkron dicatat di log, tetapi commit tetap berlaku.
  - Satu operasi tulis per workspace pada satu waktu (`KeyedMutex`).
- Alasan: Config git milik mesin pengguna (gpgsign, autocrlf, hooksPath) tidak boleh mengubah perilaku server. Byte yang disimpan harus identik dengan yang dikirim (aturan round-trip).
- Konsekuensi: Commit tidak ditandatangani GPG. Di Windows satu simpan menjalankan sekitar 9 proses git (sekitar 0,7 detik); di Linux jauh lebih cepat. Optimasi (mis. `git fast-import` atau proses persisten) bisa dipertimbangkan bila perlu.

## D-022: Kontrak API file dan workspace

- Status: Diterima
- Tanggal: 2026-10-28
- Konteks: SPEC 7 menyebut endpoint, tetapi belum mengatur semantik konflik, encoding, dan penghapusan.
- Keputusan:
  - `PUT /workspaces/:id/files/*path`: body `{ branch?, content, encoding?: 'utf-8'|'base64', baseSha: string|null, message? }`. `baseSha: null` = harus file baru. SHA tidak cocok → `409 { error: 'conflict', expectedSha, currentSha }`.
  - `DELETE` wajib `?baseSha=` agar tidak menghapus edit orang lain.
  - `POST /workspaces/:id/files:move` dan `files:copy` sesuai SPEC; berlaku untuk file maupun folder (seluruh isi, satu commit). `baseSha` opsional untuk file.
  - `GET` file mengembalikan `utf-8` bila isinya UTF-8 valid, selain itu `base64`. Batas 2 MB per file, body 4 MB.
  - Path wildcard didefinisikan sebagai `{path{.+}}` agar boleh berisi `/`; di `openapi.json` ditulis ulang menjadi `{path}`.
  - Akses: tanpa login 401, bukan member 404 (keberadaan workspace tidak bocor), peran kurang 403. Matriks: Viewer baca; Editor + tulis file; Admin + ubah workspace dan kelola member; Owner + hapus workspace.
  - Hapus workspace memindahkan folder ke `data/trash/<id>-<waktu>`, bukan menghapus permanen.
  - Error domain dipetakan ke JSON `{ error, ... }` yang konsisten; error tak dikenal → 500 tanpa detail internal.
- Alasan: Tidak ada penimpaan diam-diam (SPEC 10: dua user tanpa kehilangan data) dan tidak ada kehilangan data yang tidak bisa dipulihkan.
- Konsekuensi: Klien (studio, Fase 3a) wajib menyimpan `sha` terakhir per file dan menangani 409.

## D-023: Auth, rate limit, migrasi DB, dan test API

- Status: Diterima
- Tanggal: 2026-10-28
- Konteks: Implementasi D-012 dan D-013.
- Keputusan:
  - Better Auth: `baseURL` = URL API (`BETTER_AUTH_URL`), `basePath: '/auth'`, `trustedOrigins` = origin studio. Di luar produksi tersedia secret dev bawaan (dengan peringatan); di produksi `BETTER_AUTH_SECRET` wajib. Telemetry dimatikan.
  - Rate limit fixed-window in-memory: `/auth/*` per IP (default 30/menit), endpoint workspace per user atau IP (default 300/menit). `X-Forwarded-For` hanya dipercaya bila `TRUST_PROXY=true`.
  - Migrasi: `drizzle-kit generate` → `apps/api/drizzle/*.sql` (di-commit, tidak diformat Prettier), diterapkan otomatis saat API start. Perubahan skema yang destruktif tetap harus ditanyakan dulu (CLAUDE.md).
  - Test API memakai PGlite in-memory (`pglite://memory`) dan folder data sementara, dengan endpoint Better Auth sungguhan. File test API dijalankan berurutan (`fileParallelism: false`) karena PGlite (WASM) dan proses git berat di mesin dev.
- Alasan: Sederhana untuk satu instance API dan tim kecil (SPEC 1).
- Konsekuensi: Rate limit dan mutex tidak berbagi state antar-instance; perlu store bersama (mis. Redis) bila API diskalakan horizontal.

## D-024: Turborepo meneruskan env aplikasi ke task `dev`

- Status: Diterima
- Tanggal: 2026-10-28
- Konteks: Turborepo 2 memakai strict env mode; variabel seperti `DATA_DIR` atau `WORKSPACE_PATH` yang diset di shell tidak sampai ke `pnpm dev:*`. Ditemukan saat uji asap Fase 1: API diam-diam memakai `data/` default.
- Keputusan: `turbo.json` mendaftarkan env aplikasi di `passThroughEnv` untuk task `dev`, dan env yang memengaruhi hasil build (`API_ORIGIN`, `READER_URL`, `WORKSPACE_PATH`) di `env` task `build`.
- Alasan: Override env lewat shell harus bekerja seperti yang diharapkan; build tetap ter-cache dengan benar.
- Konsekuensi: Variabel env baru untuk app perlu ditambahkan ke `turbo.json`.

## D-025: Docusaurus Faster aktif secara default

- Status: Diterima
- Tanggal: 2026-10-28
- Konteks: PLAN Fase 2 meminta uji Docusaurus Faster (rspack + swc + lightningcss). Mesin dev bermemori terbatas.
- Keputusan: `future.faster` aktif kecuali `DOCUSAURUS_FASTER=false`, untuk dev, build manual, dan antrean build API. `future.v4.removeLegacyPostBuildHeadAttribute` diaktifkan (syarat worker SSG); flag v4 lain tidak.
- Alasan: Hasil uji build produksi workspace contoh (17 halaman) di mesin dev Windows:

  | Mode          | Waktu   | Memori puncak (pohon proses node) |
  | ------------- | ------- | --------------------------------- |
  | webpack       | 419 dtk | sekitar 1,8 GB                    |
  | Faster        | 162 dtk | sekitar 475 MB                    |

  Kedua hasil lolos pemeriksaan render yang sama (Mermaid, KaTeX, tab, komponen, gambar, dark mode, mobile). Lewat antrean API, build Faster selesai dalam 95 detik.
- Konsekuensi: Butuh `@docusaurus/faster` (binary native swc/rspack; postinstall `@swc/core` ditolak di `allowBuilds` karena binary datang dari paket per platform). Bila ada masalah kompatibilitas plugin, matikan dengan `DOCUSAURUS_FASTER=false`. Cache persisten rspack dimatikan (D-038).

## D-026: Konfigurasi reader untuk konten pengguna

- Status: Diterima
- Tanggal: 2026-10-28
- Konteks: Reader membangun dokumen dari workspace pengguna, bukan dokumen yang dikurasi developer.
- Keputusan:
  - `markdown.format: 'detect'`: `.md` = Markdown (CommonMark + GFM, komentar HTML dan `{` aman), `.mdx` = MDX. Dokumen Markdown biasa dari GitHub tidak rusak karena aturan MDX.
  - `onBrokenLinks`/`onBrokenAnchors`/`onBrokenMarkdownLinks` = `warn`: tautan rusak tidak menggagalkan build. Pemeriksaan tautan menyeluruh ada di panel Problems (Fase 5).
  - `staticDirectories` mencakup `<workspace>/static`; tags inline diizinkan (`onInlineTags: 'ignore'`).
  - Deskripsi halaman dibuat lewat hook `parseFrontMatter` dari teks yang sudah dibersihkan dari komentar MDX (`stripMdxComments`), kecuali frontmatter sudah punya `description`. Partial `_*.mdx` dilewati.
  - Pencarian lokal: `@easyops-cn/docusaurus-search-local` (indeks dibuat saat build, hashed, tanpa layanan eksternal; pencarian hanya tersedia di hasil build, tidak di dev server).
  - Tema: CSS saja di atas design tokens, ditambah swizzle *wrap* `MDXComponents` (komponen allowlist global) dan `Root` (provider tautan mdx-kit). Variabel latar dark harus ditimpa di `[data-theme='dark']:root`, karena selektor Infima lebih spesifik dari `:root`.
  - `@mermaid-js/layout-elk` dipasang langsung di reader karena pnpm tidak meng-hoist dependency opsional theme-mermaid.
- Alasan: Konten pengguna harus bisa dibangun tanpa kejutan; upgrade Docusaurus tetap mudah karena swizzle minimal.
- Konsekuensi: Dokumen `.md` tidak bisa memakai JSX/komponen; harus `.mdx`.

## D-027: mdx-kit sebagai sumber komponen, plugin, dan fixture bersama

- Status: Diterima
- Tanggal: 2026-10-28
- Konteks: Reader dan preview studio (Fase 3) harus merender MDX dengan cara yang sama (D-007).
- Keputusan:
  - Entry point terpisah: `.` (komponen React `Cards`, `Card`, `Steps`, `MdxKitProvider`; CSS modules di atas tokens), `./plugins` (`remarkPlugins` = remark-math, `rehypePlugins` = rehype-katex, `remarkImportAllowlist`), `./text` (`stripMdxComments`), `./styles.css` (CSS KaTeX).
  - Komponen tidak bergantung router: tautan lewat `MdxKitProvider` (reader memasang `@docusaurus/Link`). `Steps` memakai heading `###` biasa di dalamnya, agar isinya tetap markdown (ramah round-trip).
  - `remarkImportAllowlist` menggagalkan build bila `import`/`export from` bukan dari allowlist (`@theme/Tabs`, `@theme/TabItem`, `@theme/Admonition`, `@knowledge-arch/mdx-kit`, atau gambar/partial `.md(x)` relatif yang tetap di dalam root workspace), serta menolak `import()` dinamis dan `require()`. Ini higiene, bukan sandbox: ekspresi JavaScript di `export` tetap tereksekusi saat build, jadi isolasi build (D-008, Fase 5) tetap diperlukan.
  - Fixture round-trip disimpan di `packages/mdx-kit/fixtures/round-trip/` (25 file awal; target ≥ 30 di Fase 3b), dikecualikan dari Prettier, dan fixture `*-crlf.md` dikecualikan dari normalisasi line ending. Test mengompilasi semua fixture dan seluruh workspace contoh dengan konfigurasi bersama, dan memeriksa bahwa workspace contoh mencakup semua fitur matriks SPEC 5.2.
- Alasan: Satu sumber untuk reader dan studio; masalah sintaks tertangkap di test, bukan saat build produksi.
- Konsekuensi: Preview studio perlu menambahkan GFM dan directive/admonition sendiri (Docusaurus sudah menyertakannya untuk reader).

## D-028: Antrean build reader dan perintah seed

- Status: Diterima
- Tanggal: 2026-10-28
- Konteks: Implementasi D-006 dan D-008 tahap awal.
- Keputusan:
  - `BuildQueue` in-memory: concurrency 1 untuk seluruh API, debounce per workspace (`BUILD_DEBOUNCE_MS`, default 3000), permintaan selama build berjalan digabung menjadi satu build ulang. Status (`idle/queued/building/success/failed`, durasi, commit, pesan error) disimpan di memori.
  - Build berjalan di proses Node terpisah: env minimal, `--max-old-space-size` (`BUILD_MAX_MEMORY_MB`, default 1536), batas waktu (`BUILD_TIMEOUT_MS`, default 10 menit), `WORKSPACE_PATH` = worktree `main`, dan folder generated sendiri (`DOCUSAURUS_GENERATED_FILES_DIR_NAME`) agar tidak bentrok dengan dev server. Hasil ditukar ke `data/sites/<id>` hanya bila build sukses.
  - Build dipicu manual lewat `POST /workspaces/:id/build` (Editor ke atas). Pemicu otomatis saat publish dikerjakan di Fase 4.
  - `pnpm seed`: user demo + workspace `contoh` dari `examples/sample-workspace` (idempoten). Logika pembuatan workspace dipakai bersama dengan `POST /workspaces` (`workspaces/service.ts`).
- Alasan: Penggunaan memori dan CPU dapat diprediksi di mesin dev, dan dev server tetap bisa berjalan bersamaan.
- Konsekuensi: Status build hilang saat API restart; proses terpisah belum sama dengan container (isolasi penuh di Fase 5). Latensi edit → reader dev terukur 8,7 detik (target SPEC < 10 detik): tipis, perlu dipantau.

## D-029: Preview MDX di iframe sandbox dari origin terpisah

- Status: Diterima
- Tanggal: 2026-10-28
- Konteks: MDX adalah kode; preview harus disandbox (SPEC 8). Iframe `sandbox="allow-scripts"` tanpa `allow-same-origin` (origin opaque) ditolak dev server Next 16: aset `/_next/*` dengan `Origin: null` diblokir 403, dan origin opaque tidak bisa di-allowlist dengan aman. Perilaku produksi untuk origin opaque (CORS chunk) juga tidak pasti.
- Keputusan: Halaman `/preview-frame` disajikan dari origin berbeda dengan studio (`NEXT_PUBLIC_PREVIEW_ORIGIN`; dev: studio `http://localhost:3002`, preview `http://127.0.0.1:3002`; produksi: subdomain terpisah) dengan `sandbox="allow-scripts allow-same-origin"`. Karena origin berbeda, kode di preview tidak bisa mengakses DOM, cookie, atau storage studio (terverifikasi: `document.cookie` kosong, akses `parent.document` melempar `SecurityError`). Bila origin preview sama dengan origin studio, iframe otomatis kembali ke sandbox ketat tanpa `allow-same-origin`. Pesan `postMessage` divalidasi dengan `event.source` dan `event.origin` di kedua sisi, dan dikirim ke origin yang spesifik. CSP `/preview-frame`: `frame-ancestors` hanya studio, tanpa form/base, `unsafe-eval` untuk evaluasi MDX. `allowedDevOrigins` = host preview.
- Alasan: Pola standar playground kode (origin terpisah). Aset Next dimuat same-origin dari sisi iframe, jadi bekerja sama di dev dan produksi.
- Konsekuensi: Studio harus dibuka lewat `localhost`, bukan `127.0.0.1`, di dev (bila tidak, preview jatuh ke mode ketat dan aset diblokir dev server). Deploy produksi butuh dua hostname untuk app yang sama (dicatat untuk Fase 6). Gambar relatif di preview belum tampil (preview tidak punya akses API); hasil final tetap di reader.

## D-030: Arsitektur studio Fase 3a

- Status: Diterima
- Tanggal: 2026-10-28
- Konteks: Implementasi Fase 3a (layout, explorer, editor source, preview, simpan).
- Keputusan:
  - Komponen UI bersama ditulis dengan pola shadcn/ui (Radix lewat paket `radix-ui`, `cva`, Tailwind + design tokens) di `packages/ui` entry `./react`, bukan lewat CLI shadcn: Button, Input/Label, Dialog, DropdownMenu, ContextMenu.
  - Data: TanStack Query (cache tree/file, invalidasi setelah mutasi); auth lewat `fetch` langsung ke endpoint Better Auth di `/api/auth/*`, tanpa klien Better Auth. `proxy.ts` (Next 16) hanya mengarahkan ke `/login` bila cookie sesi tidak ada; otorisasi tetap di API.
  - i18n: `next-intl` tanpa routing locale (cookie `locale`, lalu `Accept-Language`, lalu Indonesia); test memastikan kunci ID/EN identik. Tema: `next-themes` (kelas `dark`/`light`, tanpa flash).
  - Editor: CodeMirror 6 (Markdown + frontmatter YAML + bahasa code block, lint MDX dari `mdx-kit/preview` `lintDocument` tanpa mengeksekusi kode, autocomplete komponen allowlist di `.mdx`). Mode Source dan Split; sinkron scroll satu arah editor → preview lewat atribut `data-line` (rehype di mdx-kit). Visual/Diff menyusul di Fase 3b.
  - Simpan: hanya bila isi berbeda dari versi server terakhir; `baseSha` dikirim, 409 membuka dialog (muat versi server / timpa dengan versi saya / lanjut mengedit). Draf lokal di `localStorage` per workspace + path (debounce 800 ms); saat membuka file, draf dipulihkan otomatis hanya bila dibuat dari versi server yang sama, selain itu pengguna ditanya. Draf tidak pernah dikirim ke Git tanpa aksi Simpan.
  - Explorer: folder baru dibuat sebagai `<folder>/_category_.json` (Git tidak menyimpan folder kosong; file ini bermakna bagi Docusaurus). File baru tanpa ekstensi menjadi `.md` dengan frontmatter `title`. Hapus folder = satu commit, dengan `baseSha` = SHA tree folder (API diperluas: `DELETE` menerima folder). Satu file terbuka pada satu waktu; multi-tab menyusul.
  - Renderer preview (`mdx-kit/preview`): remark-frontmatter (disembunyikan), GFM, directive → `admonition`, math, rehype-raw untuk `.md`, import dari allowlist dibuang (komponen global), import lain diganti placeholder. Padanan Tabs/TabItem/Admonition untuk preview ada di mdx-kit.
  - "Buka di Reader" menebak URL halaman dari path dan `slug` (aturan Docusaurus: `docs/` = root, prefiks angka dan `index` dibuang).
- Alasan: Sederhana, tanpa dependensi besar tambahan, dan memakai ulang mdx-kit untuk lint dan preview.
- Konsekuensi: Undo history CodeMirror hilang saat beralih Source ↔ Split (editor dibuat ulang).

## D-031: Setup e2e

- Status: Diterima
- Tanggal: 2026-10-28
- Konteks: Skenario e2e (1) butuh reader yang membaca workspace yang dibuat selama test.
- Keputusan: Playwright menyalakan tiga server: API (hapus `e2e/.data` → `pnpm seed` dengan `SEED_WORKSPACE_ID` tetap → dev), studio (boleh dipakai ulang bila sudah jalan), dan reader dev dengan `WORKSPACE_PATH` = worktree workspace e2e (menunggu worktree muncul). Locale browser `id-ID`. Skrip reset menolak menghapus folder selain `e2e/.data`.
- Alasan: Path worktree harus diketahui saat config dimuat; data e2e terisolasi dari data dev.
- Konsekuensi: `pnpm test:e2e` butuh port 3001/3002/4000 bebas (kecuali studio) dan memori untuk tiga server dev + Chromium (berjalan di mesin dev, sekitar 1,6 menit).

## D-032: Round-trip editor visual: proteksi, cek kesetaraan, dan penggabungan per blok

- Status: Diterima
- Tanggal: 2026-10-30
- Konteks: MDXEditor menormalisasi seluruh dokumen saat ekspor (penanda daftar, emphasis, setext, escape, entitas) dan tidak mengenal sebagian sintaks Docusaurus (math, footnote, HTML mentah, import/export, ekspresi MDX). Menyimpan ekspornya apa adanya melanggar aturan editor (perubahan diam-diam, noise diff). Uji fixture juga menemukan perilaku bawaan yang mengubah isi: nomor awal daftar hilang (`5.` → `1.`), hard break menjadi soft break, daftar bertetangga dilebur Lexical, autolink Lexical mengubah URL polos, escape `\$` hilang.
- Keputusan (`@knowledge-arch/mdx-kit/roundtrip`, `apps/studio/src/lib/visual-session.ts`):
  - **Proteksi.** Sebelum dimuat ke visual, konstruksi source-only diganti placeholder directive `:kaRaw{#rN}` (inline) / `::kaRaw{#rN}` (blok) dan teks aslinya disimpan: `inlineMath`/`math`, footnote (referensi dan definisi), definisi/referensi tautan, HTML mentah, `mdxjsEsm`, ekspresi MDX (termasuk komentar), JSX di luar allowlist, directive selain admonition, admonition sintaks lama (`:::warning Judul`), daftar yang tepat mengikuti daftar lain, dan URL polos (autolink literal GFM). Di visual tampil sebagai chip read-only (math dirender KaTeX). Dokumen yang sudah memuat teks `kaRaw` tidak dibuka di visual.
  - **Cek kesetaraan.** Ekspor pertama editor atas dokumen yang belum diedit (event `onChange` dengan `initialMarkdownNormalize`) dibandingkan dengan dokumen asli: jumlah blok tingkat atas sama dan setiap pasangan setara secara mdast (posisi, `spread`, `data` selain label directive, CRLF, spasi di sekitar baris baru, serta `**_x_**` ≈ `***x***` diabaikan). Bila tidak setara, file dibuka di mode Source dengan peringatan (baris pertama yang berbeda) dan tombol "Coba Visual lagi".
  - **Penggabungan.** Setelah edit, blok ekspor editor dicocokkan dengan blok baseline (LCS teks). Blok yang tidak berubah memakai byte asli; hanya blok yang berubah memakai teks editor. Pemisah asli (baris kosong ekstra) dipertahankan di sisi blok yang tidak berubah, line ending dominan (CRLF) dan ketiadaan newline akhir dipertahankan. Jaring pengaman: bila hasil gabungan tidak setara secara struktur dengan ekspor editor (mis. dua daftar melebur), ekspor editor dipakai utuh (diff lebih besar, isi benar).
  - **Normalisasi yang disepakati** (hanya pada blok yang benar-benar diedit): penanda daftar `*`, emphasis `*`/`**`, heading ATX, hard break `\`, daftar menjadi rapat (tight), tabel diratakan, entitas HTML menjadi karakter.
  - Buka visual tanpa edit tidak pernah memicu perubahan: ekspor yang tidak berbeda dari baseline menghasilkan dokumen asli (status tetap bersih).
  - Fixture suite: 35 fixture + 18 dokumen workspace contoh dijalankan lewat MDXEditor sungguhan (jsdom) dengan konfigurasi studio yang sama (`visual-roundtrip.test.tsx`): setara saat dibuka, tanpa perubahan bila tidak diedit, edit di akhir dan di tengah hanya menyentuh satu blok. Daftar file yang diharapkan source-only (`EXPECTED_SOURCE_ONLY`) saat ini kosong. E2E memverifikasi alur yang sama di Chromium.
- Alasan: File Git tetap sumber kebenaran; editor visual hanya mengusulkan perubahan per blok. Lebih sederhana dan lebih aman daripada membuat node Lexical untuk setiap sintaks Docusaurus.
- Konsekuensi: Mengedit satu karakter di dalam daftar atau tabel menulis ulang seluruh blok itu dengan gaya editor. Konstruksi yang dilindungi hanya bisa diedit di Source. Jebakan yang ditemukan e2e: `getMarkdown()` saat mount (StrictMode) masih berupa teks masukan, sehingga baseline harus diambil dari event normalisasi awal (jsdom menyamarkan masalah ini).

## D-033: Integrasi editor visual dan mode Diff di studio

- Status: Diterima
- Tanggal: 2026-10-30
- Konteks: Implementasi Fase 3b di atas D-005 dan D-030.
- Keputusan:
  - `@mdxeditor/editor` 4.3 dimuat malas (`next/dynamic`, `ssr: false`) hanya saat mode Visual. Plugin: heading, daftar, kutipan, hr, tautan (autolink dimatikan), gambar (URL saja; upload di Fase 4), tabel, frontmatter, code block (CodeMirror; descriptor cadangan untuk bahasa/meta apa pun), directive (admonition Docusaurus lengkap dengan judul `[label]`, plus placeholder D-032), JSX (hanya `.mdx`, komponen allowlist mdx-kit; editor atribut sendiri yang mempertahankan atribut boolean dan ekspresi), markdown shortcut, toolbar.
  - `fidelityPlugin` memperbaiki perilaku bawaan yang mengubah isi: nomor awal daftar, hard break, escape `$`, dan memaksa satu ekspor sinkron saat inisialisasi. `lexical` dan `@lexical/list` dipin ke versi yang sama dengan MDXEditor (harus satu instance).
  - Mermaid: blok ` ```mermaid ` di visual = CodeMirror di kiri + SVG live di kanan, error sintaks ditampilkan; paket `mermaid` dimuat malas saat diagram pertama dirender, render diserialkan, `securityLevel: 'strict'`. Diagram yang sama dirender di iframe preview (mengganti blok kode). Di visual, SVG dirender di origin studio: input hanya kode diagram dokumen sendiri dan mermaid strict menyanitasi label; MDX tetap hanya dievaluasi di iframe (D-029).
  - Mode editor: Visual / Source / Split / Diff (preferensi di `localStorage`). Diff = `@codemirror/merge` berdampingan, versi tersimpan ↔ isi saat ini, read-only. Editor visual dibuat ulang bila isi berubah dari luar (muat versi server, buang draf).
  - Ctrl/Cmd+S berlaku di seluruh halaman editor (fokus di toolbar, mode Diff); editor yang sudah menangani pintasan memanggil `preventDefault`. `useDocument.save` menolak simpan bersamaan (dua PUT dengan `baseSha` sama akan saling konflik).
  - Gaya tipografi dokumen dipindah ke `src/styles/prose.css` dan dipakai bersama preview dan editor visual; variabel tema MDXEditor dipetakan ke design tokens (terang/gelap).
- Alasan: Bundle awal studio tetap kecil; perilaku editor visual dapat diuji dengan konfigurasi yang sama di test.
- Konsekuensi: Undo history hilang saat berganti mode (editor dibuat ulang). Label UI bawaan MDXEditor masih berbahasa Inggris (terjemahan lengkap di Fase 6). Kompilasi dev pertama halaman workspace bisa > 15 detik di mesin dev; e2e memberi batas 90 detik untuk kunjungan pertama.

## D-034: Hasil spike Yjs (melengkapi D-011)

- Status: Diterima
- Tanggal: 2026-10-30
- Konteks: PLAN Fase 3b meminta spike untuk memastikan desain editor kompatibel dengan D-011 (`Y.Text` + visual read-only saat kolaborasi).
- Keputusan / temuan (`apps/studio/src/lib/collab.ts`, `collab-spike.test.ts`):
  - `y-codemirror.next` mengikat `Y.Text` ke CodeMirror 6 tanpa perubahan pada editor source; edit dari replika lain masuk ke editor dan sebaliknya.
  - Perubahan yang datang sebagai teks utuh (hasil `mergeVisualEdit`) diterapkan sebagai satu hapus + satu sisip di rentang yang berbeda saja (`applyTextUpdate`). Karena penggabungan D-032 hanya menyentuh blok yang diedit, edit visual dan edit source bersamaan di blok lain bertahan setelah sinkronisasi.
  - Bahaya yang terkonfirmasi: teks utuh yang dihitung dari versi basi (edit pengguna lain sudah tiba) menimpa edit itu. Karena itu D-011 tetap: selama sesi kolaborasi editor visual read-only (`readOnly` sudah didukung dan dites) dan dibuat ulang dari `Y.Text` saat teks berubah.
- Alasan: Teks source tetap satu-satunya dokumen bersama; tidak perlu binding Yjs untuk Lexical.
- Konsekuensi: Fase 5 dapat memakai `y-codemirror.next` + `applyTextUpdate`. Bila nanti visual ingin bisa diedit saat kolaborasi, sesi visual harus menggabungkan ulang terhadap `Y.Text` terbaru sebelum menerapkan delta.

## D-035: Riwayat, branch, dan publish di atas repo bare

- Status: Diterima
- Tanggal: 2026-10-30
- Konteks: PLAN Fase 4 (riwayat per file, diff, restore, blame, branch + Publish). Repo workspace bare dan ditulis lewat plumbing (D-010, D-021), jadi tidak ada `git merge`/`checkout`.
- Keputusan:
  - Endpoint (SPEC 7): `GET /history?ref=&path=&limit=&skip=` (file: `--follow`, setiap entri membawa path file pada commit itu), `GET /diff?from=&to=&path=` (daftar file berubah, dua titik), `GET /blame?ref=&path=` (rentang baris per commit), `POST /files:restore` (`from`, `sourcePath?`, `baseSha`), `GET/POST /branches`, `DELETE /branches/:name?expected=`, `POST /branches/:name/publish`. Nama branch berisi `/` dikirim sebagai `%2F`. Baca = Viewer; tulis, branch, dan publish = Editor ke atas (Editor sudah bisa menulis `main` langsung, jadi publish tidak memberi hak baru).
  - Diff isi per file tidak dihitung server: studio membaca file pada dua commit (`GET /files?ref=<sha>`) dan menampilkan diff berdampingan dengan `@codemirror/merge` (komponen yang sama dengan mode Diff).
  - Restore = commit baru yang menunjuk blob lama (`putBlob`, byte identik), dengan `baseSha` seperti simpan biasa. Riwayat tidak pernah ditulis ulang. File yang sudah dihapus atau di-rename bisa dipulihkan lewat `sourcePath`.
  - Publish = commit merge dua parent (`main`, branch) dari `git merge-tree --write-tree` (git ≥ 2.38, tanpa worktree), lalu `update-ref` compare-and-swap pada `main`, sinkron worktree reader, dan `BuildQueue.request` (build reader produksi hanya dari `main`). Klien wajib mengirim `expected` = head branch yang sudah ditinjau. Commit baru di branch sejak itu → 409 `conflict`. Konflik merge → 409 `merge_conflict` + daftar path, dan main tidak berubah. Tidak ada resolusi konflik di UI pada fase ini: pengguna menyamakan bagian yang bentrok di branch (mis. memulihkan versi main lewat Riwayat), lalu publish lagi. Opsi `deleteBranch` (default di UI: ya).
  - Membuat branch menolak nama yang sudah ada atau bentrok prefiks (`a` vs `a/b`). Menghapus `main` ditolak, dan hapus branch wajib `expected`.
  - Audit log: `file.restore`, `branch.create`, `branch.delete`, `branch.publish`, `asset.upload`.
- Alasan: Tetap di model plumbing + compare-and-swap yang sudah dites; tidak ada state checkout bersama, dan tidak ada yang tertimpa diam-diam (publish selalu persis versi yang ditinjau).
- Konsekuensi: Butuh git ≥ 2.38 (dipakai `merge-tree --write-tree`; mesin dev 2.38.1). `--follow` hanya untuk file, bukan folder. Status branch (ahead/behind) dihitung per permintaan dengan beberapa proses git per branch, cukup untuk puluhan branch (SPEC 1). Studio menyimpan branch aktif di URL (`?branch=`), dan draf lokal disimpan per branch. Temuan saat e2e Fase 4: build produksi reader dalam mode Docusaurus Faster (rspack) gagal dengan `require.resolveWeak is not a function` di registry hasil generate, juga untuk workspace contoh tanpa perubahan Fase 4; mode webpack (`DOCUSAURUS_FASTER=false`) berhasil. Penyebab dan perbaikan: D-038.

## D-036: Unggah aset gambar

- Status: Diterima
- Tanggal: 2026-10-30
- Konteks: SPEC 5.4 no. 6 dan SPEC 8 (batasi ukuran dan tipe upload).
- Keputusan:
  - `POST /workspaces/:id/assets` (multipart: `file`, `dir`, `branch`). Tipe ditentukan dari magic bytes, bukan nama atau `Content-Type`: PNG, JPEG, GIF, WebP, AVIF. **SVG ditolak** karena bisa memuat skrip dan disajikan langsung oleh situs reader. Batas `ASSET_MAX_BYTES` (default 5 MB), dengan body limit tersendiri untuk route ini (route JSON lain tetap 4 MB).
  - Nama file dibersihkan (ASCII huruf kecil, `-`/`_`, ekstensi mengikuti tipe hasil deteksi) dan dibuat unik di folder tujuan di dalam kunci tulis (`nama-1.png`, dst.); aset tidak pernah menimpa file. Satu unggahan = satu commit di branch aktif.
  - Studio menyimpan ke `<folder dokumen>/assets/` dan menyisipkan tautan relatif (`./assets/x.png`) yang dipahami Docusaurus. Masuk lewat paste/drop di editor source, slash menu "Gambar", serta paste/drop/dialog gambar MDXEditor (`imageUploadHandler`). Dokumen sendiri baru tersimpan saat pengguna menekan Simpan.
  - Pratinjau gambar relatif di editor visual memakai `GET /workspaces/:id/raw/*path?ref=` (hanya tipe gambar yang lolos sniffing, `nosniff`, `CSP: default-src 'none'; sandbox`). Preview iframe (origin terpisah, D-029) belum menampilkan gambar relatif.
- Alasan: Unggahan adalah input tak tepercaya yang akhirnya disajikan sebagai file statis; validasi isi + allowlist tipe adalah batas paling sederhana yang aman.
- Konsekuensi: Gambar yang sudah diunggah tetap ada walau tautannya tidak jadi disimpan (bisa dihapus lewat explorer). Bila SVG dibutuhkan nanti, harus lewat sanitasi atau disajikan dari origin terpisah.

## D-037: Alat penulis studio (frontmatter, command palette, slash menu, template)

- Status: Diterima
- Tanggal: 2026-10-30
- Konteks: PLAN Fase 4, alat penulis (SPEC 5.4 no. 2, 4, 5, 7). Aturan editor: tidak ada perubahan diam-diam.
- Keputusan:
  - **Frontmatter editor** di tab "Properti" panel kanan: `title`, `description`, `sidebar_position`, `tags`, `slug`, divalidasi skema Zod. Penulisan memakai parser `yaml` (CST dengan offset) dan hanya mengganti teks nilai field yang diubah; kunci lain, komentar, urutan, dan gaya kutip tetap. Nilai sama → dokumen identik. Daftar blok tetap blok, nilai baru dikutip bila perlu (termasuk boolean YAML 1.1 `yes/no/on/off`). Field ditulis saat input selesai (blur/Enter), tidak per ketikan. YAML rusak → form nonaktif dengan petunjuk ke mode Source. Perubahan dari Source langsung tampil di form.
  - **Command palette** (Ctrl/Cmd+K, `cmdk` lewat komponen `Command*` di `packages/ui`): buka file, file/folder/branch baru, publish, riwayat, mode editor, tema, panel, build.
  - **Slash menu** dengan satu daftar perintah (`lib/slash-commands.ts`): heading, admonition (note/tip/warning), Tabs (`.mdx`), code block, tabel, gambar (unggah), Mermaid, math (hanya source, D-032), kutipan. Di source: autocomplete CodeMirror saat `/` di awal baris (snippet dengan posisi kursor). Di visual: `LexicalTypeaheadMenuPlugin` (`@lexical/react` dipin ke versi Lexical MDXEditor) yang menyisipkan markdown lewat `insertMarkdown$`, sehingga hasilnya melewati importer yang sama dengan file. Test memastikan setiap snippet dan setiap template bisa dikompilasi dan dibuka di visual tanpa perubahan.
  - **Template file baru**: kosong, tutorial, referensi API, changelog, ADR (Markdown + admonition, aman untuk `.md` dan `.mdx`), dipilih di dialog file baru.
  - Panel kanan menjadi tab: Outline, Properti, Riwayat. Membuka versi dari Riwayat menampilkan diff versi itu ↔ versi tersimpan dengan tombol "Pulihkan versi ini" (konfirmasi), dan Blame menampilkan commit/author per baris.
- Alasan: Satu sumber untuk isi sisipan di kedua editor; perubahan dari form setara dengan edit manual di Source (diff minimal).
- Konsekuensi: Field frontmatter lain hanya bisa diedit di Source. Label UI bawaan MDXEditor (toolbar, dialog gambar) masih berbahasa Inggris (Fase 6).

## D-038: Docusaurus Faster tanpa cache persisten rspack

- Status: Diterima
- Tanggal: 2026-10-30
- Konteks: Build produksi reader dalam mode Faster gagal dengan `require.resolveWeak is not a function` (catatan di D-035). Penyelidikan: rspack meninggalkan `require.resolveWeak(...)` dan `require(...)` mentah di `@generated/registry.js` dan `client-modules.js`, artinya modul itu dipulihkan dari cache persisten rspack (`node_modules/.cache/rspack`, flag eksperimental `rspackPersistentCache`) dalam keadaan rusak. Bukti: build yang sama berhasil dengan `DOCUSAURUS_NO_PERSISTENT_CACHE=1`, berhasil setelah cache dikosongkan (dingin dan hangat), dan berhasil bila kunci cache berubah. rspack 1.7.12 murni menangani `require.resolveWeak` dengan benar. Pemicu kerusakan tidak bisa direproduksi (ganti isi workspace, ganti folder generated, build yang dibunuh di tengah jalan semuanya tetap sukses), sehingga mengosongkan cache saja tidak cukup.
- Keputusan: Faster tetap aktif (rspack, swc, lightningcss, worker SSG), tetapi `rspackPersistentCache: false` di `future.faster` (`apps/reader/docusaurus.config.ts`). `DOCUSAURUS_FASTER=false` tetap menjadi jalan keluar ke webpack.
- Alasan: Perbaikan cepat yang menghilangkan sumber masalah, dengan build tetap jauh lebih cepat daripada webpack. Workspace contoh: Faster tanpa cache persisten 34 detik, webpack 296 detik (mesin dev). Diverifikasi juga dengan cache basi lama terpasang: build sukses karena cache tidak dibaca.
- Tambahan: Setelah build tidak lagi gagal cepat, build antrean yang dipicu publish berjalan penuh bersamaan dengan Next dev dan reader dev, dan di mesin dev (7,7 GB, 12 thread) membuat studio sangat lambat sampai tiga test e2e kehabisan waktu. Karena itu runner API menjalankan build dengan prioritas proses di bawah normal dan membatasi worker SSG lewat `BUILD_SSG_WORKERS` (default 2, diteruskan sebagai `DOCUSAURUS_SSG_WORKER_THREAD_COUNT`).
- Konsekuensi: Setiap build mengompilasi dari nol (tidak ada percepatan build hangat); masih cukup cepat untuk antrean concurrency 1. Folder `node_modules/.cache/rspack` lama tidak dipakai lagi dan boleh dihapus. Cache persisten bisa dicoba lagi setelah naik versi rspack/Docusaurus.

## D-039: Kolaborasi Yjs: room di server, dasar simpan bersama, dan rekonsiliasi

- Status: Diterima
- Tanggal: 2026-11-02
- Konteks: PLAN Fase 5 item 1, di atas D-011 dan D-034. Kriteria SPEC 10: dua user mengedit file yang sama tanpa kehilangan data.
- Keputusan:
  - **Server** (`apps/api/src/collab/hub.ts`): WebSocket `/collab/:workspaceId/*path?branch=` di proses API (`ws`, protokol y-websocket ditulis sendiri di atas `y-protocols`). Satu room per workspace + branch + file. Room **diisi server dari Git**, tidak pernah dari klien, sehingga dua klien tidak bisa menggandakan isi. Room ditutup 30 detik setelah koneksi terakhir; isinya tidak dipersistenkan (cadangan = draf lokal tiap klien).
  - **Keamanan**: `Origin` wajib sama dengan studio (cegah cross-site WebSocket hijacking), lalu sesi Better Auth dari cookie + RBAC yang sama dengan REST (bukan member → 4404, tanpa login → 4401). Update dari Viewer diabaikan server (Viewer hanya menerima isi). Identitas di awareness (nama di kursor) ditulis ulang server dari sesi; koneksi tidak boleh mengubah state awareness milik koneksi lain. `maxPayload` = 2× batas file.
  - **Simpan** tetap lewat REST `PUT` + `baseSha` (D-011). Room menyimpan dasar bersama di `Y.Map` `meta` (`sha`, `saved`, `session`), jadi semua peserta berbagi status "belum disimpan" dan `baseSha` yang sama. `WorkspaceStorage.events` memancarkan `commit` setiap head branch berubah; hub lalu membaca ulang file room. Simpan dari sesi itu sendiri (`PUT` membawa `collabSession`) hanya memindahkan dasar. Perubahan dari luar sesi (restore, publish, pengguna tanpa kolaborasi) diterapkan ke teks room: langsung bila room belum diedit, atau lewat `git merge-file` tiga arah. Bila bentrok, teks room tidak disentuh dan klien menampilkan peringatan dengan tombol "Lihat perbedaan".
  - **Sambung ulang**: setelah tersinkron, klien mengirim ID sesi room. Room yang sudah tidak ada (API restart, room ditutup) → 4409; klien membuat dokumen Yjs baru (menyinkronkan dokumen lama ke room baru akan menggandakan isi). Edit lokal yang belum terkirim diterapkan ke room baru bila room itu berisi versi Git yang sama; selain itu ditawarkan sebagai draf ("Pulihkan draf").
  - **Studio**: `CollabClient` + `useCollab`; WebSocket lewat rewrites studio (`/api/collab`, terverifikasi Next meneruskan upgrade), override `NEXT_PUBLIC_COLLAB_URL`. Source terikat lewat `yCollab` dengan `Y.UndoManager` (undo hanya edit sendiri). Editor visual: hanya-baca selama ada penulis lain di room; edit visual yang dihitung dari teks basi dibuang dan editor dibuat ulang (D-034). Presence (avatar) dan kursor bernama. Sakelar "Kolaborasi" di header editor (preferensi `localStorage`) mengembalikan perilaku Fase 3a (konflik 409 + dialog); bila server tidak tersambung dalam 4 detik, editor otomatis bekerja sendiri.
- Alasan: Teks source tetap satu-satunya dokumen bersama dan Git tetap sumber kebenaran; tidak ada jalur di mana edit peserta lain tertimpa diam-diam.
- Konsekuensi: Room in-memory di satu proses API: belum bisa diskalakan horizontal (perlu sticky session atau `y-redis`). Room ikut terhapus saat API restart (klien merekonsiliasi). Konflik merge dari luar diselesaikan manual di Source. e2e (2) kini menguji jalur tanpa kolaborasi; e2e (4) menguji dua pengguna.

## D-040: Komentar inline, mention, dan API member

- Status: Diterima
- Tanggal: 2026-11-02
- Konteks: PLAN Fase 5 item 2 (komentar inline + mention `@user`, SPEC 5.4 no. 10). Aturan editor: tidak ada perubahan diam-diam pada dokumen.
- Keputusan:
  - Komentar disimpan di DB (tabel `comment`, migrasi `0001_comments`, aditif), **bukan** di file: berkomentar tidak pernah mengubah isi Git. Thread = komentar akar + balasan satu tingkat. Daftar komentar per path, lintas branch (branch dicatat sebagai informasi).
  - Jangkar inline gaya W3C TextQuoteSelector: `quote` + `prefix`/`suffix` (32 karakter) + baris. Studio mencari kutipan di teks terkini (konteks paling cocok, lalu terdekat ke baris semula); bila kutipan sudah hilang, thread ditandai "terlepas" dan tombolnya melompat ke baris semula. Teks yang dikomentari disorot di editor Source (dekorasi CodeMirror yang ikut bergeser saat diedit); klik sorotan membuka thread. Membuat komentar inline butuh seleksi di Source/Split; tanpa seleksi = komentar untuk seluruh file.
  - Mention disimpan sebagai token `@[Nama](user:ID)`; pengguna mengetik `@` dan memilih member, dan hanya melihat `@Nama`. Server hanya menyimpan mention ke member workspace. Kotak masuk `GET /me/mentions` (thread yang belum selesai, maks. 30) di header studio, dengan tautan `?path=&comment=` yang membuka tab Komentar.
  - RBAC baru: `comment:write` (semua peran, termasuk Viewer), `comment:moderate` (Editor ke atas: menandai selesai thread orang lain). Ubah isi hanya penulis; hapus = penulis atau Admin/Owner (audit `comment.delete`).
  - API member (`GET/POST /workspaces/:id/members`, `PATCH/DELETE /members/:userId`), dipakai mention dan Settings: tambah berdasarkan email user terdaftar, hanya Owner yang memberi/mencabut Owner, Owner terakhir tidak bisa dicabut, setiap member boleh keluar sendiri. Audit `member.add/update/remove`.
  - Pembaruan komentar lewat polling (20 detik) dan invalidasi setelah aksi sendiri, bukan WebSocket.
- Alasan: File Git tetap sumber kebenaran dan bebas metadata diskusi; jangkar kutipan bertahan terhadap edit di bagian lain tanpa perlu menyimpan posisi Yjs.
- Konsekuensi: Komentar tidak ikut saat file dipindah/rename (tetap di path lama) dan tidak ikut export Git. Belum ada notifikasi email.

## D-041: Pencarian global dan panel Problems di atas indeks dokumen per commit

- Status: Diterima
- Tanggal: 2026-11-02
- Konteks: PLAN Fase 5 item 3 (pencarian global, Orama, filter) dan item 4 (link checker, lint, panel Problems). SPEC 7: `GET /workspaces/:id/search?q=`.
- Keputusan:
  - `SearchService` di API: indeks Orama in-memory per workspace + branch, dibangun saat pertama dipakai dan dibangun ulang bila head branch berubah (dicek tiap permintaan). Blob dibaca dengan satu proses `git cat-file --batch`; dokumen yang SHA blobnya sama tidak diurai ulang; author per file dari satu `git log --name-only` (2000 commit terakhir). Maks. 20 indeks (LRU). Hanya `.md`/`.mdx` ≤ 2 MB.
  - Field: judul (frontmatter `title` → `sidebar_label` → heading pertama → nama file; bobot 3), heading (bobot 2), isi teks polos + `description`. Filter: folder (semua folder leluhur), tag frontmatter, author. Toleransi salah ketik 1 untuk kata kunci ≥ 5 karakter. Cuplikan dari baris pertama yang cocok dengan rentang sorotan dan nomor baris asli; hasil membuka file dan melompat ke baris itu. Studio: dialog Ctrl/Cmd+Shift+F, tombol header, dan entri command palette. (Pencarian reader tetap plugin lokal Docusaurus, D-026.)
  - `GET /workspaces/:id/problems?ref=` memakai indeks yang sama: sintaks MDX/Markdown dan import di luar allowlist (`lintDocument` dari entry baru `@knowledge-arch/mdx-kit/lint`, tanpa komponen React sehingga bisa dipakai di server; hanya kompilasi, tidak mengeksekusi; hasil di-cache per SHA blob), frontmatter (YAML rusak, tipe field Docusaurus yang dikenal, Zod), tautan ke `.md`/`.mdx` yang tidak ada, anchor heading yang tidak ada (peringatan; slug ala github-slugger + `{#id}`), gambar yang hilang (relatif, atau `/x` → `static/x`), dan `_category_.json`. Tautan tanpa ekstensi (route Docusaurus) dan URL eksternal tidak dicek. Dihitung dari versi tersimpan (commit head), bukan isi editor yang belum disimpan; lint sintaks file yang sedang dibuka tetap live di editor. Test memastikan workspace contoh bebas masalah.
  - Panel kanan menjadi lima tab: Outline, Properti, Riwayat, Komentar, Masalah (dengan jumlah).
- Alasan: Satu indeks untuk dua fitur; tidak ada layanan tambahan; hasil selalu konsisten dengan commit yang dibaca reader.
- Konsekuensi: Indeks di memori satu proses API (dibangun ulang setelah restart; sekitar sekejap untuk puluhan dokumen). API kini mengimpor source TypeScript `mdx-kit`, jadi build produksi API perlu bundler (esbuild/tsup) atau `tsx` — dicatat untuk Fase 6 (Docker).

## D-042: Sinkronisasi remote Git opsional

- Status: Diterima
- Tanggal: 2026-11-02
- Konteks: PLAN Fase 5 item 8, SPEC 3 (push/pull per workspace ke GitHub/GitLab).
- Keputusan:
  - Satu remote per workspace (tabel `workspace_remote`, migrasi `0002_remote`, aditif): URL **HTTPS saja**, tanpa kredensial di URL, host internal (localhost, `.local`, IP privat/link-local/CGNAT, `::1`, `fc00::/7`) ditolak. Token akses opsional disimpan terenkripsi AES-256-GCM (kunci diturunkan dari `BETTER_AUTH_SECRET`) dan tidak pernah dikembalikan; diteruskan ke git sebagai header `Authorization: Basic` lewat env `GIT_CONFIG_*` (bukan argumen proses atau URL). `protocol.allow=never` kecuali https.
  - Konfigurasi = Admin (sesi, bukan token API); status/pull/push = Editor. `POST /remote/status` (fetch + ahead/behind), `/remote/pull`, `/remote/push`.
  - Fetch ke `refs/remote-sync/<branch>` (tidak pernah menimpa branch lokal), di luar kunci tulis. Pull: fast-forward bila bisa, selain itu commit merge `merge-tree` (seperti publish); konflik → 409 `merge_conflict`, branch lokal tidak berubah. Push tanpa force; ditolak → 409 `push_rejected`. Pull ke `main` menyinkronkan worktree, memancarkan event commit (room kolaborasi diperbarui), dan memicu build.
  - **Isi remote divalidasi sebelum diterima**: symlink (120000), submodule (160000), dan path yang ditolak path-safety → 422 `unsafe_remote`. Tanpa ini, symlink ke file server akan ter-checkout ke worktree reader dan bisa ikut ter-build.
  - Studio: bagian "Remote Git" di Settings.
- Alasan: Sinkronisasi dua arah tanpa pernah menimpa riwayat atau menerima isi yang tidak bisa ditulis lewat API.
- Konsekuensi: Hanya HTTPS (tanpa SSH). Pemeriksaan host berbasis nama/IP literal (bukan resolusi DNS); DNS rebinding belum dicegah. Remote file lokal hanya untuk test (`allowFileRemotes`).

## D-043: Isolasi build workspace (melengkapi D-008, D-028)

- Status: Diterima
- Tanggal: 2026-11-02
- Konteks: PLAN Fase 5 item 9, SPEC 8: build Docusaurus mengeksekusi MDX/JS pengguna; harus terisolasi (proses terpisah, batas waktu/memori, idealnya container) dan hanya untuk workspace yang disetujui.
- Temuan: `docusaurus.config.ts` memanggil `loadRootEnv()` yang memuat `.env` root, sehingga build antrean ikut membawa secret server (`BETTER_AUTH_SECRET`, `DATABASE_URL`, kredensial OAuth/SMTP) ke proses yang mengeksekusi MDX pengguna, walau runner sudah membatasi env. Selain itu, ekspresi MDX bisa memakai `process.getBuiltinModule('fs')` (melewati allowlist import D-027).
- Keputusan:
  - Runner menandai `KA_ISOLATED_BUILD=1`; reader tidak memuat `.env` root dalam mode itu. Env proses build hanya variabel sistem yang dibutuhkan toolchain.
  - Saat batas waktu, seluruh pohon proses dihentikan (`taskkill /T /F` di Windows, grup proses `SIGKILL` di POSIX).
  - Kebijakan persetujuan: `BUILD_REQUIRE_APPROVAL` (default aktif di produksi, mati di dev/test) + `BUILD_APPROVED_WORKSPACES`. `POST /build` → 403 `build_not_approved`; runner juga menolak (build otomatis dari publish/pull).
  - Permission model Node (`--permission`, fs terbatas, tanpa child process) **diuji dan ditolak**: `fs.realpath` versi JS di Docusaurus melakukan `lstat` pada setiap folder leluhur sampai root drive (`ERR_ACCESS_DENIED` pada `C:\`), dan izin baca hanya bisa diberikan per subtree.
- Alasan: Menutup kebocoran secret yang nyata dengan perubahan kecil; build sungguhan workspace contoh tetap sukses (37 detik).
- Konsekuensi: Kode MDX workspace yang disetujui masih bisa membaca file yang bisa dibaca proses API dan mengakses jaringan. Isolasi filesystem/jaringan penuh harus lewat container builder terpisah (mount hanya worktree + reader, `--network none`, batas memori), dikerjakan bersama `docker-compose.yml` di Fase 6. Sampai saat itu: setujui hanya workspace tepercaya.

## D-044: Import (ZIP, GitHub) dan export ZIP

- Status: Diterima
- Tanggal: 2026-11-02
- Konteks: PLAN Fase 5 item 5, SPEC 5.4 no. 13.
- Keputusan:
  - Export: `GET /workspaces/:id/export?ref=` = `git archive --format=zip` dialirkan langsung (Viewer boleh). Studio: command palette dan Settings.
  - Import membuat **workspace baru** (pengimpor = Owner) dari ZIP (multipart, batas `IMPORT_MAX_BYTES` default 50 MB) atau repo **GitHub publik** (`https://github.com/<pemilik>/<repo>` saja; `git clone --depth 1` dengan env terisolasi, hanya HTTPS, tanpa redirect/symlink/LFS, batas waktu 2 menit). Snapshot satu commit, tanpa riwayat.
  - Setiap path melewati path-safety API; yang ditolak dilewati dan dilaporkan. Batas: 10 MB per file, 200 MB total (dicek dari ukuran yang dideklarasikan ZIP sebelum dekompresi, cegah zip bomb), 5000 file. Folder `.git`, `node_modules`, `__MACOSX` diabaikan; folder teratas tunggal (gaya unduhan GitHub) dibuang; opsi `subdir`. Bila sumber tidak punya `docs/`, semua file dipindah ke bawah `docs/` (konvensi Docusaurus).
- Alasan: Membuat workspace baru menghindari penggabungan dengan isi yang ada; snapshot sederhana dan aman.
- Konsekuensi: Repo privat dan GitLab belum didukung untuk import (pakai remote sync D-042 setelah workspace dibuat). Komentar tidak ikut export.

## D-045: Settings workspace: konfigurasi situs dan token API

- Status: Diterima
- Tanggal: 2026-11-02
- Konteks: PLAN Fase 5 item 6, SPEC 4 (`knowledge-arch.config.json`, tidak boleh menjalankan kode) dan SPEC 5.4 no. 14.
- Keputusan:
  - Skema `SiteConfigSchema` (Zod, `strictObject`) di `@knowledge-arch/mdx-kit/site-config`, dipakai bersama reader, API, dan studio: judul, tagline, domain publik (`url`, origin saja), navbar (maks. 10 tautan, kiri/kanan), footer (gaya, hak cipta, maks. 4 kolom tautan), sidebar (`hideable`, `autoCollapseCategories`). Tautan hanya `https://`, `http://`, `mailto:`, atau path `/...` (bukan `//`), tanpa kutip/spasi. Reader memetakan nilai itu ke `docusaurus.config.ts`; berkas tidak valid → peringatan dan default dipakai (build tidak gagal), serta muncul di panel Problems. Zod diimpor sebagai `import * as z` (impor bernama `z` tidak terbaca saat Docusaurus memuat config lewat jiti; ditemukan lewat build sungguhan).
  - `GET/PUT /workspaces/:id/site-config`: PUT oleh Admin, divalidasi server, ditulis sebagai satu commit (`baseSha`, JSON 2 spasi). Studio: halaman `/w/:id/settings` (Situs, Member, Token API, Remote Git), builder navbar/footer dengan urutan naik/turun.
  - Token API (tabel `api_token` yang sudah ada): `ka_` + 32 byte acak, hanya hash SHA-256 disimpan, ditampilkan sekali. `Authorization: Bearer` berlaku hanya untuk route workspace-nya, bertindak atas nama pembuat (commit atas namanya), peran efektif = minimum(peran token, peran pembuat saat ini), kedaluwarsa opsional (default 90 hari). Token tidak bisa membuat token atau mengelola member/remote (`requireSession`). Audit `token.create/revoke`.
  - Domain disimpan sebagai `url` di konfigurasi situs; tidak ada routing domain di API.
- Alasan: Konfigurasi tetap data di Git (bisa di-review dan di-revert seperti dokumen), tanpa jalur eksekusi kode.
- Konsekuensi: Perubahan konfigurasi tampil di reader dev setelah restart (Docusaurus tidak memantau berkas JSON) dan di produksi pada build berikutnya.

## D-046: Auth lanjutan: magic link dan OAuth

- Status: Diterima
- Tanggal: 2026-11-02
- Konteks: PLAN Fase 5 item 7 (SPEC 2: magic link, OAuth GitHub/Google).
- Keputusan:
  - Plugin `magicLink` Better Auth: berlaku 10 menit, sekali pakai, token disimpan ter-hash. Pengirim email: SMTP bila `SMTP_URL` diisi (nodemailer); tanpa SMTP, di dev tautan ditulis ke log API, di produksi magic link nonaktif.
  - OAuth GitHub/Google aktif hanya bila `*_CLIENT_ID` dan `*_CLIENT_SECRET` diisi. Callback: `<BETTER_AUTH_URL>/auth/callback/<provider>`.
  - `GET /auth-methods` memberi tahu studio metode yang aktif; halaman login menampilkan tombol OAuth dan mode "tautan email" sesuai itu.
  - `advanced.disableOriginCheck: false` dipaksa: Better Auth mematikan pemeriksaan origin/`callbackURL` saat `NODE_ENV=test`, sehingga test sebelumnya tidak mencerminkan produksi. Test kini membuktikan `callbackURL` ke origin lain tidak pernah menjadi tujuan redirect.
- Alasan: Mengikuti stack (Better Auth) tanpa layanan tambahan; fitur yang butuh rahasia eksternal mati dengan aman bila tidak dikonfigurasi.
- Konsekuensi: Di produksi dengan studio dan API di host berbeda, `BETTER_AUTH_URL` sebaiknya URL publik lewat studio (mis. `https://studio/api`) agar cookie sesi dari callback OAuth/magic link jatuh di host studio; alur OAuth belum diuji dengan kredensial sungguhan (dicatat untuk Fase 6).

## D-047: AI assist di balik feature flag

- Status: Diterima
- Tanggal: 2026-11-02
- Konteks: PLAN Fase 6, SPEC 5.4 no. 15 (opsional, feature flag).
- Keputusan: `POST /workspaces/:id/ai/assist` (Editor ke atas, rate limit `AI_RATE_LIMIT_PER_MINUTE`, maks. 20.000 karakter) aktif hanya bila `AI_ASSIST=true` dan `ANTHROPIC_API_KEY` diisi; selain itu 404 `ai_disabled`. `GET /features` memberi tahu studio. Messages API Anthropic lewat `fetch` (model default `claude-opus-5-5`, `AI_MODEL`). Teks pengguna dibungkus `<text>` sebagai data; prompt meminta sintaks MDX dipertahankan. Endpoint tidak menulis ke Git; studio menampilkan usulan berdampingan dan hanya menyisipkan bila pengguna menekan "Ganti seleksi" (cari ulang teks asli bila dokumen berubah). Audit `ai.assist` tanpa isi teks.
- Konsekuensi: Hanya di mode source/split. Teks seleksi dikirim ke pihak ketiga (dinyatakan di dialog).

## D-048: Deploy Docker Compose dan container builder terisolasi (melengkapi D-043)

- Status: Diterima (belum diuji `docker compose up` penuh)
- Tanggal: 2026-11-02
- Keputusan:
  - Satu image (`Dockerfile`) untuk api, builder, studio. API berjalan dengan `tsx` (API mengimpor source TypeScript `mdx-kit`; type stripping Node menolak parameter property), sehingga skrip `build` API dan `tsconfig.build.json` dihapus.
  - `BUILD_RUNNER=remote`: API meminta build ke service `builder` (`src/builder.ts`, `POST /build`, Bearer `BUILDER_TOKEN`, satu build sekaligus). Builder hanya me-mount `workspaces` (read-only, subpath volume) dan volume situs, tanpa env secret/DB, di jaringan `internal` (tanpa internet), `mem_limit`, `pids_limit`, `cap_drop: ALL`. Persetujuan build tetap ditegakkan API (`guardApproved`).
  - Situs disajikan nginx di origin terpisah (`:8080/<id>/`, `BUILD_BASE_URL=/{id}/` → `READER_BASE_URL` tervalidasi di reader), tidak pernah dari origin API/studio (JS pengguna). `NEXT_PUBLIC_READER_URL` boleh memuat `{id}`.
- Konsekuensi: Builder masih bisa membaca worktree workspace lain (read-only). Nilai studio (`API_ORIGIN`, origin preview, URL reader) dibakar saat build image.

## D-049: Performa dan aksesibilitas reader (Lighthouse)

- Status: Diterima
- Tanggal: 2026-11-02
- Konteks: PLAN Fase 6, SPEC 10 (Lighthouse reader ≥ 95: performance, accessibility, SEO).
- Pengukuran: build produksi workspace contoh, disajikan dengan kompresi gzip (seperti nginx produksi), Lighthouse 12.8 preset **desktop**, median 3 run. Profil mobile bawaan (CPU 4x lebih lambat) di laptop pengembang berada di 68–73.
- Temuan dan perbaikan:
  - Parser Mermaid (langium/chevrotain, d3, cytoscape) masuk chunk `common` (631 KB) yang dimuat setiap halaman karena dipakai banyak chunk diagram async. Plugin lokal `ka-split-heavy-libs` mengeluarkannya dari `common`.
  - Checkbox task list GFM tanpa label → plugin rehype `rehypeTaskListLabels` (mdx-kit, dipakai reader dan preview) memberi `aria-label` dari teks item.
  - Label panah Mermaid tema gelap kurang kontras → CSS reader.
  - `docusaurus serve` tidak mengompresi (≈1 MB terbuang); nginx produksi harus mengaktifkan gzip/brotli.
- Hasil (desktop): `/` 97, `/menulis/daftar` 98, `/fitur/tabs` 98 untuk performance; accessibility, best practices, SEO 100 di semua halaman yang diukur.
- Konsekuensi: Halaman yang memuat diagram Mermaid tetap ~45 (library Mermaid ±1,4 MB dirender di browser). Perbaikan sesungguhnya: render Mermaid ke SVG saat build (butuh browser headless di builder), belum dikerjakan.

## D-050: Audit keamanan Fase 6

- Status: Diterima
- Tanggal: 2026-11-02
- Cakupan dan hasil:
  - **RBAC:** semua route di bawah `/workspaces/{id}` memakai `requireWorkspace(permission)`. Route tanpa itu (daftar/buat workspace, impor, `/me/mentions`) hanya bekerja atas user sendiri, dan token API tidak bisa menjangkaunya (cek prefix `/workspaces/<id>` di middleware). Kelola token/member/remote butuh sesi (`requireSession`).
  - **Path dan upload:** normalisasi + penolakan traversal di setiap path (test path-safety); unggahan gambar dicek dari magic bytes (SVG ditolak), batas ukuran per jenis body; impor ZIP dicek ukuran terdeklarasi sebelum dekompresi; remote/impor dengan symlink, submodule, atau path tidak aman ditolak.
  - **Sandbox MDX:** preview di iframe sandbox origin lain + CSP; impor MDX hanya allowlist. Build: proses terpisah tanpa `.env`/secret (D-043), container builder tanpa internet dan tanpa DB (D-048), persetujuan per workspace.
  - **Audit log:** semua aksi tulis penting tercatat (file, branch, member, token, remote, build, AI tanpa isi teks).
  - **Header:** API kini mengirim `secureHeaders` (nosniff, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`); studio sudah punya header sendiri.
- Risiko tersisa: rate limiter in-memory (satu instance); pemeriksaan host remote tidak mencegah DNS rebinding (D-042); builder bisa membaca worktree workspace lain (read-only); situs hasil build harus disajikan di origin terpisah oleh operator; OAuth belum diuji dengan kredensial sungguhan.

## D-051: `dev:api` memakai `node --watch` (bukan `tsx watch`) dan log start-up eksplisit

- Status: Diterima
- Tanggal: 2026-11-02
- Konteks: `pnpm dev:api` tidak pernah membuka port 4000 dan tidak mencetak apa pun, padahal `tsx src/server.ts` dan `tsx watch` yang dijalankan langsung bekerja. Di bawah turbo, proses anak `node ... src/server.ts` ada tetapi tidak mengeksekusi satu baris pun (probe `--import` pun tidak jalan); `--env-mode=loose` tidak mengubah apa pun.
- Penyebab: `tsx watch` selalu memanggil `process.stdin.on('data')` (fitur "Return untuk rerun") tepat setelah memunculkan anak dengan `stdio: inherit`. Turbo di Windows memberi stdin berupa pipe anonim sinkron; selama induk menunggu baca di pipe itu, proses Node baru yang mewarisinya macet saat inisialisasi stdio. Proses `tsx watch` yang macet inilah yang tertinggal di sesi sebelumnya.
- Keputusan:
  - Skrip `dev` API: `node --watch --env-file-if-exists=../../.env --import tsx src/server.ts`. Watch bawaan Node tidak membaca stdin, tetap memantau seluruh graf modul (restart terverifikasi saat `app.ts` diubah), tanpa dependensi baru.
  - `server.ts` dibungkus `main()`: log per tahap (`[api] ...` dengan waktu sejak start), `API listening on <host>:<port>` saat siap, dan kegagalan apa pun (env tidak valid, DB/migrasi, `EADDRINUSE` dengan petunjuk) dicetak sebagai `[api] API gagal start:` lalu `exit(1)`, bukan proses menggantung.
  - Env opsional `API_HOST` (alamat bind; kosong = semua interface).
- Konsekuensi: perubahan `.env` tetap butuh restart manual (sama seperti sebelumnya). `start` dan `seed` tetap `tsx` (tanpa watch, tidak terdampak).

## D-052: API e2e tanpa watch, host 127.0.0.1, dan timeout inisialisasi DB

- Status: Diterima
- Tanggal: 2026-11-02
- Konteks: `pnpm test:e2e` gagal karena API tidak pernah mendengarkan di port 4000 (ECONNREFUSED ke `::1` dan `127.0.0.1`), lalu login dan heading "Workspace" gagal.
- Penyebab: webServer API Playwright menjalankan skrip `dev` (`tsx watch`). Seperti di turbo (D-051), Playwright memberi stdin berupa pipe sehingga proses anak `tsx watch` macet sebelum mengeksekusi kode. Bukan PGlite: `data/db` sehat (10 tabel, 3 migrasi, terbuka dalam ±2 dtk), dan e2e memakai `e2e/.data` sendiri.
- Keputusan:
  - webServer API: `reset-data → seed → start` (tanpa watch), health `http://127.0.0.1:4000/health`, `reuseExistingServer: false`, stdout/stderr API ditampilkan, timeout 120 dtk.
  - Env e2e eksplisit: `DATA_DIR` dan `DATABASE_URL` menunjuk `e2e/.data` (juga untuk seed), sehingga `DATABASE_URL` di `.env` pengguna tidak pernah dipakai e2e. `--env-file` Node dan Next tidak menimpa env yang sudah diset.
  - Host: API e2e di-bind dan dipanggil lewat `127.0.0.1` (`API_HOST`), studio e2e memakai `API_ORIGIN=http://127.0.0.1:4000` dan tidak memakai ulang server dev yang sudah berjalan.
  - `DB_INIT_TIMEOUT_MS` (default 60 dtk, e2e 45 dtk): buka DB + migrasi yang macet → `[api] API gagal start: ... macet` lalu exit 1, sehingga Playwright langsung gagal dengan pesan jelas. `openDatabase` melaporkan tahapnya (buka, siap, migrasi) ke log API dan seed.
- Temuan setelah e2e akhirnya berjalan (spec a11y baru dan test komentar):
  - axe `label-content-name-mismatch` (WCAG 2.5.3): tombol bahasa, branch, dan command palette punya `aria-label` yang tidak memuat teks terlihat → nama aksesibel kini memuat teks itu (`title`/teks `sr-only`, `aria-keyshortcuts`).
  - axe `scrollable-region-focusable`: `.cm-content` CodeMirror diberi `tabindex="0"` (sudah fokusabel, tidak menambah langkah Tab; editor read-only tetap bisa digulir dengan keyboard).
  - Test skip link memuat ulang halaman setelah login (navigasi klien mempertahankan titik awal Tab di tombol Masuk); test komentar (5) mengklik ganda baris kosong sejak ditulis sehingga tidak ada seleksi → kini kata "Catatan", dan tombol "Selesai" dicari di dalam thread (nama "Mention (1 belum selesai)" ikut cocok).
- Node 24 + PGlite: PGlite 0.5.12 tidak mendeklarasikan `engines`, dan semua start di Node 24.16 normal. Tidak ada masalah kompatibilitas, jadi `engines` (`>=22.22.1`) tidak diubah dan `.nvmrc` tidak ditambahkan.

## D-053: Mode produksi ringan tanpa Docker (`build:prod`, `start:prod`)

- Status: Diterima
- Tanggal: 2026-11-03
- Konteks: Laptop Windows bermemori rendah butuh mode produksi tanpa Docker dan tanpa dev server; sebelumnya hanya ada `pnpm --filter ... start` per app, tanpa validasi env dan `next build` tidak membaca `.env` root.
- Keputusan:
  - Launcher `apps/api/src/scripts/prod.ts`, dijalankan Node langsung (type stripping, tanpa tsx di proses induk): `build` (next build studio) dan `start [all|api|studio]`. Skrip root: `build:prod`, `start:prod`, `start:api`, `start:studio`. `pnpm build` (turbo, semua app) tidak diubah.
  - Launcher memuat `.env` root tanpa menimpa env shell, memaksa `NODE_ENV=production`, menjalankan anak dengan stdin `ignore` (D-051), dan menghentikan semua anak bila salah satu berhenti.
  - Preflight murni di `prod-preflight.ts` (dites): gagal bila `BETTER_AUTH_SECRET` kosong/pendek, env API tidak valid, `BUILD_APPROVED_WORKSPACES` kosong saat persetujuan build aktif, `git` tidak ada, atau studio belum dibangun. Semua masalah dicetak sekaligus, exit 1. Syarat `BUILD_APPROVED_WORKSPACES` sengaja hanya di launcher, bukan di `env.ts`, agar Docker Compose (daftar boleh kosong) tidak berubah.
  - `build:prod` menolak `NEXT_PUBLIC_PREVIEW_ORIGIN` = `STUDIO_ORIGIN` (D-029) dan menyimpan nilai build-time ke `apps/studio/.next/ka-build-env.json`; `start` memberi peringatan bila `.env` berbeda.
  - Env baru opsional `STUDIO_PORT` (default 3002) dan `STUDIO_HOST`.
  - Reader produksi tetap file statis `DATA_DIR/sites/<id>` dari antrean build; tidak ada server reader di launcher.
- Konsekuensi: Di Windows, mematikan paksa launcher tidak mematikan anaknya (Ctrl+C aman). Angka memori dan panduan deploy di `documents/RUNBOOK.md`.

## D-054: Situs hasil build disajikan API di port sendiri; "Buka di Reader" ke situs itu

- Status: Diterima
- Tanggal: 2026-11-03
- Konteks: Di `start:prod`, tombol "Buka di Reader" menunjuk `NEXT_PUBLIC_READER_URL` (dev server :3001) yang tidak berjalan, dan tidak ada yang menyajikan `DATA_DIR/sites/<id>` tanpa Docker/nginx.
- Pilihan: route `/sites/<id>/` di aplikasi API (port 4000) ditolak. Situs berisi JS dari MDX penulis; satu origin dengan API berarti JS itu bisa memanggil API (`fetch` same-origin dengan cookie sesi) sebagai siapa pun yang membuka situs. Ini melanggar D-048/D-050 ("situs tidak pernah dari origin API/studio").
- Keputusan:
  - API membuka listener kedua (`SITES_PORT`, default 3003, `0` = nonaktif) di proses yang sama, hanya berisi `createSitesApp` (`src/sites/static.ts`): `GET /sites/<id>/*` dari `DATA_DIR/sites/<id>/`. ID `^[A-Za-z0-9_-]{1,64}$` (folder `.work`/`<id>.old` tidak tersaji), path didecode lalu `normalizeWorkspacePath` + `resolveInsideRoot`, realpath harus tetap di dalam folder situs (symlink), fallback `<path>.html` / `<path>/index.html`, 404 memakai `404.html` situs. Header `nosniff`, `X-Frame-Options: SAMEORIGIN`, aset `assets/` immutable.
  - Default `BUILD_BASE_URL` menjadi `/sites/{id}/` agar cocok dengan listener. Docker Compose tetap `/{id}/` di builder + nginx, API `SITES_PORT=0` dan me-mount `ka-sites` read-only.
  - `GET/POST /workspaces/<id>/build[/status]` menambah `siteBuiltAt` (mtime `index.html` situs), yang bertahan setelah API restart karena antrean hanya di memori.
  - Studio: `NEXT_PUBLIC_READER_URL` default `http://localhost:3003/sites/{id}`; tombol nonaktif dengan pesan "Belum ada build, tekan Publish" bila `siteBuiltAt` null; lencana status build terakhir (belum ada/antre/berjalan/berhasil/gagal) selalu dimuat dan dipolling selama build aktif.
- Konsekuensi: Situs publik tanpa login (sama seperti nginx di Compose). Origin situs berbeda port dengan studio, tetapi cookie tidak dibatasi port: CORS API tetap hanya mengizinkan `STUDIO_ORIGIN`, sehingga JS situs tidak bisa membaca respons API. Listener tidak mengompresi; di server pasang gzip di reverse proxy. Status "gagal" hilang setelah API restart.

## D-055: Indeks situs di :3003 dan jalan kembali dari login ke landing

- Status: Diterima
- Tanggal: 2026-11-04
- Konteks: (1) Pengguna membuka "reader" di `localhost:3001` saat `start:prod` dan ditolak: 3001 hanya dev server reader, sedangkan reader produksi adalah listener situs API (D-054); `localhost:3003/` sendiri hanya memberi 404, dan workspace pengguna belum punya build yang berhasil (`data/sites` hanya berisi `.work`). (2) Halaman login tidak punya tautan ke landing.
- Keputusan:
  - Listener situs menyajikan indeks HTML tanpa skrip di `/`, `/sites`, `/sites/`: daftar situs yang punya `index.html` (judul dari `<title>`, di-escape), atau petunjuk Publish bila kosong. Situs yang belum dibangun mendapat halaman HTML dengan petunjuk yang sama (404). Daftar ini hanya memuat situs yang memang sudah publik.
  - `start:prod` mencetak alamat studio, API, dan reader (`:3003`, dengan catatan tidak ada `:3001`). Port 3001 tidak dipakai ulang untuk produksi agar URL yang tertanam di build studio tetap sama antara dev dan produksi.
  - Login: tautan "Kembali ke beranda" di header (plus pemilih bahasa), logo sebagai pintasan klik (tersembunyi dari keyboard/pembaca layar agar tidak dobel). CTA landing "Mulai menulis" → `/login?mode=signup` (form daftar langsung terbuka); "Masuk" → `/login`. Ganti mode memperbarui `mode` di URL dengan `router.replace`, sehingga Back browser tetap kembali ke landing.
- Konsekuensi: e2e baru di `e2e/a11y.spec.ts` (belum dijalankan di sesi ini). Judul kartu login tetap "Masuk ke Studio" juga dalam mode daftar.
- Tambahan (2026-11-04): form daftar tanpa kolom nama atas permintaan pengguna. Studio mengirim `name` = bagian depan email (`nameFromEmail`), karena Better Auth dan kolom `user.name` tetap mewajibkannya; nama ini juga menjadi nama penulis commit. Belum ada halaman profil untuk mengubahnya.
- Tambahan (2026-11-04): daftar dengan email yang sudah terdaftar (USER_ALREADY_EXISTS*) langsung dicoba sebagai masuk dengan kredensial yang sama; bila gagal, form pindah ke mode Masuk dengan pesan ramah. Judul kartu mengikuti mode (Masuk / Buat akun), dan kode error Better Auth umum dipetakan ke `auth.errors.*` (`authErrorKey`). Pengungkapan bahwa email sudah terdaftar memang sudah terjadi di endpoint daftar.
- Tambahan (2026-11-04): CTA "Mulai menulis" kembali ke `/login` (mode Masuk). Dengan `?mode=signup`, pengguna lama yang mengisi email terdaftar memicu `POST sign-up/email` 422 (tercatat merah di konsol walau fallback masuk berhasil). Pengguna baru memilih "Daftar". Saat start, API (runner lokal) membuang `DATA_DIR/sites/.work` sisa build yang terputus dan mencatatnya di log.

## D-056: Unggah file `.md`/`.mdx`/gambar ke workspace yang sudah ada

- Status: Diterima
- Tanggal: 2026-12-02
- Konteks: Studio hanya bisa mengimpor ZIP/GitHub sebagai workspace baru, atau mengunggah satu gambar lewat editor. Tidak ada cara memasukkan file dokumen dari komputer ke workspace yang sudah ada.
- Keputusan:
  - Endpoint `POST /workspaces/:id/files:upload` (multipart, field `files` berulang, `dir`, `branch`), izin `file:write`. Semua file masuk dalam **satu commit** lewat `WorkspaceStorage.addFiles`.
  - Tipe yang diterima: `.md`/`.mdx` (UTF-8 valid, tanpa byte NUL, maks `MAX_FILE_BYTES` = batas PUT) dan gambar png/jpg/gif/webp/avif yang dikenali dari magic bytes (maks `ASSET_MAX_BYTES`). SVG dan tipe lain ditolak (415). Total body dibatasi `IMPORT_MAX_BYTES`, maks 50 file.
  - Dokumen disimpan byte-identik dengan nama aslinya (nama = slug dokumen; EOL/BOM tidak diubah). Gambar diberi nama aman seperti unggahan aset (`assetFileName`).
  - Nama bentrok (atas pilihan pengguna): seluruh unggahan ditolak dengan 409 `files_exist` berisi `paths`. File yang ada tidak pernah ditimpa dan tidak ada penggantian nama otomatis.
  - Studio: tombol Unggah di toolbar Explorer (ke `docs`), item context menu "Unggah ke sini", dan drag & drop file dari komputer ke folder. Klien hanya memfilter ekstensi dan jumlah; API memeriksa ulang semuanya. Audit `file.upload` (kolom teks, tanpa perubahan skema).
- Alasan: Satu commit membuat unggahan mudah ditinjau dan di-revert. Menolak bentrok lebih aman daripada menimpa atau membuat dokumen ganda.
- Konsekuensi: Belum ada unggahan folder (struktur subfolder) dan belum ada opsi menimpa. Untuk banyak folder, impor ZIP tetap jalurnya. Dokumen tidak dilint saat diunggah; masalah MDX terlihat di panel Problems seperti file lain.
