import { fileURLToPath } from 'node:url';
import { defineProject } from 'vitest/config';

export default defineProject({
  // tsconfig Next memakai `jsx: preserve`; test butuh transform JSX sendiri.
  oxc: { jsx: { runtime: 'automatic' } },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    name: 'studio',
    // Test editor visual merender MDXEditor (Lexical) di jsdom untuk puluhan fixture.
    testTimeout: 60_000,
  },
});
