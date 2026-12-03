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
// API e2e di-bind dan dipanggil lewat 127.0.0.1: tidak bergantung pada resolusi `localhost`
// (::1 vs 127.0.0.1). Studio tetap di localhost karena preview memakai origin 127.0.0.1 (D-029).
export const API_HOST = '127.0.0.1';
export const API_PORT = 4000;
export const API_URL = `http://${API_HOST}:${API_PORT}`;
export const READER_URL = 'http://localhost:3001';
/** Listener situs API (D-054): situs hasil build + portal publik (D-062). */
export const SITES_URL = `http://${API_HOST}:3003`;
