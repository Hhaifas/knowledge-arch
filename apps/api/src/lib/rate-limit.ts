import type { Context, MiddlewareHandler } from 'hono';

export interface RateLimitOptions {
  /** Panjang jendela dalam milidetik. */
  windowMs: number;
  /** Jumlah request maksimum per kunci per jendela. */
  limit: number;
  /** Kunci pembeda klien (mis. user id atau IP). */
  key: (c: Context) => string;
  /** Sumber waktu; bisa diganti di test. */
  now?: () => number;
}

/**
 * Rate limiter fixed-window in-memory. Cukup untuk satu instance API (target SPEC:
 * tim kecil); ganti dengan store bersama bila API diskalakan horizontal.
 */
export function rateLimit(options: RateLimitOptions): MiddlewareHandler {
  const now = options.now ?? Date.now;
  const hits = new Map<string, { count: number; resetAt: number }>();

  return async (c, next) => {
    const t = now();
    const key = options.key(c);
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= t) {
      entry = { count: 0, resetAt: t + options.windowMs };
      hits.set(key, entry);
      // Pangkas entri kedaluwarsa agar Map tidak tumbuh tanpa batas.
      if (hits.size > 10_000) {
        for (const [k, v] of hits) if (v.resetAt <= t) hits.delete(k);
      }
    }
    entry.count++;

    const remaining = Math.max(0, options.limit - entry.count);
    c.header('RateLimit-Limit', String(options.limit));
    c.header('RateLimit-Remaining', String(remaining));
    c.header('RateLimit-Reset', String(Math.ceil((entry.resetAt - t) / 1000)));

    if (entry.count > options.limit) {
      c.header('Retry-After', String(Math.ceil((entry.resetAt - t) / 1000)));
      return c.json({ error: 'rate_limited' }, 429);
    }
    await next();
  };
}
