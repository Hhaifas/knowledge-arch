import { isIP } from 'node:net';
import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { eq } from 'drizzle-orm';
import { audit } from '../audit.ts';
import type { AppEnv, Services } from '../context.ts';
import { workspaceRemote } from '../db/schema.ts';
import { isBranchName } from '../git/refs.ts';
import type { RemoteTarget } from '../git/types.ts';
import { DEFAULT_BRANCH } from '../git/storage.ts';
import { httpError } from '../http/errors.ts';
import {
  authorOf,
  clientIp,
  requireSession,
  requireUser,
  requireWorkspace,
} from '../http/middleware.ts';
import { secretBox } from '../lib/secret-box.ts';
import { WorkspaceIdParam, conflictResponse, errorResponses } from './schemas.ts';
import { validationHook } from './validation.ts';

const tags = ['Remote'];

/** Host yang jelas internal (cegah SSRF ke jaringan lokal lewat fetch/push). */
function isInternalHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
  if (isIP(host) === 4) {
    const [a = 0, b = 0] = host.split('.').map(Number);
    return (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  if (isIP(host) === 6) return host === '::1' || /^f[cd]/.test(host) || host.startsWith('fe80');
  return false;
}

/** URL remote: HTTPS saja, tanpa kredensial di URL (pakai field token), host bukan internal. */
export function validateRemoteUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw httpError(400, 'invalid_remote_url', { message: 'URL tidak valid' });
  }
  if (url.protocol !== 'https:') {
    throw httpError(400, 'invalid_remote_url', { message: 'Hanya URL https://' });
  }
  if (url.username || url.password) {
    throw httpError(400, 'invalid_remote_url', { message: 'Jangan taruh kredensial di URL' });
  }
  if (url.search || url.hash || isInternalHost(url.hostname)) {
    throw httpError(400, 'invalid_remote_url', { message: 'Host atau URL tidak diizinkan' });
  }
  return url.toString();
}

const RemoteSchema = z
  .object({
    configured: z.boolean(),
    url: z.string().nullable(),
    branch: z.string(),
    hasToken: z.boolean(),
    lastPullAt: z.string().nullable(),
    lastPushAt: z.string().nullable(),
  })
  .openapi('Remote');

const PutRemoteBody = z
  .object({
    url: z.string().max(500),
    branch: z.string().refine(isBranchName, 'Nama branch tidak valid').default(DEFAULT_BRANCH),
    /** Token akses (mis. GitHub PAT). Tidak dikirim = pertahankan; null = hapus. */
    token: z.string().min(1).max(500).nullable().optional(),
  })
  .openapi('PutRemote');

const BranchBody = z
  .object({ branch: z.string().refine(isBranchName, 'Nama branch tidak valid').optional() })
  .openapi('RemoteBranch');

/**
 * Sinkronisasi remote Git opsional (D-042): satu remote HTTPS per workspace, push tanpa force,
 * pull = fast-forward atau commit merge. Konfigurasi oleh Admin; push/pull oleh Editor.
 */
