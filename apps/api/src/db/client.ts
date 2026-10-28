import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { drizzle as drizzleNodePg } from 'drizzle-orm/node-postgres';
import { migrate as migrateNodePg } from 'drizzle-orm/node-postgres/migrator';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import pg from 'pg';
import * as schema from './schema.ts';

export type Database = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface DatabaseHandle {
  db: Database;
  close: () => Promise<void>;
}

// src/db/client.ts dan dist/db/client.js sama-sama dua tingkat di bawah apps/api.
const migrationsFolder = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../drizzle',
);

/**
 * Buka database dan jalankan migrasi yang belum diterapkan (D-012).
 * - `postgres://` / `postgresql://` → PostgreSQL via node-postgres.
 * - `pglite://<folder>` → PGlite tersimpan di folder.
 * - `pglite://memory` → PGlite di memori (test).
 */
export async function openDatabase(url: string): Promise<DatabaseHandle> {
  if (/^postgres(ql)?:\/\//.test(url)) {
    const pool = new pg.Pool({ connectionString: url });
    const db = drizzleNodePg(pool, { schema });
    await migrateNodePg(db, { migrationsFolder });
    return { db, close: () => pool.end() };
  }

  if (url.startsWith('pglite://')) {
    const location = url.slice('pglite://'.length);
    let client: PGlite;
    if (location === 'memory') {
      client = new PGlite();
    } else {
      await mkdir(location, { recursive: true });
      client = new PGlite(location);
    }
    const db = drizzlePglite(client, { schema });
    await migratePglite(db, { migrationsFolder });
    return { db, close: () => client.close() };
  }

  throw new Error(`DATABASE_URL tidak dikenali: ${url.replace(/\/\/.*@/, '//***@')}`);
}
