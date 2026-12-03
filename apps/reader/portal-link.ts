/**
 * Tautan navbar "← Beranda" kembali ke landing studio (D-063, D-065). Builder API selalu mengisi
 * `KA_PORTAL_URL` (`BUILD_PORTAL_URL`, atau `<STUDIO_ORIGIN>/welcome`); string kosong mematikan
 * tautan. Dev reader `:3001` tanpa variabel itu memakai landing studio dev.
 *
 * Dirender sebagai item `html` (bukan `href`) agar Docusaurus tidak menambahkan `baseUrl` ke path
 * root, tidak menavigasi lewat router SPA (landing bukan halaman situs), dan tidak membuka tab baru.
 */
export type PortalNavItem = {
  type: 'html';
  position: 'left';
  value: string;
};

export const PORTAL_LABEL = '← Beranda';
export const DEV_LANDING_URL = 'http://localhost:3002/welcome';

function portalUrl(value: string): string | null {
  const url = value.trim();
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
  const url = portalUrl(env.KA_PORTAL_URL ?? DEV_LANDING_URL);
  if (!url) return null;
  return {
    type: 'html',
    position: 'left',
    value: `<a class="navbar__item navbar__link" href="${escapeAttr(url)}">${PORTAL_LABEL}</a>`,
  };
}
