import path from 'node:path';

/**
 * Konfigurasi pelacak kunjungan reader (D-057) yang ditanam di `customFields`. Hanya data
 * tervalidasi; kosong = pelacak mati.
 */
export interface AnalyticsFields {
  kaSiteId: string | null;
  kaAnalyticsUrl: string | null;
  /** Prefiks `metadata.source` Docusaurus untuk folder docs workspace (`@site/...`). */
  kaDocsSource: string;
  /** Satu-satunya origin penerima pesan navigasi saat situs disematkan studio (D-059). */
  kaStudioOrigin: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** `data/workspaces/<id>/main`: worktree workspace yang dibaca dev reader. */
const WORKTREE = /[\\/]workspaces[\\/]([0-9a-f-]{36})[\\/]main[\\/]?$/i;

function analyticsUrl(value: string | undefined): string | null {
  const url = value?.trim();
  if (!url) return null;
  if (/^\/(?!\/)[A-Za-z0-9_./-]*$/.test(url)) return url;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}

export function resolveAnalytics(
  options: { siteDir: string; workspaceRoot: string; docsDir: string },
  env: NodeJS.ProcessEnv = process.env,
): AnalyticsFields {
  const explicit = env.KA_SITE_ID?.trim();
  // Dev reader yang membaca worktree workspace: ID diambil dari nama folder.
  const siteId = explicit || WORKTREE.exec(options.workspaceRoot)?.[1] || '';
  const devDefault =
    env.KA_ISOLATED_BUILD === '1'
      ? undefined
      : `http://localhost:${env.SITES_PORT || 3003}/__ka/hit`;
  const url = analyticsUrl(env.KA_ANALYTICS_URL ?? devDefault);
  const known = UUID.test(siteId);
  const relDocs = path.relative(options.siteDir, options.docsDir).split(path.sep).join('/');
  return {
    kaSiteId: known ? siteId.toLowerCase() : null,
    kaAnalyticsUrl: known && env.SITES_PORT !== '0' ? url : null,
    kaDocsSource: `@site/${relDocs}/`,
    kaStudioOrigin: studioOrigin(
      env.KA_STUDIO_ORIGIN ??
        (env.KA_ISOLATED_BUILD === '1' ? undefined : env.STUDIO_ORIGIN || 'http://localhost:3002'),
    ),
  };
}

/** Origin studio (http/https saja); tanpa path, agar cocok persis dengan `event.origin`. */
function studioOrigin(value: string | undefined): string | null {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : null;
  } catch {
    return null;
  }
}
