import { z } from '@hono/zod-openapi';
import { isBranchName, isCommitSha } from '../git/refs.ts';

export const ErrorSchema = z.object({ error: z.string() }).catchall(z.unknown()).openapi('Error');

export const errorResponses = {
  400: {
    description: 'Input tidak valid',
    content: { 'application/json': { schema: ErrorSchema } },
  },
  401: { description: 'Belum login', content: { 'application/json': { schema: ErrorSchema } } },
  403: {
    description: 'Peran tidak cukup',
    content: { 'application/json': { schema: ErrorSchema } },
  },
  404: { description: 'Tidak ditemukan', content: { 'application/json': { schema: ErrorSchema } } },
} as const;

export const conflictResponse = {
  409: {
    description: 'Konflik: isi berubah sejak dibaca (baseSha usang) atau path sudah dipakai',
    content: { 'application/json': { schema: ErrorSchema } },
  },
} as const;

export const WorkspaceIdParam = z.object({
  id: z.uuid().openapi({ param: { name: 'id', in: 'path' } }),
});

const sha = z.string().regex(/^[0-9a-f]{40}([0-9a-f]{24})?$/, 'SHA tidak valid');

export const BranchSchema = z
  .string()
  .refine(isBranchName, 'Nama branch tidak valid')
  .default('main')
  .openapi({ example: 'main' });

export const RefQuery = z.object({
  ref: z
    .string()
    .refine((r) => isBranchName(r) || isCommitSha(r), 'Ref harus nama branch atau SHA commit')
    .default('main')
    .openapi({ param: { name: 'ref', in: 'query' }, example: 'main' }),
});

/** Path file di dalam workspace; keamanan dicek lagi oleh normalizeWorkspacePath. */
const workspacePath = z.string().min(1).max(1024);

const commitMessage = z
  .string()
  .trim()
  .min(1)
  .max(1000)
  .refine((m) => !m.includes('\0'), 'Pesan commit tidak boleh berisi karakter NUL');

export const RoleSchema = z.enum(['owner', 'admin', 'editor', 'viewer']).openapi('Role');

export const WorkspaceSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    slug: z.string(),
    role: RoleSchema,
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .openapi('Workspace');

export const CreateWorkspaceBody = z
  .object({
    name: z.string().trim().min(1).max(100),
    slug: z
      .string()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug: huruf kecil, angka, dan tanda hubung')
      .max(60)
      .optional(),
  })
  .openapi('CreateWorkspace');

export const UpdateWorkspaceBody = z
  .object({ name: z.string().trim().min(1).max(100) })
  .openapi('UpdateWorkspace');

export const TreeSchema = z
  .object({
    ref: z.string(),
    commit: z.string(),
    entries: z.array(
      z.object({
        path: z.string(),
        type: z.enum(['file', 'dir']),
        sha: z.string(),
        size: z.number().nullable(),
      }),
    ),
  })
  .openapi('Tree');

export const FilePathParam = z.object({
  id: z.uuid().openapi({ param: { name: 'id', in: 'path' } }),
  path: workspacePath.openapi({
    param: { name: 'path', in: 'path' },
    example: 'docs/intro.md',
  }),
});

export const FileSchema = z
  .object({
    path: z.string(),
    ref: z.string(),
    commit: z.string(),
    /** SHA blob; kirim kembali sebagai `baseSha` saat menyimpan. */
    sha: z.string(),
    encoding: z.enum(['utf-8', 'base64']),
    content: z.string(),
  })
  .openapi('File');

export const MAX_FILE_BYTES = 2 * 1024 * 1024;

export const PutFileBody = z
  .object({
    branch: BranchSchema,
    content: z.string().max(Math.ceil((MAX_FILE_BYTES * 4) / 3) + 4),
    encoding: z.enum(['utf-8', 'base64']).default('utf-8'),
    /** SHA blob yang terakhir dibaca; null untuk membuat file baru. */
    baseSha: sha.nullable(),
    message: commitMessage.optional(),
  })
  .openapi('PutFile');

export const DeleteFileQuery = z.object({
  branch: BranchSchema,
  baseSha: sha.openapi({ param: { name: 'baseSha', in: 'query' } }),
  message: commitMessage.optional(),
});

export const MoveCopyBody = z
  .object({
    branch: BranchSchema,
    from: workspacePath,
    to: workspacePath,
    /** Opsional untuk file: tolak bila isi sumber berubah sejak dibaca. */
    baseSha: sha.nullable().optional(),
    message: commitMessage.optional(),
  })
  .openapi('MoveCopy');

export const WriteResultSchema = z
  .object({
    commit: z.string(),
    changed: z.boolean(),
    path: z.string(),
    sha: z.string().nullable(),
  })
  .openapi('WriteResult');
