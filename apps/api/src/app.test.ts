import { describe, expect, it } from 'vitest';
import { createApp } from './app.ts';
import { loadEnv } from './env.ts';

const app = createApp(loadEnv({ NODE_ENV: 'test' }));

describe('GET /health', () => {
  it('mengembalikan status ok', async () => {
    const res = await app.request('/health');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string; service: string };
    expect(body).toMatchObject({ status: 'ok', service: 'knowledge-arch-api' });
  });

  it('mengizinkan CORS hanya dari origin studio', async () => {
    const allowed = await app.request('/health', { headers: { Origin: 'http://localhost:3002' } });
    expect(allowed.headers.get('access-control-allow-origin')).toBe('http://localhost:3002');

    const other = await app.request('/health', { headers: { Origin: 'http://evil.example' } });
    expect(other.headers.get('access-control-allow-origin')).toBeNull();
  });
});

describe('route tidak dikenal', () => {
  it('mengembalikan 404 JSON', async () => {
    const res = await app.request('/tidak-ada');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
  });
});

describe('loadEnv', () => {
  it('memakai default port 4000', () => {
    expect(loadEnv({}).API_PORT).toBe(4000);
  });

  it('menolak port tidak valid', () => {
    expect(() => loadEnv({ API_PORT: 'abc' })).toThrow(/env tidak valid/);
  });
});
