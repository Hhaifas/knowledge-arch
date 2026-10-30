/**
 * Origin tempat iframe preview disajikan (D-029). Harus BERBEDA dari origin studio agar
 * kode MDX di preview tidak bisa menyentuh DOM, cookie, atau storage studio.
 * Default dev: studio di http://localhost:3002, preview di http://127.0.0.1:3002.
 */
export const PREVIEW_ORIGIN = (
  process.env.NEXT_PUBLIC_PREVIEW_ORIGIN ?? 'http://127.0.0.1:3002'
).replace(/\/$/, '');

/**
 * Atribut sandbox iframe. Bila origin preview kebetulan sama dengan origin studio,
 * `allow-same-origin` tidak boleh dipakai (iframe bisa keluar dari sandbox), jadi
 * jatuh ke sandbox ketat.
 */
export function previewSandbox(studioOrigin: string): string {
  return studioOrigin === PREVIEW_ORIGIN ? 'allow-scripts' : 'allow-scripts allow-same-origin';
}

/** Target postMessage: origin preview yang pasti, atau '*' untuk iframe ber-origin opaque. */
export function previewTargetOrigin(studioOrigin: string): string {
  return studioOrigin === PREVIEW_ORIGIN ? '*' : PREVIEW_ORIGIN;
}
