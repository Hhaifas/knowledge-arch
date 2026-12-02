import { expect, test } from '@playwright/test';
import { API_URL, E2E_USER, E2E_WORKSPACE_ID, READER_URL } from './support/env';
import {
  PAGE_COMPILE_TIMEOUT,
  appendText,
  editorText,
  login,
  openFile,
  readFileFromApi,
  save,
} from './support/studio';

test('(1) buat file → edit di source → simpan → tampil di reader', async ({ page }) => {
  const marker = `Halo dari e2e ${Date.now()}`;
  const fileName = `e2e-${Date.now()}`;

  await login(page);
  await page.getByRole('link', { name: /Contoh/ }).click();
  // Kunjungan pertama ke halaman workspace memicu kompilasi dev server (bisa > 15 detik).
  await expect(page.getByRole('tree')).toBeVisible({ timeout: PAGE_COMPILE_TIMEOUT });

  // Buat file baru lewat context menu folder docs.
  await page.locator('[data-path="docs"]').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'File baru' }).click();
  await page.getByLabel('Nama').fill(fileName);
  await page.getByRole('button', { name: 'Buat' }).click();

  // File baru langsung terbuka dengan template (judul dari nama file).
  await expect(page).toHaveURL(new RegExp(`path=docs%2F${fileName}\\.md`));
  await expect(page.locator('.cm-content')).toContainText('title:');
  await expect(page.locator('[data-path="docs/' + fileName + '.md"]')).toBeVisible();

  await appendText(page, `## ${marker}\n\nParagraf yang ditulis di editor source.\n`);
  await expect(page.locator('[data-status="dirty"], [data-status="draft"]')).toBeVisible();
  // Preview (iframe origin terpisah) ikut menampilkan perubahan.
  await expect(page.frameLocator('iframe[title="Preview"]').getByText(marker)).toBeVisible();

  await save(page);
  await expect(page.locator('[data-status="saved"]')).toBeVisible();

  // Reader dev membaca worktree workspace: halaman baru muncul (HMR / route baru).
  const readerPage = await page.context().newPage();
  await expect(async () => {
    await readerPage.goto(`${READER_URL}/${fileName}`);
    await expect(readerPage.getByRole('heading', { name: marker })).toBeVisible({
      timeout: 5_000,
    });
  }).toPass({ timeout: 90_000, intervals: [2_000] });
  await expect(readerPage.getByText('Paragraf yang ditulis di editor source.')).toBeVisible();

  // SPEC 10: edit berikutnya tampil di reader dev < 10 detik setelah disimpan.
  const second = `Revisi ${Date.now()}`;
  await appendText(
    page,
    `
${second}
`,
  );
  await save(page);
  await expect(page.locator('[data-status="saved"]')).toBeVisible();
  const savedAt = Date.now();
  await expect(async () => {
    await readerPage.reload();
    await expect(readerPage.getByText(second)).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 10_000, intervals: [250] });
  const latency = Date.now() - savedAt;
  test
    .info()
    .annotations.push({ type: 'latensi simpan → reader (ms)', description: String(latency) });
  console.log(`Latensi simpan → reader dev: ${latency} ms`);
  expect(latency).toBeLessThan(10_000);
});

