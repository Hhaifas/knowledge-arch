import * as z from 'zod';

/** Nama berkas konfigurasi situs di root workspace (SPEC 4). */
export const SITE_CONFIG_FILE = 'knowledge-arch.config.json';

/**
 * Tautan yang aman disajikan reader: URL http(s)/mailto, atau path internal `/...`.
 * Skema lain (mis. `javascript:`) ditolak agar konfigurasi tidak bisa menyisipkan skrip.
 */
const SafeHref = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine(
    (href) =>
      (/^\/(?!\/)/.test(href) || /^(https?:\/\/|mailto:)/i.test(href)) && !/[\s<>"']/.test(href),
    'Tautan harus diawali https://, http://, mailto:, atau / (path di situs)',
  );

const Label = z.string().trim().min(1).max(60);

export const LinkItemSchema = z.strictObject({
  label: Label,
  href: SafeHref,
});

export const NavbarItemSchema = LinkItemSchema.extend({
  position: z.enum(['left', 'right']).default('left'),
});

/**
 * Konfigurasi situs reader per workspace: data saja, tidak ada kode. Reader memetakan nilai
 * ini ke `docusaurus.config.ts` (lihat `toDocusaurusOverrides`). Studio menulisnya lewat
 * halaman Settings (builder navbar/footer/sidebar, SPEC 5.4 no. 14).
 */
export const SiteConfigSchema = z.strictObject({
  title: z.string().trim().min(1).max(80).optional(),
  tagline: z.string().trim().max(160).optional(),
  /** Domain publik situs (origin tanpa path), mis. `https://docs.contoh.com`. */
  url: z
    .url({ protocol: /^https?$/ })
    .refine((u) => {
      const parsed = new URL(u);
      return parsed.pathname === '/' && !parsed.search && !parsed.hash;
    }, 'Isi hanya origin, tanpa path (mis. https://docs.contoh.com)')
    .optional(),
  navbar: z
    .strictObject({
      title: z.string().trim().max(60).optional(),
      items: z.array(NavbarItemSchema).max(10).default([]),
    })
    .optional(),
  footer: z
    .strictObject({
      style: z.enum(['light', 'dark']).default('light'),
      copyright: z.string().trim().max(200).optional(),
      links: z
        .array(z.strictObject({ title: Label, items: z.array(LinkItemSchema).max(10) }))
        .max(4)
        .default([]),
    })
    .optional(),
  sidebar: z
    .strictObject({
      hideable: z.boolean().default(true),
      autoCollapseCategories: z.boolean().default(false),
    })
    .optional(),
});

export type SiteConfig = z.infer<typeof SiteConfigSchema>;
export type SiteConfigInput = z.input<typeof SiteConfigSchema>;

export type ParsedSiteConfig = { ok: true; config: SiteConfig } | { ok: false; error: string };

/** Urai isi berkas konfigurasi (JSON) dan validasi. */
export function parseSiteConfig(text: string): ParsedSiteConfig {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    return { ok: false, error: `JSON tidak valid: ${(error as Error).message}` };
  }
  const parsed = SiteConfigSchema.safeParse(data);
  if (!parsed.success) {
    return { ok: false, error: z.prettifyError(parsed.error) };
  }
  return { ok: true, config: parsed.data };
}

/** Bentuk berkas yang ditulis studio/API: JSON rapi, 2 spasi, diakhiri newline. */
export function serializeSiteConfig(config: SiteConfig): string {
  return `${JSON.stringify(config, null, 2)}\n`;
}

interface DocusaurusLink {
  label: string;
  href?: string;
  to?: string;
}

function link(item: { label: string; href: string }): DocusaurusLink {
  // Path internal lewat router (`to`), URL luar lewat `href` (dibuka sebagai tautan biasa).
  return item.href.startsWith('/') ? { label: item.label, to: item.href } : item;
}

/** Nilai yang ditimpakan reader ke konfigurasi Docusaurus bawaannya. */
export function toDocusaurusOverrides(config: SiteConfig) {
  return {
    title: config.title,
    tagline: config.tagline,
    url: config.url?.replace(/\/$/, ''),
    navbar: config.navbar && {
      title: config.navbar.title ?? config.title,
      items: config.navbar.items.map((item) => ({ ...link(item), position: item.position })),
    },
    footer: config.footer && {
      style: config.footer.style,
      copyright: config.footer.copyright,
      links: config.footer.links.map((group) => ({
        title: group.title,
        items: group.items.map(link),
      })),
    },
    sidebar: config.sidebar,
  };
}
