import path from 'node:path';
import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { audit } from '../audit.ts';
import { isBuildApproved } from '../build/docusaurus-runner.ts';
import { httpError } from '../http/errors.ts';
import type { AppEnv, Services } from '../context.ts';
import { clientIp, requireUser, requireWorkspace } from '../http/middleware.ts';
import { siteBuiltAt } from '../sites/static.ts';
import { WorkspaceIdParam, errorResponses } from './schemas.ts';
import { validationHook } from './validation.ts';

export const BuildStatusSchema = z
  .object({
    workspaceId: z.string(),
    state: z.enum(['idle', 'queued', 'building', 'success', 'failed']),
    pending: z.boolean(),
    requestedAt: z.string().nullable(),
    startedAt: z.string().nullable(),
    finishedAt: z.string().nullable(),
    durationMs: z.number().nullable(),
    lastSuccessCommit: z.string().nullable(),
    error: z.string().nullable(),
  })
  .openapi('BuildStatus');

/** Status antrean + situs yang ada di DATA_DIR/sites/<id> (bertahan setelah API restart). */
const SiteBuildStatusSchema = BuildStatusSchema.extend({
  siteBuiltAt: z.string().nullable(),
}).openapi('SiteBuildStatus');

const tags = ['Build'];

export function buildRoutes(services: Services) {
  const { builds, db, env } = services;
  const app = new OpenAPIHono<AppEnv>({ defaultHook: validationHook });
  const sitesDir = path.join(env.DATA_DIR, 'sites');
  const withSite = async (workspaceId: string) => ({
    ...builds.status(workspaceId),
    siteBuiltAt: await siteBuiltAt(sitesDir, workspaceId),
  });

  app.openapi(
    createRoute({
      method: 'post',
      path: '/workspaces/{id}/build',
      tags,
      summary: 'Minta build reader untuk branch main (antrean, concurrency 1, debounce)',
      middleware: [requireWorkspace(services, 'file:write')] as const,
      request: { params: WorkspaceIdParam },
      responses: {
        202: {
          description: 'Diterima ke antrean',
          content: { 'application/json': { schema: SiteBuildStatusSchema } },
        },
        ...errorResponses,
      },
    }),
    async (c) => {
      const user = requireUser(c);
      const { workspaceId } = c.get('access');
      const approved = env.BUILD_REQUIRE_APPROVAL ? env.BUILD_APPROVED_WORKSPACES : null;
      if (!isBuildApproved(approved, workspaceId)) {
        throw httpError(403, 'build_not_approved');
      }
      builds.request(workspaceId);
      await audit(db, {
        action: 'build.request',
        userId: user.id,
        workspaceId,
        ip: clientIp(c, env.TRUST_PROXY),
      });
      return c.json(await withSite(workspaceId), 202);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/workspaces/{id}/build/status',
      tags,
      summary: 'Status build reader terakhir',
      middleware: [requireWorkspace(services, 'file:read')] as const,
      request: { params: WorkspaceIdParam },
      responses: {
        200: {
          description: 'Status build',
          content: { 'application/json': { schema: SiteBuildStatusSchema } },
        },
        ...errorResponses,
      },
    }),
    async (c) => c.json(await withSite(c.get('access').workspaceId), 200),
  );

  return app;
}
