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
  requestedAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  error: string | null;
  /** Situs hasil build ada di DATA_DIR/sites/<id> sejak waktu ini; null = belum pernah dibangun. */
  siteBuiltAt: string | null;
}

export type AiAction = 'improve' | 'summarize' | 'translate';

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
  build: Omit<BuildStatus, 'siteBuiltAt'>;
}

export interface Asset {
  commit: string;
  path: string;
  sha: string | null;
  size: number;
  contentType: string;
}

export type AnalyticsDays = 7 | 30 | 90;

/** Statistik publik landing (D-065): hanya workspace yang situsnya sudah dibangun. */
export interface PublicOverview {
  days: number;
  workspaces: {
    id: string;
    name: string;
    documents: number;
    updatedAt: string | null;
    builtAt: string;
  }[];
  totals: { workspaces: number; documents: number; views: number };
  daily: { day: string; views: number }[];
  /** `path` = path halaman di origin situs (mis. `/sites/<id>/mulai`). */
  topDocuments: { workspaceId: string; workspaceName: string; path: string; views: number }[];
}

export interface ReaderStats {
  days: number;
  totals: { views: number; visitors: number };
  daily: { day: string; views: number; visitors: number }[];
  topPages: { path: string; source: string | null; views: number }[];
  referrers: { host: string; views: number }[];
}

export interface ActivityStats {
  days: number;
  daily: { day: string; edits: number; uploads: number; publishes: number; builds: number }[];
  byUser: { userId: string; name: string | null; count: number }[];
  recent: { action: string; target: string | null; userName: string | null; createdAt: string }[];
}

export interface ContentStats {
  commit: string;
  documents: number;
  byKind: { md: number; mdx: number; images: number; other: number };
  staleDays: number;
  stale: { path: string; updatedAt: string }[];
  problems: { total: number; errors: number; warnings: number; byCode: Record<string, number> };
}

export interface UploadResult {
  commit: string;
  files: Omit<Asset, 'commit'>[];
}

export interface Member {
  userId: string;
  name: string;
  email: string;
  role: Role;
  createdAt: string;
}

export interface CommentAnchor {
  quote: string;
  prefix: string;
  suffix: string;
  line: number;
}

