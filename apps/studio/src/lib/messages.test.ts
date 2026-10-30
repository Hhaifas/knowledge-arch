import { describe, expect, it } from 'vitest';
import en from '../../messages/en.json';
import id from '../../messages/id.json';

function keys(obj: object, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    v && typeof v === 'object' ? keys(v as object, `${prefix}${k}.`) : [`${prefix}${k}`],
  );
}

describe('pesan i18n', () => {
  it('Indonesia dan Inggris punya kunci yang sama', () => {
    expect(keys(en).sort()).toEqual(keys(id).sort());
  });

  it('tidak ada pesan kosong', () => {
    for (const messages of [id, en]) {
      const flat = keys(messages);
      for (const key of flat) {
        const value = key
          .split('.')
          .reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], messages);
        expect(String(value).trim(), key).not.toBe('');
      }
    }
  });
});
