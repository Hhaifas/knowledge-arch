import { describe, expect, it } from 'vitest';
import { isAllowedComponent } from './allowlist';

describe('allowlist komponen MDX', () => {
  it('menerima komponen terdaftar', () => {
    expect(isAllowedComponent('Tabs')).toBe(true);
    expect(isAllowedComponent('TabItem')).toBe(true);
  });

  it('menolak nama lain, termasuk beda kapitalisasi', () => {
    expect(isAllowedComponent('script')).toBe(false);
    expect(isAllowedComponent('tabs')).toBe(false);
    expect(isAllowedComponent('')).toBe(false);
  });
});
