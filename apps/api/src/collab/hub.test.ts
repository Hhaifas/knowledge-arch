import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { WebsocketProvider } from 'y-websocket';
import * as Y from 'yjs';
import { mergeText } from '../git/repo.ts';
import { WorkspaceStorage } from '../git/storage.ts';
import { CollabHub, parseCollabUrl, type CollabAuthorization } from './hub.ts';
import { CLOSE } from './protocol.ts';

const ORIGIN = 'http://localhost:3002';
const alice = { name: 'Alice', email: 'alice@example.com' };
const USERS: Record<string, CollabAuthorization> = {
  alice: { status: 'ok', user: { id: 'u-alice', name: 'Alice' }, canWrite: true },
  bob: { status: 'ok', user: { id: 'u-bob', name: 'Bob' }, canWrite: true },
  vera: { status: 'ok', user: { id: 'u-vera', name: 'Vera' }, canWrite: false },
  stranger: { status: 'not_found' },
};

let dataDir: string;
let storage: WorkspaceStorage;
let hub: CollabHub;
let server: Server;
let baseUrl: string;
let ws: string;
const providers: WebsocketProvider[] = [];

beforeAll(async () => {
  dataDir = await mkdtemp(path.join(os.tmpdir(), 'ka-collab-'));
  storage = new WorkspaceStorage(dataDir);
  hub = new CollabHub({
    storage,
    allowedOrigins: [ORIGIN],
    maxFileBytes: 1024 * 1024,
    roomTtlMs: 50,
    authorize: (headers) =>
      Promise.resolve(USERS[headers.get('x-test-user') ?? ''] ?? { status: 'unauthorized' }),
  });
  server = createServer((_req, res) => res.writeHead(404).end());
  server.on('upgrade', (req, socket, head: Buffer) => {
    if (!hub.handleUpgrade(req, socket, head)) socket.destroy();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/collab`;
});

afterAll(async () => {
  await hub.close();
  await new Promise((resolve) => server.close(resolve));
  await rm(dataDir, { recursive: true, force: true });
});

beforeEach(async () => {
  ws = randomUUID();
  await storage.create(ws, { author: alice, files: { 'docs/intro.md': 'satu\ndua\ntiga\n' } });
});

afterEach(() => {
  for (const p of providers.splice(0)) p.destroy();
});

function connect(
  user: string,
  options: { session?: string; origin?: string; file?: string } = {},
): { provider: WebsocketProvider; doc: Y.Doc; text: Y.Text; meta: Y.Map<unknown> } {
  const doc = new Y.Doc();
  class TestSocket extends WebSocket {
    constructor(url: string) {
      super(url, { headers: { origin: options.origin ?? ORIGIN, 'x-test-user': user } });
    }
  }
  const provider = new WebsocketProvider(baseUrl, `${ws}/${options.file ?? 'docs/intro.md'}`, doc, {
    WebSocketPolyfill: TestSocket as unknown as typeof globalThis.WebSocket,
    params: { branch: 'main', ...(options.session && { session: options.session }) },
    disableBc: true,
  });
  providers.push(provider);
  return { provider, doc, text: doc.getText('content'), meta: doc.getMap('meta') };
}

async function until(check: () => boolean, timeoutMs = 5000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error('Waktu habis menunggu kondisi');
    await new Promise((r) => setTimeout(r, 10));
  }
}

function synced(client: { provider: WebsocketProvider }) {
  return until(() => client.provider.synced);
}

function closeCode(provider: WebsocketProvider): Promise<number> {
  return new Promise((resolve) => provider.on('closed', (event) => resolve(event.code)));
}

describe('parseCollabUrl', () => {
  it('memvalidasi workspace, path, dan branch', () => {
    const id = randomUUID();
    expect(parseCollabUrl(`/collab/${id}/docs/a%20b.md?branch=fitur%2Fx`)).toEqual({
      workspaceId: id,
      branch: 'fitur/x',
      path: 'docs/a b.md',
      session: null,
    });
    expect(parseCollabUrl(`/collab/${id}/docs/%2E%2E/x.md`)).toBeNull();
    expect(parseCollabUrl(`/collab/${id}/..%2F..%2Fetc`)).toBeNull();
    expect(parseCollabUrl(`/collab/bukan-uuid/docs/a.md`)).toBeNull();
    expect(parseCollabUrl(`/collab/${id}/docs/a.md?branch=..`)).toBeNull();
  });
});

describe('CollabHub', () => {
  it('mengisi room dari Git satu kali dan menyinkronkan dua klien', async () => {
    const a = connect('alice');
    const b = connect('bob');
    await Promise.all([synced(a), synced(b)]);
    expect(a.text.toString()).toBe('satu\ndua\ntiga\n');
    expect(b.text.toString()).toBe('satu\ndua\ntiga\n');
    expect(a.meta.get('session')).toBe(b.meta.get('session'));

    a.text.insert(0, 'A:');
    b.text.insert(b.text.length, 'B\n');
    await until(() => a.text.toString() === b.text.toString() && a.text.toString().includes('B'));
    expect(a.text.toString()).toBe('A:satu\ndua\ntiga\nB\n');
  });

  it('mengabaikan update dari viewer, tetapi tetap mengirim isi', async () => {
    const editor = connect('alice');
    const viewer = connect('vera');
    await Promise.all([synced(editor), synced(viewer)]);
    viewer.text.insert(0, 'jahil ');
    editor.text.insert(0, 'ok ');
    await until(() => viewer.text.toString().includes('ok '));
    await new Promise((r) => setTimeout(r, 100));
    expect(editor.text.toString()).toBe('ok satu\ndua\ntiga\n');
  });

  it('identitas awareness ditetapkan server dari sesi', async () => {
    const a = connect('alice');
    const b = connect('bob');
    await Promise.all([synced(a), synced(b)]);
    a.provider.awareness.setLocalStateField('user', {
      id: 'palsu',
      name: 'Admin',
      color: '#ff0000',
    });
    await until(() => b.provider.awareness.getStates().has(a.doc.clientID));
    await until(
      () =>
        (b.provider.awareness.getStates().get(a.doc.clientID)?.user as { name?: string })?.name ===
        'Alice',
    );
    const user = b.provider.awareness.getStates().get(a.doc.clientID)?.user as Record<
      string,
      unknown
    >;
    expect(user).toMatchObject({ id: 'u-alice', name: 'Alice', color: '#ff0000' });
  });

  it('simpan dari sesi sendiri memindahkan dasar tanpa mengubah teks', async () => {
    const a = connect('alice');
    await synced(a);
    const session = a.meta.get('session') as string;
    const sha = a.meta.get('sha') as string;
    a.text.insert(0, 'baru ');
    const saved = a.text.toString();
    a.text.insert(a.text.length, 'masih mengetik\n');
    const result = await storage.writeFile(ws, {
      branch: 'main',
      path: 'docs/intro.md',
      content: saved,
      baseSha: sha,
      message: 'simpan',
      author: alice,
      tag: session,
    });
    await until(() => a.meta.get('sha') === result.sha);
    expect(a.meta.get('saved')).toBe(saved);
    expect(a.text.toString()).toBe(`${saved}masih mengetik\n`);
    expect(a.meta.get('external')).toBeUndefined();
  });

  it('menerapkan perubahan dari luar sesi ke room yang belum diedit', async () => {
    const a = connect('alice');
    await synced(a);
    const file = await storage.readFile(ws, 'main', 'docs/intro.md');
    await storage.writeFile(ws, {
      branch: 'main',
      path: 'docs/intro.md',
      content: 'versi lain\n',
      baseSha: file.sha,
      message: 'luar',
      author: alice,
    });
    await until(() => a.text.toString() === 'versi lain\n');
    expect(a.meta.get('saved')).toBe('versi lain\n');
  });

  it('menggabungkan perubahan dari luar dengan edit room (tiga arah)', async () => {
    const a = connect('alice');
    await synced(a);
    a.text.insert(0, 'judul\n'); // edit room di awal
    await new Promise((r) => setTimeout(r, 50));
    const file = await storage.readFile(ws, 'main', 'docs/intro.md');
    await storage.writeFile(ws, {
      branch: 'main',
      path: 'docs/intro.md',
      content: 'satu\ndua\ntiga\nempat\n', // edit luar di akhir
      baseSha: file.sha,
      message: 'luar',
      author: alice,
    });
    await until(() => a.text.toString() === 'judul\nsatu\ndua\ntiga\nempat\n');
    expect(a.meta.get('external')).toBeUndefined();
  });

  it('menandai bentrok tanpa menimpa teks room', async () => {
    const a = connect('alice');
    await synced(a);
    a.text.delete(5, 3);
    a.text.insert(5, 'DUA');
    await new Promise((r) => setTimeout(r, 50));
    const file = await storage.readFile(ws, 'main', 'docs/intro.md');
    const result = await storage.writeFile(ws, {
      branch: 'main',
      path: 'docs/intro.md',
      content: 'satu\n2\ntiga\n',
      baseSha: file.sha,
      message: 'luar',
      author: alice,
    });
    await until(() => a.meta.get('sha') === result.sha);
    expect(a.text.toString()).toBe('satu\nDUA\ntiga\n');
    expect(a.meta.get('external')).toMatchObject({ sha: result.sha });
  });

  it('menolak sesi lama (setelah room ditutup) dengan kode permanen', async () => {
    const a = connect('alice');
    await synced(a);
    const session = a.meta.get('session') as string;
    a.provider.destroy();
    await until(() => hub.roomCount === 0);
    const again = connect('alice', { session });
    expect(await closeCode(again.provider)).toBe(CLOSE.staleSession);
  });

  it('menolak tanpa login, bukan member, dan file yang tidak ada', async () => {
    expect(await closeCode(connect('anon').provider)).toBe(CLOSE.unauthorized);
    expect(await closeCode(connect('stranger').provider)).toBe(CLOSE.notFound);
    expect(await closeCode(connect('alice', { file: 'docs/tidak-ada.md' }).provider)).toBe(
      CLOSE.notFound,
    );
  });

  it('menolak origin lain sebelum upgrade', async () => {
    const socket = new WebSocket(`${baseUrl}/${ws}/docs/intro.md`, {
      headers: { origin: 'http://evil.example' },
    });
    const error = await new Promise<Error>((resolve) => socket.on('error', resolve));
    expect(error.message).toContain('403');
  });
});

describe('mergeText', () => {
  it('menggabung edit di bagian berbeda dan melaporkan bentrok', async () => {
    expect(await mergeText('a\nb\nc\n', 'x\nb\nc\n', 'a\nb\ny\n')).toEqual({
      clean: true,
      text: 'x\nb\ny\n',
    });
    expect((await mergeText('a\n', 'b\n', 'c\n')).clean).toBe(false);
  });
});
