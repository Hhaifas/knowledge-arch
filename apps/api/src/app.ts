import path from 'node:path';
import { OpenAPIHono } from '@hono/zod-openapi';
import { Scalar } from '@scalar/hono-api-reference';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { hitRoutes, pageViewRecorder } from './analytics/collector.ts';
import { authMethods } from './auth/auth.ts';
import type { AppEnv, Services } from './context.ts';
import { handleError, httpError } from './http/errors.ts';
import { clientIp, sessionMiddleware } from './http/middleware.ts';
import { rateLimit } from './lib/rate-limit.ts';
import { PortalService } from './portal/service.ts';
import { aiRoutes } from './routes/ai.ts';
import { analyticsRoutes } from './routes/analytics.ts';
import { assetRoutes } from './routes/assets.ts';
import { branchRoutes } from './routes/branches.ts';
import { buildRoutes } from './routes/builds.ts';
import { commentRoutes } from './routes/comments.ts';
import { fileRoutes } from './routes/files.ts';
import { historyRoutes } from './routes/history.ts';
import { memberRoutes } from './routes/members.ts';
import { remoteRoutes } from './routes/remote.ts';
import { searchRoutes } from './routes/search.ts';
import { settingsRoutes } from './routes/settings.ts';
import { transferRoutes } from './routes/transfer.ts';
import { validationHook } from './routes/validation.ts';
import { workspaceRoutes } from './routes/workspaces.ts';
import { portalRoutes } from './sites/portal.ts';
import type { Cloner } from './workspaces/import.ts';

const MINUTE = 60_000;
const ASSET_UPLOAD = /^\/workspaces\/[^/]+\/assets\/?$/;
const IMPORT_UPLOAD = /^\/workspaces\/import\/?$/;
const FILES_UPLOAD = /^\/workspaces\/[^/]+\/files:upload\/?$/;

