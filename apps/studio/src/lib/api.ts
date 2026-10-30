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

export interface CommitInfo {
  commit: string;
  parents: string[];
  author: { name: string; email: string };
  date: string;
  subject: string;
}

export type ChangeStatus = 'added' | 'modified' | 'deleted' | 'renamed' | 'copied' | 'type';

export interface HistoryEntry extends CommitInfo {
  /** Path file pada commit itu (bisa berbeda bila file pernah di-rename). */
  path: string | null;
  status: ChangeStatus | null;
}

export interface FileChange {
  status: ChangeStatus;
  path: string;
  oldPath?: string;
}

export interface Blame {
  commit: string;
  path: string;
  ranges: { start: number; count: number; commit: string }[];
  commits: CommitInfo[];
}

export interface Branch {
  name: string;
  commit: string;
  updatedAt: string;
  mergeBase: string | null;
  ahead: number;
  behind: number;
}

export interface PublishResult {
  commit: string;
  files: FileChange[];
  branchDeleted: boolean;
  build: BuildStatus;
}

export interface Asset {
  commit: string;
  path: string;
  sha: string | null;
  size: number;
  contentType: string;
}

export const DEFAULT_BRANCH = 'main';

const q = (params: Record<string, string | number | undefined>) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
};

const ws = (id: string, rest = '') => `/workspaces/${id}${rest}`;

export const api = {
  listWorkspaces: () => request<{ workspaces: Workspace[] }>('GET', '/workspaces'),
  createWorkspace: (name: string) => request<Workspace>('POST', '/workspaces', { name }),
  getWorkspace: (id: string) => request<Workspace>('GET', ws(id)),
  tree: (id: string, ref = DEFAULT_BRANCH) =>
    request<{ commit: string; entries: TreeEntry[] }>('GET', ws(id, `/tree${q({ ref })}`)),
  readFile: (id: string, path: string, ref = DEFAULT_BRANCH) =>
    request<FileDoc>('GET', ws(id, `/files/${encodePath(path)}${q({ ref })}`)),
  writeFile: (
    id: string,
    path: string,
    input: { content: string; baseSha: string | null; message?: string; branch?: string },
  ) => request<WriteResult>('PUT', ws(id, `/files/${encodePath(path)}`), input),
  deleteEntry: (id: string, path: string, baseSha: string, branch = DEFAULT_BRANCH) =>
    request<WriteResult>('DELETE', ws(id, `/files/${encodePath(path)}${q({ baseSha, branch })}`)),
  move: (id: string, from: string, to: string, branch = DEFAULT_BRANCH) =>
    request<WriteResult>('POST', ws(id, '/files:move'), { from, to, branch }),
  copy: (id: string, from: string, to: string, branch = DEFAULT_BRANCH) =>
    request<WriteResult>('POST', ws(id, '/files:copy'), { from, to, branch }),
  restore: (
    id: string,
    input: {
      path: string;
      from: string;
      sourcePath?: string;
      baseSha: string | null;
      branch: string;
    },
  ) => request<WriteResult>('POST', ws(id, '/files:restore'), input),
  history: (id: string, input: { ref: string; path?: string; limit?: number; skip?: number }) =>
    request<{ commit: string; entries: HistoryEntry[] }>('GET', ws(id, `/history${q(input)}`)),
  diff: (id: string, input: { from: string; to: string; path?: string }) =>
    request<{ from: string; to: string; files: FileChange[] }>('GET', ws(id, `/diff${q(input)}`)),
  blame: (id: string, path: string, ref: string) =>
    request<Blame>('GET', ws(id, `/blame${q({ path, ref })}`)),
  branches: (id: string) => request<{ branches: Branch[] }>('GET', ws(id, '/branches')),
  createBranch: (id: string, name: string, from = DEFAULT_BRANCH) =>
    request<{ name: string; commit: string }>('POST', ws(id, '/branches'), { name, from }),
  deleteBranch: (id: string, name: string, expected: string) =>
    request<{ deleted: true }>(
      'DELETE',
      ws(id, `/branches/${encodeURIComponent(name)}${q({ expected })}`),
    ),
  publish: (id: string, name: string, input: { expected: string; deleteBranch: boolean }) =>
    request<PublishResult>('POST', ws(id, `/branches/${encodeURIComponent(name)}/publish`), input),
  uploadAsset: async (
    id: string,
    input: { file: File; name: string; dir: string; branch: string },
  ) => {
    const form = new FormData();
    form.set('file', input.file, input.name);
    form.set('dir', input.dir);
    form.set('branch', input.branch);
    const res = await fetch(`/api${ws(id, '/assets')}`, {
      method: 'POST',
      credentials: 'same-origin',
      body: form,
    });
    const data: unknown = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(res.status, (data ?? {}) as ApiError['body']);
    return data as Asset;
  },
  requestBuild: (id: string) => request<BuildStatus>('POST', ws(id, '/build')),
  buildStatus: (id: string) => request<BuildStatus>('GET', ws(id, '/build/status')),
};
