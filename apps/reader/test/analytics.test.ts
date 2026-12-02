import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveAnalytics } from '../analytics';
import { buildHit, readerPageMessage, sourcePath } from '../src/analytics/hit';

const ID = '0b3e4c8a-1f2d-4e5f-8a9b-0c1d2e3f4a5b';
const siteDir = path.resolve('apps/reader');
const worktree = path.resolve('data', 'workspaces', ID, 'main');
const options = { siteDir, workspaceRoot: worktree, docsDir: path.join(worktree, 'docs') };

describe('resolveAnalytics', () => {
  it('build antrean: ID dan URL dari env', () => {
    const fields = resolveAnalytics(options, {
      KA_ISOLATED_BUILD: '1',
      KA_SITE_ID: ID,
      KA_ANALYTICS_URL: '/__ka/hit',
    });
    expect(fields).toMatchObject({ kaSiteId: ID, kaAnalyticsUrl: '/__ka/hit' });
    expect(fields.kaDocsSource).toMatch(/^@site\/.*\/docs\/$/);
  });

  it('dev reader: ID dari folder worktree, URL default ke listener situs', () => {
    expect(resolveAnalytics(options, { SITES_PORT: '3999' })).toMatchObject({
      kaSiteId: ID,
      kaAnalyticsUrl: 'http://localhost:3999/__ka/hit',
    });
  });

  it('mati bila ID tidak diketahui, URL tidak valid, atau listener situs dimatikan', () => {
    const sample = { ...options, workspaceRoot: path.resolve('examples/sample-workspace') };
    expect(resolveAnalytics(sample, {}).kaSiteId).toBeNull();
    expect(
      resolveAnalytics(options, { KA_SITE_ID: ID, KA_ANALYTICS_URL: 'javascript:alert(1)' })
        .kaAnalyticsUrl,
    ).toBeNull();
    expect(
      resolveAnalytics(options, { KA_ANALYTICS_URL: '//evil.example/x' }).kaAnalyticsUrl,
    ).toBeNull();
    expect(resolveAnalytics(options, { SITES_PORT: '0' }).kaAnalyticsUrl).toBeNull();
  });

  it('origin studio untuk jembatan navigasi: hanya origin http(s), tanpa path', () => {
    expect(resolveAnalytics(options, {}).kaStudioOrigin).toBe('http://localhost:3002');
    expect(
      resolveAnalytics(options, { STUDIO_ORIGIN: 'https://studio.contoh.id/' }).kaStudioOrigin,
    ).toBe('https://studio.contoh.id');
    // Build antrean: hanya dari KA_STUDIO_ORIGIN yang diteruskan builder (bukan .env server).
    expect(
      resolveAnalytics(options, { KA_ISOLATED_BUILD: '1', STUDIO_ORIGIN: 'http://x.test' })
        .kaStudioOrigin,
    ).toBeNull();
    expect(
      resolveAnalytics(options, { KA_ISOLATED_BUILD: '1', KA_STUDIO_ORIGIN: 'http://x.test:3002' })
        .kaStudioOrigin,
    ).toBe('http://x.test:3002');
    expect(
      resolveAnalytics(options, { KA_STUDIO_ORIGIN: 'javascript:x' }).kaStudioOrigin,
    ).toBeNull();
    expect(resolveAnalytics(options, { KA_STUDIO_ORIGIN: '' }).kaStudioOrigin).toBeNull();
  });
});

describe('readerPageMessage', () => {
  it('membawa site, path, source, dan judul', () => {
    expect(
      readerPageMessage({
        siteId: ID,
        pathname: '/sites/x/panduan',
        metadataSource: '@site/ws/docs/panduan.md',
        docsPrefix: '@site/ws/docs/',
        title: 'Panduan',
      }),
    ).toEqual({
      type: 'ka:reader-page',
      version: 1,
      site: ID,
      path: '/sites/x/panduan',
      source: 'docs/panduan.md',
      title: 'Panduan',
    });
  });
});

describe('hit', () => {
  const prefix = '@site/../../data/ws/docs/';

  it('memetakan metadata.source ke path file workspace', () => {
    expect(sourcePath(`${prefix}panduan/intro.md`, prefix)).toBe('docs/panduan/intro.md');
    expect(sourcePath('@site/lain/intro.md', prefix)).toBeNull();
    expect(sourcePath(`${prefix}../rahasia.md`, prefix)).toBeNull();
  });

  it('membentuk payload ringkas', () => {
    expect(
      buildHit({
        siteId: ID,
        pathname: '/panduan/intro',
        metadataSource: `${prefix}panduan/intro.mdx`,
        docsPrefix: prefix,
        referrer: '',
      }),
    ).toEqual({ site: ID, path: '/panduan/intro', source: 'docs/panduan/intro.mdx' });
  });
});
