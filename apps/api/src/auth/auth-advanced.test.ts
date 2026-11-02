import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadEnv } from '../env.ts';
import { createMailer } from '../mail.ts';
import { createHarness, type Harness } from '../test/harness.ts';
import { authMethods } from './auth.ts';

let h: Harness;

beforeAll(async () => {
  h = await createHarness({ GITHUB_CLIENT_ID: 'gh-id', GITHUB_CLIENT_SECRET: 'gh-secret' });
});

afterAll(async () => {
  await h?.cleanup();
});

describe('metode login', () => {
  it('melaporkan metode yang aktif sesuai env', async () => {
    const res = await h.request('GET', '/auth-methods');
    expect(res.json).toEqual({ emailPassword: true, magicLink: true, github: true, google: false });
  });

  it('tanpa SMTP: log di dev, nonaktif di produksi', () => {
    const base = { BETTER_AUTH_SECRET: 'x'.repeat(40) };
    expect(createMailer(loadEnv({ ...base, NODE_ENV: 'development' }))?.kind).toBe('console');
    const prod = loadEnv({ ...base, NODE_ENV: 'production' });
    expect(createMailer(prod)).toBeNull();
    expect(authMethods(prod, null).magicLink).toBe(false);
    expect(createMailer(loadEnv({ ...base, SMTP_URL: 'smtp://localhost:2525' }))?.kind).toBe(
      'smtp',
    );
  });
});

describe('magic link', () => {
  it('mengirim tautan sekali pakai yang memberi sesi', async () => {
    const email = `magic-${Date.now()}@example.com`;
    const send = await h.request('POST', '/auth/sign-in/magic-link', {
      body: { email, callbackURL: `${h.env.STUDIO_ORIGIN}/` },
    });
    expect(send.status).toBe(200);
    const message = h.mailer.sent.at(-1);
    expect(message?.to).toBe(email);
    const url = /https?:\/\/\S+/.exec(message?.text ?? '')?.[0];
    expect(url).toBeDefined();
    const link = new URL(url ?? '');
    expect(link.pathname).toBe('/auth/magic-link/verify');

    const verify = await h.app.request(`${link.pathname}${link.search}`, { redirect: 'manual' });
    expect(verify.status).toBe(302);
    expect(verify.headers.get('location')).toBe(`${h.env.STUDIO_ORIGIN}/`);
    const cookie = verify.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');
    const session = await h.request('GET', '/auth/get-session', {
      user: { id: '', email, cookie },
    });
    expect(session.json.user.email).toBe(email);

    // Tautan yang sama tidak bisa dipakai lagi.
    const again = await h.app.request(`${link.pathname}${link.search}`, { redirect: 'manual' });
    expect(
      again.headers
        .getSetCookie()
        .some((c) => c.includes('session_token=') && !c.includes('Max-Age=0')),
    ).toBe(false);
  });

  it('callbackURL di luar origin studio tidak pernah menjadi tujuan redirect', async () => {
    const res = await h.request('POST', '/auth/sign-in/magic-link', {
      body: { email: `evil-${Date.now()}@example.com`, callbackURL: 'https://evil.example/' },
    });
    if (res.status !== 200) {
      expect(res.status).toBeGreaterThanOrEqual(400); // ditolak saat kirim
      return;
    }
    const url = /https?:\/\/\S+/.exec(h.mailer.sent.at(-1)?.text ?? '')?.[0] ?? '';
    const link = new URL(url);
    const verify = await h.app.request(`${link.pathname}${link.search}`, { redirect: 'manual' });
    expect(verify.headers.get('location') ?? '').not.toContain('evil.example');
  });
});

describe('OAuth', () => {
  it('GitHub aktif: sign-in/social mengarahkan ke GitHub dengan callback API', async () => {
    const res = await h.request('POST', '/auth/sign-in/social', {
      body: { provider: 'github', callbackURL: `${h.env.STUDIO_ORIGIN}/` },
    });
    expect(res.status).toBe(200);
    const url = new URL(res.json.url as string);
    expect(url.origin).toBe('https://github.com');
    expect(url.searchParams.get('client_id')).toBe('gh-id');
    expect(url.searchParams.get('redirect_uri')).toBe(
      `${h.env.BETTER_AUTH_URL}/auth/callback/github`,
    );
  });

  it('Google tidak dikonfigurasi → ditolak', async () => {
    const res = await h.request('POST', '/auth/sign-in/social', {
      body: { provider: 'google', callbackURL: `${h.env.STUDIO_ORIGIN}/` },
    });
    expect(res.status).toBeGreaterThanOrEqual(400);
  });
});
