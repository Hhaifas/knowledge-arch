import type { ReactNode } from 'react';
import { ApiError } from '@/lib/api';

export const fieldClass =
  'h-8 rounded-md border border-border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60';

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return typeof error.body.message === 'string'
      ? error.body.message
      : (error.body.error ?? error.message);
  }
  return (error as Error).message;
}

export function Card({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-lg border border-border bg-surface p-4">
      <h2 className="text-sm font-semibold">{title}</h2>
      {description ? <p className="mt-0.5 text-xs text-muted-foreground">{description}</p> : null}
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  );
}
