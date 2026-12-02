import type { Database } from './db/client.ts';
import { auditLog } from './db/schema.ts';

export type AuditAction =
  | 'workspace.create'
  | 'workspace.update'
  | 'workspace.delete'
  | 'file.write'
  | 'file.delete'
  | 'file.move'
  | 'file.copy'
  | 'file.restore'
  | 'asset.upload'
  | 'file.upload'
  | 'branch.create'
  | 'branch.delete'
  | 'branch.publish'
  | 'build.request'
  | 'member.add'
  | 'member.update'
  | 'member.remove'
  | 'comment.delete'
  | 'token.create'
  | 'token.revoke'
  | 'remote.update'
  | 'remote.delete'
  | 'remote.pull'
  | 'remote.push'
  | 'ai.assist';

export interface AuditEntry {
  action: AuditAction;
  userId: string | null;
  workspaceId?: string | null;
  target?: string | null;
  metadata?: Record<string, unknown>;
  ip?: string | null;
}

/** Catat aksi penting (SPEC 8). Dipanggil setelah aksi berhasil. */
export async function audit(db: Database, entry: AuditEntry): Promise<void> {
  await db.insert(auditLog).values({
    action: entry.action,
    userId: entry.userId,
    workspaceId: entry.workspaceId ?? null,
    target: entry.target ?? null,
    metadata: entry.metadata ?? null,
    ip: entry.ip ?? null,
  });
}
