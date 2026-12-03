import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { clientIp } from '../http/middleware.ts';
import { siteBaseUrl } from '../build/docusaurus-runner.ts';
import { rateLimit } from '../lib/rate-limit.ts';
import type { PortalService, TopDocument } from '../portal/service.ts';
import { SafeHtml, html } from './html.ts';

/**
 * Portal publik di listener situs (D-062): beranda semua workspace terbit, detail workspace,
 * pencarian, dan panel pratinjau. Satu origin dengan situs yang berisi JS penulis, jadi portal
 * **tanpa JavaScript**: HTML + SVG dirender server, CSP tanpa `script-src`, tanpa cookie atau
 * storage. Pratinjau memakai iframe bernama + `target`, tersandbox tanpa `allow-same-origin`
 * sehingga JS situs di dalamnya tidak bisa menyentuh halaman portal.
 */

export interface PortalOptions {
  service: PortalService;
  /** Origin studio untuk tombol "Edit di Studio"; kosong = tombol disembunyikan. */
  studioOrigin: string;
  /** Origin yang boleh menyematkan portal (CSP frame-ancestors), selain dirinya sendiri. */
  frameAncestors: readonly string[];
  trustProxy: boolean;
  /**
   * Template `baseUrl` situs (`BUILD_BASE_URL`), mis. `/sites/{id}/` di listener situs API atau
   * `/{id}/` di nginx Compose. Default `/sites/{id}/`.
   */
  siteBaseUrl?: string;
}

const DEFAULT_SITE_BASE = '/sites/{id}/';
/** Path milik portal; rate limit hanya di sini, bukan di aset situs atau route API lain. */
const PORTAL_PATHS = ['/', '/w/*', '/cari', '/_portal/*'] as const;
const PREVIEW = 'ka-preview';
const PREVIEW_SANDBOX = 'allow-scripts allow-popups allow-popups-to-escape-sandbox';
const DAYS = ['7', '30', '90'] as const;
const DaysQuery = z.enum(DAYS).catch('30').transform(Number);
const SearchQuery = z.string().max(200).catch('');
const WorkspaceId = z.uuid();

