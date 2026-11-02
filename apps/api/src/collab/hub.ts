import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import { StorageError } from '../git/errors.ts';
import { assertBranchName } from '../git/refs.ts';
import { mergeText } from '../git/repo.ts';
import type { CommitEvent, WorkspaceStorage } from '../git/storage.ts';
import { normalizeWorkspacePath } from '../lib/path-safety.ts';
import {
  CLOSE,
  MESSAGE_AWARENESS,
  MESSAGE_QUERY_AWARENESS,
  MESSAGE_SYNC,
  decodeAwarenessUpdate,
  encodeAwarenessUpdate,
  type AwarenessEntry,
} from './protocol.ts';

export interface CollabUser {
  id: string;
  name: string;
}

export type CollabAuthorization =
  | { status: 'ok'; user: CollabUser; canWrite: boolean }
  | { status: 'unauthorized' }
  | { status: 'not_found' };

export interface CollabHubOptions {
  storage: WorkspaceStorage;
  /** Autentikasi (cookie sesi) + RBAC untuk satu koneksi ke workspace. */
  authorize(headers: Headers, workspaceId: string): Promise<CollabAuthorization>;
  /** Origin browser yang boleh membuka WebSocket (cegah cross-site WebSocket hijacking). */
  allowedOrigins: readonly string[];
  /** Room tanpa koneksi ditutup setelah jeda ini. */
  roomTtlMs?: number;
  maxFileBytes: number;
  pingIntervalMs?: number;
}

/** Origin transaksi yang dibuat server (bukan klien). */
const SERVER = Symbol('collab-server');
const WORKSPACE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_AWARENESS_STATE = 4096;
const COLOR = /^#[0-9a-f]{6}$/i;
const utf8 = new TextDecoder('utf-8', { fatal: true });

interface Connection {
  ws: WebSocket;
  user: CollabUser;
  canWrite: boolean;
  /** clientID awareness milik koneksi ini (dihapus saat koneksi putus). */
  clientIds: Set<number>;
  alive: boolean;
}

interface Room {
  key: string;
  workspaceId: string;
  branch: string;
  path: string;
  session: string;
  doc: Y.Doc;
  text: Y.Text;
  meta: Y.Map<unknown>;
  awareness: awarenessProtocol.Awareness;
  conns: Map<WebSocket, Connection>;
  /** Versi file di Git yang menjadi dasar room (dasar `baseSha` dan status "belum disimpan"). */
  saved: { sha: string; content: string };
  /** Pembaruan dari commit diproses berurutan. */
  queue: Promise<void>;
  closeTimer: NodeJS.Timeout | null;
}

interface Target {
  workspaceId: string;
  branch: string;
  path: string;
  session: string | null;
}

class CloseError extends Error {
  constructor(
    readonly code: number,
    reason: string,
  ) {
    super(reason);
  }
}

function roomKey(workspaceId: string, branch: string, filePath: string): string {
  return `${workspaceId}\u0000${branch}\u0000${filePath}`;
}

/** `/collab/<workspaceId>/<path…>?branch=&session=` → target yang sudah divalidasi. */
export function parseCollabUrl(rawUrl: string): Target | null {
  // Path mentah, bukan `URL.pathname`: parser URL menyelesaikan `%2E%2E` sebelum path-safety.
  const queryAt = rawUrl.indexOf('?');
  const rawPath = queryAt === -1 ? rawUrl : rawUrl.slice(0, queryAt);
  const url = new URL(queryAt === -1 ? '' : rawUrl.slice(queryAt), 'http://collab.invalid');
  const parts = rawPath.split('/');
  if (parts[1] !== 'collab' || parts.length < 4) return null;
  const workspaceId = parts[2] ?? '';
  if (!WORKSPACE_ID.test(workspaceId)) return null;
  try {
    const filePath = normalizeWorkspacePath(parts.slice(3).map(decodeURIComponent).join('/'));
    const branch = assertBranchName(url.searchParams.get('branch') ?? 'main');
    const session = url.searchParams.get('session');
    return { workspaceId, branch, path: filePath, session: session || null };
  } catch {
    return null;
  }
}