export interface Comment {
  id: string;
  path: string;
  branch: string;
  parentId: string | null;
  author: { id: string; name: string } | null;
  body: string;
  anchor: CommentAnchor | null;
  mentions: string[];
  resolvedAt: string | null;
  resolvedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Mention {
  workspaceId: string;
  workspaceName: string;
  comment: Comment;
}

export interface SearchHit {
  path: string;
  title: string;
  tags: string[];
  lastAuthor: string | null;
  score: number;
  snippet: { text: string; line: number; highlights: [number, number][] } | null;
}

export interface SearchResult {
  commit: string;
  hits: SearchHit[];
  facets: { tags: string[]; authors: string[]; folders: string[] };
}

export interface Problem {
  path: string;
  line: number;
  severity: 'error' | 'warning';
  code:
    | 'mdx_syntax'
    | 'broken_link'
    | 'broken_anchor'
    | 'missing_image'
    | 'invalid_frontmatter'
    | 'invalid_category'
    | 'invalid_site_config';
  message: string;
  target?: string;
}

export interface ApiToken {
  id: string;
  name: string;
  role: 'admin' | 'editor' | 'viewer';
  createdBy: string;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
}

export interface RemoteConfig {
  configured: boolean;
  url: string | null;
  branch: string;
  hasToken: boolean;
  lastPullAt: string | null;
  lastPushAt: string | null;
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
    input: {
      content: string;
      baseSha: string | null;
      message?: string;
      branch?: string;
      /** ID sesi kolaborasi yang menyimpan (D-039). */
      collabSession?: string;
    },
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
  uploadFiles: async (id: string, input: { files: File[]; dir: string; branch: string }) => {
    const form = new FormData();
    for (const file of input.files) form.append('files', file, file.name);
    form.set('dir', input.dir);
    form.set('branch', input.branch);
    const res = await fetch(`/api${ws(id, '/files:upload')}`, {
      method: 'POST',
      credentials: 'same-origin',
      body: form,
    });
    const data: unknown = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(res.status, (data ?? {}) as ApiError['body']);
    return data as UploadResult;
  },
  analyticsReader: (id: string, days: AnalyticsDays) =>
    request<ReaderStats>('GET', ws(id, `/analytics/reader${q({ days })}`)),
  analyticsActivity: (id: string, days: AnalyticsDays) =>
    request<ActivityStats>('GET', ws(id, `/analytics/activity${q({ days })}`)),
  analyticsContent: (id: string) => request<ContentStats>('GET', ws(id, '/analytics/content')),
  publicOverview: (days: AnalyticsDays) =>
    request<PublicOverview>('GET', `/public/overview${q({ days })}`),
  members: (id: string) => request<{ members: Member[] }>('GET', ws(id, '/members')),
  addMember: (id: string, input: { email: string; role: Role }) =>
    request<Member>('POST', ws(id, '/members'), input),
  updateMember: (id: string, userId: string, role: Role) =>
    request<Member>('PATCH', ws(id, `/members/${encodeURIComponent(userId)}`), { role }),
  removeMember: (id: string, userId: string) =>
    request<{ removed: true }>('DELETE', ws(id, `/members/${encodeURIComponent(userId)}`)),
  comments: (id: string, path: string) =>
    request<{ comments: Comment[] }>('GET', ws(id, `/comments${q({ path })}`)),
  createComment: (
    id: string,
    input: {
      path: string;
      branch: string;
      body: string;
      anchor?: CommentAnchor;
      parentId?: string;
    },
  ) => request<Comment>('POST', ws(id, '/comments'), input),
  updateComment: (id: string, commentId: string, input: { body?: string; resolved?: boolean }) =>
    request<Comment>('PATCH', ws(id, `/comments/${commentId}`), input),
  deleteComment: (id: string, commentId: string) =>
    request<{ deleted: true }>('DELETE', ws(id, `/comments/${commentId}`)),
  mentions: () => request<{ mentions: Mention[] }>('GET', '/me/mentions'),
  features: () => request<{ aiAssist: boolean }>('GET', '/features'),
  aiAssist: (id: string, input: { action: AiAction; text: string; language: 'id' | 'en' }) =>
    request<{ text: string }>('POST', ws(id, '/ai/assist'), input),
  search: (
    id: string,
    input: {
      q: string;
      ref: string;
      folder?: string;
      tag?: string;
      author?: string;
      limit?: number;
    },
  ) => request<SearchResult>('GET', ws(id, `/search${q(input)}`)),
  problems: (id: string, ref: string) =>
    request<{ commit: string; problems: Problem[] }>('GET', ws(id, `/problems${q({ ref })}`)),
  importWorkspace: async (form: FormData) => {
    const res = await fetch('/api/workspaces/import', {
      method: 'POST',
      credentials: 'same-origin',
      body: form,
    });
    const data: unknown = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(res.status, (data ?? {}) as ApiError['body']);
    return data as {
      workspace: Workspace;
      fileCount: number;
      movedIntoDocs: boolean;
      skipped: { path: string; reason: string }[];
    };
  },
  /** URL unduhan ZIP (export); dipakai sebagai tautan biasa agar browser mengunduh. */
  exportUrl: (id: string, ref = DEFAULT_BRANCH) => `/api${ws(id, `/export${q({ ref })}`)}`,
  siteConfig: (id: string, ref = DEFAULT_BRANCH) =>
    request<{ config: Record<string, unknown> | null; sha: string | null; error: string | null }>(
      'GET',
      ws(id, `/site-config${q({ ref })}`),
    ),
  saveSiteConfig: (
    id: string,
    input: { config: unknown; baseSha: string | null; branch?: string },
  ) => request<{ commit: string; sha: string | null }>('PUT', ws(id, '/site-config'), input),
  tokens: (id: string) => request<{ tokens: ApiToken[] }>('GET', ws(id, '/tokens')),
  createToken: (
    id: string,
    input: { name: string; role: ApiToken['role']; expiresInDays: number | null },
  ) => request<{ token: string; info: ApiToken }>('POST', ws(id, '/tokens'), input),
  revokeToken: (id: string, tokenId: string) =>
    request<{ revoked: true }>('DELETE', ws(id, `/tokens/${tokenId}`)),
  remote: (id: string) => request<RemoteConfig>('GET', ws(id, '/remote')),
  saveRemote: (id: string, input: { url: string; branch: string; token?: string | null }) =>
    request<RemoteConfig>('PUT', ws(id, '/remote'), input),
  deleteRemote: (id: string) => request<RemoteConfig>('DELETE', ws(id, '/remote')),
  remoteStatus: (id: string) =>
    request<{
      branch: string;
      local: string;
      remote: string | null;
      ahead: number;
      behind: number;
    }>('POST', ws(id, '/remote/status'), {}),
  remoteSync: (id: string, action: 'pull' | 'push') =>
    request<{ branch: string; commit: string; status: string }>(
      'POST',
      ws(id, `/remote/${action}`),
      {},
    ),
  requestBuild: (id: string) => request<BuildStatus>('POST', ws(id, '/build')),
  buildStatus: (id: string) => request<BuildStatus>('GET', ws(id, '/build/status')),
};
