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
