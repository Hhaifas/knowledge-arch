import { describe, expect, it } from 'vitest';
import { DEV_LANDING_URL, portalNavItem } from '../portal-link';

describe('portalNavItem', () => {
  it('dev reader tanpa KA_PORTAL_URL kembali ke landing studio dev', () => {
    expect(portalNavItem({})).toEqual({
      type: 'html',
      position: 'left',
      value: `<a class="navbar__item navbar__link" href="${DEV_LANDING_URL}">← Beranda</a>`,
    });
  });

  it('string kosong mematikan tautan', () => {
    expect(portalNavItem({ KA_PORTAL_URL: '' })).toBeNull();
    expect(portalNavItem({ KA_PORTAL_URL: '  ' })).toBeNull();
  });

  it('path di origin situs dan URL http(s) menjadi tautan biasa tanpa baseUrl', () => {
    expect(portalNavItem({ KA_PORTAL_URL: '/' })?.value).toContain('href="/"');
    expect(portalNavItem({ KA_PORTAL_URL: 'https://docs.example.com/welcome' })?.value).toContain(
      'href="https://docs.example.com/welcome"',
    );
  });

  it('menolak skema berbahaya, //host, dan karakter yang bisa keluar dari atribut', () => {
    for (const value of [
      'javascript:alert(1)',
      '//evil.example/',
      '/"><script>',
      'data:text/html,x',
    ]) {
      expect(portalNavItem({ KA_PORTAL_URL: value })).toBeNull();
    }
    // URL absolut dinormalisasi `new URL`: tanda kutip di-escape, tidak keluar dari atribut.
    expect(portalNavItem({ KA_PORTAL_URL: 'https://x.example/?a="b' })?.value).not.toContain('"b');
  });
});
