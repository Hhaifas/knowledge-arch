import type { ReactNode } from 'react';

/**
 * Pita pemberitahuan di bawah toolbar editor (draf, fallback visual, perubahan kolaborasi,
 * visual hanya-baca): ikon opsional, teks, lalu tombol aksi opsional.
 */
export function EditorNotice({
  role,
  icon,
  testId,
  actions,
  children,
}: {
  role?: 'status' | 'alert';
  icon?: ReactNode;
  testId?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      role={role}
      data-testid={testId}
      className="flex flex-wrap items-center gap-2 border-b border-border bg-accent-subtle px-3 py-1.5 text-xs [&>svg]:size-3.5"
    >
      {icon}
      <span>{children}</span>
      {actions}
    </div>
  );
}
