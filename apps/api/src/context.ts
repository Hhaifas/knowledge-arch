import type { AiProvider } from './ai/assist.ts';
import type { Auth, AuthUser } from './auth/auth.ts';
import type { Role } from './auth/rbac.ts';
import type { BuildQueue } from './build/queue.ts';
import type { Database } from './db/client.ts';
import type { Env } from './env.ts';
import type { Mailer } from './mail.ts';
import type { WorkspaceStorage } from './git/storage.ts';
import type { SearchService } from './search/service.ts';

export interface Services {
  env: Env;
  db: Database;
  auth: Auth;
  storage: WorkspaceStorage;
  builds: BuildQueue;
  search: SearchService;
  /** null = magic link nonaktif. */
  mailer: Mailer | null;
  /** null = AI assist nonaktif (D-047). */
  ai: AiProvider | null;
}

/** Permintaan yang diautentikasi dengan token API workspace (bukan cookie sesi). */
export interface TokenScope {
  id: string;
  workspaceId: string;
  role: Role;
}

export interface WorkspaceAccess {
  workspaceId: string;
  role: Role;
}

/** Tipe environment Hono untuk seluruh API. */
export interface AppEnv {
  Variables: {
    user: AuthUser | null;
    token: TokenScope | null;
    access: WorkspaceAccess;
  };
}
