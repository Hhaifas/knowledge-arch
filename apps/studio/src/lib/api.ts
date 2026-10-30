/**
 * Klien API studio. Semua request lewat rewrites same-origin `/api/*` (D-013), jadi
 * cookie sesi Better Auth ikut otomatis dan tidak ada CORS.
 */

export type Role = 'owner' | 'admin' | 'editor' | 'viewer';

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  role: Role;
  createdAt: string;
  updatedAt: string;
}

export interface TreeEntry {
  path: string;
  type: 'file' | 'dir';
  sha: string;
  size: number | null;
}

export interface FileDoc {
  path: string;
  ref: string;
  commit: string;
  sha: string;
  encoding: 'utf-8' | 'base64';
  content: string;
}

export interface WriteResult {
  commit: string;
  changed: boolean;
  path: string;
  sha: string | null;
}

export interface BuildStatus {
  state: 'idle' | 'queued' | 'building' | 'success' | 'failed';
  finishedAt: string | null;
  error: string | null;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: { error?: string; currentSha?: string | null; [key: string]: unknown },
  ) {
    super(body.error ?? `HTTP ${status}`);
    this.name = 'ApiError';
  }

  get isConflict(): boolean {
    return this.status === 409 && this.body.error === 'conflict';
  }
}

/** Encode setiap segmen path, pertahankan '/' sebagai pemisah. */
export function encodePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${url}`, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  const data: unknown = text ? JSON.parse(text) : null;
  if (!res.ok) throw new ApiError(res.status, (data ?? {}) as ApiError['body']);
  return data as T;
}

export const api = {
  listWorkspaces: () => request<{ workspaces: Workspace[] }>('GET', '/workspaces'),
  createWorkspace: (name: string) => request<Workspace>('POST', '/workspaces', { name }),
  getWorkspace: (id: string) => request<Workspace>('GET', `/workspaces/${id}`),
  tree: (id: string) =>
    request<{ commit: string; entries: TreeEntry[] }>('GET', `/workspaces/${id}/tree`),
  readFile: (id: string, path: string) =>
    request<FileDoc>('GET', `/workspaces/${id}/files/${encodePath(path)}`),
  writeFile: (
    id: string,
    path: string,
    input: { content: string; baseSha: string | null; message?: string },
  ) => request<WriteResult>('PUT', `/workspaces/${id}/files/${encodePath(path)}`, input),
  deleteEntry: (id: string, path: string, baseSha: string) =>
    request<WriteResult>(
      'DELETE',
      `/workspaces/${id}/files/${encodePath(path)}?baseSha=${encodeURIComponent(baseSha)}`,
    ),
  move: (id: string, from: string, to: string) =>
    request<WriteResult>('POST', `/workspaces/${id}/files:move`, { from, to }),
  copy: (id: string, from: string, to: string) =>
    request<WriteResult>('POST', `/workspaces/${id}/files:copy`, { from, to }),
  requestBuild: (id: string) => request<BuildStatus>('POST', `/workspaces/${id}/build`),
  buildStatus: (id: string) => request<BuildStatus>('GET', `/workspaces/${id}/build/status`),
};
