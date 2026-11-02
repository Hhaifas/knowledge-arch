import { randomBytes } from 'node:crypto';
import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import {
  SITE_CONFIG_FILE,
  SiteConfigSchema,
  parseSiteConfig,
  serializeSiteConfig,
} from '@knowledge-arch/mdx-kit/site-config';
import { and, desc, eq } from 'drizzle-orm';
import { audit } from '../audit.ts';
import { TOKEN_PREFIX, hashToken, roleRank } from '../auth/tokens.ts';
import type { AppEnv, Services } from '../context.ts';
import { apiToken } from '../db/schema.ts';
import { StorageError } from '../git/errors.ts';
import { httpError } from '../http/errors.ts';
import {
  authorOf,
  clientIp,
  requireSession,
  requireUser,
  requireWorkspace,
} from '../http/middleware.ts';
import {
  BranchSchema,
  RefQuery,
  WorkspaceIdParam,
  conflictResponse,
  errorResponses,
} from './schemas.ts';
import { validationHook } from './validation.ts';

const sha = z.string().regex(/^[0-9a-f]{40}([0-9a-f]{24})?$/, 'SHA tidak valid');

const SiteConfigResponse = z
  .object({
    /** Konfigurasi tervalidasi; null bila berkas tidak ada atau tidak valid. */
    config: z.record(z.string(), z.unknown()).nullable(),
    sha: z.string().nullable(),
    error: z.string().nullable(),
  })
  .openapi('SiteConfigFile');

const PutSiteConfigBody = z
  .object({
    branch: BranchSchema,
    config: z.unknown(),
    baseSha: sha.nullable(),
  })
  .openapi('PutSiteConfig');

const TokenSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    role: z.enum(['admin', 'editor', 'viewer']),
    createdBy: z.string(),
    createdAt: z.string(),
    lastUsedAt: z.string().nullable(),
    expiresAt: z.string().nullable(),
  })
  .openapi('ApiToken');

const CreateTokenBody = z
  .object({
    name: z.string().trim().min(1).max(80),
    role: z.enum(['admin', 'editor', 'viewer']),
    expiresInDays: z.number().int().min(1).max(365).nullable().default(90),
  })
  .openapi('CreateApiToken');

const TokenParam = WorkspaceIdParam.extend({
  tokenId: z.uuid().openapi({ param: { name: 'tokenId', in: 'path' } }),
});

