import { describe, expect, it } from 'vitest';
import {
  parseSiteConfig,
  serializeSiteConfig,
  toDocusaurusOverrides,
  type SiteConfig,
} from './site-config';

const full = {
  title: 'Dok Tim',
  tagline: 'Panduan internal',
  url: 'https://docs.contoh.com',
  navbar: {
    items: [
      { label: 'Mulai', href: '/getting-started', position: 'left' },
      { label: 'GitHub', href: 'https://github.com/contoh', position: 'right' },
    ],
  },
  footer: {
    style: 'dark',
    copyright: '© Tim',
    links: [{ title: 'Kontak', items: [{ label: 'Email', href: 'mailto:tim@contoh.com' }] }],
  },
  sidebar: { hideable: false, autoCollapseCategories: true },
};

describe('konfigurasi situs', () => {
  it('menerima konfigurasi lengkap dan memetakannya ke Docusaurus', () => {
    const parsed = parseSiteConfig(JSON.stringify(full));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const overrides = toDocusaurusOverrides(parsed.config);
    expect(overrides.navbar).toEqual({
      title: 'Dok Tim',
      items: [
        { label: 'Mulai', to: '/getting-started', position: 'left' },
        { label: 'GitHub', href: 'https://github.com/contoh', position: 'right' },
      ],
    });
    expect(overrides.footer?.links[0]?.items[0]).toEqual({
      label: 'Email',
      href: 'mailto:tim@contoh.com',
    });
    expect(overrides.url).toBe('https://docs.contoh.com');
  });

  it('menolak tautan berbahaya, field tak dikenal, dan URL dengan path', () => {
    const bad = (config: unknown) => parseSiteConfig(JSON.stringify(config)).ok;
    expect(bad({ navbar: { items: [{ label: 'x', href: 'javascript:alert(1)' }] } })).toBe(false);
    expect(bad({ navbar: { items: [{ label: 'x', href: '//evil.example' }] } })).toBe(false);
    expect(bad({ navbar: { items: [{ label: 'x', href: '/a" onclick="x' }] } })).toBe(false);
    expect(bad({ themeConfig: { x: 1 } })).toBe(false);
    expect(bad({ url: 'https://docs.contoh.com/sub' })).toBe(false);
    expect(bad({ url: 'ftp://docs.contoh.com' })).toBe(false);
    expect(parseSiteConfig('{bukan json').ok).toBe(false);
  });

  it('serialisasi stabil (2 spasi + newline) dan bisa diurai lagi', () => {
    const config: SiteConfig = { title: 'A' };
    const text = serializeSiteConfig(config);
    expect(text).toBe('{\n  "title": "A"\n}\n');
    expect(parseSiteConfig(text)).toEqual({ ok: true, config });
  });
});
