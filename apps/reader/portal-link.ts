/**
 * Tautan navbar "Semua dokumentasi" ke portal publik (D-062, D-063). Opsional: aktif hanya bila
 * `KA_PORTAL_URL` diisi (path `/...` di origin situs, atau URL http/https).
 *
 * Dirender sebagai item `html` (bukan `href`) agar Docusaurus tidak menambahkan `baseUrl` ke path
 * root, tidak menavigasi lewat router SPA (portal bukan halaman situs), dan tidak membuka tab baru.
 */
export type PortalNavItem = {
  type: 'html';
  position: 'right';
  value: string;
};

export const PORTAL_LABEL = 'Semua dokumentasi';

function portalUrl(value: string | undefined): string | null {
  const url = value?.trim();
  if (!url) return null;
  if (/^\/(?!\/)[A-Za-z0-9_./~-]*$/.test(url)) return url;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}

const escapeAttr = (value: string) => value.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

export function portalNavItem(env: NodeJS.ProcessEnv = process.env): PortalNavItem | null {
  const url = portalUrl(env.KA_PORTAL_URL);
  if (!url) return null;
  return {
    type: 'html',
    position: 'right',
    value: `<a class="navbar__item navbar__link" href="${escapeAttr(url)}">${PORTAL_LABEL}</a>`,
  };
}
