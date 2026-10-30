// Konfigurasi ESLint bersama (flat config). Dipakai oleh eslint.config.js di root.
import js from '@eslint/js';
import nextPlugin from '@next/eslint-plugin-next';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export const ignores = [
  '**/node_modules/**',
  '**/dist/**',
  '**/build/**',
  '**/.next/**',
  '**/.docusaurus/**',
  '**/.turbo/**',
  '**/coverage/**',
  '**/test-results/**',
  '**/playwright-report/**',
  '**/next-env.d.ts',
  'data/**',
  // Data e2e (workspace + hasil build reader), dibuat ulang setiap pnpm test:e2e.
  'e2e/.data/**',
];

export default tseslint.config(
  { ignores },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    languageOptions: {
      globals: { ...globals.node },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['apps/studio/**/*.{ts,tsx}'],
    plugins: { '@next/next': nextPlugin },
    languageOptions: { globals: { ...globals.browser } },
    settings: { next: { rootDir: 'apps/studio' } },
    rules: {
      ...nextPlugin.configs.recommended.rules,
      ...nextPlugin.configs['core-web-vitals'].rules,
    },
  },
  {
    files: [
      'apps/reader/**/*.{ts,tsx}',
      'packages/ui/**/*.{ts,tsx}',
      'packages/mdx-kit/**/*.{ts,tsx}',
    ],
    languageOptions: { globals: { ...globals.browser } },
  },
);
