import { OpenAPIHono, createRoute } from '@hono/zod-openapi';
import { audit } from '../audit.ts';
import type { AppEnv, Services } from '../context.ts';
import { httpError } from '../http/errors.ts';
import { authorOf, clientIp, requireUser, requireWorkspace } from '../http/middleware.ts';
import { UploadError, classifyUpload, type ClassifiedUpload } from '../lib/uploads.ts';
import {
  DeleteFileQuery,
  FilePathParam,
  FileSchema,
  MAX_FILE_BYTES,
  MoveCopyBody,
  PutFileBody,
  RefQuery,
  UploadFilesForm,
  UploadResultSchema,
  WorkspaceIdParam,
  WriteResultSchema,
  conflictResponse,
  errorResponses,
} from './schemas.ts';
import { validationHook } from './validation.ts';

const tags = ['Files'];
// `{path{.+}}` → Hono `:path{.+}`: path boleh berisi '/'. Di dokumen OpenAPI ditulis `{path}`.
export const FILE_ROUTE = '/workspaces/{id}/files/{path{.+}}';

const utf8 = new TextDecoder('utf-8', { fatal: true });

function encodeContent(content: Buffer): { encoding: 'utf-8' | 'base64'; content: string } {
  try {
    return { encoding: 'utf-8', content: utf8.decode(content) };
  } catch {
    return { encoding: 'base64', content: content.toString('base64') };
  }
}

const writeResponses = {
  200: { description: 'Tersimpan', content: { 'application/json': { schema: WriteResultSchema } } },
  ...errorResponses,
  ...conflictResponse,
} as const;

