# PLAN: knowledge-arch

Aturan: kerjakan **satu fase per permintaan**. Setelah selesai, pastikan `pnpm lint`, `pnpm typecheck`, `pnpm test` lulus dan setiap skrip `dev:*` berjalan, centang tugas di bawah, ringkas hasil, lalu berhenti. Jangan commit kecuali diminta. Acuan detail: `documents/SPEC.md`. Keputusan: `documents/DECISIONS.md`.

Jika breakdown di bawah perlu diubah, perbarui file ini dan catat alasannya di DECISIONS. Revisi struktur fase terakhir: D-014.

---

## Fase 0: Fondasi

- [x] Inisialisasi repo: pnpm workspaces, Turborepo, TypeScript strict, `.gitignore` (`data/`, `.env`), `.gitattributes` (`* text=auto eol=lf`)
- [x] Kerangka `apps/reader`, `apps/studio`, `apps/api`, `packages/ui`, `packages/mdx-kit`, `packages/config`
- [x] Skrip `dev`, `dev:api`, `dev:studio`, `dev:reader`, `build`, `lint`, `typecheck`, `test`, `test:e2e`
- [x] ESLint, Prettier, Husky + lint-staged, Vitest
- [x] Playwright terpasang dengan satu smoke test (halaman studio dan `/health` merespons)
- [x] Design tokens awal di `packages/ui` (warna, radius, tipografi, dark/light)
- [x] `examples/sample-workspace/` minimal (beberapa dokumen) sebagai konten awal reader
- [x] `.env.example`, `README.md` awal
- [x] Workflow GitHub Actions CI (lint, typecheck, test); langkahnya lulus di lokal
- [x] Verifikasi: studio `:3002`, reader `:3001`, API `:4000/health` berjalan di Windows, masing-masing lewat `dev:*`

**Selesai bila:** `pnpm i` sukses, setiap `dev:*` berjalan sendiri-sendiri, `pnpm dev` tersedia, dan langkah CI lulus di lokal (hijau di GitHub menyusul saat remote ada).

## Fase 1: API + Git storage + Auth

- [x] Modul Git (`simple-git`): repo workspace bare, baca tree/file per ref, tulis via plumbing (`hash-object`/`mktree`/`commit-tree`/`update-ref`), commit dengan author user (D-010)
- [x] Kunci tulis per workspace (mutex) + test penulisan bersamaan
- [x] Worktree untuk reader (checkout `main`/branch dari repo bare) yang diperbarui setelah commit
- [x] Path-safety (normalisasi, cegah traversal) + unit test
- [x] Skema DB (Drizzle, PGlite di dev / PostgreSQL di prod; D-012): user, workspace, member, role, token, audit_log
- [x] Auth (Better Auth, email + password) + middleware RBAC; studio mengakses API lewat rewrites `/api/*` (D-013)
- [x] Endpoint workspace, tree, files (GET/PUT/DELETE, move/copy) dengan `baseSha` dan deteksi konflik
- [x] OpenAPI otomatis, rate limiting, CORS
- [x] Audit log untuk aksi penting (tulis file, ubah member, hapus workspace)

**Selesai bila:** CRUD file via API menghasilkan commit Git valid; test path-safety, konflik, kunci tulis, dan RBAC lulus.

## Fase 2: Reader (Docusaurus)

- [x] Docusaurus 3.10.x membaca konten dari `WORKSPACE_PATH` (`docs.path`, menunjuk ke worktree)
- [x] Aktifkan Mermaid (`@docusaurus/theme-mermaid`), math (`remark-math` + `rehype-katex`), pencarian lokal (pilih plugin, catat di DECISIONS)
- [x] Tema custom modern (navbar blur-glass, sidebar, TOC scroll-spy, Next/Previous, copy code, callout)
- [x] `packages/mdx-kit`: komponen MDX bersama (Cards, Steps, dsb.) dan konfigurasi remark/rehype yang sama
- [x] Workspace contoh lengkap di `examples/sample-workspace/` (10+ dokumen MDX, semua fitur SPEC 5.2) + perintah seed ke `data/workspaces/`
- [x] Deskripsi otomatis (`<meta description>`) tidak boleh memuat komentar MDX `{/* */}` (ditemukan di Fase 0)
- [x] Mulai mengumpulkan fixture round-trip (kasus dari workspace contoh dan dokumentasi Docusaurus)
- [x] Dark/light tanpa flash, responsif mobile
- [x] Build queue (concurrency 1, debounce) + output ke `data/sites/<id>/`; endpoint `POST /build` dan status
- [x] Uji mode Docusaurus Faster; catat hasil di DECISIONS