/**
 * Terapkan teks baru sebagai satu hapus + satu sisip pada rentang yang berbeda saja, agar edit
 * lain di bagian dokumen yang tidak berubah tetap utuh (sama dengan `applyTextUpdate` studio).
 */
function replaceText(text: Y.Text, next: string): void {
  const current = text.toString();
  if (current === next) return;
  let start = 0;
  const max = Math.min(current.length, next.length);
  while (start < max && current.charCodeAt(start) === next.charCodeAt(start)) start++;
  let end = 0;
  while (
    end < max - start &&
    current.charCodeAt(current.length - 1 - end) === next.charCodeAt(next.length - 1 - end)
  ) {
    end++;
  }
  const removed = current.length - start - end;
  if (removed > 0) text.delete(start, removed);
  const inserted = next.slice(start, next.length - end);
  if (inserted) text.insert(start, inserted);
}

/**
 * Server kolaborasi (D-011, D-039): satu room Yjs per workspace + branch + file, protokol
 * y-websocket. Room diisi server dari Git (klien tidak pernah mengisi), sehingga dua klien
 * tidak bisa menggandakan isi. Simpan tetap lewat REST (`PUT` + `baseSha`); commit yang
 * mengubah file room memperbarui dasar room, dan perubahan dari luar sesi digabung tiga arah.
 */
export class CollabHub {
  readonly #options: Required<CollabHubOptions>;
  readonly #wss: WebSocketServer;
  readonly #rooms = new Map<string, Promise<Room>>();
  readonly #ping: NodeJS.Timeout;
  readonly #onCommit = (event: CommitEvent) => this.#handleCommit(event);

