import { createHash, randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import type { Database } from '../db/client.ts';
import { pageView, workspace } from '../db/schema.ts';
import { clientIp } from '../http/middleware.ts';
import { rateLimit } from '../lib/rate-limit.ts';

/**
 * Penerima kunjungan halaman situs reader (D-057). Publik dan tanpa cookie: situs berisi JS
 * penulis, jadi endpoint ini hanya bisa menulis satu baris kunjungan dan tidak pernah
 * mengembalikan data. Respons selalu 204 (kecuali 429), agar tidak membocorkan apakah sebuah
 * workspace ada.
 */
export const HIT_PATH = '/__ka/hit';

const MAX_BODY_BYTES = 2048;
const HITS_PER_MINUTE = 120;
const BOT =
  /bot|crawl|spider|slurp|headless|lighthouse|preview|monitor|curl|wget|python|httpclient/i;

export const HitSchema = z.object({
  site: z.uuid(),
  path: z.string().min(1).max(512).startsWith('/'),
  source: z
    .string()
    .max(512)
    .regex(/^docs\/[^\0]+\.mdx?$/i)
    .optional(),
  referrer: z.string().max(2048).optional(),
});

export interface PageHit {
  workspaceId: string;
  path: string;
  source: string | null;
  referrerHost: string | null;
  visitor: string;
}

export function isBot(userAgent: string | undefined): boolean {
  return !userAgent || BOT.test(userAgent);
}

/** Host referrer dari luar situs; null untuk navigasi internal atau URL tidak valid. */
export function referrerHost(referrer: string | undefined, ownOrigin: string): string | null {
  if (!referrer) return null;
  try {
    const url = new URL(referrer);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.origin === ownOrigin ? null : url.host.slice(0, 255);
  } catch {
    return null;
  }
}

/**
 * Hash pengunjung dengan salt acak yang diganti setiap hari UTC dan tidak pernah disimpan:
 * pengunjung yang sama terhitung satu kali per hari, tetapi tidak bisa dilacak antarhari dan
 * IP tidak bisa dipulihkan dari database.
 */
export class VisitorHasher {
  #day = '';
  #salt = Buffer.alloc(0);

  constructor(private readonly now: () => number = Date.now) {}

  hash(ip: string, userAgent: string): string {
    const day = new Date(this.now()).toISOString().slice(0, 10);
    if (day !== this.#day) {
      this.#day = day;
      this.#salt = randomBytes(32);
    }
    return createHash('sha256')
      .update(this.#salt)
      .update(ip)
      .update('\n')
      .update(userAgent)
      .digest('hex')
      .slice(0, 32);
  }
}

/** Simpan kunjungan bila workspace-nya ada (ID asing diabaikan diam-diam). */
export function pageViewRecorder(db: Database) {
  return async (hit: PageHit): Promise<void> => {
    const [row] = await db
      .select({ id: workspace.id })
      .from(workspace)
      .where(eq(workspace.id, hit.workspaceId))
      .limit(1);
    if (!row) return;
    await db.insert(pageView).values(hit);
  };
}

export interface HitRoutesOptions {
  record: (hit: PageHit) => Promise<void>;
  /** Origin lain yang boleh mengirim (mis. dev reader :3001); origin situs sendiri selalu boleh. */
  allowedOrigins: string[];
  trustProxy: boolean;
  now?: () => number;
}

export function hitRoutes(options: HitRoutesOptions) {
  const app = new Hono();
  const hasher = new VisitorHasher(options.now);
  const ip = (c: Parameters<typeof clientIp>[0]) => clientIp(c, options.trustProxy);

  app.post(
    HIT_PATH,
    rateLimit({
      windowMs: 60_000,
      limit: HITS_PER_MINUTE,
      key: (c) => `hit:${ip(c)}`,
      ...(options.now && { now: options.now }),
    }),
    async (c) => {
      const noContent = () => c.body(null, 204);
      const ownOrigin = new URL(c.req.url).origin;
      const origin = c.req.header('origin');
      if (!origin || (origin !== ownOrigin && !options.allowedOrigins.includes(origin))) {
        return noContent();
      }
      const userAgent = c.req.header('user-agent');
      if (isBot(userAgent)) return noContent();
      if (Number(c.req.header('content-length') ?? 0) > MAX_BODY_BYTES) return noContent();

      let parsed: z.infer<typeof HitSchema>;
      try {
        const text = await c.req.text();
        if (text.length > MAX_BODY_BYTES) return noContent();
        const result = HitSchema.safeParse(JSON.parse(text));
        if (!result.success) return noContent();
        parsed = result.data;
      } catch {
        return noContent();
      }

      try {
        await options.record({
          workspaceId: parsed.site,
          path: parsed.path,
          source: parsed.source ?? null,
          referrerHost: referrerHost(parsed.referrer, origin),
          visitor: hasher.hash(ip(c), userAgent ?? ''),
        });
      } catch (error) {
        console.error('[analytics] gagal menyimpan kunjungan:', error);
      }
      return noContent();
    },
  );

  return app;
}
