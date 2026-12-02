import { describe, expect, it } from 'vitest';
import { READER_FRAME_SANDBOX, parseReaderMessage, readerOrigin } from './reader-bridge';

const WS = '0b3e4c8a-1f2d-4e5f-8a9b-0c1d2e3f4a5b';
const ORIGIN = 'http://localhost:3003';
const message = {
  type: 'ka:reader-page',
  version: 1,
  site: WS,
  path: `/sites/${WS}/panduan`,
  source: 'docs/panduan.md',
  title: 'Panduan',
};

describe('reader-bridge', () => {
  it('origin situs dari template reader', () => {
    expect(readerOrigin('http://localhost:3003/sites/{id}', WS)).toBe(ORIGIN);
    expect(readerOrigin('http://localhost:3001', WS)).toBe('http://localhost:3001');
    expect(readerOrigin('bukan url', WS)).toBeNull();
  });

  it('menerima pesan valid dari origin yang diharapkan saja', () => {
    expect(parseReaderMessage({ origin: ORIGIN, data: message }, ORIGIN)).toEqual(message);
    expect(
      parseReaderMessage({ origin: 'https://evil.example', data: message }, ORIGIN),
    ).toBeNull();
    expect(parseReaderMessage({ origin: ORIGIN, data: message }, null)).toBeNull();
  });

  it('menolak bentuk yang salah dan source yang keluar dari docs/', () => {
    for (const data of [
      null,
      'ka:reader-page',
      { ...message, type: 'lain' },
      { ...message, version: 2 },
      { ...message, path: 'javascript:alert(1)' },
      { ...message, source: '../.env' },
      { ...message, source: 'docs/../../rahasia.md' },
    ]) {
      expect(parseReaderMessage({ origin: ORIGIN, data }, ORIGIN), JSON.stringify(data)).toBeNull();
    }
  });

  it('sandbox tidak mengizinkan navigasi halaman studio', () => {
    expect(READER_FRAME_SANDBOX).not.toContain('allow-top-navigation');
    expect(READER_FRAME_SANDBOX).toContain('allow-scripts');
  });
});
