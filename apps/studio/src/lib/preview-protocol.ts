/**
 * Pesan postMessage antara studio dan iframe preview (sandbox, origin opaque).
 * Origin iframe sandbox selalu "null", jadi validasi memakai `event.source`, bukan origin.
 */

export type ToPreview =
  | { type: 'render'; source: string; format: 'md' | 'mdx'; theme: 'light' | 'dark' }
  | { type: 'scroll'; line: number };

export type FromPreview = { type: 'ready' } | { type: 'rendered'; error: string | null };

export function isFromPreview(data: unknown): data is FromPreview {
  if (!data || typeof data !== 'object') return false;
  const type = (data as { type?: unknown }).type;
  return type === 'ready' || type === 'rendered';
}

export function isToPreview(data: unknown): data is ToPreview {
  if (!data || typeof data !== 'object') return false;
  const msg = data as Partial<Record<string, unknown>>;
  if (msg.type === 'render') {
    return (
      typeof msg.source === 'string' &&
      (msg.format === 'md' || msg.format === 'mdx') &&
      (msg.theme === 'light' || msg.theme === 'dark')
    );
  }
  return msg.type === 'scroll' && typeof msg.line === 'number';
}