const number = new Intl.NumberFormat('id-ID');
const date = new Intl.DateTimeFormat('id-ID', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const shortDate = new Intl.DateTimeFormat('id-ID', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const fmtDate = (iso: string | null) => (iso ? date.format(new Date(iso)) : '–');
const fmtDay = (day: string) => shortDate.format(new Date(`${day}T00:00:00Z`));

/** URL situs di origin ini dari template `baseUrl` build (`{id}` = ID workspace). */
const siteUrl = (template: string | undefined, id: string, readerPath: string | null) =>
  `${siteBaseUrl(template ?? DEFAULT_SITE_BASE, encodeURIComponent(id)).replace(/\/$/, '')}${readerPath ?? '/'}`;
/** Path kunjungan yang aman dijadikan tautan di origin ini (bukan `//host`). */
const visitUrl = (path: string) => (path.startsWith('/') && !path.startsWith('//') ? path : null);

const CSS = `
:root{color-scheme:light dark;--bg:#fff;--surface:#fafafa;--fg:#18181b;--muted:#5f5f69;--border:#e4e4e7;--accent:#0b5cad;--series:#2a78d6}
@media (prefers-color-scheme:dark){:root{--bg:#09090b;--surface:#111113;--fg:#f4f4f5;--muted:#a1a1aa;--border:#27272a;--accent:#58a6ff;--series:#3987e5}}
*{box-sizing:border-box}
body{margin:0;font:15px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;background:var(--bg);color:var(--fg)}
a{color:var(--accent)}a:hover{text-decoration:underline}
a:focus-visible,button:focus-visible,input:focus-visible,summary:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
header{display:flex;flex-wrap:wrap;gap:.75rem 1.5rem;align-items:center;padding:.75rem 1rem;border-bottom:1px solid var(--border)}
header .brand{font-weight:600;color:var(--fg);text-decoration:none}
form.search{display:flex;gap:.5rem;flex:1;min-width:14rem;max-width:32rem}
form.search input{flex:1;min-width:0;padding:.4rem .6rem;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--fg);font:inherit}
button,.btn{padding:.35rem .7rem;border:1px solid var(--border);border-radius:6px;background:var(--surface);color:var(--fg);font:inherit;font-size:.85rem;text-decoration:none;cursor:pointer;white-space:nowrap}
.layout{display:grid;gap:1rem;padding:1rem}
@media (min-width:1024px){.layout{grid-template-columns:minmax(0,1fr) minmax(0,42%)}.preview{position:sticky;top:1rem;height:calc(100vh - 2rem)}}
.preview{display:flex;flex-direction:column;border:1px solid var(--border);border-radius:8px;overflow:hidden;min-height:70vh}
.preview .bar{display:flex;justify-content:space-between;align-items:center;gap:.5rem;padding:.4rem .75rem;border-bottom:1px solid var(--border);font-size:.85rem;color:var(--muted)}
.preview iframe{flex:1;width:100%;border:0;background:#fff}
h1{font-size:1.35rem;margin:.25rem 0 1rem}h2{font-size:1rem;margin:0 0 .75rem}
section{border:1px solid var(--border);border-radius:8px;padding:1rem;margin-bottom:1rem;background:var(--bg)}
.muted{color:var(--muted)}.small{font-size:.85rem}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(9rem,1fr));gap:.75rem;margin-bottom:1rem}
.tile{border:1px solid var(--border);border-radius:8px;padding:.6rem .8rem;background:var(--surface)}
.tile b{display:block;font-size:1.6rem;font-variant-numeric:tabular-nums}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(15rem,1fr));gap:.75rem}
.card{border:1px solid var(--border);border-radius:8px;padding:.8rem;display:flex;flex-direction:column;gap:.4rem}
.card .actions,.row .actions{display:flex;flex-wrap:wrap;gap:.4rem}
ol.list,ul.list{list-style:none;margin:0;padding:0}
.row{display:flex;flex-wrap:wrap;align-items:center;gap:.25rem .75rem;padding:.45rem 0;border-top:1px solid var(--border)}
.row:first-child{border-top:0}
.row .grow{flex:1;min-width:12rem}
.num{font-variant-numeric:tabular-nums;color:var(--muted)}
.range{display:flex;gap:.25rem}.range a{padding:.15rem .5rem;border-radius:5px;text-decoration:none;color:var(--muted);font-size:.85rem}
.range a[aria-current=page]{background:var(--surface);color:var(--fg);border:1px solid var(--border)}
svg text{fill:var(--muted);font-size:10px}
table{width:100%;border-collapse:collapse;font-size:.85rem;font-variant-numeric:tabular-nums}
th,td{text-align:left;padding:.25rem .5rem;border-top:1px solid var(--border)}td:last-child,th:last-child{text-align:right}
mark{background:#fde68a;color:inherit}
.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
`;

function csp(ancestors: readonly string[]) {
  return [
    "default-src 'none'",
    "style-src 'unsafe-inline'",
    "img-src 'self' data:",
    "frame-src 'self'",
    "form-action 'self'",
    "base-uri 'none'",
    `frame-ancestors 'self'${ancestors.map((a) => ` ${a}`).join('')}`,
  ].join('; ');
}

function page(title: string, body: SafeHtml, q = '') {
  return html`<!doctype html>
    <html lang="id">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="referrer" content="strict-origin-when-cross-origin" />
        <title>${title} · knowledge-arch</title>
        <style>
          ${new SafeHtml(CSS)}
        </style>
      </head>
      <body>
        <a class="sr-only" href="#main">Lewati ke konten</a>
        <header>
          <a class="brand" href="/">knowledge-arch · Portal dokumentasi</a>
          <form class="search" method="get" action="/cari" role="search">
            <label class="sr-only" for="q">Cari dokumen</label>
            <input
              id="q"
              name="q"
              type="search"
              maxlength="200"
              placeholder="Cari di semua dokumentasi…"
              value="${q}"
            />
            <button type="submit">Cari</button>
          </form>
        </header>
        <div class="layout">
          <main id="main">${body}</main>
          <aside class="preview" aria-label="Pratinjau dokumen">
            <div class="bar"><span>Pratinjau (klik “Pratinjau” pada dokumen)</span></div>
            <iframe
              name="${PREVIEW}"
              title="Pratinjau dokumen"
              src="/_portal/pratinjau"
              sandbox="${PREVIEW_SANDBOX}"
              referrerpolicy="no-referrer"
            ></iframe>
          </aside>
        </div>
      </body>
    </html>`;
}

/** Tombol baca / pratinjau / edit untuk sebuah dokumen. */
function docActions(
  opts: PortalOptions,
  workspaceId: string,
  readUrl: string,
  source: string | null,
) {
  const studio =
    opts.studioOrigin && source
      ? `${opts.studioOrigin}/w/${encodeURIComponent(workspaceId)}?${new URLSearchParams({ path: source }).toString()}`
      : null;
  return html`<span class="actions">
    <a class="btn" href="${readUrl}" target="${PREVIEW}">Pratinjau</a>
    <a class="btn" href="${readUrl}" target="_blank" rel="noopener">Baca</a>
    ${studio ? html`<a class="btn" href="${studio}" target="_blank" rel="noopener">Edit di Studio</a>` : ''}
  </span>`;
}

/** Grafik garis kunjungan harian (satu seri, SVG server; nilai per titik di <title>). */
function visitsChart(daily: { day: string; views: number }[], label: string) {
  const W = 640;
  const H = 160;
  const m = { top: 10, right: 10, bottom: 22, left: 36 };
  const plotW = W - m.left - m.right;
  const plotH = H - m.top - m.bottom;
  const peak = Math.max(0, ...daily.map((d) => d.views));
  const max = peak <= 1 ? 1 : niceMax(peak);
  const x = (i: number) =>
    m.left + (daily.length > 1 ? (i / (daily.length - 1)) * plotW : plotW / 2);
  const y = (v: number) => m.top + plotH - (v / max) * plotH;
  const line = daily
    .map((d, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(d.views).toFixed(1)}`)
    .join(' ');
  // Label sumbu hanya bilangan bulat: nilai tengah pecahan (mis. 2,5) tidak ditampilkan.
  const ticks = [0, max / 2, max].filter((t) => Number.isInteger(t));
  const xLabels =
    daily.length > 2 ? [0, Math.floor((daily.length - 1) / 2), daily.length - 1] : [0];
  return html`<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${label}">
      ${ticks.map(
        (t) =>
          html`<line
              x1="${m.left}"
              x2="${m.left + plotW}"
              y1="${y(t)}"
              y2="${y(t)}"
              stroke="var(--border)"
              ${t === 0 ? '' : new SafeHtml('stroke-dasharray="2 3"')}
            />
            <text x="${m.left - 6}" y="${y(t)}" dy="0.32em" text-anchor="end"
              >${number.format(Math.round(t))}</text
            >`,
      )}
      ${xLabels.map(
        (i) =>
          html`<text
            x="${x(i)}"
            y="${H - 6}"
            text-anchor="${i === 0 ? 'start' : i === daily.length - 1 ? 'end' : 'middle'}"
            >${fmtDay(daily[i]?.day ?? '')}</text
          >`,
      )}
      <path
        d="${line}"
        fill="none"
        stroke="var(--series)"
        stroke-width="2"
        stroke-linejoin="round"
        stroke-linecap="round"
      />
      ${daily.map(
        (d, i) =>
          html`<circle
            cx="${x(i)}"
            cy="${y(d.views)}"
            r="${daily.length > 40 ? 3 : 5}"
            fill="transparent"
            ><title>${fmtDay(d.day)}: ${number.format(d.views)} kunjungan</title></circle
          >`,
      )}
    </svg>
    <details class="small">
      <summary class="muted">Tampilkan sebagai tabel</summary>
      <table>
        <thead>
          <tr>
            <th>Tanggal</th>
            <th>Kunjungan</th>
          </tr>
        </thead>
        <tbody>
          ${daily.map(
            (d) =>
              html`<tr>
                <td>${fmtDay(d.day)}</td>
                <td>${number.format(d.views)}</td>
              </tr>`,
          )}
        </tbody>
      </table>
    </details>`;
}

function niceMax(value: number) {
  const exp = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 5, 10]) if (value <= step * exp) return step * exp;
  return 10 * exp;
}

function rangeLinks(base: string, days: number) {
  return html`<nav class="range" aria-label="Rentang waktu">
    ${DAYS.map(
      (d) =>
        html`<a
          href="${base}?hari=${d}"
          ${Number(d) === days ? new SafeHtml('aria-current="page"') : ''}
          >${d} hari</a
        >`,
    )}
  </nav>`;
}

function topDocs(opts: PortalOptions, docs: TopDocument[], showWorkspace: boolean) {
  if (docs.length === 0)
    return html`<p class="muted small">Belum ada kunjungan di rentang ini.</p>`;
  return html`<ol class="list">
    ${docs.map((d) => {
      const url = visitUrl(d.path);
      return html`<li class="row">
        <span class="grow"
          >${d.path}${showWorkspace ? html` <span class="muted small">· ${d.workspaceName}</span>` : ''}</span
        >
        <span class="num">${number.format(d.views)}</span>
        ${url ? docActions(opts, d.workspaceId, url, d.source) : ''}
      </li>`;
    })}
  </ol>`;
}

export function portalRoutes(opts: PortalOptions) {
  const app = new Hono();
  const ip = (c: Context) => clientIp(c, opts.trustProxy);
  const headers = {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-cache',
    'Content-Security-Policy': csp(opts.frameAncestors),
  };
  const send = (c: Context, body: SafeHtml, status: 200 | 404 = 200) =>
    c.body(body.value, status, headers);

  // Bukan `use('*')`: setelah `route('/', portal)` middleware itu ikut membatasi semua route
  // induk (aset situs, API).
  const limit = rateLimit({ windowMs: 60_000, limit: 120, key: (c) => `portal:${ip(c)}` });
  for (const p of PORTAL_PATHS) app.use(p, limit);

  app.get('/', async (c) => {
    const days = DaysQuery.parse(c.req.query('hari'));
    const o = await opts.service.overview(days);
    const body = html` <h1>Portal dokumentasi</h1>
      <div class="tiles">
        <div class="tile">
          <span class="muted small">Workspace terbit</span
          ><b>${number.format(o.totals.workspaces)}</b>
        </div>
        <div class="tile">
          <span class="muted small">Dokumen</span><b>${number.format(o.totals.documents)}</b>
        </div>
        <div class="tile">
          <span class="muted small">Kunjungan ${days} hari</span
          ><b>${number.format(o.totals.views)}</b>
        </div>
      </div>
      <section aria-labelledby="ws-title">
        <h2 id="ws-title">Workspace</h2>
        ${
          o.workspaces.length === 0
            ? html`<p class="muted">
                Belum ada situs yang dibangun. Buka workspace di Studio lalu tekan
                <b>Publish</b> atau <b>Build reader</b>.
              </p>`
            : html`<div class="cards">
                ${o.workspaces.map(
                  (w) =>
                    html`<article class="card">
                      <a href="/w/${w.id}"><b>${w.name}</b></a>
                      <span class="muted small"
                        >${number.format(w.documents)} dokumen · diperbarui
                        ${fmtDate(w.updatedAt)}</span
                      >
                      <span class="actions">
                        <a
                          class="btn"
                          href="${siteUrl(opts.siteBaseUrl, w.id, null)}"
                          target="${PREVIEW}"
                          >Pratinjau</a
                        >
                        <a
                          class="btn"
                          href="${siteUrl(opts.siteBaseUrl, w.id, null)}"
                          target="_blank"
                          rel="noopener"
                          >Baca</a
                        >
                        <a class="btn" href="/w/${w.id}">Detail</a>
                        ${opts.studioOrigin ? html`<a class="btn" href="${opts.studioOrigin}/w/${w.id}" target="_blank" rel="noopener">Studio</a>` : ''}
                      </span>
                    </article>`,
                )}
              </div>`
        }
      </section>
      <section aria-labelledby="visits-title">
        <div style="display:flex;justify-content:space-between;gap:1rem;flex-wrap:wrap">
          <h2 id="visits-title">Kunjungan semua workspace</h2>
          ${rangeLinks('/', days)}
        </div>
        ${visitsChart(o.daily, `Kunjungan harian ${days} hari terakhir`)}
      </section>
      <section aria-labelledby="top-title">
        <h2 id="top-title">Dokumen terpopuler</h2>
        ${topDocs(opts, o.topDocuments, true)}
      </section>`;
    return send(c, page('Portal dokumentasi', body));
  });

  app.get('/w/:id', async (c) => {
    const id = WorkspaceId.safeParse(c.req.param('id'));
    const days = DaysQuery.parse(c.req.query('hari'));
    const detail = id.success ? await opts.service.workspaceDetail(id.data, days) : null;
    if (!detail) {
      return send(
        c,
        page(
          'Tidak ditemukan',
          html`<h1>Workspace tidak ditemukan</h1>
            <p class="muted">
              Workspace ini belum terbit atau tidak ada. <a href="/">Kembali ke portal</a>
            </p>`,
        ),
        404,
      );
    }
    const w = detail.workspace;
    const folders = new Map<string, typeof detail.documents>();
    for (const d of detail.documents) {
      const folder = d.path.split('/').slice(1, -1).join('/') || '(akar)';
      folders.set(folder, [...(folders.get(folder) ?? []), d]);
    }
    const body = html` <p class="small"><a href="/">← Semua workspace</a></p>
      <h1>${w.name}</h1>
      <p class="muted small">
        ${number.format(w.documents)} dokumen · diperbarui ${fmtDate(w.updatedAt)} · dibangun
        ${fmtDate(w.builtAt)}
      </p>
      <p class="actions" style="display:flex;flex-wrap:wrap;gap:.4rem">
        <a
          class="btn"
          href="${siteUrl(opts.siteBaseUrl, w.id, null)}"
          target="_blank"
          rel="noopener"
          >Buka situs</a
        >
        ${
          opts.studioOrigin
            ? html`<a
                  class="btn"
                  href="${opts.studioOrigin}/w/${w.id}"
                  target="_blank"
                  rel="noopener"
                  >Buka di Studio</a
                >
                <a
                  class="btn"
                  href="${opts.studioOrigin}/w/${w.id}/analytics"
                  target="_blank"
                  rel="noopener"
                  >Analitik lengkap (login)</a
                >`
            : ''
        }
      </p>
      <section aria-labelledby="visits-title">
        <div style="display:flex;justify-content:space-between;gap:1rem;flex-wrap:wrap">
          <h2 id="visits-title">Kunjungan · ${number.format(detail.totals.views)}</h2>
          ${rangeLinks(`/w/${w.id}`, days)}
        </div>
        ${visitsChart(detail.daily, `Kunjungan harian ${w.name}`)}
      </section>
      <section aria-labelledby="top-title">
        <h2 id="top-title">Dokumen terpopuler</h2>
        ${topDocs(opts, detail.topDocuments, false)}
      </section>
      <section aria-labelledby="docs-title">
        <h2 id="docs-title">Semua dokumen</h2>
        ${[...folders.entries()]
          // Dokumen di akar docs/ lebih dulu, lalu folder sesuai abjad.
          .sort(([a], [b]) => (a === '(akar)' ? -1 : b === '(akar)' ? 1 : a.localeCompare(b)))
          .map(
            ([folder, docs]) =>
              html`<h3 class="small muted">${folder}</h3>
                <ul class="list">
                  ${docs.map(
                    (d) =>
                      html`<li class="row">
                        <span class="grow"
                          >${d.title} <span class="muted small">· ${d.path}</span></span
                        >
                        <span class="muted small">${fmtDate(d.updatedAt)}</span>
                        ${docActions(opts, w.id, siteUrl(opts.siteBaseUrl, w.id, d.readerPath), d.path)}
                      </li>`,
                  )}
                </ul>`,
          )}
      </section>`;
    return send(c, page(w.name, body));
  });

  app.get('/cari', async (c) => {
    const q = SearchQuery.parse(c.req.query('q') ?? '').trim();
    const hits = q ? await opts.service.search(q) : [];
    const body = html` <h1>Pencarian</h1>
      ${
        !q
          ? html`<p class="muted">Ketik kata kunci di kotak pencarian di atas.</p>`
          : hits.length === 0
            ? html`<p class="muted">Tidak ada dokumen yang cocok dengan “${q}”.</p>`
            : html`<p class="muted small">${number.format(hits.length)} hasil untuk “${q}”</p>
                <ol class="list">
                  ${hits.map(
                    (h) =>
                      html`<li class="row">
                        <span class="grow"
                          ><b>${h.title}</b>
                          <span class="muted small">· ${h.workspaceName} · ${h.path}</span>
                          ${h.snippet ? html`<br /><span class="small">${h.snippet}</span>` : ''}</span
                        >
                        ${docActions(opts, h.workspaceId, siteUrl(opts.siteBaseUrl, h.workspaceId, h.readerPath), h.path)}
                      </li>`,
                  )}
                </ol>`
      }`;
    return send(c, page(q ? `Cari: ${q}` : 'Pencarian', body, q));
  });

  // Isi awal panel pratinjau.
  app.get('/_portal/pratinjau', (c) =>
    c.body(
      html`<!doctype html>
        <html lang="id">
          <head>
            <meta charset="utf-8" />
            <style>
              body {
                font:
                  14px system-ui,
                  sans-serif;
                color: #5f5f69;
                display: grid;
                place-items: center;
                height: 90vh;
                margin: 0;
                text-align: center;
                padding: 1rem;
              }
              @media (prefers-color-scheme: dark) {
                body {
                  background: #09090b;
                  color: #a1a1aa;
                }
              }
            </style>
          </head>
          <body>
            <p>
              Klik <b>Pratinjau</b> pada workspace atau dokumen untuk menampilkannya di sini tanpa
              pindah tab.
            </p>
          </body>
        </html>`.value,
      200,
      headers,
    ),
  );

  // Indeks lama.
  app.get('/sites', (c) => c.redirect('/', 301));
  app.get('/sites/', (c) => c.redirect('/', 301));

  return app;
}