export function fileRoutes(services: Services) {
  const { db, storage, env } = services;
  const app = new OpenAPIHono<AppEnv>({ defaultHook: validationHook });

  app.openapi(
    createRoute({
      method: 'get',
      path: FILE_ROUTE,
      tags,
      summary: 'Baca file pada sebuah ref',
      middleware: [requireWorkspace(services, 'file:read')] as const,
      request: { params: FilePathParam, query: RefQuery },
      responses: {
        200: { description: 'Isi file', content: { 'application/json': { schema: FileSchema } } },
        ...errorResponses,
      },
    }),
    async (c) => {
      const { workspaceId } = c.get('access');
      const { path } = c.req.valid('param');
      const { ref } = c.req.valid('query');
      const file = await storage.readFile(workspaceId, ref, path);
      return c.json(
        {
          path: file.path,
          ref,
          commit: file.commit,
          sha: file.sha,
          ...encodeContent(file.content),
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: FILE_ROUTE,
      tags,
      summary: 'Buat atau perbarui file (satu simpan = satu commit)',
      description:
        'Kirim `baseSha` = SHA yang terakhir dibaca (atau null untuk file baru). ' +
        'Bila file sudah berubah sejak itu, respons 409 berisi `currentSha`.',
      middleware: [requireWorkspace(services, 'file:write')] as const,
      request: {
        params: FilePathParam,
        body: { content: { 'application/json': { schema: PutFileBody } } },
      },
      responses: writeResponses,
    }),
    async (c) => {
      const user = requireUser(c);
      const { workspaceId } = c.get('access');
      const { path } = c.req.valid('param');
      const body = c.req.valid('json');
      const content =
        body.encoding === 'base64'
          ? Buffer.from(body.content, 'base64')
          : Buffer.from(body.content);
      if (content.byteLength > MAX_FILE_BYTES) {
        throw httpError(413, 'file_too_large', { maxBytes: MAX_FILE_BYTES });
      }
      const result = await storage.writeFile(workspaceId, {
        branch: body.branch,
        path,
        content,
        baseSha: body.baseSha,
        message: body.message ?? `docs: ${body.baseSha ? 'perbarui' : 'tambah'} ${path}`,
        author: authorOf(user),
        ...(body.collabSession && { tag: body.collabSession }),
      });
      if (result.changed) {
        await audit(db, {
          action: 'file.write',
          userId: user.id,
          workspaceId,
          target: result.path,
          metadata: { branch: body.branch, commit: result.commit },
          ip: clientIp(c, env.TRUST_PROXY),
        });
      }
      const { commit, changed, sha } = result;
      return c.json({ commit, changed, path: result.path, sha }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: FILE_ROUTE,
      tags,
      summary: 'Hapus file (wajib baseSha)',
      middleware: [requireWorkspace(services, 'file:write')] as const,
      request: { params: FilePathParam, query: DeleteFileQuery },
      responses: writeResponses,
    }),
    async (c) => {
      const user = requireUser(c);
      const { workspaceId } = c.get('access');
      const { path } = c.req.valid('param');
      const query = c.req.valid('query');
      const result = await storage.deleteFile(workspaceId, {
        branch: query.branch,
        path,
        baseSha: query.baseSha,
        message: query.message ?? `docs: hapus ${path}`,
        author: authorOf(user),
      });
      await audit(db, {
        action: 'file.delete',
        userId: user.id,
        workspaceId,
        target: result.path,
        metadata: { branch: query.branch, commit: result.commit },
        ip: clientIp(c, env.TRUST_PROXY),
      });
      return c.json(
        { commit: result.commit, changed: result.changed, path: result.path, sha: null },
        200,
      );
    },
  );

  for (const mode of ['move', 'copy'] as const) {
    app.openapi(
      createRoute({
        method: 'post',
        path: `/workspaces/{id}/files:${mode}`,
        tags,
        summary: mode === 'move' ? 'Pindah/rename file atau folder' : 'Salin file atau folder',
        middleware: [requireWorkspace(services, 'file:write')] as const,
        request: {
          params: WorkspaceIdParam,
          body: { content: { 'application/json': { schema: MoveCopyBody } } },
        },
        responses: writeResponses,
      }),
      async (c) => {
        const user = requireUser(c);
        const { workspaceId } = c.get('access');
        const body = c.req.valid('json');
        const verb = mode === 'move' ? 'pindah' : 'salin';
        const result = await storage.moveOrCopy(workspaceId, {
          mode,
          branch: body.branch,
          from: body.from,
          to: body.to,
          ...(body.baseSha !== undefined && { baseSha: body.baseSha }),
          message: body.message ?? `docs: ${verb} ${body.from} → ${body.to}`,
          author: authorOf(user),
        });
        await audit(db, {
          action: mode === 'move' ? 'file.move' : 'file.copy',
          userId: user.id,
          workspaceId,
          target: result.path,
          metadata: { from: body.from, branch: body.branch, commit: result.commit },
          ip: clientIp(c, env.TRUST_PROXY),
        });
        const { commit, changed, sha } = result;
        return c.json({ commit, changed, path: result.path, sha }, 200);
      },
    );
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/workspaces/{id}/files:upload',
      tags,
      summary: 'Unggah beberapa file ke sebuah folder (semua dalam satu commit)',
      description:
        'Dokumen `.md`/`.mdx` disimpan apa adanya dengan nama aslinya (UTF-8 wajib); gambar ' +
        'diperiksa dari isinya. Bila ada file yang sudah ada di tujuan, seluruh unggahan ' +
        'ditolak (409 `files_exist` berisi `paths`); file yang ada tidak pernah ditimpa.',
      middleware: [requireWorkspace(services, 'file:write')] as const,
      request: {
        params: WorkspaceIdParam,
        body: { content: { 'multipart/form-data': { schema: UploadFilesForm } } },
      },
      responses: {
        201: {
          description: 'Tersimpan',
          content: { 'application/json': { schema: UploadResultSchema } },
        },
        ...errorResponses,
        ...conflictResponse,
        413: { description: 'Terlalu besar' },
        415: { description: 'Tipe file tidak didukung atau bukan UTF-8' },
      },
    }),
    async (c) => {
      const user = requireUser(c);
      const { workspaceId } = c.get('access');
      const form = c.req.valid('form');
      const total = form.files.reduce((sum, f) => sum + f.size, 0);
      if (total > env.IMPORT_MAX_BYTES) {
        throw httpError(413, 'payload_too_large', { maxBytes: env.IMPORT_MAX_BYTES });
      }
      const limits = { documentMaxBytes: MAX_FILE_BYTES, imageMaxBytes: env.ASSET_MAX_BYTES };
      const files: (ClassifiedUpload & { content: Buffer })[] = [];
      for (const file of form.files) {
        const content = Buffer.from(await file.arrayBuffer());
        try {
          files.push({ ...classifyUpload(file.name, content, limits), content });
        } catch (error) {
          if (!(error instanceof UploadError)) throw error;
          const status = error.code === 'file_too_large' ? 413 : 415;
          throw httpError(status, error.code, {
            file: error.fileName,
            ...(error.maxBytes !== undefined && { maxBytes: error.maxBytes }),
          });
        }
      }

      const dir = form.dir.replace(/\/+$/, '');
      const where = dir || 'root';
      const result = await storage.addFiles(workspaceId, {
        branch: form.branch,
        dir,
        files,
        message:
          files.length === 1
            ? `docs: unggah ${dir ? `${dir}/` : ''}${files[0]?.name ?? ''}`
            : `docs: unggah ${files.length} file ke ${where}`,
        author: authorOf(user),
      });
      const uploaded = result.files.map((f, i) => ({
        ...f,
        size: files[i]?.content.byteLength ?? 0,
        contentType: files[i]?.contentType ?? 'application/octet-stream',
      }));
      await audit(db, {
        action: 'file.upload',
        userId: user.id,
        workspaceId,
        target: dir || null,
        metadata: {
          branch: form.branch,
          commit: result.commit,
          files: uploaded.map((f) => f.path),
          size: total,
        },
        ip: clientIp(c, env.TRUST_PROXY),
      });
      return c.json({ commit: result.commit, files: uploaded }, 201);
    },
  );

  return app;
}
