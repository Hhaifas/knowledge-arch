import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { AI_ACTIONS, AI_LANGUAGES, AiProviderError, runAssist } from '../ai/assist.ts';
import { audit } from '../audit.ts';
import type { AppEnv, Services } from '../context.ts';
import { httpError } from '../http/errors.ts';
import { clientIp, requireUser, requireWorkspace } from '../http/middleware.ts';
import { rateLimit } from '../lib/rate-limit.ts';
import { WorkspaceIdParam, errorResponses } from './schemas.ts';
import { validationHook } from './validation.ts';

/** Batas seleksi yang dikirim ke model (karakter). */
export const AI_MAX_CHARS = 20_000;

const AssistBody = z
  .object({
    action: z.enum(AI_ACTIONS),
    text: z.string().min(1).max(AI_MAX_CHARS),
    language: z.enum(Object.keys(AI_LANGUAGES) as [keyof typeof AI_LANGUAGES]).default('en'),
  })
  .openapi('AiAssistRequest');

/**
 * AI assist (D-047): Editor ke atas, hanya bila feature flag aktif. Hanya mengembalikan usulan;
 * tidak pernah menulis ke Git. Isi teks tidak dicatat di audit log.
 */
export function aiRoutes(services: Services) {
  const { db, env, ai } = services;
  const app = new OpenAPIHono<AppEnv>({ defaultHook: validationHook });
  const limit = rateLimit({
    windowMs: 60_000,
    limit: env.AI_RATE_LIMIT_PER_MINUTE,
    key: (c) => `ai:${c.get('user')?.id ?? clientIp(c, env.TRUST_PROXY)}`,
  });

  app.openapi(
    createRoute({
      method: 'post',
      path: '/workspaces/{id}/ai/assist',
      tags: ['AI'],
      summary: 'Usulan Improve / Summarize / Translate untuk seleksi teks (feature flag)',
      middleware: [requireWorkspace(services, 'file:write'), limit] as const,
      request: {
        params: WorkspaceIdParam,
        body: { content: { 'application/json': { schema: AssistBody } } },
      },
      responses: {
        200: {
          description: 'Teks usulan',
          content: { 'application/json': { schema: z.object({ text: z.string() }) } },
        },
        ...errorResponses,
      },
    }),
    async (c) => {
      if (!ai) throw httpError(404, 'ai_disabled');
      const user = requireUser(c);
      const { workspaceId } = c.get('access');
      const body = c.req.valid('json');
      let text: string;
      try {
        text = await runAssist(ai, body);
      } catch (error) {
        if (error instanceof AiProviderError) {
          console.error(error.message);
          throw httpError(502, 'ai_failed');
        }
        throw error;
      }
      await audit(db, {
        action: 'ai.assist',
        userId: user.id,
        workspaceId,
        metadata: { action: body.action, chars: body.text.length },
        ip: clientIp(c, env.TRUST_PROXY),
      });
      return c.json({ text }, 200);
    },
  );

  return app;
}
