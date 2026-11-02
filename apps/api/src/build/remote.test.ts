import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { loadEnv } from '../env.ts';
import { guardApproved, siteBaseUrl } from './docusaurus-runner.ts';
import { createBuilderServer, createRemoteRunner } from './remote.ts';

const TOKEN = 't'.repeat(40);
const WS = '00000000-0000-4000-8000-000000000001';

let server: Server | null = null;

async function start(runner: (id: string) => Promise<{ commit: string }>): Promise<string> {
  server = createBuilderServer({ runner, token: TOKEN });
  await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server?.address() as AddressInfo).port}`;
}

afterEach(async () => {
  await new Promise((resolve) => (server ? server.close(resolve) : resolve(null)));
  server = null;
});

describe('builder terisolasi (D-048)', () => {
  it('runner remote meneruskan build dan hasilnya', async () => {
    const seen: string[] = [];
    const url = await start((id) => {
      seen.push(id);
      return Promise.resolve({ commit: 'abc123' });
    });
    const runner = createRemoteRunner({ url, token: TOKEN, timeoutMs: 1000 });
    await expect(runner(WS)).resolves.toEqual({ commit: 'abc123' });
    expect(seen).toEqual([WS]);
  });

  it('error build diteruskan sebagai pesan', async () => {
    const url = await start(() => Promise.reject(new Error('MDX rusak di docs/a.mdx')));
    const runner = createRemoteRunner({ url, token: TOKEN, timeoutMs: 1000 });
    await expect(runner(WS)).rejects.toThrow('MDX rusak di docs/a.mdx');
  });

  it('token salah, ID tidak valid, dan sibuk ditolak', async () => {
    let release: () => void = () => undefined;
    const url = await start(
      () => new Promise((resolve) => (release = () => resolve({ commit: 'x' }))),
    );
    const post = (body: unknown, token = TOKEN) =>
      fetch(`${url}/build`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    expect((await post({ workspaceId: WS }, 'salah')).status).toBe(401);
    expect((await post({ workspaceId: '../etc' })).status).toBe(400);
    const first = post({ workspaceId: WS });
    await new Promise((r) => setTimeout(r, 50));
    expect((await post({ workspaceId: WS })).status).toBe(409);
    release();
    expect((await first).status).toBe(200);
    expect((await fetch(`${url}/health`)).status).toBe(200);
  });

  it('builder tidak tersedia → error yang jelas', async () => {
    const runner = createRemoteRunner({ url: 'http://127.0.0.1:9', token: TOKEN, timeoutMs: 500 });
    await expect(runner(WS)).rejects.toThrow(/Builder tidak dapat dihubungi/);
  });

  it('persetujuan dicek sebelum builder diminta', async () => {
    let called = false;
    const runner = guardApproved(() => {
      called = true;
      return Promise.resolve({ commit: 'x' });
    }, ['lain']);
    await expect(runner(WS)).rejects.toThrow(/disetujui/);
    expect(called).toBe(false);
  });

  it('baseUrl situs dan validasi env', () => {
    expect(siteBaseUrl(undefined, WS)).toBe('/');
    expect(siteBaseUrl('/{id}/', WS)).toBe(`/${WS}/`);
    const base = { BETTER_AUTH_SECRET: 'x'.repeat(40) };
    expect(() => loadEnv({ ...base, BUILD_RUNNER: 'remote' })).toThrow(/BUILDER_URL/);
    expect(() => loadEnv({ ...base, BUILD_BASE_URL: '//evil/' })).toThrow();
    expect(
      loadEnv({
        ...base,
        BUILD_RUNNER: 'remote',
        BUILDER_URL: 'http://builder:4100',
        BUILDER_TOKEN: TOKEN,
        BUILD_BASE_URL: '/{id}/',
      }).BUILD_RUNNER,
    ).toBe('remote');
  });
});
