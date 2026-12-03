import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { Hono } from 'hono';
import { UnsafePathError, resolveInsideRoot } from '../lib/path-safety.ts';
import { escapeHtml } from './html.ts';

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

const FONT = /\.(woff2?|ttf)$/i;

async function fileResponse(file: string, status: 200 | 404, immutable: boolean) {
  const body = await readFile(file);
  return new Response(body, {
    status,
    headers: {
      'Content-Type': CONTENT_TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
      'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
      // Font diminta dengan CORS; pratinjau portal memuat situs di iframe tanpa allow-same-origin
      // (origin opak), jadi font publik ini perlu boleh dibaca lintas origin.
      ...(FONT.test(file) && { 'Access-Control-Allow-Origin': '*' }),
    },
  });
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
/** Entitas dasar di <title> hasil Docusaurus (lalu di-escape ulang saat ditampilkan). */
const decodeEntities = (value: string) =>
  value.replace(/&(amp|lt|gt|quot|#39);/g, (match, name: string) => ENTITIES[name] ?? match);

/** Halaman HTML kecil tanpa skrip untuk indeks dan pesan "belum dibangun". */
function infoPage(title: string, body: string): string {
  return `<!doctype html><html lang="id"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title>
<style>body{font:15px/1.6 system-ui,sans-serif;max-width:40rem;margin:3rem auto;padding:0 1rem;color:#1f2328}
a{color:#0b5cad}li{margin:.25rem 0}small{color:#656d76}@media(prefers-color-scheme:dark){body{background:#0d1117;color:#e6edf3}a{color:#58a6ff}small{color:#8b949e}}</style>
</head><body><h1>${escapeHtml(title)}</h1>${body}</body></html>`;
}

/** Situs yang sudah dibangun: ID, judul dari `<title>` index.html, dan waktu build. */
export async function listSites(sitesDir: string) {
  const entries = await readdir(sitesDir, { withFileTypes: true }).catch(() => []);
  const sites: { id: string; title: string; builtAt: string }[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !SITE_ID.test(entry.name)) continue;
    const builtAt = await siteBuiltAt(sitesDir, entry.name);
    if (!builtAt) continue;
    const html = await readFile(path.join(sitesDir, entry.name, 'index.html'), 'utf8');
    const title = /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1]?.trim();
    sites.push({ id: entry.name, title: title ? decodeEntities(title) : entry.name, builtAt });
  }
  return sites.sort((a, b) => b.builtAt.localeCompare(a.builtAt));
}

const NOT_BUILT_HINT =
  '<p>Situs ini belum dibangun. Buka workspace di studio lalu tekan <b>Publish</b> ' +
  '(atau <b>Build reader</b>) dan tunggu status build <b>berhasil</b>.</p>';

/**
 * Situs reader hasil build (`DATA_DIR/sites/<id>/`) di `/sites/<id>/` (D-054). Situs berisi
 * JS dari MDX penulis, jadi aplikasi ini **harus** didengarkan di port/origin sendiri
 * (`SITES_PORT`), tidak pernah di origin API atau studio.
 */
export function createSitesApp(
  sitesDir: string,
  options: { hits?: Hono; portal?: Hono; frameAncestors?: readonly string[] } = {},
) {
  const app = new Hono();
  const ancestors = (options.frameAncestors ?? []).map((o) => new URL(o).origin);

  app.use('*', async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    // Clickjacking: hanya situs sendiri dan studio (panel Reader di dashboard, D-059) yang boleh
    // menyematkan. frame-ancestors menggantikan X-Frame-Options di browser modern; XFO hanya
    // dikirim bila tidak ada studio yang diizinkan, karena XFO tidak bisa memuat daftar origin.
    // Halaman portal sudah membawa CSP lengkap (termasuk frame-ancestors); jangan ditimpa.
    if (c.res.headers.has('Content-Security-Policy')) return;
    if (ancestors.length > 0) {
      c.header('Content-Security-Policy', `frame-ancestors 'self' ${ancestors.join(' ')}`);
    } else {
      c.header('X-Frame-Options', 'SAMEORIGIN');
    }
  });

  // Penerima kunjungan (D-057): satu origin dengan situs, jadi beacon tidak butuh CORS.
  if (options.hits) app.route('/', options.hits);
  // Portal publik (D-062) menggantikan indeks sederhana di `/` dan `/sites`.
  if (options.portal) app.route('/', options.portal);

  // Indeks situs: pengunjung yang membuka http://localhost:<SITES_PORT>/ tidak buntu di 404.
  const index = async () => {
    const sites = await listSites(sitesDir);
    const body =
      sites.length === 0
        ? `<p>Belum ada situs yang dibangun.</p>${NOT_BUILT_HINT}`
        : `<ul>${sites
            .map(
              (site) =>
                `<li><a href="${PREFIX}${site.id}/">${escapeHtml(site.title)}</a> ` +
                `<small>${site.id} · ${site.builtAt}</small></li>`,
            )
            .join('')}</ul>`;
    return new Response(infoPage('Situs knowledge-arch', body), {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' },
    });
  };
  app.get('/', index);
  app.get('/sites', index);
  app.get('/sites/', index);

  app.get('/sites/:id', (c) => {
    const id = c.req.param('id');
    return SITE_ID.test(id) ? c.redirect(`${PREFIX}${id}/`, 301) : c.notFound();
  });

  app.get('/sites/:id/*', async (c) => {
    const id = c.req.param('id');
    if (!SITE_ID.test(id)) return c.notFound();
    const siteRoot = path.join(sitesDir, id);
    if (!(await stat(siteRoot).catch(() => null))?.isDirectory()) {
      return c.html(infoPage('Situs belum dibangun', NOT_BUILT_HINT), 404);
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
