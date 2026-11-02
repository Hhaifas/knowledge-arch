import type { Awareness } from 'y-protocols/awareness';
import { WebsocketProvider } from 'y-websocket';
import * as Y from 'yjs';

/**
 * Terapkan teks baru ke `Y.Text` sebagai satu hapus + satu sisip di rentang yang berbeda saja
 * (prefiks dan sufiks bersama dipertahankan). Dipakai untuk perubahan yang datang sebagai teks
 * utuh (mis. hasil `mergeVisualEdit`), agar edit pengguna lain di bagian dokumen lain tidak
 * tertimpa saat digabung CRDT (D-011, spike Fase 3b).
 */
export function applyTextUpdate(ytext: Y.Text, next: string, origin?: unknown): void {
  const current = ytext.toString();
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
  ytext.doc?.transact(() => {
    const removed = current.length - start - end;
    if (removed > 0) ytext.delete(start, removed);
    const inserted = next.slice(start, next.length - end);
    if (inserted) ytext.insert(start, inserted);
  }, origin);
}

// ---------------------------------------------------------------------------
// Klien sesi kolaborasi (D-039)
// ---------------------------------------------------------------------------

export type CollabStatus =
  /** Menyambung pertama kali; editor menunggu (maks. CONNECT_TIMEOUT_MS). */
  | 'connecting'
  /** Tersinkron dengan room. */
  | 'live'
  /** Koneksi putus; edit tetap di dokumen lokal dan dikirim saat tersambung lagi. */
  | 'reconnecting'
  /** Kolaborasi tidak tersedia atau dimatikan: editor bekerja sendiri (simpan REST biasa). */
  | 'unavailable';

export interface CollabPeer {
  clientId: number;
  id: string;
  name: string;
  color: string;
  readOnly: boolean;
}

export interface CollabSnapshot {
  status: CollabStatus;
  /** Naik setiap kali dokumen Yjs diganti (sambung ulang ke room baru). */
  generation: number;
  text: Y.Text | null;
  awareness: Awareness | null;
  session: string | null;
  /** Versi file di Git yang menjadi dasar room. */
  sha: string | null;
  saved: string | null;
  /** File diubah di luar sesi dan bentrok dengan edit room (lihat hub API). */
  external: boolean;
  /** File dihapus atau dipindah di branch ini. */
  removed: boolean;
  peers: CollabPeer[];
  /**
   * Teks lokal yang belum tersinkron saat room lama hilang dan tidak bisa diterapkan otomatis
   * ke room baru. Pemakai menampilkannya sebagai draf yang bisa dipulihkan.
   */
  orphan: string | null;
}

export const CONNECT_TIMEOUT_MS = 4000;
/** Asal transaksi lokal dari editor (bukan dari jaringan). */
export const LOCAL_ORIGIN = Symbol('local-edit');

const PEER_COLORS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#a855f7', '#ec4899'];

export const UNAVAILABLE: CollabSnapshot = {
  status: 'unavailable',
  generation: 0,
  text: null,
  awareness: null,
  session: null,
  sha: null,
  saved: null,
  external: false,
  removed: false,
  peers: [],
  orphan: null,
};

export function roomName(workspaceId: string, path: string): string {
  return `${workspaceId}/${path.split('/').map(encodeURIComponent).join('/')}`;
}

interface CollabClientOptions {
  url: string;
  workspaceId: string;
  branch: string;
  path: string;
  connectTimeoutMs?: number;
  /** Untuk test (Node): konstruktor WebSocket pengganti. */
  WebSocketPolyfill?: typeof WebSocket;
}

/**
 * Satu sesi kolaborasi untuk satu file. Room di server punya ID sesi; setelah tersinkron, ID
 * itu dikirim setiap menyambung ulang. Bila room sudah tidak ada (API restart, room ditutup),
 * server menolak dengan 4409 dan klien membuat dokumen baru, karena menyinkronkan dokumen lama
 * ke room baru akan menggandakan isi. Edit lokal yang belum terkirim diterapkan ke room baru
 * bila room itu masih berisi versi yang sama; selain itu dikembalikan sebagai `orphan`.
 */
export class CollabClient {
  readonly #options: CollabClientOptions & { connectTimeoutMs: number };
  #snapshot: CollabSnapshot;
  readonly #listeners = new Set<() => void>();
  #provider: WebsocketProvider | null = null;
  #timer: ReturnType<typeof setTimeout> | null = null;
  readonly #color = PEER_COLORS[Math.floor(Math.random() * PEER_COLORS.length)] ?? '#6366f1';
  #destroyed = false;
  /** Teks dan dasar dari dokumen sebelumnya, untuk rekonsiliasi setelah 4409. */
  #carry: { text: string; saved: string | null } | null = null;

