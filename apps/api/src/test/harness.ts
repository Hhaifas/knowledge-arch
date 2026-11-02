import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AiProvider } from '../ai/assist.ts';
import { createApp } from '../app.ts';
import { createAuth } from '../auth/auth.ts';
import { BuildQueue, type BuildRunner } from '../build/queue.ts';
import type { Services } from '../context.ts';
import { openDatabase } from '../db/client.ts';
import { loadEnv } from '../env.ts';
import { WorkspaceStorage } from '../git/storage.ts';
import { memoryMailer } from '../mail.ts';
import { SearchService } from '../search/service.ts';

export interface TestUser {
  id: string;
  email: string;
  cookie: string;
}

/** API lengkap untuk test: PGlite in-memory + folder data sementara. */
export async function createHarness(
  envOverrides: Record<string, string> = {},
  buildRunner: BuildRunner = () => Promise.resolve({ commit: 'test' }),
  ai: AiProvider | null = null,
) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'ka-api-'));
  const env = loadEnv({
    NODE_ENV: 'test',
    DATA_DIR: dataDir,
    DATABASE_URL: 'pglite://memory',
    BETTER_AUTH_SECRET: 'test-secret-yang-panjangnya-lebih-dari-32-karakter',
    ...envOverrides,
  });
  const { db, close } = await openDatabase(env.DATABASE_URL);
  const storage = new WorkspaceStorage(env.DATA_DIR);
  const mailer = memoryMailer();
  const services: Services = {
    env,
    db,
    auth: createAuth(db, env, mailer),
    mailer,
    storage,
    builds: new BuildQueue({ runner: buildRunner, debounceMs: 10 }),
    search: new SearchService(storage),
    ai,
  };
  const app = createApp(services);
  let counter = 0;

  async function request(
    method: string,
    url: string,
    options: { user?: TestUser; body?: unknown; headers?: Record<string, string> } = {},
  ) {
    const headers: Record<string, string> = { Origin: env.STUDIO_ORIGIN, ...options.headers };
    if (options.user) headers.Cookie = options.user.cookie;
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await app.request(url, {
      method,
      headers,
      ...(options.body !== undefined && { body: JSON.stringify(options.body) }),
    });
    const text = await res.text();
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = text;
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- body respons bebas bentuk di test
    return { status: res.status, headers: res.headers, json: json as any };
  }

  /** Daftar user baru lewat endpoint Better Auth sungguhan, kembalikan cookie sesinya. */
  async function signUp(name = `User ${++counter}`): Promise<TestUser> {
    const email = `user${counter}-${Date.now()}@example.com`;
    const res = await app.request('/auth/sign-up/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: env.STUDIO_ORIGIN },
      body: JSON.stringify({ name, email, password: 'kata-sandi-kuat-123' }),
    });
    if (res.status !== 200) throw new Error(`Sign up gagal: ${res.status} ${await res.text()}`);
    const body = (await res.json()) as { user: { id: string } };
    const cookie = res.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');
    return { id: body.user.id, email, cookie };
  }

  async function cleanup() {
    services.builds.dispose();
    await close();
    await rm(dataDir, { recursive: true, force: true });
  }

  return { app, services, env, mailer, request, signUp, cleanup };
}

export type Harness = Awaited<ReturnType<typeof createHarness>>;
