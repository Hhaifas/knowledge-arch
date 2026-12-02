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
  const valid = UUID.test(siteId) && url !== null && env.SITES_PORT !== '0';
  const relDocs = path.relative(options.siteDir, options.docsDir).split(path.sep).join('/');
  return {
    kaSiteId: valid ? siteId.toLowerCase() : null,
    kaAnalyticsUrl: valid ? url : null,
    kaDocsSource: `@site/${relDocs}/`,
  };
}
