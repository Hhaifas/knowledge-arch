import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  defaultWorkspacePath,
  loadRootEnv,
  loadSiteConfig,
  resolveBaseUrl,
  resolveWorkspace,
} from '../workspace';

describe('resolveWorkspace', () => {
  it('memakai workspace contoh bila WORKSPACE_PATH kosong', () => {
    expect(resolveWorkspace({})).toEqual({
      root: defaultWorkspacePath,
      docs: path.join(defaultWorkspacePath, 'docs'),
    });
    expect(resolveWorkspace({ WORKSPACE_PATH: '   ' }).root).toBe(defaultWorkspacePath);
  });

  it('mengubah path relatif menjadi absolut', () => {
    const { root, docs } = resolveWorkspace({ WORKSPACE_PATH: 'data/workspaces/demo' });
    expect(path.isAbsolute(root)).toBe(true);
    expect(root).toBe(path.resolve('data/workspaces/demo'));
    expect(docs).toBe(path.join(root, 'docs'));
  });

  it('workspace contoh ada di repo', () => {
    expect(defaultWorkspacePath.endsWith(path.join('examples', 'sample-workspace'))).toBe(true);
  });
});

describe('loadSiteConfig', () => {
  it('membaca konfigurasi valid, mengabaikan yang tidak valid atau tidak ada', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'ka-reader-'));
    try {
      expect(loadSiteConfig(dir)).toEqual({});
      const file = path.join(dir, 'knowledge-arch.config.json');
      writeFileSync(file, JSON.stringify({ title: 'Dok Tim' }));
      expect(loadSiteConfig(dir)).toEqual({ title: 'Dok Tim' });
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      writeFileSync(
        file,
        JSON.stringify({ navbar: { items: [{ label: 'x', href: 'javascript:x' }] } }),
      );
      expect(loadSiteConfig(dir)).toEqual({});
      expect(warn).toHaveBeenCalled();
      warn.mockRestore();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('loadRootEnv', () => {
  it('build terisolasi tidak pernah memuat .env root (secret server)', () => {
    const load = vi.spyOn(process, 'loadEnvFile').mockImplementation(() => undefined);
    loadRootEnv({ KA_ISOLATED_BUILD: '1' });
    expect(load).not.toHaveBeenCalled();
    load.mockRestore();
  });
});

describe('resolveBaseUrl', () => {
  it('default / dan menerima path aman', () => {
    expect(resolveBaseUrl({})).toBe('/');
    expect(resolveBaseUrl({ READER_BASE_URL: '/0e2e-ab_1/' })).toBe('/0e2e-ab_1/');
    expect(resolveBaseUrl({ READER_BASE_URL: '/a/b/' })).toBe('/a/b/');
  });

  it('menolak nilai yang tidak aman', () => {
    for (const bad of ['docs/', '/docs', '//evil/', '/../', "/a'/", '/a b/']) {
      expect(() => resolveBaseUrl({ READER_BASE_URL: bad }), bad).toThrow(/tidak valid/);
    }
  });
});
