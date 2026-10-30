// Hapus folder data e2e sebelum seed (dipanggil oleh webServer API di playwright.config.ts).
import { rm } from 'node:fs/promises';
import path from 'node:path';

const dir = path.resolve(process.argv[2] ?? '');
// Pengaman: hanya folder bernama e2e/.data yang boleh dihapus.
if (path.basename(dir) !== '.data' || path.basename(path.dirname(dir)) !== 'e2e') {
  throw new Error(`Menolak menghapus folder selain e2e/.data: ${dir}`);
}
await rm(dir, { recursive: true, force: true });
