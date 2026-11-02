import { Readable } from 'node:stream';
import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { eq } from 'drizzle-orm';
import { audit } from '../audit.ts';
import type { AppEnv, Services } from '../context.ts';
import { workspace } from '../db/schema.ts';
import { httpError } from '../http/errors.ts';
import { authorOf, clientIp, requireUser, requireWorkspace } from '../http/middleware.ts';
import { createWorkspace } from '../workspaces/service.ts';
import {
  ImportError,
  filesFromGithub,
  filesFromZip,
  type Cloner,
  type ImportedFiles,
} from '../workspaces/import.ts';
import {
  RefQuery,
  WorkspaceIdParam,
  WorkspaceSchema,
  conflictResponse,
  errorResponses,
} from './schemas.ts';
import { validationHook } from './validation.ts';

const tags = ['Import/Export'];

const ImportForm = z
  .object({
    name: z.string().trim().min(1).max(100),
    source: z.enum(['zip', 'github']),
    file: z
      .instanceof(File)
      .optional()
      .openapi({ type: 'string', format: 'binary', description: 'ZIP (source=zip)' }),
    url: z.string().max(300).optional().openapi({ description: 'https://github.com/pemilik/repo' }),
    ref: z.string().max(200).optional().openapi({ description: 'Branch/tag GitHub (opsional)' }),
    subdir: z
      .string()
      .max(300)
      .optional()
      .openapi({ description: 'Hanya impor subfolder ini, mis. `website`' }),
  })
  .openapi('ImportWorkspace');

const ImportResultSchema = z
  .object({
    workspace: WorkspaceSchema,
    fileCount: z.number(),
    movedIntoDocs: z.boolean(),
    skipped: z.array(z.object({ path: z.string(), reason: z.string() })),
  })
  .openapi('ImportResult');

const IMPORT_STATUS: Record<ImportError['code'], 400 | 413 | 422> = {
  invalid_zip: 400,
  invalid_url: 400,
  invalid_ref: 400,
  empty: 422,
  subdir_not_found: 422,
  clone_failed: 422,
  too_large: 413,
  too_many_files: 413,
};

/** Import (ZIP atau repo GitHub publik → workspace baru) dan export ZIP (SPEC 5.4 no. 13). */
export function transferRoutes(services: Services, options: { clone?: Cloner } = {}) {
  const { db, storage, env } = services;
  const app = new OpenAPIHono<AppEnv>({ defaultHook: validationHook });

  app.openapi(
    createRoute({
      method: 'get',
      path: '/workspaces/{id}/export',
      tags,
      summary: 'Unduh isi workspace pada sebuah ref sebagai ZIP',
      middleware: [requireWorkspace(services, 'file:read')] as const,
      request: { params: WorkspaceIdParam, query: RefQuery },
      responses: {
        200: {
          description: 'Arsip ZIP',
          content: { 'application/zip': { schema: z.string().openapi({ format: 'binary' }) } },
        },
        ...errorResponses,
      },
    }),
    async (c) => {
      const { workspaceId } = c.get('access');
      const { ref } = c.req.valid('query');
      const [row] = await db
        .select({ slug: workspace.slug })
        .from(workspace)
        .where(eq(workspace.id, workspaceId))
        .limit(1);
      const { commit, stream } = await storage.exportZip(workspaceId, ref);
      const label = ref.replace(/[^A-Za-z0-9._-]+/g, '-');
      return c.body(Readable.toWeb(Readable.from(stream)) as ReadableStream, 200, {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${row?.slug ?? 'workspace'}-${label}.zip"`,
        'X-Commit': commit,
      });
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/workspaces/import',
      tags,
      summary: 'Buat workspace baru dari ZIP atau repo GitHub publik (snapshot tanpa riwayat)',
      description:
        'File diperiksa dengan path-safety yang sama dengan API. Bila sumber tidak punya folder ' +
        '`docs/`, semua file dipindah ke bawah `docs/` (konvensi Docusaurus).',
      request: { body: { content: { 'multipart/form-data': { schema: ImportForm } } } },
      responses: {
        201: {
          description: 'Workspace dibuat',
          content: { 'application/json': { schema: ImportResultSchema } },
        },
        ...errorResponses,
        ...conflictResponse,
        413: { description: 'Terlalu besar' },
        422: { description: 'Sumber tidak bisa diimpor' },
      },
    }),
    async (c) => {
      const user = requireUser(c);
      const form = c.req.valid('form');
      let imported: ImportedFiles;
      let source: string;
      try {
        if (form.source === 'zip') {
          if (!form.file) throw httpError(400, 'validation_error', { field: 'file' });
          imported = filesFromZip(new Uint8Array(await form.file.arrayBuffer()), {
            subdir: form.subdir,
          });
          source = `zip:${form.file.name}`;
        } else {
          if (!form.url) throw httpError(400, 'validation_error', { field: 'url' });
          const result = await filesFromGithub(form.url, {
            ref: form.ref || undefined,
            subdir: form.subdir,
            ...(options.clone && { clone: options.clone }),
          });
          imported = result;
          source = `github:${result.source}${form.ref ? `@${form.ref}` : ''}`;
        }
      } catch (error) {
        if (error instanceof ImportError) {
          throw httpError(IMPORT_STATUS[error.code], error.code, { message: error.message });
        }
        throw error;
      }
      const row = await createWorkspace(services, {
        name: form.name,
        owner: { id: user.id, author: authorOf(user) },
        files: imported.files,
        message: `chore: impor workspace dari ${source}`,
      });
      await audit(db, {
        action: 'workspace.create',
        userId: user.id,
        workspaceId: row.id,
        target: row.slug,
        metadata: { source, files: Object.keys(imported.files).length },
        ip: clientIp(c, env.TRUST_PROXY),
      });
      return c.json(
        {
          workspace: {
            id: row.id,
            name: row.name,
            slug: row.slug,
            role: 'owner' as const,
            createdAt: row.createdAt.toISOString(),
            updatedAt: row.updatedAt.toISOString(),
          },
          fileCount: Object.keys(imported.files).length,
          movedIntoDocs: imported.movedIntoDocs,
          skipped: imported.skipped.slice(0, 200),
        },
        201,
      );
    },
  );

  return app;
}
