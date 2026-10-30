import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { audit } from '../audit.ts';
import type { AppEnv, Services } from '../context.ts';
import { httpError } from '../http/errors.ts';
import { authorOf, clientIp, requireUser, requireWorkspace } from '../http/middleware.ts';
import { IMAGE_TYPES, assetFileName, imageTypeOfPath, sniffImage } from '../lib/assets.ts';
import { isCommitSha } from '../git/refs.ts';
import {
  AssetSchema,
  BranchSchema,
  FilePathParam,
  RefQuery,
  WorkspaceIdParam,
  conflictResponse,
  errorResponses,
} from './schemas.ts';
import { validationHook } from './validation.ts';

const tags = ['Assets'];

const UploadForm = z.object({
  file: z.instanceof(File).openapi({
    type: 'string',
    format: 'binary',
    description: 'Gambar (png, jpg, gif, webp, avif)',
  }),
  /** Folder tujuan di dalam workspace, mis. `docs/panduan/assets`. */
  dir: z.string().min(1).max(1024),
  branch: BranchSchema,
});

const ALLOWED = IMAGE_TYPES.map((t) => t.mime).join(', ');

export function assetRoutes(services: Services) {
  const { db, storage, env } = services;
  const app = new OpenAPIHono<AppEnv>({ defaultHook: validationHook });

  app.openapi(
    createRoute({
      method: 'post',
      path: '/workspaces/{id}/assets',
      tags,
      summary: 'Unggah gambar ke folder aset (satu unggahan = satu commit)',
      description:
        `Tipe diperiksa dari isi file (${ALLOWED}); SVG tidak diizinkan. Nama dibuat aman ` +
        'dan unik di folder tujuan (tidak pernah menimpa file).',
      middleware: [requireWorkspace(services, 'file:write')] as const,
      request: {
        params: WorkspaceIdParam,
        body: { content: { 'multipart/form-data': { schema: UploadForm } } },
      },
      responses: {
        201: {
          description: 'Tersimpan',
          content: { 'application/json': { schema: AssetSchema } },
        },
        ...errorResponses,
        ...conflictResponse,
        413: { description: 'Terlalu besar' },
        415: { description: 'Tipe file tidak didukung' },
      },
    }),
    async (c) => {
      const user = requireUser(c);
      const { workspaceId } = c.get('access');
      const form = c.req.valid('form');
      if (form.file.size > env.ASSET_MAX_BYTES) {
        throw httpError(413, 'file_too_large', { maxBytes: env.ASSET_MAX_BYTES });
      }
      const content = Buffer.from(await form.file.arrayBuffer());
      const type = sniffImage(content);
      if (!type) throw httpError(415, 'unsupported_type', { allowed: ALLOWED });

      const result = await storage.addAsset(workspaceId, {
        branch: form.branch,
        dir: form.dir,
        name: assetFileName(form.file.name, type),
        content,
        message: (path) => `docs: unggah ${path}`,
        author: authorOf(user),
      });
      await audit(db, {
        action: 'asset.upload',
        userId: user.id,
        workspaceId,
        target: result.path,
        metadata: { branch: form.branch, commit: result.commit, size: content.byteLength },
        ip: clientIp(c, env.TRUST_PROXY),
      });
      return c.json(
        {
          commit: result.commit,
          path: result.path,
          sha: result.sha,
          size: content.byteLength,
          contentType: type.mime,
        },
        201,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/workspaces/{id}/raw/{path{.+}}',
      tags,
      summary: 'Isi mentah sebuah gambar (untuk pratinjau di editor studio)',
      description: 'Hanya tipe gambar yang diizinkan, dan isi harus cocok dengan tipenya.',
      middleware: [requireWorkspace(services, 'file:read')] as const,
      request: { params: FilePathParam, query: RefQuery },
      responses: {
        200: {
          description: 'Gambar',
          content: Object.fromEntries(
            IMAGE_TYPES.map((t) => [t.mime, { schema: z.string().openapi({ format: 'binary' }) }]),
          ),
        },
        ...errorResponses,
        415: { description: 'Bukan gambar yang diizinkan' },
      },
    }),
    async (c) => {
      const { workspaceId } = c.get('access');
      const { path } = c.req.valid('param');
      const { ref } = c.req.valid('query');
      const file = await storage.readFile(workspaceId, ref, path);
      const type = imageTypeOfPath(file.path);
      if (!type || sniffImage(file.content)?.mime !== type.mime) {
        throw httpError(415, 'unsupported_type', { allowed: ALLOWED });
      }
      return c.body(new Uint8Array(file.content), 200, {
        'Content-Type': type.mime,
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        // Isi pada SHA commit tidak pernah berubah; pada branch bisa berubah kapan saja.
        'Cache-Control': isCommitSha(ref)
          ? 'private, max-age=31536000, immutable'
          : 'private, no-cache',
        ETag: `"${file.sha}"`,
      });
    },
  );

  return app;
}
