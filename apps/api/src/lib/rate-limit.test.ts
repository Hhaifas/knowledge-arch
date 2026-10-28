import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { rateLimit } from './rate-limit.ts';

function setup(limit: number) {
  let time = 0;
  const app = new Hono();
  app.use(
    rateLimit({
      windowMs: 1000,
      limit,
      key: (c) => c.req.header('x-client') ?? 'anon',
      now: () => time,
    }),
  );
  app.get('/', (c) => c.text('ok'));
  return {
    app,
    advance: (ms: number) => {
      time += ms;
    },
  };
}

describe('rateLimit', () => {
  it('menolak dengan 429 setelah melewati batas, lalu pulih di jendela berikutnya', async () => {
    const { app, advance } = setup(2);
    expect((await app.request('/')).status).toBe(200);
    expect((await app.request('/')).status).toBe(200);
    const blocked = await app.request('/');
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).toBe('1');

    advance(1000);
    expect((await app.request('/')).status).toBe(200);
  });

  it('menghitung terpisah per kunci', async () => {
    const { app } = setup(1);
    expect((await app.request('/', { headers: { 'x-client': 'a' } })).status).toBe(200);
    expect((await app.request('/', { headers: { 'x-client': 'b' } })).status).toBe(200);
    expect((await app.request('/', { headers: { 'x-client': 'a' } })).status).toBe(429);
  });
});
