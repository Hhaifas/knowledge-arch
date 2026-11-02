import { createServer, type IncomingMessage, type Server } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { BuildRunner } from './queue.ts';

/**
 * Build di container terpisah (D-048). API tidak menjalankan Docusaurus sendiri; ia meminta
 * builder lewat jaringan internal. Builder hanya melihat worktree workspace (read-only) dan
 * folder situs, tanpa secret aplikasi, DB, atau akses internet.
 */

const BuildRequest = z.object({ workspaceId: z.uuid() });
const BuildResponse = z.union([
  z.object({ ok: z.literal(true), commit: z.string() }),
  z.object({ ok: z.literal(false), error: z.string() }),
]);
const MAX_BODY = 4096;

function sameToken(header: string | undefined, token: string): boolean {
  const expected = Buffer.from(`Bearer ${token}`);
  const actual = Buffer.from(header ?? '');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Runner API → builder. Error builder diteruskan sebagai pesan build gagal. */
export function createRemoteRunner(options: {
  url: string;
  token: string;
  timeoutMs: number;
  fetch?: typeof fetch;
}): BuildRunner {
  const doFetch = options.fetch ?? fetch;
  return async (workspaceId) => {
    let res: Response;
    try {
      res = await doFetch(new URL('/build', options.url), {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${options.token}` },
        body: JSON.stringify({ workspaceId }),
        // Builder punya batas waktu sendiri; beri ruang untuk tukar folder hasil.
        signal: AbortSignal.timeout(options.timeoutMs + 60_000),
      });
    } catch (error) {
      throw new Error(`Builder tidak dapat dihubungi: ${String(error)}`);
    }
    const parsed = BuildResponse.safeParse(await res.json().catch(() => null));
    if (!parsed.success) throw new Error(`Respons builder tidak valid (HTTP ${res.status})`);
    if (!parsed.data.ok) throw new Error(parsed.data.error);
    return { commit: parsed.data.commit };
  };
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY) throw new Error('body terlalu besar');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

/**
 * Server builder: `POST /build` (Bearer token bersama) menjalankan satu build sekaligus;
 * permintaan saat sibuk → 409 (antrean ada di API). `GET /health` untuk healthcheck.
 */
export function createBuilderServer(options: { runner: BuildRunner; token: string }): Server {
  let busy = false;
  return createServer((req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (req.method === 'GET' && req.url === '/health') return send(200, { status: 'ok', busy });
    if (req.method !== 'POST' || req.url !== '/build') return send(404, { error: 'not_found' });
    if (!sameToken(req.headers.authorization, options.token)) {
      return send(401, { error: 'unauthorized' });
    }
    if (busy) return send(409, { ok: false, error: 'Builder sedang membangun workspace lain' });
    busy = true;
    void (async () => {
      try {
        const input = BuildRequest.safeParse(await readBody(req).catch(() => null));
        if (!input.success) return send(400, { ok: false, error: 'Permintaan tidak valid' });
        const { commit } = await options.runner(input.data.workspaceId);
        send(200, { ok: true, commit });
      } catch (error) {
        send(500, { ok: false, error: error instanceof Error ? error.message : String(error) });
      } finally {
        busy = false;
      }
    })();
  });
}