/** Settings workspace (SPEC 5.4 no. 14): konfigurasi situs reader dan token API. */
export function settingsRoutes(services: Services) {
  const { db, storage, env } = services;
  const app = new OpenAPIHono<AppEnv>({ defaultHook: validationHook });

  app.openapi(
    createRoute({
      method: 'get',
      path: '/workspaces/{id}/site-config',
      tags: ['Settings'],
      summary: `Baca ${SITE_CONFIG_FILE} (navbar, footer, sidebar, domain)`,
      middleware: [requireWorkspace(services, 'workspace:read')] as const,
      request: { params: WorkspaceIdParam, query: RefQuery },
      responses: {
        200: {
          description: 'Konfigurasi situs',
          content: { 'application/json': { schema: SiteConfigResponse } },
        },
        ...errorResponses,
      },
    }),
    async (c) => {
      const { workspaceId } = c.get('access');
      const { ref } = c.req.valid('query');
      try {
        const file = await storage.readFile(workspaceId, ref, SITE_CONFIG_FILE);
        const parsed = parseSiteConfig(file.content.toString('utf8'));
        return c.json(
          parsed.ok
            ? { config: parsed.config, sha: file.sha, error: null }
            : { config: null, sha: file.sha, error: parsed.error },
          200,
        );
      } catch (error) {
        if (error instanceof StorageError && error.code === 'file_not_found') {
          return c.json({ config: null, sha: null, error: null }, 200);
        }
        throw error;
      }
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/workspaces/{id}/site-config',
      tags: ['Settings'],
      summary: `Simpan ${SITE_CONFIG_FILE} (divalidasi; satu commit)`,
      middleware: [requireWorkspace(services, 'workspace:update')] as const,
      request: {
        params: WorkspaceIdParam,
        body: { content: { 'application/json': { schema: PutSiteConfigBody } } },
      },
      responses: {
        200: {
          description: 'Tersimpan',
          content: {
            'application/json': {
              schema: z.object({ commit: z.string(), sha: z.string().nullable() }),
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
      const body = c.req.valid('json');
      const parsed = SiteConfigSchema.safeParse(body.config);
      if (!parsed.success) {
        throw httpError(400, 'invalid_site_config', { message: z.prettifyError(parsed.error) });
      }
      const result = await storage.writeFile(workspaceId, {
        branch: body.branch,
        path: SITE_CONFIG_FILE,
        content: serializeSiteConfig(parsed.data),
        baseSha: body.baseSha,
        message: `chore: perbarui konfigurasi situs`,
        author: authorOf(user),
      });
      if (result.changed) {
        await audit(db, {
          action: 'workspace.update',
          userId: user.id,
          workspaceId,
          target: SITE_CONFIG_FILE,
          metadata: { branch: body.branch, commit: result.commit },
          ip: clientIp(c, env.TRUST_PROXY),
        });
      }
      return c.json({ commit: result.commit, sha: result.sha }, 200);
    },
  );

  const serializeToken = (row: typeof apiToken.$inferSelect) => ({
    id: row.id,
    name: row.name,
    role: row.role as 'admin' | 'editor' | 'viewer',
    createdBy: row.userId,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    expiresAt: row.expiresAt?.toISOString() ?? null,
  });

  app.openapi(
    createRoute({
      method: 'get',
      path: '/workspaces/{id}/tokens',
      tags: ['Settings'],
      summary: 'Daftar token API workspace (tanpa nilai rahasia)',
      middleware: [requireWorkspace(services, 'member:manage')] as const,
      request: { params: WorkspaceIdParam },
      responses: {
        200: {
          description: 'Token',
          content: { 'application/json': { schema: z.object({ tokens: z.array(TokenSchema) }) } },
        },
        ...errorResponses,
      },
    }),
    async (c) => {
      requireSession(c);
      const rows = await db
        .select()
        .from(apiToken)
        .where(eq(apiToken.workspaceId, c.get('access').workspaceId))
        .orderBy(desc(apiToken.createdAt));
      return c.json({ tokens: rows.map(serializeToken) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/workspaces/{id}/tokens',
      tags: ['Settings'],
      summary: 'Buat token API; nilai token hanya ditampilkan sekali',
      description:
        'Pakai sebagai `Authorization: Bearer <token>`. Token hanya berlaku untuk workspace ini, ' +
        'dengan peran yang tidak melebihi peran pembuatnya. Commit tercatat atas nama pembuat.',
      middleware: [requireWorkspace(services, 'member:manage')] as const,
      request: {
        params: WorkspaceIdParam,
        body: { content: { 'application/json': { schema: CreateTokenBody } } },
      },
      responses: {
        201: {
          description: 'Dibuat',
          content: {
            'application/json': {
              schema: z.object({ token: z.string(), info: TokenSchema }),
            },
          },
        },
        ...errorResponses,
      },
    }),
    async (c) => {
      const user = requireSession(c);
      const { workspaceId, role } = c.get('access');
      const body = c.req.valid('json');
      if (roleRank(body.role) > roleRank(role)) {
        throw httpError(403, 'forbidden', { reason: 'role_above_own' });
      }
      const token = `${TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
      const [row] = await db
        .insert(apiToken)
        .values({
          workspaceId,
          userId: user.id,
          name: body.name,
          tokenHash: hashToken(token),
          role: body.role,
          expiresAt: body.expiresInDays
            ? new Date(Date.now() + body.expiresInDays * 86_400_000)
            : null,
        })
        .returning();
      if (!row) throw new Error('Insert token tidak mengembalikan baris');
      await audit(db, {
        action: 'token.create',
        userId: user.id,
        workspaceId,
        target: row.id,
        metadata: { name: body.name, role: body.role },
        ip: clientIp(c, env.TRUST_PROXY),
      });
      return c.json({ token, info: serializeToken(row) }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/workspaces/{id}/tokens/{tokenId}',
      tags: ['Settings'],
      summary: 'Cabut token API',
      middleware: [requireWorkspace(services, 'member:manage')] as const,
      request: { params: TokenParam },
      responses: {
        200: {
          description: 'Dicabut',
          content: { 'application/json': { schema: z.object({ revoked: z.literal(true) }) } },
        },
        ...errorResponses,
      },
    }),
    async (c) => {
      const user = requireSession(c);
      const { workspaceId } = c.get('access');
      const { tokenId } = c.req.valid('param');
      const deleted = await db
        .delete(apiToken)
        .where(and(eq(apiToken.workspaceId, workspaceId), eq(apiToken.id, tokenId)))
        .returning({ id: apiToken.id });
      if (deleted.length === 0) throw httpError(404, 'token_not_found');
      await audit(db, {
        action: 'token.revoke',
        userId: user.id,
        workspaceId,
        target: tokenId,
        ip: clientIp(c, env.TRUST_PROXY),
      });
      return c.json({ revoked: true as const }, 200);
    },
  );

  return app;
}
