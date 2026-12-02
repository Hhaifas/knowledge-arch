import { randomUUID } from 'node:crypto';
import {
  type AnyPgColumn,
  boolean,
  index,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

const timestamptz = (name: string) => timestamp(name, { withTimezone: true });

// ---------------------------------------------------------------------------
// Tabel Better Auth (nama properti harus sama dengan field model Better Auth 1.7).
// ---------------------------------------------------------------------------

export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: timestamptz('created_at').notNull().defaultNow(),
  updatedAt: timestamptz('updated_at').notNull().defaultNow(),
});

export const session = pgTable(
  'session',
  {
    id: text('id').primaryKey(),
    expiresAt: timestamptz('expires_at').notNull(),
    token: text('token').notNull().unique(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
  },
  (t) => [index('session_user_id_idx').on(t.userId)],
);

export const account = pgTable(
  'account',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamptz('access_token_expires_at'),
    refreshTokenExpiresAt: timestamptz('refresh_token_expires_at'),
    scope: text('scope'),
    password: text('password'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull(),
  },
  (t) => [index('account_user_id_idx').on(t.userId)],
);

export const verification = pgTable(
  'verification',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestamptz('expires_at').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (t) => [index('verification_identifier_idx').on(t.identifier)],
);

// ---------------------------------------------------------------------------
// Metadata knowledge-arch. Konten dokumen tidak pernah disimpan di DB (D-002).
// ---------------------------------------------------------------------------

export const workspaceRoles = ['owner', 'admin', 'editor', 'viewer'] as const;
export const workspaceRole = pgEnum('workspace_role', workspaceRoles);

export const workspace = pgTable('workspace', {
  /** Juga nama folder di data/workspaces/<id> (selalu UUID, aman sebagai path). */
  id: uuid('id').primaryKey().$defaultFn(randomUUID),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamptz('created_at').notNull().defaultNow(),
  updatedAt: timestamptz('updated_at').notNull().defaultNow(),
});

export const workspaceMember = pgTable(
  'workspace_member',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    role: workspaceRole('role').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.userId] }),
    index('workspace_member_user_id_idx').on(t.userId),
  ],
);

/** Token API per workspace (dipakai mulai Fase 5); hanya hash yang disimpan. */
export const apiToken = pgTable(
  'api_token',
  {
    id: uuid('id').primaryKey().$defaultFn(randomUUID),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    role: workspaceRole('role').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    lastUsedAt: timestamptz('last_used_at'),
    expiresAt: timestamptz('expires_at'),
  },
  (t) => [index('api_token_workspace_id_idx').on(t.workspaceId)],
);

/**
 * Audit log aksi penting. Sengaja tanpa foreign key: catatan tetap ada walau
 * workspace atau user dihapus.
 */
export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').primaryKey().$defaultFn(randomUUID),
    workspaceId: uuid('workspace_id'),
    userId: text('user_id'),
    action: text('action').notNull(),
    target: text('target'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    ip: text('ip'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (t) => [index('audit_log_workspace_created_idx').on(t.workspaceId, t.createdAt)],
);

/**
 * Kunjungan halaman situs reader (D-057). Tanpa IP: `visitor` = hash dengan salt harian yang
 * hanya ada di memori, sehingga tidak bisa ditautkan antarhari. Tanpa foreign key, sama seperti
 * audit_log; baris lama dipangkas oleh job retensi.
 */
export const pageView = pgTable(
  'page_view',
  {
    id: uuid('id').primaryKey().$defaultFn(randomUUID),
    workspaceId: uuid('workspace_id').notNull(),
    path: text('path').notNull(),
    /** File sumber di workspace (`docs/...`), bila diketahui. */
    source: text('source'),
    referrerHost: text('referrer_host'),
    visitor: text('visitor').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (t) => [index('page_view_workspace_created_idx').on(t.workspaceId, t.createdAt)],
);

/** Jangkar komentar inline: kutipan teks + konteks (gaya W3C TextQuoteSelector) + baris. */
export interface CommentAnchor {
  quote: string;
  prefix: string;
  suffix: string;
  /** Baris (mulai 1) saat komentar dibuat; cadangan bila kutipan tidak ditemukan lagi. */
  line: number;
}

/**
 * Komentar per file (Fase 5). Disimpan di DB, bukan di dokumen: berkomentar tidak pernah
 * mengubah isi file di Git. Balasan menunjuk ke komentar akar lewat `parentId`.
 */
export const comment = pgTable(
  'comment',
  {
    id: uuid('id').primaryKey().$defaultFn(randomUUID),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    /** Branch tempat komentar dibuat (informasi; daftar komentar per path lintas branch). */
    branch: text('branch').notNull(),
    path: text('path').notNull(),
    parentId: uuid('parent_id').references((): AnyPgColumn => comment.id, {
      onDelete: 'cascade',
    }),
    authorId: text('author_id').references(() => user.id, { onDelete: 'set null' }),
    body: text('body').notNull(),
    anchor: jsonb('anchor').$type<CommentAnchor>(),
    /** ID user yang di-mention (sudah divalidasi sebagai member saat disimpan). */
    mentions: jsonb('mentions').$type<string[]>().notNull().default([]),
    resolvedAt: timestamptz('resolved_at'),
    resolvedBy: text('resolved_by'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('comment_workspace_path_idx').on(t.workspaceId, t.path),
    index('comment_parent_idx').on(t.parentId),
  ],
);

/**
 * Remote Git opsional per workspace (Fase 5, D-042). Token akses disimpan terenkripsi
 * (AES-256-GCM, kunci dari BETTER_AUTH_SECRET), tidak pernah dikirim balik ke klien.
 */
export const workspaceRemote = pgTable('workspace_remote', {
  workspaceId: uuid('workspace_id')
    .primaryKey()
    .references(() => workspace.id, { onDelete: 'cascade' }),
  url: text('url').notNull(),
  branch: text('branch').notNull().default('main'),
  tokenEncrypted: text('token_encrypted'),
  lastPullAt: timestamptz('last_pull_at'),
  lastPushAt: timestamptz('last_push_at'),
  updatedBy: text('updated_by'),
  updatedAt: timestamptz('updated_at').notNull().defaultNow(),
});

export const authSchema = { user, session, account, verification };
