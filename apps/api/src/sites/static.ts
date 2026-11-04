import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { Hono } from 'hono';
import { UnsafePathError, resolveInsideRoot } from '../lib/path-safety.ts';

/**
 * ID situs = ID workspace. Tanpa titik, sehingga folder kerja antrean (`.work`, `<id>.old`)
 * tidak pernah tersaji.
 */
const SITE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const PREFIX = '/sites/';

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

/** Waktu situs workspace terakhir berhasil dibangun (mtime `index.html`), null bila belum ada. */
export async function siteBuiltAt(sitesDir: string, workspaceId: string): Promise<string | null> {
  if (!SITE_ID.test(workspaceId)) return null;
  try {
    const info = await stat(path.join(sitesDir, workspaceId, 'index.html'));
    return info.isFile() ? info.mtime.toISOString() : null;
  } catch {
    return null;
  }
}

/** File di dalam situs, atau null bila tidak ada / keluar dari root (termasuk lewat symlink). */
async function findFile(siteRoot: string, relative: string): Promise<string | null> {
  const candidates = relative.endsWith('/')
    ? [`${relative}index.html`]
    : [relative, `${relative}.html`, `${relative}/index.html`];
  const realRoot = await realpath(siteRoot);
  for (const candidate of candidates) {
    let file: string;
    try {
      file = resolveInsideRoot(siteRoot, candidate);
    } catch (error) {
      if (error instanceof UnsafePathError) return null;
      throw error;
    }
    try {
      const real = await realpath(file);
      const rel = path.relative(realRoot, real);
      if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return null;
      if ((await stat(real)).isFile()) return real;
    } catch {
      // Tidak ada; coba kandidat berikutnya.
    }
  }
  return null;
}

async function fileResponse(file: string, status: 200 | 404, immutable: boolean) {
  const body = await readFile(file);
  return new Response(body, {
    status,
    headers: {
      'Content-Type': CONTENT_TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
      'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    },
  });
}

/**
 * Situs reader hasil build (`DATA_DIR/sites/<id>/`) di `/sites/<id>/` (D-054). Situs berisi
 * JS dari MDX penulis, jadi aplikasi ini **harus** didengarkan di port/origin sendiri
 * (`SITES_PORT`), tidak pernah di origin API atau studio.
 */
export function createSitesApp(sitesDir: string) {
  const app = new Hono();

  app.use('*', async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    // Situs tidak boleh disematkan oleh origin lain (clickjacking).
    c.header('X-Frame-Options', 'SAMEORIGIN');
  });

  app.get('/sites/:id', (c) => {
    const id = c.req.param('id');
    return SITE_ID.test(id) ? c.redirect(`${PREFIX}${id}/`, 301) : c.notFound();
  });

  app.get('/sites/:id/*', async (c) => {
    const id = c.req.param('id');
    if (!SITE_ID.test(id)) return c.notFound();
    const siteRoot = path.join(sitesDir, id);
    if (!(await stat(siteRoot).catch(() => null))?.isDirectory()) {
      return c.text('Situs belum dibangun', 404);
    }

    // Path mentah (masih ter-encode) agar `%2e%2e` dsb. diperiksa setelah decode di sini.
    const raw = new URL(c.req.url).pathname.slice(`${PREFIX}${id}/`.length);
    let relative: string;
    try {
      relative = decodeURIComponent(raw);
    } catch {
      return c.text('Path tidak valid', 400);
    }

    const file = await findFile(siteRoot, relative === '' ? 'index.html' : relative);
    if (file) return fileResponse(file, 200, relative.startsWith('assets/'));
    const notFound = await findFile(siteRoot, '404.html');
    return notFound ? fileResponse(notFound, 404, false) : c.text('Tidak ditemukan', 404);
  });

  return app;
}