  constructor(options: CollabClientOptions) {
    this.#options = { connectTimeoutMs: CONNECT_TIMEOUT_MS, ...options };
    this.#snapshot = { ...UNAVAILABLE, status: 'connecting' };
    this.#connect();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  getSnapshot = (): CollabSnapshot => this.#snapshot;

  /** Hapus `orphan` setelah ditangani pemakai. */
  clearOrphan(): void {
    this.#set({ orphan: null });
  }

  destroy(): void {
    this.#destroyed = true;
    this.#teardown();
    this.#listeners.clear();
  }

  #set(patch: Partial<CollabSnapshot>): void {
    this.#snapshot = { ...this.#snapshot, ...patch };
    for (const listener of this.#listeners) listener();
  }

  #connect(): void {
    const { url, workspaceId, branch, path, WebSocketPolyfill } = this.#options;
    const doc = new Y.Doc();
    const text = doc.getText('content');
    const meta = doc.getMap<unknown>('meta');
    const provider = new WebsocketProvider(url, roomName(workspaceId, path), doc, {
      params: { branch },
      disableBc: true,
      ...(WebSocketPolyfill && { WebSocketPolyfill }),
    });
    this.#provider = provider;
    // Nama ditetapkan server dari sesi login; warna dipilih klien.
    provider.awareness.setLocalStateField('user', { name: '', color: this.#color });

    const readMeta = () => ({
      session: (meta.get('session') as string | undefined) ?? null,
      sha: (meta.get('sha') as string | undefined) ?? null,
      saved: (meta.get('saved') as string | undefined) ?? null,
      external: meta.has('external'),
      removed: meta.get('removed') === true,
    });
    const readPeers = (): CollabPeer[] =>
      [...provider.awareness.getStates()]
        .filter(([id]) => id !== doc.clientID)
        .flatMap(([clientId, state]) => {
          const user = (state as { user?: Partial<CollabPeer> }).user;
          if (!user?.id || !user.name) return [];
          return [
            {
              clientId,
              id: user.id,
              name: user.name,
              color: user.color ?? '#6366f1',
              readOnly: user.readOnly === true,
            },
          ];
        });
    const current = () => this.#provider === provider;

    meta.observe(() => {
      if (current() && this.#snapshot.text === text) this.#set(readMeta());
    });
    provider.awareness.on('change', () => {
      if (current() && this.#snapshot.text === text) this.#set({ peers: readPeers() });
    });
    provider.on('sync', (synced: boolean) => {
      if (!synced || !current()) return;
      const info = readMeta();
      if (!info.session) return; // isi room belum diterima
      provider.params = { ...provider.params, session: info.session };
      this.#clearTimer();
      if (this.#snapshot.text === text) {
        this.#set({ ...info, status: 'live', peers: readPeers() }); // sambung ulang ke room sama
        return;
      }
      let orphan = this.#snapshot.orphan;
      const carry = this.#carry;
      this.#carry = null;
      if (carry && carry.text !== carry.saved) {
        // Edit lokal dari dokumen lama: terapkan bila room baru berisi versi yang sama.
        if (text.toString() === info.saved && info.saved === carry.saved) {
          applyTextUpdate(text, carry.text, LOCAL_ORIGIN);
        } else if (text.toString() !== carry.text) {
          orphan = carry.text;
        }
      }
      this.#set({
        ...info,
        status: 'live',
        generation: this.#snapshot.generation + 1,
        text,
        awareness: provider.awareness,
        peers: readPeers(),
        orphan,
      });
    });
    provider.on('status', ({ status }: { status: string }) => {
      if (current() && status === 'disconnected' && this.#snapshot.status === 'live') {
        this.#set({ status: 'reconnecting', peers: [] });
      }
    });
    provider.on('closed', (event: { code: number }) => {
      if (!current() || this.#destroyed) return;
      if (event.code === 4409 && this.#snapshot.text) {
        this.#carry = { text: this.#snapshot.text.toString(), saved: this.#snapshot.saved };
        this.#teardown();
        this.#connect();
        return;
      }
      this.#unavailable();
    });
    if (this.#snapshot.status === 'connecting') {
      this.#timer = setTimeout(() => {
        if (this.#snapshot.status === 'connecting') this.#unavailable();
      }, this.#options.connectTimeoutMs);
    }
  }

  #unavailable(): void {
    this.#teardown();
    this.#set({ status: 'unavailable', peers: [] });
  }

  #clearTimer(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
  }

  #teardown(): void {
    this.#clearTimer();
    const provider = this.#provider;
    this.#provider = null;
    // Dokumen lama tidak dihancurkan: teksnya tetap terbaca lewat snapshot sampai diganti.
    provider?.destroy();
  }
}