test('(2) konflik edit: penyimpan kedua ditanya, tidak ada yang tertimpa diam-diam', async ({
  browser,
  request,
}) => {
  const path = 'docs/menulis/daftar.md';
  const alice = await browser.newPage();
  const bob = await browser.newPage();
  // Tanpa kolaborasi langsung (sakelar di header editor): simpan biasa dengan baseSha.
  // Dengan kolaborasi, keduanya berbagi satu dokumen dan tidak ada konflik (lihat test 4).
  for (const page of [alice, bob]) {
    await page.addInitScript(() => window.localStorage.setItem('ka:collab', 'off'));
  }
  await login(alice);
  await login(bob);
  await openFile(alice, path);
  await openFile(bob, path);

  // Alice menyimpan lebih dulu.
  await appendText(alice, '\nTambahan dari Alice.\n');
  await save(alice);
  await expect(alice.locator('[data-status="saved"]')).toBeVisible();

  // Bob masih memegang versi lama → 409 → dialog konflik.
  await appendText(bob, '\nTambahan dari Bob.\n');
  await save(bob);
  await expect(bob.getByRole('dialog', { name: 'File sudah berubah' })).toBeVisible();
  await expect(bob.locator('[data-status="conflict"]')).toBeVisible();

  // Isi di server masih versi Alice (Bob tidak menimpa).
  const signIn = await request.post(`${API_URL}/auth/sign-in/email`, {
    data: E2E_USER,
    headers: { Origin: 'http://localhost:3002' },
  });
  expect(signIn.ok()).toBe(true);
  const file = await (
    await request.get(`${API_URL}/workspaces/${E2E_WORKSPACE_ID}/files/${path}`)
  ).json();
  expect(file.content).toContain('Tambahan dari Alice.');
  expect(file.content).not.toContain('Tambahan dari Bob.');

  // Bob memilih memuat versi server: editornya kini berisi tulisan Alice.
  await bob.getByRole('button', { name: 'Muat versi server (buang perubahan saya)' }).click();
  await expect(bob.getByRole('dialog')).toBeHidden();
  await expect(bob.locator('[data-status="clean"]')).toBeVisible();
  expect(await editorText(bob)).toContain('Tambahan dari Alice.');
  expect(await editorText(bob)).not.toContain('Tambahan dari Bob.');
});

test('(4) kolaborasi: dua pengguna mengedit file yang sama tanpa kehilangan data', async ({
  browser,
  request,
}) => {
  const path = 'docs/menulis/tabel.md';
  const alice = await browser.newPage();
  const bob = await browser.newPage();
  await login(alice);
  await login(bob);
  await openFile(alice, path);
  await openFile(bob, path);
  for (const page of [alice, bob]) {
    await expect(page.getByTestId('collab')).toHaveAttribute('data-collab', 'live');
    await expect(page.getByTestId('collab-peer')).toBeVisible(); // presence
  }

  // Keduanya mengetik bersamaan di bagian berbeda.
  await appendText(alice, '\nBaris dari Alice.\n');
  await bob.locator('.cm-content').click();
  await bob.keyboard.press('Control+End');
  await bob.keyboard.type('\nBaris dari Bob.\n');
  for (const page of [alice, bob]) {
    await expect(page.locator('.cm-content')).toContainText('Baris dari Alice.');
    await expect(page.locator('.cm-content')).toContainText('Baris dari Bob.');
  }
  // Kursor pengguna lain tampil dengan namanya.
  await expect(alice.locator('.cm-ySelectionInfo').first()).toBeAttached();

  // Satu simpan memuat edit keduanya; status di kedua editor menjadi bersih.
  await save(alice);
  await expect(alice.locator('[data-status="saved"]')).toBeVisible();
  await expect(bob.locator('[data-status="clean"]')).toBeVisible();
  const saved = await readFileFromApi(request, path);
  expect(saved).toContain('Baris dari Alice.');
  expect(saved).toContain('Baris dari Bob.');

  // Mode visual hanya-baca selama ada penulis lain (D-011).
  await bob.getByRole('button', { name: 'Visual' }).click();
  await expect(bob.getByTestId('visual-collab-readonly')).toBeVisible();
});