**Selesai bila:** edit file via API muncul di reader dan semua sintaks di workspace contoh tampil benar.

## Fase 3a: Studio inti dan editor source

- [ ] Layout studio (explorer, editor, panel kanan; resizable/collapsible), login, dashboard workspace
- [ ] Kerangka i18n (`next-intl`, semua string lewat key; teks Indonesia + English dasar)
- [ ] File explorer (tree, rename inline, drag-drop, context menu)
- [ ] Editor **source** CodeMirror 6 (highlight MDX/YAML, lint dasar)
- [ ] Preview MDX di browser dengan `mdx-kit` (iframe sandbox), mode Split dengan sinkron scroll
- [ ] Simpan = commit lewat API, autosave draft, indikator status
- [ ] E2E: (1) buat → edit → lihat di reader, (2) konflik edit

**Selesai bila:** buat → edit (source) → simpan → lihat di reader tanpa kehilangan isi; e2e (1) dan (2) lulus.

## Fase 3b: Editor visual dan round-trip

- [ ] Editor **visual** `@mdxeditor/editor`: heading, daftar, tabel, link, gambar, code block, frontmatter, directive (admonition), JSX component dari allowlist
- [ ] **Plugin Mermaid** kustom: editor kode + preview SVG live, error sintaks jelas, lazy-load
- [ ] Toggle Visual / Source / Split / Diff untuk file yang sama
- [ ] Math dan sintaks source-only (footnote, HTML mentah, `import`/`export`): dipertahankan utuh dan tampil di preview
- [ ] **Fixture suite round-trip** (≥ 30 file) + test otomatis; fallback ke mode source untuk file yang gagal
- [ ] Test eksplisit: membuka di visual tanpa edit tidak pernah memicu simpan
- [ ] Spike integrasi Yjs sesuai D-011 (`Y.Text` + mode visual read-only saat kolaborasi) untuk memastikan desain editor kompatibel

**Selesai bila:** edit di visual dan source tersimpan tanpa kehilangan isi, dan fixture round-trip lulus.

## Fase 4: Riwayat, branch, dan alat penulis

- [ ] Riwayat versi per file, diff side-by-side, restore, blame
- [ ] Branch + alur Publish (merge ke `main`) ala pull request ringan, memicu rebuild reader
- [ ] Upload aset (drag-drop, paste, simpan ke folder aset relatif) dengan batas ukuran dan tipe file
- [ ] Frontmatter editor (form Zod, sinkron dua arah dengan YAML)
- [ ] Command palette (Cmd/Ctrl+K), slash menu, template file baru
- [ ] E2E: (3) restore versi lama

**Selesai bila:** draft di branch bisa di-diff lalu dipublish dan muncul di reader; e2e (3) lulus.

## Fase 5: Kolaborasi, pencarian, kualitas

- [ ] Yjs + WebSocket (D-011): `Y.Text` sebagai dokumen bersama, `y-codemirror.next` di source, presence, cursor user lain; visual read-only selama sesi kolaborasi
- [ ] Komentar inline dan mention `@user`
- [ ] Pencarian global (Orama) dengan filter
- [ ] Link checker dan lint, panel "Problems"
- [ ] Import/Export (ZIP, repo GitHub)
- [ ] Settings workspace: member, domain, token, builder navbar/footer/sidebar
- [ ] Auth lanjutan: magic link, OAuth GitHub/Google
- [ ] Sinkronisasi remote Git opsional
- [ ] Isolasi build workspace (proses terpisah, batas waktu/memori) sesuai SPEC bagian 8

**Selesai bila:** dua user mengedit file yang sama tanpa kehilangan data.

## Fase 6: Polish dan rilis

- [ ] Landing page, empty state, skeleton, toast, micro-interaction
- [ ] Audit aksesibilitas (WCAG AA, keyboard, focus ring)
- [ ] i18n Indonesia + English: terjemahan lengkap
- [ ] AI assist (feature flag)
- [ ] Stabilkan seluruh suite E2E Playwright
- [ ] Lighthouse reader ≥ 95 (performance, accessibility, SEO); ukur latensi publish → reader < 10 detik (dev)
- [ ] Audit keamanan (sandbox MDX, upload, RBAC, audit log, isolasi build)
- [ ] `docker-compose.yml` full stack dan uji `docker compose up`
- [ ] Dokumentasi final (README, diagram arsitektur, panduan deploy)

**Selesai bila:** semua kriteria di SPEC bagian 10 terpenuhi.
