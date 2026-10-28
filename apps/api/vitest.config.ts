import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'api',
    // Test storage menjalankan proses git sungguhan dan PGlite (WASM); keduanya berat
    // di mesin dev bermemori terbatas. Jalankan file test berurutan agar tidak berebut CPU.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
