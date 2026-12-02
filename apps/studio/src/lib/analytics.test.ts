import { describe, expect, it } from 'vitest';
import {
  activityTotal,
  editorHref,
  niceMax,
  readerUrlForSource,
  readerUrlForVisit,
  roundedTopBar,
} from './analytics';

const WS = '0b3e4c8a-1f2d-4e5f-8a9b-0c1d2e3f4a5b';

describe('analytics', () => {
  it('niceMax', () => {
    expect([0, 1, 3, 7, 12, 48, 51, 999].map(niceMax)).toEqual([1, 1, 5, 10, 20, 50, 100, 1000]);
  });

  it('activityTotal', () => {
    expect(activityTotal({ edits: 2, uploads: 1, publishes: 0, builds: 3 })).toBe(6);
  });

  it('URL panel Reader dari kunjungan dan dari file', () => {
    expect(readerUrlForVisit('http://localhost:3003', `/sites/${WS}/panduan`)).toBe(
      `http://localhost:3003/sites/${WS}/panduan`,
    );
    expect(readerUrlForVisit('http://localhost:3003', '//evil.example')).toBeNull();
    expect(readerUrlForVisit(null, '/a')).toBeNull();
    expect(
      readerUrlForSource('http://localhost:3003/sites/{id}', WS, 'docs/01-mulai/index.md'),
    ).toBe(`http://localhost:3003/sites/${WS}/mulai`);
    expect(readerUrlForSource('http://localhost:3003/sites/{id}', WS, 'README.md')).toBeNull();
  });

  it('editorHref meng-encode path', () => {
    expect(editorHref(WS, 'docs/a b.md')).toBe(`/w/${WS}?path=docs%2Fa+b.md`);
  });

  it('roundedTopBar: radius dibatasi tinggi dan lebar', () => {
    expect(roundedTopBar(0, 10, 8, 20, 4)).toBe('M0,30 V14 Q0,10 4,10 H4 Q8,10 8,14 V30 Z');
    expect(roundedTopBar(0, 10, 8, 2, 4)).toContain('V12');
  });
});
