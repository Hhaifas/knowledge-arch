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
