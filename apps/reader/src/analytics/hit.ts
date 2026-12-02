/** Payload kunjungan untuk `/__ka/hit` (D-057). Fungsi murni agar mudah dites. */
export interface Hit {
  site: string;
  path: string;
  source?: string;
  referrer?: string;
}

/** `@site/../ws/docs/a/b.md` → `docs/a/b.md`; null bila di luar folder docs workspace. */
export function sourcePath(metadataSource: string, docsPrefix: string): string | null {
  if (!metadataSource.startsWith(docsPrefix)) return null;
  const rel = metadataSource.slice(docsPrefix.length);
  return /\.mdx?$/i.test(rel) && !rel.split('/').includes('..') ? `docs/${rel}` : null;
}

export function buildHit(input: {
  siteId: string;
  pathname: string;
  metadataSource: string;
  docsPrefix: string;
  referrer: string;
}): Hit {
  const source = sourcePath(input.metadataSource, input.docsPrefix);
  return {
    site: input.siteId,
    path: input.pathname.slice(0, 512),
    ...(source && { source }),
    ...(input.referrer && { referrer: input.referrer.slice(0, 2048) }),
  };
}

/** Kirim lewat sendBeacon (text/plain: tanpa preflight, tanpa cookie lintas origin). */
export function sendHit(url: string, hit: Hit): void {
  const body = JSON.stringify(hit);
  try {
    if (navigator.sendBeacon?.(url, new Blob([body], { type: 'text/plain' }))) return;
  } catch {
    // Diblokir ekstensi/kebijakan: lanjut ke fetch.
  }
  void fetch(url, {
    method: 'POST',
    body,
    keepalive: true,
    credentials: 'omit',
    mode: 'no-cors',
    headers: { 'Content-Type': 'text/plain' },
  }).catch(() => undefined);
}

/**
 * Pesan navigasi untuk studio yang menyematkan situs (panel Reader di dashboard, D-059).
 * Hanya informasi yang sudah publik di halaman; studio memvalidasi origin dan bentuknya.
 */
export interface ReaderPageMessage {
  type: 'ka:reader-page';
  version: 1;
  site: string | null;
  path: string;
  source: string | null;
  title: string;
}

export function readerPageMessage(input: {
  siteId: string | null;
  pathname: string;
  metadataSource: string;
  docsPrefix: string;
  title: string;
}): ReaderPageMessage {
  return {
    type: 'ka:reader-page',
    version: 1,
    site: input.siteId,
    path: input.pathname.slice(0, 512),
    source: sourcePath(input.metadataSource, input.docsPrefix),
    title: input.title.slice(0, 200),
  };
}

/** Kirim ke induk hanya bila disematkan dan target origin diketahui (tidak pernah ke `*`). */
export function notifyParent(studioOrigin: string, message: ReaderPageMessage): void {
  if (window.parent === window) return;
  try {
    window.parent.postMessage(message, studioOrigin);
  } catch {
    // Induk bukan studio: browser menolak diam-diam.
  }
}
