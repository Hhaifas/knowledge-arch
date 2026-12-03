import { describe, expect, it } from 'vitest';
import { portalNavItem } from '../portal-link';

describe('portalNavItem', () => {
  it('mati secara default', () => {
    expect(portalNavItem({})).toBeNull();
    expect(portalNavItem({ KA_PORTAL_URL: '  ' })).toBeNull();
  });

  it('path di origin situs dan URL http(s) menjadi tautan biasa tanpa baseUrl', () => {
    expect(portalNavItem({ KA_PORTAL_URL: '/' })).toEqual({
      type: 'html',
      position: 'right',
      value: '<a class="navbar__item navbar__link" href="/">Semua dokumentasi</a>',
    });
    expect(portalNavItem({ KA_PORTAL_URL: 'https://docs.example.com/' })?.value).toContain(
      'href="https://docs.example.com/"',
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
