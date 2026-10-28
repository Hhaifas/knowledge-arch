import { defineConfig } from 'vitest/config';

// Satu proses Vitest untuk semua package (D-020): hemat memori dan menghindari
// race pada folder cache bersama saat beberapa proses Vitest jalan paralel di Windows.
export default defineConfig({
  test: {
    projects: ['apps/*', 'packages/*'],
    passWithNoTests: true,
  },
});
