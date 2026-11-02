import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
// Klien studio diuji terhadap hub sungguhan (integrasi lintas app, hanya di test).
import { CollabClient, LOCAL_ORIGIN, applyTextUpdate } from '../../../studio/src/lib/collab.ts';
import { WorkspaceStorage } from '../git/storage.ts';
import { CollabHub } from './hub.ts';

const ORIGIN = 'http://localhost:3002';
const alice = { name: 'Alice', email: 'alice@example.com' };

let dataDir: string;
let storage: WorkspaceStorage;
let hub: CollabHub;
let server: Server;
let url: string;
let ws: string;
const clients: CollabClient[] = [];

class TestSocket extends WebSocket {
  constructor(address: string) {
    super(address, { headers: { origin: ORIGIN } });
  }
}

function createHub() {
  return new CollabHub({
    storage,
    allowedOrigins: [ORIGIN],
    maxFileBytes: 1024 * 1024,
    roomTtlMs: 50,
    authorize: () =>
      Promise.resolve({ status: 'ok', user: { id: 'u1', name: 'Alice' }, canWrite: true }),
  });
}

beforeAll(async () => {
  dataDir = await mkdtemp(path.join(os.tmpdir(), 'ka-collab-client-'));
  storage = new WorkspaceStorage(dataDir);
  hub = createHub();
  server = createServer((_req, res) => res.writeHead(404).end());
  server.on('upgrade', (req, socket, head: Buffer) => {
    if (!hub.handleUpgrade(req, socket, head)) socket.destroy();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/collab`;
});

afterAll(async () => {
  await hub.close();
  await new Promise((resolve) => server.close(resolve));
  await rm(dataDir, { recursive: true, force: true });
});

beforeEach(async () => {
  ws = randomUUID();
  await storage.create(ws, { author: alice, files: { 'docs/a.md': 'awal\n' } });
});

afterEach(() => {
  for (const c of clients.splice(0)) c.destroy();
});

function client(options: { connectTimeoutMs?: number } = {}) {
  const c = new CollabClient({
    url,
    workspaceId: ws,
    branch: 'main',
    path: 'docs/a.md',
    WebSocketPolyfill: TestSocket as unknown as typeof globalThis.WebSocket,
    ...options,
  });
  clients.push(c);
  return c;
}

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('Nilai tidak ada');
  return value;
}

async function until(check: () => boolean, timeoutMs = 8000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error('Waktu habis menunggu kondisi');
    await new Promise((r) => setTimeout(r, 10));
  }
}

/** Simulasi API restart: semua room hilang, koneksi putus. */
async function restartHub(whileDown?: () => Promise<void>) {
  await hub.close();
  // Tanpa hub, upgrade ditolak (socket ditutup) dan klien terus mencoba lagi.
  hub = { handleUpgrade: () => false, close: () => Promise.resolve() } as unknown as CollabHub;
  await whileDown?.();
  hub = createHub();
}

describe('CollabClient', () => {
  it('tersinkron dengan isi file, dasar, dan peserta lain', async () => {
    const a = client();
    const b = client();
    await until(() => a.getSnapshot().status === 'live' && b.getSnapshot().status === 'live');
    const snap = a.getSnapshot();
    expect(snap.text?.toString()).toBe('awal\n');
    expect(snap.saved).toBe('awal\n');
    expect(snap.sha).toMatch(/^[0-9a-f]{40}$/);
    await until(() => a.getSnapshot().peers.length === 1);
    expect(a.getSnapshot().peers[0]).toMatchObject({ id: 'u1', name: 'Alice' });
  });

  it('jatuh ke mode sendiri bila server tidak tersedia', async () => {
    const c = new CollabClient({
      url: 'ws://127.0.0.1:1/collab',
      workspaceId: ws,
      branch: 'main',
      path: 'docs/a.md',
      WebSocketPolyfill: TestSocket as unknown as typeof globalThis.WebSocket,
      connectTimeoutMs: 300,
    });
    clients.push(c);
    await until(() => c.getSnapshot().status === 'unavailable');
  });

  it('setelah API restart: edit offline diterapkan ke room baru tanpa isi ganda', async () => {
    const c = client();
    await until(() => c.getSnapshot().status === 'live');
    const first = c.getSnapshot();
    await restartHub();
    await until(() => c.getSnapshot().status === 'reconnecting');
    applyTextUpdate(must(first.text), 'awal\nofline\n', LOCAL_ORIGIN);
    await until(() => c.getSnapshot().generation === first.generation + 1, 15_000);
    const next = c.getSnapshot();
    expect(next.status).toBe('live');
    expect(next.session).not.toBe(first.session);
    expect(next.text?.toString()).toBe('awal\nofline\n');
    expect(next.orphan).toBeNull();

    // Klien lain melihat isi yang sama (edit offline sudah sampai ke room baru).
    const other = client();
    await until(() => other.getSnapshot().text?.toString() === 'awal\nofline\n');
  });

  it('setelah API restart: edit offline yang tidak bisa diterapkan menjadi orphan', async () => {
    const c = client();
    await until(() => c.getSnapshot().status === 'live');
    const first = c.getSnapshot();
    await restartHub(async () => {
      await until(() => c.getSnapshot().status === 'reconnecting');
      applyTextUpdate(must(first.text), 'awal\nofline\n', LOCAL_ORIGIN);
      // Sementara itu file berubah di Git: room baru berisi versi lain.
      const file = await storage.readFile(ws, 'main', 'docs/a.md');
      await storage.writeFile(ws, {
        branch: 'main',
        path: 'docs/a.md',
        content: 'versi lain\n',
        baseSha: file.sha,
        message: 'luar',
        author: alice,
      });
    });
    await until(() => c.getSnapshot().generation === first.generation + 1, 15_000);
    const next = c.getSnapshot();
    expect(next.text?.toString()).toBe('versi lain\n');
    expect(next.orphan).toBe('awal\nofline\n');
  });
});
