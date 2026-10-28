import type { Auth, AuthUser } from './auth/auth.ts';
import type { Role } from './auth/rbac.ts';
import type { BuildQueue } from './build/queue.ts';
import type { Database } from './db/client.ts';
import type { Env } from './env.ts';
import type { WorkspaceStorage } from './git/storage.ts';

export interface Services {
  env: Env;
  db: Database;
  auth: Auth;
  storage: WorkspaceStorage;
  builds: BuildQueue;
}

export interface WorkspaceAccess {
  workspaceId: string;
  role: Role;
}

/** Tipe environment Hono untuk seluruh API. */
export interface AppEnv {
  Variables: {
    user: AuthUser | null;
    access: WorkspaceAccess;
  };
}