test('(5) komentar inline dengan mention, tanpa mengubah isi file', async ({ page, request }) => {
  const path = 'docs/menulis/admonition.md';
  const before = await readFileFromApi(request, path);
  await page.addInitScript(() => window.localStorage.setItem('ka:editor-mode', 'source'));
  await login(page);
  await openFile(page, path);

  // Pilih satu kata di editor source lalu buat thread dari panel Komentar.
  await page.getByRole('tab', { name: 'Komentar' }).click();
  // Klik ganda di awal baris berteks (kata "Catatan"); baris kosong tidak menghasilkan seleksi.
  await page
    .locator('.cm-line', { hasText: 'Catatan biasa tanpa judul.' })
    .dblclick({ position: { x: 12, y: 8 } });
  await page.getByRole('button', { name: 'Komentar baru' }).click();
  const composer = page.getByLabel('Tulis komentar… ketik @ untuk menyebut seseorang');
  await composer.pressSequentially('Perlu dicek @Dem');
  await page.getByRole('option').first().click();
  await composer.pressSequentially('ya');
  await page.getByRole('button', { name: 'Kirim' }).click();

  const thread = page.getByTestId('comment-thread');
  await expect(thread).toHaveCount(1);
  await expect(thread.locator('span', { hasText: /^@Demo/ })).toBeVisible();
  await expect(page.locator('.cm-comment-anchor')).toHaveCount(1);
  await expect(page.getByTestId('mentions')).toContainText('1');

  // Komentar tersimpan di server (bertahan setelah muat ulang) dan file tidak berubah.
  await page.reload();
  await page.getByRole('tab', { name: 'Komentar' }).click();
  await expect(page.getByTestId('comment-thread')).toHaveCount(1);
  expect(await readFileFromApi(request, path)).toBe(before);

  await page.getByTestId('comment-thread').getByRole('button', { name: 'Selesai' }).click();
  await expect(page.getByTestId('comment-thread')).toHaveCount(0);
  await expect(page.locator('.cm-comment-anchor')).toHaveCount(0);
});

test('(6) unggah file .md dari komputer lewat Explorer', async ({ page, request }) => {
  const stem = `unggah-${Date.now()}`;
  const name = `${stem}.md`;
  const content = `# Diunggah ${Date.now()}\r\n\r\nIsi dari komputer.\r\n`;

  await login(page);
  await page.getByRole('link', { name: /Contoh/ }).click();
  await expect(page.getByRole('tree')).toBeVisible({ timeout: PAGE_COMPILE_TIMEOUT });

  await page.getByTestId('explorer-upload-input').setInputFiles({
    name,
    mimeType: 'text/markdown',
    buffer: Buffer.from(content),
  });

  // File muncul di pohon dan langsung terbuka di editor.
  await expect(page.locator(`[data-path="docs/${name}"]`)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`path=docs%2F${stem}\\.md`));
  // Isi tersimpan byte-identik (CRLF tidak diubah).
  expect(await readFileFromApi(request, `docs/${name}`)).toBe(content);
});

test('(7) dashboard analitik dengan panel Reader di halaman yang sama', async ({ page }) => {
  await login(page);
  await page.getByRole('link', { name: /Contoh/ }).click();
  await expect(page.getByRole('tree')).toBeVisible({ timeout: PAGE_COMPILE_TIMEOUT });

  await page.getByTestId('open-analytics').click();
  await expect(page).toHaveURL(new RegExp(`/w/${E2E_WORKSPACE_ID}/analytics`));
  await expect(page.getByRole('heading', { name: 'Analitik' })).toBeVisible({
    timeout: PAGE_COMPILE_TIMEOUT,
  });
  await expect(page.getByText('Kunjungan Reader')).toBeVisible();
  await expect(page.getByText('Aktivitas Studio')).toBeVisible();
  await expect(page.getByText('Kesehatan konten')).toBeVisible();

  // Rentang waktu bisa diganti tanpa meninggalkan halaman.
  await page.getByRole('radio', { name: '7 hari' }).click();
  await expect(page.getByRole('radio', { name: '7 hari' })).toHaveAttribute('aria-checked', 'true');

  // Panel Reader: iframe situs, atau petunjuk build bila situs belum dibangun.
  const panel = page.getByRole('complementary', { name: 'Panel Reader' });
  await expect(
    panel.getByTestId('reader-frame').or(panel.getByText(/belum dibangun/)),
  ).toBeVisible();
});
