import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from '../test/harness.ts';

let h: Harness;

beforeAll(async () => {
  h = await createHarness({ AUTH_RATE_LIMIT_PER_MINUTE: '8' });
});

afterAll(async () => {
  await h?.cleanup();
});

describe('auth email + password', () => {
  it('sign up memberi sesi yang dikenali endpoint lain', async () => {
    const user = await h.signUp('Sari');
    const session = await h.request('GET', '/auth/get-session', { user });
    expect(session.status).toBe(200);
    expect(session.json.user).toMatchObject({ id: user.id, name: 'Sari' });
    expect((await h.request('GET', '/workspaces', { user })).status).toBe(200);
  });

  it('password salah ditolak', async () => {
    const user = await h.signUp('Budi');
    const res = await h.request('POST', '/auth/sign-in/email', {
      body: { email: user.email, password: 'salah-sekali-123' },
    });
    expect(res.status).toBe(401);
  });

  it('cookie palsu tidak memberi akses', async () => {
    const res = await h.request('GET', '/workspaces', {
      user: { id: 'x', email: 'x', cookie: 'better-auth.session_token=palsu' },
    });
    expect(res.status).toBe(401);
  });

  it('endpoint auth dibatasi per IP → 429', async () => {
    let last = 0;
    for (let i = 0; i < 10; i++) {
      last = (
        await h.request('POST', '/auth/sign-in/email', {
          body: { email: 'tidak@ada.com', password: 'apa-saja-123' },
        })
      ).status;
    }
    expect(last).toBe(429);
  });
});
