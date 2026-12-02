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
    /** ID sesi kolaborasi yang menyimpan isi dokumen bersamanya (D-039). */
    collabSession: z.uuid().optional(),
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

const refString = z
  .string()
  .refine((r) => isBranchName(r) || isCommitSha(r), 'Ref harus nama branch atau SHA commit');

export const CommitSchema = z
  .object({
    commit: z.string(),
    parents: z.array(z.string()),
    author: z.object({ name: z.string(), email: z.string() }),
    date: z.string(),
    subject: z.string(),
  })
  .openapi('Commit');

const changeStatus = z.enum(['added', 'modified', 'deleted', 'renamed', 'copied', 'type']);

export const HistoryQuery = z.object({
  ref: RefQuery.shape.ref,
  path: workspacePath.optional().openapi({ param: { name: 'path', in: 'query' } }),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  skip: z.coerce.number().int().min(0).default(0),
});

export const HistorySchema = z
  .object({
    ref: z.string(),
    commit: z.string(),
    entries: z.array(
      CommitSchema.extend({
        /** Path file pada commit itu (bila riwayat difilter per path). */
        path: z.string().nullable(),
        status: changeStatus.nullable(),
      }),
    ),
  })
  .openapi('History');

export const DiffQuery = z.object({
  from: refString.openapi({ param: { name: 'from', in: 'query' } }),
  to: refString.openapi({ param: { name: 'to', in: 'query' } }),
  path: workspacePath.optional().openapi({ param: { name: 'path', in: 'query' } }),
});

export const DiffSchema = z
  .object({
    from: z.string(),
    to: z.string(),
    files: z.array(
      z.object({ status: changeStatus, path: z.string(), oldPath: z.string().optional() }),
    ),
  })
  .openapi('Diff');

export const BlameQuery = z.object({
  ref: RefQuery.shape.ref,
  path: workspacePath.openapi({ param: { name: 'path', in: 'query' } }),
});

export const BlameSchema = z
  .object({
    ref: z.string(),
    commit: z.string(),
    path: z.string(),
    ranges: z.array(z.object({ start: z.number(), count: z.number(), commit: z.string() })),
    commits: z.array(CommitSchema),
  })
  .openapi('Blame');

export const RestoreBody = z
  .object({
    branch: BranchSchema,
    path: workspacePath,
    /** Commit (atau branch) sumber versi yang dipulihkan. */
    from: refString,
    /** Path file pada commit sumber, bila berbeda (file pernah di-rename). */
    sourcePath: workspacePath.optional(),
    /** SHA file saat ini yang dilihat klien; null bila file sudah tidak ada. */
    baseSha: sha.nullable(),
    message: commitMessage.optional(),
  })
  .openapi('Restore');

export const BranchInfoSchema = z
  .object({
    name: z.string(),
    commit: z.string(),
    updatedAt: z.string(),
    mergeBase: z.string().nullable(),
    ahead: z.number(),
    behind: z.number(),
  })
  .openapi('Branch');

export const BranchNameParam = z.object({
  id: z.uuid().openapi({ param: { name: 'id', in: 'path' } }),
  /** Nama branch; `/` di dalam nama dikirim sebagai `%2F`. */
  name: z
    .string()
    .refine(isBranchName, 'Nama branch tidak valid')
    .openapi({ param: { name: 'name', in: 'path' }, example: 'draf/bab-1' }),
});

export const CreateBranchBody = z
  .object({
    name: z.string().refine(isBranchName, 'Nama branch tidak valid'),
    from: refString.default('main'),
  })
  .openapi('CreateBranch');

export const DeleteBranchQuery = z.object({
  /** Head branch yang dilihat klien; tolak bila sudah bergeser. */
  expected: sha.openapi({ param: { name: 'expected', in: 'query' } }),
});

export const PublishBody = z
  .object({
    /** Head branch yang sudah ditinjau (lihat diff); tolak bila ada commit baru sejak itu. */
    expected: sha,
    message: commitMessage.optional(),
    deleteBranch: z.boolean().default(false),
  })
  .openapi('Publish');

export const AssetSchema = z
  .object({
    commit: z.string(),
    path: z.string(),
    sha: z.string().nullable(),
    size: z.number(),
    contentType: z.string(),
  })
  .openapi('Asset');

export const UPLOAD_MAX_FILES = 50;

export const UploadFilesForm = z
  .object({
    /** Satu field `files` diterima sebagai satu File; field berulang menjadi array. */
    files: z
      .preprocess(
        (v) => (Array.isArray(v) ? v : v === undefined ? [] : [v]),
        z.array(z.instanceof(File)).min(1).max(UPLOAD_MAX_FILES),
      )
      .openapi({
        type: 'array',
        items: { type: 'string', format: 'binary' },
        description: `Dokumen .md/.mdx atau gambar (png, jpg, gif, webp, avif); maks ${UPLOAD_MAX_FILES}`,
      }),
    /** Folder tujuan, mis. `docs/panduan`; kosong = root workspace. */
    dir: z.string().max(1024).default(''),
    branch: BranchSchema,
  })
  .openapi('UploadFiles');

export const UploadResultSchema = z
  .object({
    commit: z.string(),
    files: z.array(
      z.object({
        path: z.string(),
        sha: z.string().nullable(),
        size: z.number(),
        contentType: z.string(),
      }),
    ),
  })
  .openapi('UploadResult');