  constructor(options: CollabHubOptions) {
    this.#options = { roomTtlMs: 30_000, pingIntervalMs: 30_000, ...options };
    this.#wss = new WebSocketServer({
      noServer: true,
      // Satu update tidak boleh lebih besar dari file terbesar yang boleh disimpan (+ ruang).
      maxPayload: options.maxFileBytes * 2,
    });
    options.storage.events.on('commit', this.#onCommit);
    this.#ping = setInterval(() => this.#heartbeat(), this.#options.pingIntervalMs);
    this.#ping.unref();
  }

  /** Tangani upgrade HTTP bila path-nya `/collab/...`; false bila bukan milik hub ini. */
  handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean {
    if (!req.url?.startsWith('/collab/')) return false;
    const origin = req.headers.origin;
    if (!origin || !this.#options.allowedOrigins.includes(origin)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return true;
    }
    this.#wss.handleUpgrade(req, socket, head, (ws) => void this.#connect(ws, req));
    return true;
  }

  /** Jumlah room aktif (untuk test dan diagnosis). */
  get roomCount(): number {
    return this.#rooms.size;
  }

  async close(): Promise<void> {
    clearInterval(this.#ping);
    this.#options.storage.events.off('commit', this.#onCommit);
    for (const ws of this.#wss.clients) ws.terminate();
    for (const pending of this.#rooms.values()) {
      const room = await pending.catch(() => null);
      if (room) this.#destroy(room);
    }
    await new Promise<void>((resolve) => this.#wss.close(() => resolve()));
  }

  async #connect(ws: WebSocket, req: IncomingMessage): Promise<void> {
    ws.binaryType = 'nodebuffer';
    // Klien langsung mengirim sync step 1 setelah tersambung; tampung selama otorisasi.
    const pending: Uint8Array[] = [];
    const buffer = (data: RawData) => pending.push(toBytes(data));
    ws.on('message', buffer);
    ws.on('error', () => ws.terminate());
    try {
      const target = parseCollabUrl(req.url ?? '');
      if (!target) throw new CloseError(CLOSE.notFound, 'not_found');
      const auth = await this.#options.authorize(toHeaders(req), target.workspaceId);
      if (auth.status === 'unauthorized') throw new CloseError(CLOSE.unauthorized, 'unauthorized');
      if (auth.status === 'not_found') throw new CloseError(CLOSE.notFound, 'not_found');
      const room = await this.#room(target);
      if (ws.readyState !== ws.OPEN) return this.#scheduleClose(room);
      const conn: Connection = {
        ws,
        user: auth.user,
        canWrite: auth.canWrite,
        clientIds: new Set(),
        alive: true,
      };
      this.#join(room, conn);
      ws.off('message', buffer);
      ws.on('message', (data) => this.#message(room, conn, toBytes(data)));
      for (const data of pending) this.#message(room, conn, data);
    } catch (error) {
      const code = error instanceof CloseError ? error.code : 1011;
      if (!(error instanceof CloseError)) console.error('Koneksi kolaborasi gagal:', error);
      ws.close(code, error instanceof CloseError ? error.message : 'internal_error');
    }
  }

  async #room(target: Target): Promise<Room> {
    const key = roomKey(target.workspaceId, target.branch, target.path);
    let pending = this.#rooms.get(key);
    if (!pending) {
      // Klien yang membawa sesi lama tidak boleh membuat room baru: dokumen Yjs-nya berisi
      // riwayat yang berbeda, dan sinkronisasi akan menggandakan isi.
      if (target.session) throw new CloseError(CLOSE.staleSession, 'stale_session');
      pending = this.#createRoom(key, target);
      this.#rooms.set(key, pending);
      pending.catch(() => this.#rooms.delete(key));
    }
    const room = await pending;
    if (target.session && target.session !== room.session) {
      throw new CloseError(CLOSE.staleSession, 'stale_session');
    }
    return room;
  }

  async #createRoom(key: string, target: Target): Promise<Room> {
    const { workspaceId, branch, path: filePath } = target;
    const file = await this.#options.storage
      .readFile(workspaceId, branch, filePath)
      .catch((error: unknown) => {
        if (error instanceof StorageError) throw new CloseError(CLOSE.notFound, error.code);
        throw error;
      });
    if (file.content.byteLength > this.#options.maxFileBytes) {
      throw new CloseError(CLOSE.tooLarge, 'file_too_large');
    }
    let content: string;
    try {
      content = utf8.decode(file.content);
    } catch {
      throw new CloseError(CLOSE.unsupported, 'not_text');
    }
    const doc = new Y.Doc();
    const text = doc.getText('content');
    const meta = doc.getMap<unknown>('meta');
    const session = randomUUID();
    doc.transact(() => {
      text.insert(0, content);
      meta.set('session', session);
      meta.set('sha', file.sha);
      meta.set('saved', content);
    }, SERVER);
    const awareness = new awarenessProtocol.Awareness(doc);
    awareness.setLocalState(null); // server tidak tampil sebagai peserta
    const room: Room = {
      key,
      ...target,
      session,
      doc,
      text,
      meta,
      awareness,
      conns: new Map(),
      saved: { sha: file.sha, content },
      queue: Promise.resolve(),
      closeTimer: null,
    };

    doc.on('update', (update: Uint8Array) => {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.writeUpdate(encoder, update);
      this.#broadcast(room, encoding.toUint8Array(encoder));
    });
    awareness.on(
      'update',
      (changes: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
        const conn = [...room.conns.values()].find((c) => c === origin);
        if (conn) {
          for (const id of changes.added) conn.clientIds.add(id);
          for (const id of changes.removed) conn.clientIds.delete(id);
        }
        const changed = [...changes.added, ...changes.updated, ...changes.removed];
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
        encoding.writeVarUint8Array(
          encoder,
          awarenessProtocol.encodeAwarenessUpdate(awareness, changed),
        );
        this.#broadcast(room, encoding.toUint8Array(encoder));
      },
    );
    return room;
  }

  #join(room: Room, conn: Connection): void {
    if (room.closeTimer) clearTimeout(room.closeTimer);
    room.closeTimer = null;
    room.conns.set(conn.ws, conn);
    conn.ws.on('pong', () => (conn.alive = true));
    conn.ws.on('close', () => this.#leave(room, conn));

    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_SYNC);
    syncProtocol.writeSyncStep1(encoder, room.doc);
    this.#send(conn, encoding.toUint8Array(encoder));
    const states = [...room.awareness.getStates().keys()];
    if (states.length > 0) {
      const aw = encoding.createEncoder();
      encoding.writeVarUint(aw, MESSAGE_AWARENESS);
      encoding.writeVarUint8Array(
        aw,
        awarenessProtocol.encodeAwarenessUpdate(room.awareness, states),
      );
      this.#send(conn, encoding.toUint8Array(aw));
    }
  }

  #leave(room: Room, conn: Connection): void {
    if (!room.conns.delete(conn.ws)) return;
    awarenessProtocol.removeAwarenessStates(room.awareness, [...conn.clientIds], null);
    this.#scheduleClose(room);
  }

  #scheduleClose(room: Room): void {
    if (room.conns.size > 0 || room.closeTimer) return;
    room.closeTimer = setTimeout(() => {
      room.closeTimer = null;
      if (room.conns.size === 0) this.#destroy(room);
    }, this.#options.roomTtlMs);
    room.closeTimer.unref();
  }

  #destroy(room: Room): void {
    if (room.closeTimer) clearTimeout(room.closeTimer);
    if (room.text.toString() !== room.saved.content) {
      // Isi room tidak dipersistenkan; salinan terakhir ada di draf lokal tiap klien.
      console.warn(
        `Room kolaborasi ${room.path} (${room.branch}) ditutup dengan isi belum disimpan`,
      );
    }
    this.#rooms.delete(room.key);
    room.awareness.destroy();
    room.doc.destroy();
  }

  #message(room: Room, conn: Connection, data: Uint8Array): void {
    try {
      const decoder = decoding.createDecoder(data);
      const type = decoding.readVarUint(decoder);
      if (type === MESSAGE_SYNC) {
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MESSAGE_SYNC);
        if (conn.canWrite) {
          syncProtocol.readSyncMessage(decoder, encoder, room.doc, conn);
        } else if (decoding.readVarUint(decoder) === syncProtocol.messageYjsSyncStep1) {
          // Viewer hanya boleh meminta isi dokumen; update darinya diabaikan.
          syncProtocol.readSyncStep1(decoder, encoder, room.doc);
        }
        if (encoding.length(encoder) > 1) this.#send(conn, encoding.toUint8Array(encoder));
      } else if (type === MESSAGE_AWARENESS) {
        const update = this.#sanitizeAwareness(room, conn, decoding.readVarUint8Array(decoder));
        if (update) awarenessProtocol.applyAwarenessUpdate(room.awareness, update, conn);
      } else if (type === MESSAGE_QUERY_AWARENESS) {
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
        encoding.writeVarUint8Array(
          encoder,
          awarenessProtocol.encodeAwarenessUpdate(room.awareness, [
            ...room.awareness.getStates().keys(),
          ]),
        );
        this.#send(conn, encoding.toUint8Array(encoder));
      }
    } catch (error) {
      console.warn('Pesan kolaborasi tidak valid:', (error as Error).message);
      conn.ws.close(1003, 'invalid_message');
    }
  }

  /**
   * Identitas di awareness (nama di kursor) ditetapkan server dari sesi login, bukan dari
   * klien. Koneksi juga tidak boleh mengubah atau menghapus state milik koneksi lain.
   */
  #sanitizeAwareness(room: Room, conn: Connection, update: Uint8Array): Uint8Array | null {
    const owned = new Map<number, Connection>();
    for (const other of room.conns.values()) {
      for (const id of other.clientIds) owned.set(id, other);
    }
    const entries: AwarenessEntry[] = [];
    for (const entry of decodeAwarenessUpdate(update)) {
      const owner = owned.get(entry.clientId);
      if (owner && owner !== conn) continue;
      if (entry.state === null) {
        entries.push(entry);
        continue;
      }
      if (typeof entry.state !== 'object' || Array.isArray(entry.state)) continue;
      if (JSON.stringify(entry.state).length > MAX_AWARENESS_STATE) continue;
      const state = entry.state as Record<string, unknown>;
      const claimed = (state.user ?? {}) as Record<string, unknown>;
      const color = typeof claimed.color === 'string' && COLOR.test(claimed.color);
      entries.push({
        ...entry,
        state: {
          ...state,
          user: {
            id: conn.user.id,
            name: conn.user.name,
            color: color ? claimed.color : '#6366f1',
            colorLight: color ? `${claimed.color as string}33` : '#6366f133',
            readOnly: !conn.canWrite,
          },
        },
      });
    }
    return entries.length > 0 ? encodeAwarenessUpdate(entries) : null;
  }

  #handleCommit(event: CommitEvent): void {
    for (const [key, pending] of this.#rooms) {
      if (!key.startsWith(`${event.workspaceId}\u0000${event.branch}\u0000`)) continue;
      void pending.then(
        (room) => {
          room.queue = room.queue
            .then(() => this.#refresh(room, event))
            .catch((error: unknown) => console.error('Gagal memperbarui room kolaborasi:', error));
        },
        () => undefined,
      );
    }
  }

  /**
   * Commit baru di branch room: bila file room berubah, perbarui dasar room. Simpan dari sesi
   * ini sendiri cukup memindahkan dasar. Perubahan dari luar sesi (pengguna tanpa kolaborasi,
   * restore, publish) diterapkan ke teks bersama: langsung bila room belum diedit, atau lewat
   * merge tiga arah. Bila bentrok, teks room dibiarkan dan klien diberi tahu (`external`).
   */
  async #refresh(room: Room, event: CommitEvent): Promise<void> {
    if (!this.#rooms.has(room.key)) return;
    let file: { sha: string; content: Buffer } | null;
    try {
      file = await this.#options.storage.readFile(room.workspaceId, room.branch, room.path);
    } catch (error) {
      if (!(error instanceof StorageError) || error.code !== 'file_not_found') throw error;
      file = null;
    }
    if (!file) {
      room.doc.transact(() => room.meta.set('removed', true), SERVER);
      return;
    }
    if (file.sha === room.saved.sha) return;
    let content: string;
    try {
      content = utf8.decode(file.content);
    } catch {
      room.doc.transact(() => room.meta.set('removed', true), SERVER);
      return;
    }
    const own = event.tag !== undefined && event.tag === room.session;
    const previous = room.saved.content;
    let conflict = false;
    if (!own) {
      // Teks bisa berubah selama merge berjalan (await); ulangi dengan teks terbaru.
      for (let attempt = 0; ; attempt++) {
        const current = room.text.toString();
        if (current === content) break;
        if (current === previous) {
          room.doc.transact(() => replaceText(room.text, content), SERVER);
          break;
        }
        const merged = await mergeText(previous, current, content);
        if (room.text.toString() !== current && attempt < 3) continue;
        if (merged.clean) room.doc.transact(() => replaceText(room.text, merged.text), SERVER);
        else conflict = true;
        break;
      }
    }
    room.saved = { sha: file.sha, content };
    room.doc.transact(() => {
      room.meta.set('sha', file.sha);
      room.meta.set('saved', content);
      room.meta.delete('removed');
      if (conflict) room.meta.set('external', { sha: file.sha, at: Date.now() });
      else if (own) room.meta.delete('external');
    }, SERVER);
  }

  #broadcast(room: Room, message: Uint8Array): void {
    for (const conn of room.conns.values()) this.#send(conn, message);
  }

  #send(conn: Connection, message: Uint8Array): void {
    if (conn.ws.readyState !== conn.ws.OPEN) return;
    conn.ws.send(message, (error) => {
      if (error) conn.ws.terminate();
    });
  }

  #heartbeat(): void {
    for (const pending of this.#rooms.values()) {
      void pending.then(
        (room) => {
          for (const conn of room.conns.values()) {
            if (!conn.alive) {
              conn.ws.terminate();
              continue;
            }
            conn.alive = false;
            conn.ws.ping();
          }
        },
        () => undefined,
      );
    }
  }
}

function toBytes(data: RawData): Uint8Array {
  if (Array.isArray(data)) return new Uint8Array(Buffer.concat(data));
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

function toHeaders(req: IncomingMessage): Headers {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) for (const v of value) headers.append(name, v);
    else if (value !== undefined) headers.set(name, value);
  }
  return headers;
}
