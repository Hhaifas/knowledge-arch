import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Data e2e terpisah dari data dev (gitignored), dibuat ulang setiap kali test dijalankan. */
export const E2E_DATA_DIR = path.join(root, 'e2e', '.data');
/** ID tetap agar path worktree diketahui sebelum API membuat workspace (seed). */
export const E2E_WORKSPACE_ID = '0e2e0000-0000-4000-8000-000000000001';
export const E2E_WORKTREE = path.join(E2E_DATA_DIR, 'workspaces', E2E_WORKSPACE_ID, 'main');
export const E2E_USER = { email: 'demo@knowledge-arch.local', password: 'demo-password-123' };

export const STUDIO_URL = 'http://localhost:3002';
export const API_URL = 'http://localhost:4000';
export const READER_URL = 'http://localhost:3001';