export function remoteRoutes(services: Services, options: { allowFileRemotes?: boolean } = {}) {
  const { db, storage, env, builds } = services;
  const box = secretBox(env.BETTER_AUTH_SECRET, 'remote-token');
  const app = new OpenAPIHono<AppEnv>({ defaultHook: validationHook });

  async function load(workspaceId: string) {
    const [row] = await db
      .select()
      .from(workspaceRemote)
      .where(eq(workspaceRemote.workspaceId, workspaceId))
      .limit(1);
    return row ?? null;
  }

  async function target(workspaceId: string): Promise<{ remote: RemoteTarget; branch: string }> {
    const row = await load(workspaceId);
    if (!row) throw httpError(404, 'remote_not_configured');
    const token = row.tokenEncrypted ? box.open(row.tokenEncrypted) : null;
    if (row.tokenEncrypted && token === null) throw httpError(409, 'remote_token_unreadable');
    return {
      remote: { url: row.url, token, allowFile: options.allowFileRemotes === true },
      branch: row.branch,
    };
  }

  const serialize = (row: typeof workspaceRemote.$inferSelect | null) => ({
    configured: row !== null,
    url: row?.url ?? null,
    branch: row?.branch ?? DEFAULT_BRANCH,
    hasToken: Boolean(row?.tokenEncrypted),
    lastPullAt: row?.lastPullAt?.toISOString() ?? null,
    lastPushAt: row?.lastPushAt?.toISOString() ?? null,
  });

  app.openapi(
    createRoute({
      method: 'get',
      path: '/workspaces/{id}/remote',
      tags,
      summary: 'Konfigurasi remote Git (token tidak pernah dikembalikan)',
      middleware: [requireWorkspace(services, 'workspace:read')] as const,
      request: { params: WorkspaceIdParam },
      responses: {
        200: { description: 'Remote', content: { 'application/json': { schema: RemoteSchema } } },
        ...errorResponses,
      },
    }),
    async (c) => c.json(serialize(await load(c.get('access').workspaceId)), 200),
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/workspaces/{id}/remote',
      tags,
      summary: 'Atur remote Git (HTTPS) dan token aksesnya',
      middleware: [requireWorkspace(services, 'workspace:update')] as const,
      request: {
        params: WorkspaceIdParam,
        body: { content: { 'application/json': { schema: PutRemoteBody } } },
      },
      responses: {
        200: {
          description: 'Tersimpan',
          content: { 'application/json': { schema: RemoteSchema } },
        },
        ...errorResponses,
      },
    }),
    async (c) => {
      const user = requireSession(c);
      const { workspaceId } = c.get('access');
      const body = c.req.valid('json');
      const url =
        options.allowFileRemotes && body.url.startsWith('file:')
          ? body.url
          : validateRemoteUrl(body.url);
      const token =
        body.token === undefined
          ? ((await load(workspaceId))?.tokenEncrypted ?? null)
          : body.token === null
            ? null
            : box.seal(body.token);
      const values = {
        workspaceId,
        url,
        branch: body.branch,
        tokenEncrypted: token,
        updatedBy: user.id,
        updatedAt: new Date(),
      };
      await db
        .insert(workspaceRemote)
        .values(values)
        .onConflictDoUpdate({ target: workspaceRemote.workspaceId, set: values });
      await audit(db, {
        action: 'remote.update',
        userId: user.id,
        workspaceId,
        target: url,
        metadata: {
          branch: body.branch,
          token: body.token === undefined ? 'kept' : body.token ? 'set' : 'removed',
        },
        ip: clientIp(c, env.TRUST_PROXY),
      });
      return c.json(serialize(await load(workspaceId)), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/workspaces/{id}/remote',
      tags,
      summary: 'Hapus konfigurasi remote (repo lokal tidak berubah)',
      middleware: [requireWorkspace(services, 'workspace:update')] as const,
      request: { params: WorkspaceIdParam },
      responses: {
        200: { description: 'Dihapus', content: { 'application/json': { schema: RemoteSchema } } },
        ...errorResponses,
      },
    }),
    async (c) => {
      const user = requireSession(c);
      const { workspaceId } = c.get('access');
      await db.delete(workspaceRemote).where(eq(workspaceRemote.workspaceId, workspaceId));
      await audit(db, {
        action: 'remote.delete',
        userId: user.id,
        workspaceId,
        ip: clientIp(c, env.TRUST_PROXY),
      });
      return c.json(serialize(null), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/workspaces/{id}/remote/status',
      tags,
      summary: 'Fetch remote lalu hitung ahead/behind (tidak mengubah branch lokal)',
      middleware: [requireWorkspace(services, 'file:write')] as const,
      request: {
        params: WorkspaceIdParam,
        body: { content: { 'application/json': { schema: BranchBody } }, required: false },
      },
      responses: {
        200: {
          description: 'Status',
          content: {
            'application/json': {
              schema: z.object({
                branch: z.string(),
                local: z.string(),
                remote: z.string().nullable(),
                ahead: z.number(),
                behind: z.number(),
              }),
            },
          },
        },
        ...errorResponses,
      },
    }),
    async (c) => {
      const { workspaceId } = c.get('access');
      const config = await target(workspaceId);
      const branch =
        ((await c.req.json().catch(() => ({}))) as { branch?: string }).branch ?? config.branch;
      if (!isBranchName(branch)) throw httpError(400, 'validation_error', { field: 'branch' });
      const status = await storage.remoteStatus(workspaceId, config.remote, branch);
      return c.json({ branch, ...status }, 200);
    },
  );

  for (const action of ['pull', 'push'] as const) {
    app.openapi(
      createRoute({
        method: 'post',
        path: `/workspaces/{id}/remote/${action}`,
        tags,
        summary:
          action === 'pull'
            ? 'Tarik remote ke branch lokal (fast-forward atau merge; konflik → 409)'
            : 'Dorong branch lokal ke remote (tanpa force; ditolak → 409)',
        middleware: [requireWorkspace(services, 'file:write')] as const,
        request: {
          params: WorkspaceIdParam,
          body: { content: { 'application/json': { schema: BranchBody } }, required: false },
        },
        responses: {
          200: {
            description: 'Berhasil',
            content: {
              'application/json': {
                schema: z.object({ branch: z.string(), commit: z.string(), status: z.string() }),
              },
            },
          },
          ...errorResponses,
          ...conflictResponse,
        },
      }),
      async (c) => {
        const user = requireUser(c);
        const { workspaceId } = c.get('access');
        const config = await target(workspaceId);
        const body = (await c.req.json().catch(() => ({}))) as { branch?: string };
        const branch = body.branch ?? config.branch;
        if (!isBranchName(branch)) throw httpError(400, 'validation_error', { field: 'branch' });
        let result: { commit: string; status: string };
        if (action === 'pull') {
          result = await storage.pullRemote(workspaceId, {
            remote: config.remote,
            branch,
            author: authorOf(user),
          });
          // Reader produksi hanya membangun main (D-035).
          if (branch === DEFAULT_BRANCH && result.status !== 'up_to_date')
            builds.request(workspaceId);
        } else {
          result = {
            ...(await storage.pushRemote(workspaceId, { remote: config.remote, branch })),
            status: 'pushed',
          };
        }
        await db
          .update(workspaceRemote)
          .set(action === 'pull' ? { lastPullAt: new Date() } : { lastPushAt: new Date() })
          .where(eq(workspaceRemote.workspaceId, workspaceId));
        await audit(db, {
          action: action === 'pull' ? 'remote.pull' : 'remote.push',
          userId: user.id,
          workspaceId,
          target: branch,
          metadata: { commit: result.commit, status: result.status },
          ip: clientIp(c, env.TRUST_PROXY),
        });
        return c.json({ branch, ...result }, 200);
      },
    );
  }

  return app;
}
