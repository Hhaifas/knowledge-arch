import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Services } from '../context.ts';
import { workspace, workspaceMember } from '../db/schema.ts';
import { StorageError } from '../git/errors.ts';
import type { Author } from '../git/types.ts';

export type WorkspaceRow = typeof workspace.$inferSelect;

export function slugify(name: string): string {
  const base = name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
  return base || 'workspace';
}

export function defaultWorkspaceFiles(name: string): Record<string, string> {
  return {
    'docs/intro.md': `---\ntitle: ${JSON.stringify(name)}\nslug: /\nsidebar_position: 1\n---\n\n# ${name}\n\nMulai menulis dokumentasi di sini.\n`,
  };
}

/**
 * Buat workspace: baris DB + member owner + repo Git dengan commit awal. Repo dibuat di
 * dalam transaksi DB, sehingga bila pembuatan repo gagal, baris DB ikut dibatalkan.
 */
export async function createWorkspace(
  { db, storage }: Pick<Services, 'db' | 'storage'>,
  input: {
    /** ID tetap (mis. untuk seed e2e); default UUID acak. */
    id?: string;
    name: string;
    slug?: string;
    owner: { id: string; author: Author };
    files?: Record<string, string | Buffer>;
    message?: string;
  },
): Promise<WorkspaceRow> {
  const id = input.id ?? randomUUID();
  const slug = input.slug ?? `${slugify(input.name)}-${id.slice(0, 6)}`;

  const [existing] = await db
    .select({ id: workspace.id })
    .from(workspace)
    .where(eq(workspace.slug, slug))
    .limit(1);
  if (existing) throw new StorageError('workspace_exists', `Slug sudah dipakai: ${slug}`);

  const row = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(workspace)
      .values({ id, name: input.name, slug, createdBy: input.owner.id })
      .returning();
    await tx
      .insert(workspaceMember)
      .values({ workspaceId: id, userId: input.owner.id, role: 'owner' });
    await storage.create(id, {
      author: input.owner.author,
      files: input.files ?? defaultWorkspaceFiles(input.name),
      ...(input.message && { message: input.message }),
    });
    return created;
  });
  if (!row) throw new Error('Insert workspace tidak mengembalikan baris');
  return row;
}

export async function findWorkspaceBySlug(
  { db }: Pick<Services, 'db'>,
  slug: string,
): Promise<WorkspaceRow | null> {
  const [row] = await db.select().from(workspace).where(eq(workspace.slug, slug)).limit(1);
  return row ?? null;
}
