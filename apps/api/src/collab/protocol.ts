import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';

/** Jenis pesan y-websocket (harus sama dengan klien `y-websocket`). */
export const MESSAGE_SYNC = 0;
export const MESSAGE_AWARENESS = 1;
export const MESSAGE_QUERY_AWARENESS = 3;

/**
 * Kode penutupan WebSocket. Rentang 4400–4499 membuat klien y-websocket berhenti mencoba
 * menyambung ulang (kegagalan permanen).
 */
export const CLOSE = {
  unauthorized: 4401,
  forbidden: 4403,
  notFound: 4404,
  /** Sesi room yang diminta klien sudah tidak ada (API restart atau room ditutup). */
  staleSession: 4409,
  tooLarge: 4413,
  unsupported: 4415,
} as const;

export interface AwarenessEntry {
  clientId: number;
  clock: number;
  state: unknown;
}

/** Urai update awareness (`y-protocols/awareness`): jumlah, lalu (clientID, clock, JSON). */
export function decodeAwarenessUpdate(update: Uint8Array): AwarenessEntry[] {
  const decoder = decoding.createDecoder(update);
  const count = decoding.readVarUint(decoder);
  const entries: AwarenessEntry[] = [];
  for (let i = 0; i < count; i++) {
    const clientId = decoding.readVarUint(decoder);
    const clock = decoding.readVarUint(decoder);
    entries.push({ clientId, clock, state: JSON.parse(decoding.readVarString(decoder)) });
  }
  return entries;
}

export function encodeAwarenessUpdate(entries: AwarenessEntry[]): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, entries.length);
  for (const entry of entries) {
    encoding.writeVarUint(encoder, entry.clientId);
    encoding.writeVarUint(encoder, entry.clock);
    encoding.writeVarString(encoder, JSON.stringify(entry.state));
  }
  return encoding.toUint8Array(encoder);
}