export function createApp(
  services: Services,
  options: { clone?: Cloner; allowFileRemotes?: boolean } = {},
) {
  const { env, auth } = services;
  const app = new OpenAPIHono<AppEnv>({ defaultHook: validationHook });
  const ip = (c: Parameters<typeof clientIp>[0]) => clientIp(c, env.TRUST_PROXY);

  // Studio memakai rewrites same-origin (D-013); CORS hanya untuk akses langsung dari studio.
  app.use('*', cors({ origin: env.STUDIO_ORIGIN, credentials: true }));
  // Header pengerasan (audit Fase 6): nosniff, tanpa framing, tanpa referrer. CORP dimatikan:
  // gambar diambil studio/preview lewat rewrites dari origin masing-masing.
  app.use(
    '*',
    secureHeaders({
      crossOriginResourcePolicy: false,
      crossOriginOpenerPolicy: false,
      xFrameOptions: 'DENY',
    }),
  );
  app.onError(handleError);
  app.notFound((c) => c.json({ error: 'not_found' }, 404));

  app.get('/health', (c) =>
    c.json({ status: 'ok', service: 'knowledge-arch-api', time: new Date().toISOString() }),
  );

  // Penerima kunjungan reader (D-057): publik, tanpa cookie, hanya menulis. Juga dipasang di
  // listener situs (server.ts); di sini untuk nginx Compose yang mem-proxy `/__ka/hit`.
  app.route(
    '/',
    hitRoutes({
      record: pageViewRecorder(services.db),
      allowedOrigins: env.READER_DEV_ORIGIN ? [env.READER_DEV_ORIGIN] : [],
      trustProxy: env.TRUST_PROXY || env.ANALYTICS_TRUST_PROXY,
    }),
  );

  // Portal publik (D-062) di app API hanya bila listener situs mati (Compose: nginx situs
  // mem-proxy `/`, `/w/`, `/cari`, `/_portal/` ke sini, D-063). Selain itu portal ada di
  // listener situs (server.ts), origin yang sama dengan situs hasil build.
  if (env.SITES_PORT === 0) {
    app.route(
      '/',
      portalRoutes({
        service: new PortalService({
          db: services.db,
          storage: services.storage,
          search: services.search,
          sitesDir: path.join(env.DATA_DIR, 'sites'),
        }),
        studioOrigin: env.STUDIO_ORIGIN,
        frameAncestors: [env.STUDIO_ORIGIN],
        trustProxy: env.TRUST_PROXY || env.ANALYTICS_TRUST_PROXY,
        siteBaseUrl: env.BUILD_BASE_URL,
      }),
    );
  }

  // Endpoint login/daftar dibatasi lebih ketat per IP (cegah brute force).
  app.use(
    '/auth/*',
    rateLimit({
      windowMs: MINUTE,
      limit: env.AUTH_RATE_LIMIT_PER_MINUTE,
      key: (c) => `auth:${ip(c)}`,
    }),
  );
  app.on(['GET', 'POST'], '/auth/*', (c) => auth.handler(c.req.raw));
  app.get('/auth-methods', (c) => c.json(authMethods(env, services.mailer)));
  // Fitur opsional yang aktif (studio menyembunyikan UI fitur yang mati).
  app.get('/features', (c) => c.json({ aiAssist: services.ai !== null }));

  const tooLarge = () => {
    throw httpError(413, 'payload_too_large');
  };
  const jsonLimit = bodyLimit({ maxSize: 4 * 1024 * 1024, onError: tooLarge });
  // Unggahan aset (multipart) punya batas sendiri; sisa form dan header diberi ruang 64 KB.
  const assetLimit = bodyLimit({ maxSize: env.ASSET_MAX_BYTES + 64 * 1024, onError: tooLarge });
  const importLimit = bodyLimit({ maxSize: env.IMPORT_MAX_BYTES + 64 * 1024, onError: tooLarge });
  app.use('/workspaces/*', (c, next) => {
    if (ASSET_UPLOAD.test(c.req.path)) return assetLimit(c, next);
    if (IMPORT_UPLOAD.test(c.req.path) || FILES_UPLOAD.test(c.req.path)) {
      return importLimit(c, next);
    }
    return jsonLimit(c, next);
  });
  app.use('/workspaces', sessionMiddleware(services));
  app.use('/workspaces/*', sessionMiddleware(services));
  const apiLimit = rateLimit({
    windowMs: MINUTE,
    limit: env.RATE_LIMIT_PER_MINUTE,
    key: (c) => c.get('user')?.id ?? `ip:${ip(c)}`,
  });
  app.use('/workspaces', apiLimit);
  app.use('/workspaces/*', apiLimit);
  app.use('/me/*', jsonLimit, sessionMiddleware(services), apiLimit);

  app.route('/', workspaceRoutes(services));
  app.route('/', fileRoutes(services));
  app.route('/', historyRoutes(services));
  app.route('/', branchRoutes(services));
  app.route('/', assetRoutes(services));
  app.route('/', buildRoutes(services));
  app.route('/', memberRoutes(services));
  app.route('/', commentRoutes(services));
  app.route('/', searchRoutes(services));
  app.route('/', transferRoutes(services, options));
  app.route('/', settingsRoutes(services));
  app.route('/', remoteRoutes(services, options));
  app.route('/', aiRoutes(services));
  app.route('/', analyticsRoutes(services));

  app.get('/openapi.json', (c) => {
    const doc = app.getOpenAPI31Document({
      openapi: '3.1.0',
      info: { title: 'knowledge-arch API', version: '0.1.0' },
      servers: [{ url: env.BETTER_AUTH_URL }],
    });
    // Rapikan path wildcard Hono (`{path{.+}}`) menjadi parameter OpenAPI biasa.
    const paths = Object.fromEntries(
      Object.entries(doc.paths ?? {}).map(([p, item]) => [p.replace('{path{.+}}', '{path}'), item]),
    );
    return c.json({ ...doc, paths });
  });
  app.get('/docs', Scalar({ url: '/openapi.json', pageTitle: 'knowledge-arch API' }));

  return app;
}

export type App = ReturnType<typeof createApp>;
