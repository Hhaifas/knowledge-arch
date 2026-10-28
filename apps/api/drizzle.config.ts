import { defineConfig } from 'drizzle-kit';

// `pnpm db:generate` membuat file migrasi SQL dari skema; tidak butuh koneksi DB.
// Migrasi diterapkan otomatis saat API start (src/db/client.ts).
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './drizzle',
});
