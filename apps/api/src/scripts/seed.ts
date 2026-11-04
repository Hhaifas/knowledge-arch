/**
 * Seed workspace contoh: salin examples/sample-workspace ke data/workspaces/<id>/ sebagai
 * commit awal, milik user demo. Idempoten: bila workspace `contoh` sudah ada, hanya
 * menampilkan lokasinya. Jalankan: `pnpm seed`.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import { createAuth } from '../auth/auth.ts';
import { openDatabase } from '../db/client.ts';
import { user } from '../db/schema.ts';
import { loadEnv } from '../env.ts';
import { withTimeout } from '../lib/timeout.ts';
import { WorkspaceStorage } from '../git/storage.ts';
import { audit } from '../audit.ts';
import { createWorkspace, findWorkspaceBySlug } from '../workspaces/service.ts';

const SLUG = 'contoh';
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const sampleDir = path.join(repoRoot, 'examples', 'sample-workspace');

async function collectFiles(dir: string, base = dir): Promise<Record<string, Buffer>> {
  const files: Record<string, Buffer> = {};
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) Object.assign(files, await collectFiles(full, base));
    else files[path.relative(base, full).split(path.sep).join('/')] = await readFile(full);
  }
  return files;
}

const env = loadEnv();
const email = process.env.SEED_EMAIL ?? 'demo@knowledge-arch.local';
const password = process.env.SEED_PASSWORD ?? 'demo-password-123';
// ID tetap dipakai e2e agar path worktree (WORKSPACE_PATH reader) diketahui sebelumnya.
const fixedId = process.env.SEED_WORKSPACE_ID;
if (fixedId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(fixedId)) {
  throw new Error('SEED_WORKSPACE_ID harus UUID huruf kecil');
}
console.log(`[seed] DATA_DIR=${env.DATA_DIR}`);
const { db, close } = await withTimeout(
  openDatabase(env.DATABASE_URL, { onStep: (message) => console.log(`[seed] db: ${message}`) }),
  env.DB_INIT_TIMEOUT_MS,
  'Inisialisasi database macet (seed). Pastikan API tidak sedang memakai folder PGlite yang sama',
);
const storage = new WorkspaceStorage(env.DATA_DIR);

try {
  let [owner] = await db.select().from(user).where(eq(user.email, email)).limit(1);
  if (!owner) {
    const auth = createAuth(db, env);
    const result = await auth.api.signUpEmail({ body: { email, password, name: 'Demo' } });
    [owner] = await db.select().from(user).where(eq(user.id, result.user.id)).limit(1);
    console.log(`User demo dibuat: ${email} / ${password}`);
  }
  if (!owner) throw new Error('User demo tidak ditemukan setelah dibuat');

  let ws = await findWorkspaceBySlug({ db }, SLUG);
  if (ws) {
    console.log(`Workspace "${SLUG}" sudah ada, tidak diubah.`);
  } else {
    const files = await collectFiles(sampleDir);
    ws = await createWorkspace(
      { db, storage },
      {
        ...(fixedId && { id: fixedId }),
        name: 'Contoh',
        slug: SLUG,
        owner: { id: owner.id, author: { name: owner.name, email: owner.email } },
        files,
        message: 'docs: seed workspace contoh',
      },
    );
    await audit(db, {
      action: 'workspace.create',
      userId: owner.id,
      workspaceId: ws.id,
      target: SLUG,
    });
    console.log(`Workspace "${SLUG}" dibuat dengan ${Object.keys(files).length} file.`);
  }

  const { worktree } = storage.paths(ws.id);
  console.log(`\nID workspace : ${ws.id}`);
  console.log(`Login        : ${email}`);
  console.log(`Reader dev   : WORKSPACE_PATH="${worktree}" pnpm dev:reader`);
} finally {
  await close();
}
